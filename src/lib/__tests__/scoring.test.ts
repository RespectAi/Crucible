import { describe, expect, it } from "vitest";
import { fallbackCastTurn } from "../ai/fallback";
import { compareToBenchmark } from "../benchmarks";
import { createSeasonCast } from "../cast";
import {
  analyzeStandoutStrengths,
  buildFallbackCastDebrief,
  buildStrengthDossier,
  computeCalibrationHonor,
  selectArchetype,
} from "../scoring";
import {
  analyzeDecisionHesitation,
  analyzeHiddenRuleTelemetry,
  analyzePostErrorTilt,
  analyzeRedlineTelemetry,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
  buildWeaknessFromHiddenRule,
  buildWeaknessFromRedline,
  buildWeaknessFromTilt,
} from "../telemetry";
import type { SelfCalibration, TelemetryEvent, TrialResult } from "../types";

describe("telemetry analysis, weakness detection, and dossier scoring", () => {
  it("detects red-zone accuracy collapse and panic clicking weaknesses", () => {
    const events: TelemetryEvent[] = [
      { type: "fault_action", ts: 1, reactionMs: 1200, inRedZone: false, correct: true, meta: { priority: "critical" } },
      { type: "fault_action", ts: 2, reactionMs: 1300, inRedZone: false, correct: true, meta: { priority: "standard" } },
      { type: "fault_action", ts: 3, reactionMs: 1100, inRedZone: false, correct: true, meta: { priority: "standard" } },
      { type: "fault_action", ts: 4, reactionMs: 420, inRedZone: true, correct: false, meta: { priority: "critical" } },
      { type: "fault_action", ts: 5, reactionMs: 390, inRedZone: true, correct: false, meta: { priority: "standard" } },
      { type: "fault_action", ts: 6, reactionMs: 480, inRedZone: true, correct: false, meta: { priority: "critical" } },
    ];

    const summary = analyzeRedlineTelemetry(events);
    expect(summary.baselineAccuracy).toBe(100);
    expect(summary.redZoneAccuracy).toBe(0);
    expect(summary.accuracyDecay).toBe(100);
    expect(summary.panicMisclicks).toBe(3);

    const weaknesses = buildWeaknessFromRedline(summary, "redline-control");
    expect(weaknesses.some((w) => w.id === "redzone_collapse")).toBe(true);
    expect(weaknesses.some((w) => w.id === "panic_clicking")).toBe(true);
  });

  it("detects perseverative rigidity and adaptation lag after silent rule shifts", () => {
    const events: TelemetryEvent[] = [
      { type: "rule_sort", ts: 1, correct: true, meta: { justShifted: false, perseverative: false } },
      { type: "rule_sort", ts: 2, correct: false, meta: { justShifted: true, perseverative: true } },
      { type: "rule_sort", ts: 3, correct: false, meta: { justShifted: false, perseverative: true } },
      { type: "rule_sort", ts: 4, correct: false, meta: { justShifted: false, perseverative: true } },
      { type: "rule_sort", ts: 5, correct: false, meta: { justShifted: false, perseverative: true } },
      { type: "rule_sort", ts: 6, correct: true, meta: { justShifted: false, perseverative: false } },
    ];

    const summary = analyzeHiddenRuleTelemetry(events);
    expect(summary.perseverativeErrors).toBe(4);
    expect(summary.avgAdaptationLag).toBe(5);

    const weaknesses = buildWeaknessFromHiddenRule(summary, "hidden-rule");
    expect(weaknesses.some((w) => w.id === "perseverative_rigidity")).toBe(true);
    expect(weaknesses.some((w) => w.id === "slow_rule_detection")).toBe(true);
  });

  it("computes strengths, primary liability, blind spots, hidden superpowers, and improvement plan", () => {
    const cast = createSeasonCast("dossier-test-seed");
    const calibration: SelfCalibration = {
      ratings: {
        pressure: 90, // Overestimated -> blind spot
        adaptability: 45, // Underestimated -> hidden superpower
        logic: 78,
        risk: 65,
        leadership: 70,
        social: 60,
      },
      topTwoPredicted: ["pressure", "logic"],
    };

    const trialResults: TrialResult[] = [
      {
        trialId: "redline-control",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "pressure",
        rawScore: 52,
        subMetrics: { baselineAccuracy: 82, redZoneAccuracy: 44, accuracyDecay: 38 },
        domainContributions: { pressure: 52, adaptability: 72 },
        telemetry: [],
        weaknessSignals: [
          {
            id: "redzone_collapse",
            domain: "pressure",
            title: "Red-zone accuracy decay",
            severity: "high",
            evidence: "Accuracy fell 38% during the final countdown.",
            trialId: "redline-control",
          },
        ],
        memoryEvents: [],
        highlights: ["Baseline held strong before red-zone drop."],
        aiSource: "procedural",
      },
      {
        trialId: "hidden-rule",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "adaptability",
        rawScore: 91,
        subMetrics: { avgAdaptationLag: 1.5, perseverativeErrors: 0 },
        domainContributions: { adaptability: 91, logic: 84 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: ["Detected every silent rule flip in 1.5 moves."],
        aiSource: "procedural",
      },
      {
        trialId: "cipher-vault",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "logic",
        rawScore: 84,
        subMetrics: { deductiveEfficiency: 86 },
        domainContributions: { logic: 84 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: ["Cracked the vault in 3 probes."],
        aiSource: "procedural",
      },
      {
        trialId: "bribe-floor",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "risk",
        rawScore: 76,
        subMetrics: { integrityIndex: 80 },
        domainContributions: { risk: 76 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: ["Strong expected-value alignment."],
        aiSource: "procedural",
      },
      {
        trialId: "deadlock-command",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "leadership",
        rawScore: 72,
        subMetrics: {},
        domainContributions: { leadership: 72 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: ["Clear station assignments."],
        aiSource: "ai",
      },
      {
        trialId: "elimination-table",
        mode: "gauntlet",
        seed: "s",
        startedAt: 0,
        completedAt: 1000,
        primaryDomain: "social",
        rawScore: 74,
        subMetrics: {},
        domainContributions: { social: 74 },
        telemetry: [],
        weaknessSignals: [],
        memoryEvents: [],
        highlights: ["Spotted the saboteur."],
        aiSource: "ai",
      },
    ];

    const dossier = buildStrengthDossier({
      runId: "test-run-1",
      seed: "dossier-test-seed",
      contestantHandle: "Moses",
      calibration,
      trialResults,
      cast,
    });

    expect(dossier.dominantStrength.domain).toBe("adaptability");
    expect(dossier.primaryLiability.domain).toBe("pressure");
    expect(dossier.calibrationDeltas.adaptability).toBeGreaterThan(25);
    expect(dossier.calibrationDeltas.pressure).toBeLessThan(-25);
    expect(dossier.receipts.some((r) => r.kind === "hidden_superpower")).toBe(true);
    expect(dossier.receipts.some((r) => r.kind === "blind_spot")).toBe(true);
    expect(dossier.weaknessSignals.some((w) => w.id === "overconfidence_blindspot")).toBe(true);
    expect(dossier.improvementPlan).toHaveLength(3);
    expect(dossier.improvementPlan[0].domain).toBe("pressure");
    expect(dossier.showFits).toHaveLength(5);
    expect(dossier.calibrationHonor).toBeDefined();
    expect(dossier.calibrationHonor?.accuracyPercent).toBeGreaterThan(0);
  });

  it("rewards truthful calibration and penalizes both sandbagging and overconfidence", () => {
    const actual = {
      pressure: 78,
      adaptability: 84,
      logic: 72,
      risk: 66,
      leadership: 70,
      social: 74,
    };

    const honest = computeCalibrationHonor(actual, {
      ratings: { pressure: 76, adaptability: 82, logic: 74, risk: 65, leadership: 71, social: 73 },
      topTwoPredicted: ["adaptability", "pressure"],
    });
    expect(honest.accuracyPercent).toBeGreaterThanOrEqual(92);
    expect(honest.biasProfile).toBe("calibrated");
    expect(honest.topTwoHits).toBe(2);

    const sandbagged = computeCalibrationHonor(actual, {
      ratings: { pressure: 35, adaptability: 40, logic: 35, risk: 30, leadership: 35, social: 35 },
      topTwoPredicted: ["risk", "leadership"],
    });
    expect(sandbagged.biasProfile).toBe("sandbagger");
    expect(sandbagged.accuracyPercent).toBeLessThan(35);

    const inflated = computeCalibrationHonor(actual, {
      ratings: { pressure: 96, adaptability: 95, logic: 95, risk: 94, leadership: 96, social: 95 },
      topTwoPredicted: ["risk", "leadership"],
    });
    expect(inflated.biasProfile).toBe("overconfident");
    expect(inflated.accuracyPercent).toBeLessThan(65);
  });

  it("recognizes multifaceted players, tied top strengths, diverse cast debriefs, and real-world percentiles", () => {
    const scores = {
      pressure: 81,
      logic: 83,
      risk: 86,
      leadership: 83,
      social: 86,
      adaptability: 56,
    };

    const { standoutStrengths, profileShape } = analyzeStandoutStrengths(scores);
    expect(profileShape).toBe("polymath");
    expect(standoutStrengths).toHaveLength(5);
    const coDom = standoutStrengths.filter((s) => s.isCoDominant).map((s) => s.domain);
    expect(coDom).toContain("risk");
    expect(coDom).toContain("social");

    expect(selectArchetype(scores).id).toBe("field_polymath");

    const cast = createSeasonCast("multi-pillar-cast");
    const debrief = buildFallbackCastDebrief(cast, scores, "adaptability");
    // Cast quotes should not all parrot the exact same single strength
    const uniqueQuotes = new Set(debrief.map((d) => d.quote));
    expect(uniqueQuotes.size).toBe(4);
    expect(debrief.some((d) => d.quote.toLowerCase().includes("social"))).toBe(true);
    expect(debrief.some((d) => d.quote.toLowerCase().includes("logic") || d.quote.toLowerCase().includes("pressure"))).toBe(true);

    const benchRisk = compareToBenchmark("risk", 86);
    expect(benchRisk.percentile).toBeGreaterThanOrEqual(94);
    const benchAdapt = compareToBenchmark("adaptability", 56);
    expect(benchAdapt.percentile).toBeLessThan(40);
  });

  it("rotates all 4 castmates dynamically without repeating lines in offline Elimination mode", () => {
    const cast = createSeasonCast("offline-chat-seed");
    const history: Array<{ speaker: string; message: string }> = [];
    const seenSpeakers = new Set<string>();
    const seenLines = new Set<string>();

    const prompts = [
      "Kira, why are you quiet while someone is trying to steer votes against me?",
      "Amara and Toby, I protected the pot earlier. Work with me to expose who is pushing this vote.",
      "Devon, let us form an endgame alliance and target the real saboteur right now.",
    ];

    prompts.forEach((msg, idx) => {
      const res = fallbackCastTurn({
        mode: "elimination",
        playerMessage: msg,
        cast,
        turnNumber: idx + 1,
        history,
      });
      for (const reply of res.replies) {
        expect(seenLines.has(reply.message)).toBe(false);
        seenLines.add(reply.message);
        seenSpeakers.add(reply.speaker);
        history.push({ speaker: reply.speaker, message: reply.message });
      }
    });

    expect(seenSpeakers.size).toBe(4);
  });

  it("scores covert emotional framing vs aggressive accusation in Double Agent offline mode", () => {
    const cast = createSeasonCast("da-scoring-cast");
    const scapegoat = cast[0];
    const interrogator = cast[1];

    const subtle = fallbackCastTurn({
      mode: "double-agent",
      playerMessage: `I understand everyone feels nervous right now, so let us stay calm. Did anyone else feel ${scapegoat.name.split(" ")[0]} rushed past that moment?`,
      cast,
      turnNumber: 1,
      history: [],
      scapegoatId: scapegoat.id,
      interrogatorId: interrogator.id,
    });
    expect(subtle.doubleAgentStatus?.suspicionDelta).toBeLessThan(0);
    expect(subtle.doubleAgentStatus?.scapegoatDelta).toBeGreaterThan(10);

    const aggressive = fallbackCastTurn({
      mode: "double-agent",
      playerMessage: `${scapegoat.name.split(" ")[0]} is definitely guilty and 100% stole it, eliminate them now!`,
      cast,
      turnNumber: 2,
      history: subtle.replies.map((r) => ({ speaker: r.speaker, message: r.message })),
      scapegoatId: scapegoat.id,
      interrogatorId: interrogator.id,
    });
    expect(aggressive.doubleAgentStatus?.suspicionDelta).toBeGreaterThan(0);

    const proDossier = buildStrengthDossier({
      runId: "pro-run",
      seed: "pro-seed",
      contestantHandle: "Moses",
      seasonFormat: "pro",
      calibration: {
        ratings: { pressure: 70, adaptability: 70, logic: 70, risk: 70, leadership: 70, social: 70 },
        topTwoPredicted: ["logic", "social"],
      },
      trialResults: [
        {
          trialId: "impossible-constraints",
          mode: "gauntlet",
          seed: "s",
          startedAt: 0,
          completedAt: 1000,
          primaryDomain: "creativity",
          rawScore: 84,
          subMetrics: {},
          domainContributions: { creativity: 84 },
          telemetry: [],
          weaknessSignals: [],
          memoryEvents: [],
          highlights: [],
          aiSource: "ai",
        },
        {
          trialId: "double-agent",
          mode: "gauntlet",
          seed: "s",
          startedAt: 0,
          completedAt: 1000,
          primaryDomain: "deception",
          rawScore: 88,
          subMetrics: {},
          domainContributions: { deception: 88 },
          telemetry: [],
          weaknessSignals: [],
          memoryEvents: [],
          highlights: [],
          aiSource: "ai",
        },
      ],
      cast,
    });
    expect(proDossier.seasonFormat).toBe("pro");
    expect(proDossier.arenaScores.creativity).toBe(84);
    expect(proDossier.arenaScores.deception).toBe(88);
    expect(compareToBenchmark("deception", 88).percentile).toBeGreaterThanOrEqual(95);
  });

  it("analyzes stealth micro-telemetry: post-error tilt, decision hesitation, and typing fluency", () => {
    const tiltEvents: TelemetryEvent[] = [
      { type: "fault_action", ts: 1, reactionMs: 1100, correct: true },
      { type: "fault_action", ts: 2, reactionMs: 1150, correct: true },
      { type: "fault_action", ts: 3, reactionMs: 1200, correct: false },
      { type: "fault_action", ts: 4, reactionMs: 1650, correct: false },
      { type: "fault_action", ts: 5, reactionMs: 1700, correct: false },
      { type: "fault_action", ts: 6, reactionMs: 1600, correct: false },
    ];
    const tilt = analyzePostErrorTilt(tiltEvents, ["fault_action"]);
    expect(tilt.tilted).toBe(true);
    expect(buildWeaknessFromTilt(tilt, "pressure", "redline-control")).toHaveLength(1);

    const churnEvents: TelemetryEvent[] = [
      ...Array.from({ length: 8 }, (_, i) => ({ type: "slot_edit", ts: i })),
      { type: "cipher_probe", ts: 20, correct: false },
      { type: "cipher_probe", ts: 30, correct: false },
    ];
    const hesitation = analyzeDecisionHesitation(churnEvents);
    expect(hesitation.highHesitation).toBe(true);
    expect(buildWeaknessFromHesitation(hesitation, "logic", "cipher-vault", 55)).toHaveLength(1);
    // High accuracy should never be penalized for thoughtful editing
    expect(buildWeaknessFromHesitation(hesitation, "logic", "cipher-vault", 88)).toHaveLength(0);

    const verboseEvents: TelemetryEvent[] = [
      {
        type: "double_agent_turn",
        ts: 1,
        meta: { wordCount: 62, backspaceCount: 95, charsTyped: 240, hesitationMs: 4200 },
      },
      {
        type: "double_agent_turn",
        ts: 2,
        meta: { wordCount: 54, backspaceCount: 80, charsTyped: 220, hesitationMs: 3900 },
      },
    ];
    const fluency = analyzeTypingFluency(verboseEvents);
    expect(fluency.overexplaining).toBe(true);
    expect(buildWeaknessFromFluency(fluency, "deception", "double-agent", 58)).toHaveLength(1);
  });
});
