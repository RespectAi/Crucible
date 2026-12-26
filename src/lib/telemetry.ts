import type { TelemetryEvent, TrialId, WeaknessSignal } from "./types";

export interface RedlineTelemetrySummary {
  baselineAccuracy: number;
  redZoneAccuracy: number;
  accuracyDecay: number;
  avgReactionMs: number;
  panicMisclicks: number;
  resolvedCount: number;
  criticalSavedRate: number;
}

export function analyzeRedlineTelemetry(events: TelemetryEvent[]): RedlineTelemetrySummary {
  const actions = events.filter((e) => e.type === "fault_action");
  const baseline = actions.filter((e) => !e.inRedZone);
  const redZone = actions.filter((e) => e.inRedZone);

  const baselineAcc =
    baseline.length > 0
      ? (baseline.filter((e) => e.correct).length / baseline.length) * 100
      : 70;
  const redZoneAcc =
    redZone.length > 0
      ? (redZone.filter((e) => e.correct).length / redZone.length) * 100
      : baselineAcc;

  const reactions = actions
    .map((e) => e.reactionMs)
    .filter((v): v is number => typeof v === "number" && v > 0);
  const avgReactionMs =
    reactions.length > 0
      ? Math.round(reactions.reduce((sum, n) => sum + n, 0) / reactions.length)
      : 1800;

  const panicMisclicks = actions.filter(
    (e) => !e.correct && typeof e.reactionMs === "number" && e.reactionMs < 650
  ).length;

  const criticals = actions.filter((e) => e.meta?.priority === "critical");
  const criticalSavedRate =
    criticals.length > 0
      ? (criticals.filter((e) => e.correct).length / criticals.length) * 100
      : baselineAcc;

  return {
    baselineAccuracy: Math.round(baselineAcc),
    redZoneAccuracy: Math.round(redZoneAcc),
    accuracyDecay: Math.round(baselineAcc - redZoneAcc),
    avgReactionMs,
    panicMisclicks,
    resolvedCount: actions.filter((e) => e.correct).length,
    criticalSavedRate: Math.round(criticalSavedRate),
  };
}

export interface HiddenRuleTelemetrySummary {
  overallAccuracy: number;
  perseverativeErrors: number;
  avgAdaptationLag: number;
  postErrorRecoveryRate: number;
}

export function analyzeHiddenRuleTelemetry(events: TelemetryEvent[]): HiddenRuleTelemetrySummary {
  const moves = events.filter((e) => e.type === "rule_sort");
  const correctCount = moves.filter((e) => e.correct).length;
  const overallAccuracy = moves.length > 0 ? Math.round((correctCount / moves.length) * 100) : 0;

  const perseverativeErrors = moves.filter((e) => e.meta?.perseverative === true).length;

  // Measure adaptation lag after each silent shift
  const shiftLags: number[] = [];
  let awaitingRecovery = false;
  let movesSinceShift = 0;

  for (const move of moves) {
    if (move.meta?.justShifted === true) {
      awaitingRecovery = true;
      movesSinceShift = 0;
    }
    if (awaitingRecovery) {
      movesSinceShift += 1;
      if (move.correct) {
        shiftLags.push(movesSinceShift);
        awaitingRecovery = false;
      }
    }
  }
  if (awaitingRecovery) {
    shiftLags.push(Math.max(movesSinceShift, 5));
  }

  const avgAdaptationLag =
    shiftLags.length > 0
      ? Number((shiftLags.reduce((a, b) => a + b, 0) / shiftLags.length).toFixed(1))
      : 2.5;

  let afterErrorTotal = 0;
  let afterErrorCorrect = 0;
  for (let i = 1; i < moves.length; i += 1) {
    if (!moves[i - 1].correct) {
      afterErrorTotal += 1;
      if (moves[i].correct) {
        afterErrorCorrect += 1;
      }
    }
  }
  const postErrorRecoveryRate =
    afterErrorTotal > 0 ? Math.round((afterErrorCorrect / afterErrorTotal) * 100) : 80;

  return {
    overallAccuracy,
    perseverativeErrors,
    avgAdaptationLag,
    postErrorRecoveryRate,
  };
}

export function buildWeaknessFromRedline(
  summary: RedlineTelemetrySummary,
  trialId: TrialId
): WeaknessSignal[] {
  const flags: WeaknessSignal[] = [];
  if (summary.accuracyDecay >= 18 || summary.redZoneAccuracy < 58) {
    flags.push({
      id: "redzone_collapse",
      domain: "pressure",
      title: "Red-zone accuracy decay",
      severity: summary.accuracyDecay >= 30 || summary.redZoneAccuracy < 45 ? "high" : "moderate",
      evidence: `Accuracy dropped from ${summary.baselineAccuracy}% in calm play to ${summary.redZoneAccuracy}% during the final countdown.`,
      trialId,
    });
  }
  if (summary.panicMisclicks >= 3) {
    flags.push({
      id: "panic_clicking",
      domain: "pressure",
      title: "Impulsive misfires under stress",
      severity: summary.panicMisclicks >= 5 ? "high" : "moderate",
      evidence: `Logged ${summary.panicMisclicks} sub-650ms wrong actions when alerts stacked up.`,
      trialId,
    });
  }
  return flags;
}

export function buildWeaknessFromHiddenRule(
  summary: HiddenRuleTelemetrySummary,
  trialId: TrialId
): WeaknessSignal[] {
  const flags: WeaknessSignal[] = [];
  if (summary.perseverativeErrors >= 4) {
    flags.push({
      id: "perseverative_rigidity",
      domain: "adaptability",
      title: "Perseverative rule fixation",
      severity: summary.perseverativeErrors >= 7 ? "high" : "moderate",
      evidence: `Repeatedly applied an outdated rule ${summary.perseverativeErrors} times after the environment silently shifted.`,
      trialId,
    });
  }
  if (summary.avgAdaptationLag >= 3.3) {
    flags.push({
      id: "slow_rule_detection",
      domain: "adaptability",
      title: "Delayed pivot after setbacks",
      severity: summary.avgAdaptationLag >= 4.5 ? "high" : "moderate",
      evidence: `Needed an average of ${summary.avgAdaptationLag} rounds to lock onto a new rule after each silent shift.`,
      trialId,
    });
  }
  return flags;
}
