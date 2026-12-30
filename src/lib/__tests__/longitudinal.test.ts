import { describe, expect, it } from "vitest";
import { createSeasonCast } from "../cast";
import { computeLongitudinalProfile } from "../longitudinal";
import { buildStrengthDossier } from "../scoring";
import type { ContestantProfile, SelfCalibration, TrialResult } from "../types";

function makeRun(params: {
  runId: string;
  createdAt: number;
  pressure: number;
  adaptability: number;
  logic: number;
  risk: number;
  leadership: number;
  social: number;
  predictedPressure?: number;
  withTiltFlag?: boolean;
}) {
  const cast = createSeasonCast(params.runId);
  const calibration: SelfCalibration = {
    ratings: {
      pressure: params.predictedPressure ?? 72,
      adaptability: 70,
      logic: 75,
      risk: 70,
      leadership: 70,
      social: 70,
    },
    topTwoPredicted: ["adaptability", "logic"],
  };

  const results: TrialResult[] = [
    {
      trialId: "redline-control",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 60000,
      completedAt: params.createdAt,
      primaryDomain: "pressure",
      rawScore: params.pressure,
      subMetrics: {},
      domainContributions: { pressure: params.pressure },
      telemetry: [],
      weaknessSignals: params.withTiltFlag
        ? [
            {
              id: "redzone_collapse",
              domain: "pressure",
              title: "Red-zone accuracy decay",
              severity: "high",
              evidence: "Accuracy fell sharply in the final 15 seconds.",
              trialId: "redline-control",
            },
          ]
        : [],
      memoryEvents: [],
      highlights: [],
      aiSource: "procedural",
    },
    {
      trialId: "hidden-rule",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 50000,
      completedAt: params.createdAt,
      primaryDomain: "adaptability",
      rawScore: params.adaptability,
      subMetrics: {},
      domainContributions: { adaptability: params.adaptability },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "procedural",
    },
    {
      trialId: "cipher-vault",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 40000,
      completedAt: params.createdAt,
      primaryDomain: "logic",
      rawScore: params.logic,
      subMetrics: {},
      domainContributions: { logic: params.logic },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "procedural",
    },
    {
      trialId: "bribe-floor",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 30000,
      completedAt: params.createdAt,
      primaryDomain: "risk",
      rawScore: params.risk,
      subMetrics: { integrityIndex: 78 },
      domainContributions: { risk: params.risk },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "procedural",
    },
    {
      trialId: "deadlock-command",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 20000,
      completedAt: params.createdAt,
      primaryDomain: "leadership",
      rawScore: params.leadership,
      subMetrics: {},
      domainContributions: { leadership: params.leadership },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "ai",
    },
    {
      trialId: "elimination-table",
      mode: "gauntlet",
      seed: params.runId,
      startedAt: params.createdAt - 10000,
      completedAt: params.createdAt,
      primaryDomain: "social",
      rawScore: params.social,
      subMetrics: {},
      domainContributions: { social: params.social },
      telemetry: [],
      weaknessSignals: [],
      memoryEvents: [],
      highlights: [],
      aiSource: "ai",
    },
  ];

  const dossier = buildStrengthDossier({
    runId: params.runId,
    seed: params.runId,
    contestantHandle: "Moses",
    calibration,
    trialResults: results,
    cast,
  });
  return { ...dossier, createdAt: params.createdAt };
}

describe("longitudinal mean-behavior engine", () => {
  it("progresses confidence from snapshot to emerging to verified and computes recency-weighted trends", () => {
    const run1 = makeRun({
      runId: "r1",
      createdAt: 1000,
      pressure: 54,
      adaptability: 84,
      logic: 80,
      risk: 72,
      leadership: 70,
      social: 74,
      predictedPressure: 86,
      withTiltFlag: true,
    });
    const run2 = makeRun({
      runId: "r2",
      createdAt: 2000,
      pressure: 66,
      adaptability: 86,
      logic: 81,
      risk: 75,
      leadership: 72,
      social: 75,
      predictedPressure: 74,
      withTiltFlag: true,
    });
    const run3 = makeRun({
      runId: "r3",
      createdAt: 3000,
      pressure: 78,
      adaptability: 88,
      logic: 82,
      risk: 78,
      leadership: 75,
      social: 76,
      predictedPressure: 76,
      withTiltFlag: false,
    });

    const singleProfile: ContestantProfile = {
      handle: "Moses",
      createdAt: 1000,
      soundEnabled: true,
      gauntletRuns: [run1],
      arenaHistory: [],
      bestCoreScores: {},
      bestArenaScores: {},
    };
    const snap = computeLongitudinalProfile(singleProfile);
    expect(snap.confidenceTier).toBe("snapshot");
    expect(snap.realLifePredictions).toHaveLength(4);
    expect(snap.growthSummary.hasComparison).toBe(false);

    const emerging = computeLongitudinalProfile({
      ...singleProfile,
      gauntletRuns: [run2, run1],
    });
    expect(emerging.confidenceTier).toBe("emerging");

    const verified = computeLongitudinalProfile({
      ...singleProfile,
      gauntletRuns: [run3, run2, run1],
    });
    expect(verified.confidenceTier).toBe("verified");
    expect(verified.growthSummary.hasComparison).toBe(true);
    expect(verified.growthSummary.strongestGain?.domain).toBe("pressure");
    expect(verified.growthSummary.strongestGain?.delta).toBe(24);
    expect(verified.growthSummary.calibrationDelta).toBeGreaterThan(0);

    // Recency weighting puts mean pressure above simple average (66) because latest run is 78
    const pressureStat = verified.coreStats.find((s) => s.domain === "pressure");
    const adaptStat = verified.coreStats.find((s) => s.domain === "adaptability");
    expect(pressureStat?.weightedMean).toBeGreaterThan(66);
    expect(adaptStat?.stabilityLabel).toBe("Rock-solid");

    // Recurring weakness detected across runs 1 & 2
    expect(verified.recurringWeaknesses.some((w) => w.id === "redzone_collapse")).toBe(true);
    expect(verified.realLifePredictions.every((p) => p.confidence === "High confidence")).toBe(true);
  });
});
