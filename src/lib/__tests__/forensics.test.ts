import { describe, expect, it } from "vitest";
import { buildForensicReport } from "../forensics";
import type { CoreSkillDomain, CrossModifiers, TelemetryEvent, TrialResult } from "../types";

const DEFAULT_MODIFIERS: CrossModifiers = {
  integrityVsRuthlessness: 70,
  speedVsPrecision: 68,
  stressResilience: 72,
};

function baseCoreScores(pressure: number): Record<CoreSkillDomain, number> {
  return {
    pressure,
    adaptability: 74,
    logic: 78,
    risk: 70,
    leadership: 72,
    social: 69,
  };
}

function makeRedlineResult(params: {
  rawScore: number;
  subMetrics: Record<string, number>;
  telemetry?: TelemetryEvent[];
  weaknessSignals?: TrialResult["weaknessSignals"];
}): TrialResult {
  return {
    trialId: "redline-control",
    mode: "gauntlet",
    seed: "forensics-seed",
    startedAt: 1000,
    completedAt: 61000,
    primaryDomain: "pressure",
    rawScore: params.rawScore,
    subMetrics: params.subMetrics,
    domainContributions: { pressure: params.rawScore },
    telemetry: params.telemetry ?? [],
    weaknessSignals: params.weaknessSignals ?? [],
    memoryEvents: [],
    highlights: [],
    aiSource: "procedural",
  };
}

describe("forensic behavioral diagnostics (buildForensicReport)", () => {
  it("classifies choke_speedup when reaction time speeds up in the red zone alongside accuracy decay", () => {
    const telemetry: TelemetryEvent[] = [
      { type: "fault_action", ts: 1, reactionMs: 1400, inRedZone: false, correct: true },
      { type: "fault_action", ts: 2, reactionMs: 1350, inRedZone: false, correct: true },
      { type: "fault_action", ts: 3, reactionMs: 780, inRedZone: true, correct: false },
      { type: "fault_action", ts: 4, reactionMs: 720, inRedZone: true, correct: false },
    ];

    const report = buildForensicReport(
      [
        makeRedlineResult({
          rawScore: 54,
          subMetrics: {
            baselineAccuracy: 88,
            redZoneAccuracy: 52,
            accuracyDecay: 36,
            panicMisclicks: 4,
            postErrorTiltDrop: 8,
            postErrorAccuracy: 70,
            peakDifficultyTier: 1.25,
          },
          telemetry,
        }),
      ],
      baseCoreScores(54),
      DEFAULT_MODIFIERS
    );

    expect(report.stressSignature.id).toBe("choke_speedup");
    expect(report.cognitiveStyle.breakingPointTier).toBe(1.25);
  });

  it("classifies tilt_cascade when post-error accuracy collapses", () => {
    const report = buildForensicReport(
      [
        makeRedlineResult({
          rawScore: 58,
          subMetrics: {
            baselineAccuracy: 84,
            redZoneAccuracy: 74,
            accuracyDecay: 10,
            panicMisclicks: 1,
            postErrorTiltDrop: 32,
            postErrorAccuracy: 44,
          },
        }),
      ],
      baseCoreScores(58),
      DEFAULT_MODIFIERS
    );

    expect(report.stressSignature.id).toBe("tilt_cascade");
  });

  it("classifies clutch_sharpen when red-zone accuracy holds or improves with high Pressure score", () => {
    const telemetry: TelemetryEvent[] = [
      { type: "fault_action", ts: 1, reactionMs: 1050, inRedZone: false, correct: true },
      { type: "fault_action", ts: 2, reactionMs: 1020, inRedZone: true, correct: true },
    ];

    const report = buildForensicReport(
      [
        makeRedlineResult({
          rawScore: 91,
          subMetrics: {
            baselineAccuracy: 88,
            redZoneAccuracy: 94,
            accuracyDecay: -6,
            panicMisclicks: 0,
            postErrorTiltDrop: 0,
            postErrorAccuracy: 90,
            breakingPointTier: 1.55,
          },
          telemetry,
        }),
      ],
      baseCoreScores(91),
      DEFAULT_MODIFIERS
    );

    expect(report.stressSignature.id).toBe("clutch_sharpen");
    expect(report.cognitiveStyle.quadrantLabel).toBe("Surgical Sprinter");
    expect(report.cognitiveStyle.breakingPointTier).toBe(1.55);
  });

  it("extracts top counterfactual blunders sorted descending by estimatedPointCost", () => {
    const trials: TrialResult[] = [
      makeRedlineResult({
        rawScore: 42,
        subMetrics: {
          baselineAccuracy: 85,
          redZoneAccuracy: 40,
          accuracyDecay: 45, // cost = clamp(45 * 0.35, 5, 18) = 16
          panicMisclicks: 3, // cost = clamp(9, 5, 15) = 9
          postErrorTiltDrop: 24, // cost = clamp(7.68, 5, 14) = 8
        },
      }),
      {
        trialId: "hidden-rule",
        mode: "gauntlet",
        seed: "forensics-seed",
        startedAt: 2000,
        completedAt: 30000,
        primaryDomain: "adaptability",
        rawScore: 48,
        subMetrics: {
          perseverativeErrors: 5, // cost = clamp(17.5, 5, 18) = 18
          avgAdaptationLag: 4.0, // cost = clamp(10, 4, 14) = 10
        },
        domainContributions: { adaptability: 48 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: [],
        aiSource: "procedural",
      },
      {
        trialId: "cipher-vault",
        mode: "gauntlet",
        seed: "forensics-seed",
        startedAt: 31000,
        completedAt: 90000,
        primaryDomain: "logic",
        rawScore: 52,
        subMetrics: {
          starterClueViolations: 2, // cost = 12
          deductiveEfficiency: 50,
          solved: 0,
        },
        domainContributions: { logic: 52 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: [],
        aiSource: "procedural",
      },
    ];

    const report = buildForensicReport(trials, baseCoreScores(42), DEFAULT_MODIFIERS);
    expect(report.blunders).toHaveLength(3);
    expect(report.blunders[0].estimatedPointCost).toBeGreaterThanOrEqual(
      report.blunders[1].estimatedPointCost
    );
    expect(report.blunders[1].estimatedPointCost).toBeGreaterThanOrEqual(
      report.blunders[2].estimatedPointCost
    );
    expect(report.blunders[0].trialId).toBe("hidden-rule");
    expect(report.blunders[0].estimatedPointCost).toBe(18);
  });

  it("wires real CipherVaultTrial starterViolations and BribeFloorTrial framingFlipped subMetrics keys into blunders", () => {
    const trials: TrialResult[] = [
      {
        trialId: "cipher-vault",
        mode: "gauntlet",
        seed: "real-keys",
        startedAt: 1000,
        completedAt: 40000,
        primaryDomain: "logic",
        rawScore: 54,
        subMetrics: {
          starterViolations: 2,
          deductiveEfficiency: 52,
          solved: 0,
        },
        domainContributions: { logic: 54 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: [],
        aiSource: "procedural",
      },
      {
        trialId: "bribe-floor",
        mode: "gauntlet",
        seed: "real-keys",
        startedAt: 41000,
        completedAt: 80000,
        primaryDomain: "risk",
        rawScore: 60,
        subMetrics: {
          evDiscipline: 66,
          framingFlipped: 1,
        },
        domainContributions: { risk: 60 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: [],
        aiSource: "procedural",
      },
    ];

    const report = buildForensicReport(trials, baseCoreScores(60), DEFAULT_MODIFIERS);
    expect(report.blunders.some((b) => b.trialId === "cipher-vault")).toBe(true);
    expect(report.blunders.some((b) => b.trialId === "bribe-floor")).toBe(true);
  });
});
