import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSeasonCast } from "../cast";
import { computeLongitudinalProfile } from "../longitudinal";
import { buildStrengthDossier } from "../scoring";
import {
  clearActiveSeason,
  loadActiveSeason,
  saveActiveSeason,
} from "../session";
import {
  exportProfileJson,
  importProfileJson,
  loadProfile,
  recordArenaResult,
  recordGauntletRun,
  saveProfile,
} from "../storage";
import type {
  CoreSkillDomain,
  SelfCalibration,
  StrengthDossier,
  TrialResult,
  WeaknessSignal,
} from "../types";

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };

  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });

  return mockStorage;
}

const DEFAULT_CALIBRATION: SelfCalibration = {
  ratings: {
    pressure: 70,
    adaptability: 70,
    logic: 70,
    risk: 70,
    leadership: 70,
    social: 70,
  },
  topTwoPredicted: ["pressure", "logic"],
};

function makeCoreTrial(
  trialId: TrialResult["trialId"],
  primaryDomain: CoreSkillDomain,
  rawScore: number,
  completedAt: number,
  weaknessSignals: WeaknessSignal[] = []
): TrialResult {
  return {
    trialId,
    mode: "gauntlet",
    seed: `seed-${completedAt}`,
    startedAt: completedAt - 5000,
    completedAt,
    primaryDomain,
    rawScore,
    subMetrics: {},
    domainContributions: { [primaryDomain]: rawScore },
    telemetry: [],
    weaknessSignals,
    memoryEvents: [],
    highlights: [],
    aiSource: "procedural",
  };
}

function makeStandardDossier(
  runId: string,
  createdAt: number,
  scores: Record<CoreSkillDomain, number>,
  redlineWeaknesses: WeaknessSignal[] = []
): StrengthDossier {
  const cast = createSeasonCast(runId);
  const trialResults: TrialResult[] = [
    makeCoreTrial("redline-control", "pressure", scores.pressure, createdAt, redlineWeaknesses),
    makeCoreTrial("hidden-rule", "adaptability", scores.adaptability, createdAt),
    makeCoreTrial("cipher-vault", "logic", scores.logic, createdAt),
    makeCoreTrial("bribe-floor", "risk", scores.risk, createdAt),
    makeCoreTrial("deadlock-command", "leadership", scores.leadership, createdAt),
    makeCoreTrial("elimination-table", "social", scores.social, createdAt),
  ];

  const dossier = buildStrengthDossier({
    runId,
    seed: runId,
    contestantHandle: "Tester",
    seasonFormat: "standard",
    calibration: DEFAULT_CALIBRATION,
    trialResults,
    cast,
  });
  return { ...dossier, createdAt };
}

describe("session persistence, storage validation, and longitudinal engine", () => {
  let mockStorage: Storage;

  beforeEach(() => {
    mockStorage = installMockLocalStorage();
  });

  afterEach(() => {
    mockStorage.clear();
  });

  it("saves, loads, expires after 24h TTL, clears, and recovers from corrupt JSON in active season storage", () => {
    const cast = createSeasonCast("sess-1");
    const t0 = 1_700_000_000_000;

    const saved = saveActiveSeason({
      sessionId: "s-01",
      savedAt: t0,
      stage: "trial",
      handle: "AgentZero",
      seasonSeed: "SEED-1",
      seasonFormat: "standard",
      calibration: DEFAULT_CALIBRATION,
      cast,
      trialIndex: 2,
      results: [],
    });
    expect(saved).not.toBeNull();

    const loadedFresh = loadActiveSeason(t0 + 60_000);
    expect(loadedFresh?.sessionId).toBe("s-01");
    expect(loadedFresh?.trialIndex).toBe(2);

    // Expired past 24h TTL
    const loadedExpired = loadActiveSeason(t0 + 24 * 60 * 60 * 1000 + 1);
    expect(loadedExpired).toBeNull();
    expect(mockStorage.getItem("crucible_active_season_v1")).toBeNull();

    // Corrupt JSON recovery
    mockStorage.setItem("crucible_active_season_v1", "{not-valid-json");
    expect(loadActiveSeason()).toBeNull();
    expect(mockStorage.getItem("crucible_active_season_v1")).toBeNull();

    // Clear active season explicitly
    saveActiveSeason({
      sessionId: "s-02",
      stage: "cast",
      handle: "AgentZero",
      seasonSeed: "SEED-2",
      seasonFormat: "pro",
      calibration: DEFAULT_CALIBRATION,
      cast,
      trialIndex: 0,
      results: [],
    });
    clearActiveSeason();
    expect(loadActiveSeason()).toBeNull();
  });

  it("importProfileJson rejects malformed gauntletRuns or missing coreScores without overwriting valid profile, and accepts valid profiles", () => {
    const validDossier = makeStandardDossier("run-valid", 1000, {
      pressure: 80,
      adaptability: 76,
      logic: 84,
      risk: 72,
      leadership: 78,
      social: 74,
    });
    const initial = recordGauntletRun(validDossier);
    expect(initial.handle).toBe("Tester");

    // Malformed gauntletRuns (not an array)
    const badRunsType = importProfileJson(
      JSON.stringify({ handle: "Hacker", gauntletRuns: "broken" })
    );
    expect(badRunsType).toBeNull();
    expect(loadProfile().handle).toBe("Tester");

    // Missing coreScores inside a gauntletRun
    const missingCoreScores = importProfileJson(
      JSON.stringify({
        handle: "Hacker",
        gauntletRuns: [
          {
            runId: "bad-1",
            createdAt: 2000,
            archetype: { title: "Fake" },
            calibration: DEFAULT_CALIBRATION,
          },
        ],
      })
    );
    expect(missingCoreScores).toBeNull();
    expect(loadProfile().handle).toBe("Tester");

    // Valid exported profile imports cleanly
    const exported = exportProfileJson({ ...initial, handle: "ImportedPro" });
    saveProfile({ ...initial, handle: "Temporary" });
    const imported = importProfileJson(exported);
    expect(imported).not.toBeNull();
    expect(imported?.handle).toBe("ImportedPro");
    expect(loadProfile().handle).toBe("ImportedPro");
  });

  it("computeLongitudinalProfile does NOT double-count Arena drills across recordArenaResult + recordGauntletRun", () => {
    const run1 = makeStandardDossier("run-1", 1000, {
      pressure: 70,
      adaptability: 72,
      logic: 74,
      risk: 68,
      leadership: 75,
      social: 71,
    });
    recordGauntletRun(run1);

    const alibiDrill: TrialResult = {
      trialId: "alibi-room",
      mode: "arena",
      seed: "alibi-1",
      startedAt: 1500,
      completedAt: 2000,
      primaryDomain: "observation",
      rawScore: 88,
      subMetrics: { recall: 90, precision: 88 },
      domainContributions: { observation: 88 },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "procedural",
    };
    recordArenaResult(alibiDrill);

    const run2 = makeStandardDossier("run-2", 3000, {
      pressure: 78,
      adaptability: 75,
      logic: 80,
      risk: 74,
      leadership: 79,
      social: 76,
    });
    // Even if run2 carries a merged arenaScores snapshot, it is NOT a pro-season alibi trialResult
    const run2WithSnapshot: StrengthDossier = {
      ...run2,
      arenaScores: { observation: 88 },
    };
    const profile = recordGauntletRun(run2WithSnapshot);

    const longitudinal = computeLongitudinalProfile(profile);
    const obsStat = longitudinal.arenaStats.find((s) => s.domain === "observation");
    expect(obsStat).toBeDefined();
    expect(obsStat?.sampleCount).toBe(1);
    expect(obsStat?.weightedMean).toBe(88);
  });

  it("returns consistencyPending: true and consistencyIndex: 0 on a single run, and computes Bessel SD + 90% CI on multi-run profiles", () => {
    const run1 = makeStandardDossier("single-1", 1000, {
      pressure: 72,
      adaptability: 70,
      logic: 78,
      risk: 66,
      leadership: 74,
      social: 68,
    });
    const singleProfile = recordGauntletRun(run1);
    const singleLong = computeLongitudinalProfile(singleProfile);

    expect(singleLong.consistencyPending).toBe(true);
    expect(singleLong.consistencyIndex).toBe(0);

    // Add second run with known spread on pressure: 72 and 82 -> Bessel SD = sqrt(((72-77)^2 + (82-77)^2) / 1) = sqrt(50) = 7.1
    const run2 = makeStandardDossier("single-2", 2000, {
      pressure: 82,
      adaptability: 74,
      logic: 84,
      risk: 72,
      leadership: 78,
      social: 74,
    });
    const multiProfile = recordGauntletRun(run2);
    const multiLong = computeLongitudinalProfile(multiProfile);

    expect(multiLong.consistencyPending).toBe(false);
    expect(multiLong.consistencyIndex).toBeGreaterThan(0);

    const pressureStat = multiLong.coreStats.find((s) => s.domain === "pressure");
    expect(pressureStat).toBeDefined();
    expect(pressureStat?.stdDev).toBe(7.1);
    expect(pressureStat?.ciLow).toBeLessThanOrEqual(pressureStat?.weightedMean ?? 0);
    expect(pressureStat?.ciHigh).toBeGreaterThanOrEqual(pressureStat?.weightedMean ?? 0);
  });

  it("graduates a previously flagged weakness into clearedWeaknesses after 2 consecutive clean runs of that trial", () => {
    const redzoneFlag: WeaknessSignal = {
      id: "redzone_collapse",
      domain: "pressure",
      title: "Red-zone accuracy decay",
      severity: "high",
      evidence: "Accuracy dropped from 85% to 42% in the red zone.",
      trialId: "redline-control",
    };

    const run1 = makeStandardDossier(
      "grad-1",
      1000,
      { pressure: 48, adaptability: 72, logic: 74, risk: 70, leadership: 72, social: 70 },
      [redzoneFlag]
    );
    const run2 = makeStandardDossier(
      "grad-2",
      2000,
      { pressure: 80, adaptability: 75, logic: 78, risk: 72, leadership: 75, social: 74 },
      []
    );
    const run3 = makeStandardDossier(
      "grad-3",
      3000,
      { pressure: 86, adaptability: 78, logic: 80, risk: 76, leadership: 78, social: 78 },
      []
    );

    recordGauntletRun(run1);
    recordGauntletRun(run2);
    const finalProfile = recordGauntletRun(run3);

    const longitudinal = computeLongitudinalProfile(finalProfile);
    const cleared = longitudinal.clearedWeaknesses?.find(
      (w) => w.id === "redzone_collapse" && w.trialId === "redline-control"
    );
    expect(cleared).toBeDefined();
    expect(cleared?.priorOccurrences).toBe(1);
    expect(cleared?.cleanStreak).toBe(2);
    // Cleared weakness must NOT simultaneously appear in active recurringWeaknesses
    expect(
      longitudinal.recurringWeaknesses.some(
        (w) => w.id === "redzone_collapse" && w.domain === "pressure"
      )
    ).toBe(false);
  });

  it("does not flag single-run cross-trial weaknesses as recurring and validates session trialIndex bounds + challengeInfo persistence", () => {
    const cast = createSeasonCast("bounds-seed");
    // Out-of-bounds trialIndex for standard (6 trials) -> rejected on load
    saveActiveSeason({
      sessionId: "s-oob",
      stage: "trial",
      handle: "Agent",
      seasonSeed: "SEED-OOB",
      seasonFormat: "standard",
      calibration: DEFAULT_CALIBRATION,
      cast,
      trialIndex: 6,
      results: [],
    });
    expect(loadActiveSeason()).toBeNull();

    // Preserves challengeInfo across save/load
    saveActiveSeason({
      sessionId: "s-duel",
      stage: "trial",
      handle: "Agent",
      seasonSeed: "DUEL-777",
      seasonFormat: "pro",
      calibration: DEFAULT_CALIBRATION,
      cast,
      trialIndex: 3,
      results: [],
      challengeInfo: {
        seed: "DUEL-777",
        challengerHandle: "Alex",
        challengerScore: 84,
        format: "pro",
        focusWeakness: null,
      },
    });
    const loadedDuel = loadActiveSeason();
    expect(loadedDuel?.challengeInfo?.challengerHandle).toBe("Alex");
    expect(loadedDuel?.challengeInfo?.seed).toBe("DUEL-777");

    // Run 1 with same WeaknessFlagId on two different trials should NOT trigger recurringWeaknesses
    const hesitationCipher: WeaknessSignal = {
      id: "decision_hesitation",
      domain: "logic",
      title: "High decision churn",
      severity: "moderate",
      evidence: "Churn in cipher",
      trialId: "cipher-vault",
    };
    const hesitationDeadlock: WeaknessSignal = {
      id: "decision_hesitation",
      domain: "leadership",
      title: "High decision churn",
      severity: "moderate",
      evidence: "Churn in deadlock",
      trialId: "deadlock-command",
    };
    const singleRun = makeStandardDossier(
      "run-single-cross",
      5000,
      { pressure: 70, adaptability: 70, logic: 60, risk: 70, leadership: 60, social: 70 },
      [hesitationCipher, hesitationDeadlock]
    );
    const singleProfile = recordGauntletRun(singleRun);
    const singleLong = computeLongitudinalProfile(singleProfile);
    expect(singleLong.recurringWeaknesses).toHaveLength(0);
  });
});
