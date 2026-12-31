import { computeDifficultyAdjustedAccuracy } from "./adaptive";
import type { SkillDomain, TelemetryEvent, TrialId, WeaknessSignal } from "./types";

export interface RedlineTelemetrySummary {
  baselineAccuracy: number;
  redZoneAccuracy: number;
  accuracyDecay: number;
  avgReactionMs: number;
  panicMisclicks: number;
  resolvedCount: number;
  criticalSavedRate: number;
  difficultyAdjustedScore: number;
  peakDifficultyTier: number;
  postErrorTiltDrop: number;
  postErrorAccuracy: number;
  hasRedZoneSamples: boolean;
  totalActions: number;
}

export interface PostErrorTiltSummary {
  normalAccuracy: number;
  postErrorAccuracy: number;
  tiltDrop: number;
  postErrorSlowdownMs: number;
  postErrorSamples: number;
  tilted: boolean;
}

export interface HesitationSummary {
  totalRevisions: number;
  revisionsPerAction: number;
  highHesitation: boolean;
}

export interface TypingFluencySummary {
  avgWordCount: number;
  avgRevisionRatio: number;
  avgHesitationMs: number;
  overexplaining: boolean;
}

export function analyzePostErrorTilt(
  events: TelemetryEvent[],
  eventTypes: string[]
): PostErrorTiltSummary {
  const moves = events.filter(
    (e) => eventTypes.includes(e.type) && typeof e.correct === "boolean"
  );

  if (moves.length < 3) {
    return {
      normalAccuracy: 75,
      postErrorAccuracy: 75,
      tiltDrop: 0,
      postErrorSlowdownMs: 0,
      postErrorSamples: 0,
      tilted: false,
    };
  }

  const normal: TelemetryEvent[] = [];
  const afterError: TelemetryEvent[] = [];

  for (let i = 1; i < moves.length; i += 1) {
    const prevFailed = moves[i - 1].correct === false;
    const prevTwoFailed =
      i >= 2 && moves[i - 2].correct === false && moves[i - 1].correct === false;
    if (prevFailed || prevTwoFailed) {
      afterError.push(moves[i]);
    } else {
      normal.push(moves[i]);
    }
  }

  const normalAccuracy =
    normal.length > 0
      ? Math.round((normal.filter((e) => e.correct).length / normal.length) * 100)
      : 75;
  const postErrorAccuracy =
    afterError.length > 0
      ? Math.round((afterError.filter((e) => e.correct).length / afterError.length) * 100)
      : normalAccuracy;

  const avgMs = (list: TelemetryEvent[]): number => {
    const vals = list
      .map((e) => e.reactionMs)
      .filter((v): v is number => typeof v === "number" && v > 0);
    if (vals.length === 0) return 0;
    return vals.reduce((sum, n) => sum + n, 0) / vals.length;
  };

  const normalMs = avgMs(normal);
  const afterMs = avgMs(afterError);
  const postErrorSlowdownMs =
    normalMs > 0 && afterMs > 0 ? Math.round(afterMs - normalMs) : 0;

  const tiltDrop = Math.round(normalAccuracy - postErrorAccuracy);
  const tilted = afterError.length >= 3 && (tiltDrop >= 20 || postErrorAccuracy < 48);

  return {
    normalAccuracy,
    postErrorAccuracy,
    tiltDrop,
    postErrorSlowdownMs,
    postErrorSamples: afterError.length,
    tilted,
  };
}

export function buildWeaknessFromTilt(
  summary: PostErrorTiltSummary,
  domain: SkillDomain,
  trialId: TrialId
): WeaknessSignal[] {
  if (!summary.tilted) return [];
  return [
    {
      id: "post_error_tilt",
      domain,
      title: "Post-error tilt spiral",
      severity: summary.tiltDrop >= 32 || summary.postErrorAccuracy < 35 ? "high" : "moderate",
      evidence: `Accuracy dropped from ${summary.normalAccuracy}% in clean flow to ${summary.postErrorAccuracy}% on actions immediately following a mistake.`,
      trialId,
    },
  ];
}

export function analyzeDecisionHesitation(events: TelemetryEvent[]): HesitationSummary {
  const revisionTypes = new Set([
    "draft_change",
    "slot_edit",
    "target_switch",
    "field_toggle",
  ]);
  const submissionTypes = new Set([
    "cipher_probe",
    "alibi_audit",
    "warroom_message",
    "table_exchange",
    "bribe_choice",
    "double_agent_turn",
  ]);

  const totalRevisions = events.filter((e) => revisionTypes.has(e.type)).length;
  const totalSubmissions = Math.max(
    1,
    events.filter((e) => submissionTypes.has(e.type)).length
  );
  const revisionsPerAction = Number((totalRevisions / totalSubmissions).toFixed(2));
  const highHesitation = totalRevisions >= 6 && revisionsPerAction >= 2.2;

  return {
    totalRevisions,
    revisionsPerAction,
    highHesitation,
  };
}

export function buildWeaknessFromHesitation(
  summary: HesitationSummary,
  domain: SkillDomain,
  trialId: TrialId,
  accuracyScore: number
): WeaknessSignal[] {
  if (!summary.highHesitation || accuracyScore >= 72) return [];
  return [
    {
      id: "decision_hesitation",
      domain,
      title: "High decision churn before committing",
      severity: summary.revisionsPerAction >= 3.5 ? "high" : "moderate",
      evidence: `Changed or reversed choices ${summary.totalRevisions} times (${summary.revisionsPerAction} edits per locked move) while final accuracy stayed at ${accuracyScore}/100.`,
      trialId,
    },
  ];
}

export function analyzeTypingFluency(events: TelemetryEvent[]): TypingFluencySummary {
  const chatTypes = new Set(["warroom_message", "table_exchange", "double_agent_turn"]);
  const chatEvents = events.filter((e) => chatTypes.has(e.type));

  if (chatEvents.length === 0) {
    return {
      avgWordCount: 0,
      avgRevisionRatio: 0,
      avgHesitationMs: 0,
      overexplaining: false,
    };
  }

  let wordSum = 0;
  let ratioSum = 0;
  let ratioCount = 0;
  let hesitationSum = 0;
  let hesitationCount = 0;

  for (const e of chatEvents) {
    const wc = typeof e.meta?.wordCount === "number" ? e.meta.wordCount : 0;
    wordSum += wc;

    const backspaces =
      typeof e.meta?.backspaceCount === "number" ? e.meta.backspaceCount : 0;
    const charsTyped =
      typeof e.meta?.charsTyped === "number" ? e.meta.charsTyped : 0;
    if (charsTyped > 0) {
      ratioSum += backspaces / charsTyped;
      ratioCount += 1;
    }

    const hes = typeof e.meta?.hesitationMs === "number" ? e.meta.hesitationMs : 0;
    if (hes > 0) {
      hesitationSum += hes;
      hesitationCount += 1;
    }
  }

  const avgWordCount = Math.round(wordSum / chatEvents.length);
  const avgRevisionRatio =
    ratioCount > 0 ? Number((ratioSum / ratioCount).toFixed(2)) : 0;
  const avgHesitationMs =
    hesitationCount > 0 ? Math.round(hesitationSum / hesitationCount) : 0;
  const overexplaining = avgWordCount >= 48 && avgRevisionRatio >= 0.28;

  return {
    avgWordCount,
    avgRevisionRatio,
    avgHesitationMs,
    overexplaining,
  };
}

export function buildWeaknessFromFluency(
  summary: TypingFluencySummary,
  domain: SkillDomain,
  trialId: TrialId,
  rawScore: number
): WeaknessSignal[] {
  if (!summary.overexplaining || rawScore >= 76) return [];
  return [
    {
      id: "defensive_overexplaining",
      domain,
      title: "Defensive over-explaining under scrutiny",
      severity: summary.avgRevisionRatio >= 0.4 ? "high" : "moderate",
      evidence: `Averaged ${summary.avgWordCount} words per reply with a ${Math.round(summary.avgRevisionRatio * 100)}% backspace revision rate, signaling tense over-justification.`,
      trialId,
    },
  ];
}

export function analyzeRedlineTelemetry(events: TelemetryEvent[]): RedlineTelemetrySummary {
  const actions = events.filter((e) => e.type === "fault_action");

  if (actions.length === 0) {
    return {
      baselineAccuracy: 0,
      redZoneAccuracy: 0,
      accuracyDecay: 0,
      avgReactionMs: 0,
      panicMisclicks: 0,
      resolvedCount: 0,
      criticalSavedRate: 0,
      difficultyAdjustedScore: 0,
      peakDifficultyTier: 1.0,
      postErrorTiltDrop: 0,
      postErrorAccuracy: 0,
      hasRedZoneSamples: false,
      totalActions: 0,
    };
  }

  const baseline = actions.filter((e) => !e.inRedZone);
  const redZone = actions.filter((e) => e.inRedZone);
  const hasRedZoneSamples = redZone.length > 0;

  const baselineAcc =
    baseline.length > 0
      ? (baseline.filter((e) => e.correct).length / baseline.length) * 100
      : 0;
  const redZoneAcc = hasRedZoneSamples
    ? (redZone.filter((e) => e.correct).length / redZone.length) * 100
    : baselineAcc;

  const reactions = actions
    .map((e) => e.reactionMs)
    .filter((v): v is number => typeof v === "number" && v > 0);
  const avgReactionMs =
    reactions.length > 0
      ? Math.round(reactions.reduce((sum, n) => sum + n, 0) / reactions.length)
      : 0;

  const panicMisclicks = actions.filter(
    (e) => !e.correct && typeof e.reactionMs === "number" && e.reactionMs < 650
  ).length;

  const criticals = actions.filter((e) => e.meta?.priority === "critical");
  const criticalSavedRate =
    criticals.length > 0
      ? (criticals.filter((e) => e.correct).length / criticals.length) * 100
      : baselineAcc;

  const adaptiveItems = actions.map((e) => ({
    correct: Boolean(e.correct),
    difficultyTier:
      typeof e.meta?.difficultyTier === "number" ? e.meta.difficultyTier : 1.0,
    weight: e.meta?.priority === "critical" ? 1.35 : 1.0,
  }));
  const irtSummary = computeDifficultyAdjustedAccuracy(adaptiveItems, Math.round(baselineAcc));
  const tilt = analyzePostErrorTilt(events, ["fault_action"]);

  return {
    baselineAccuracy: Math.round(baselineAcc),
    redZoneAccuracy: Math.round(redZoneAcc),
    accuracyDecay: hasRedZoneSamples ? Math.round(baselineAcc - redZoneAcc) : 0,
    avgReactionMs,
    panicMisclicks,
    resolvedCount: actions.filter((e) => e.correct).length,
    criticalSavedRate: Math.round(criticalSavedRate),
    difficultyAdjustedScore: irtSummary.difficultyAdjustedScore,
    peakDifficultyTier: irtSummary.peakDifficultyTier,
    postErrorTiltDrop: tilt.tiltDrop,
    postErrorAccuracy: tilt.postErrorAccuracy,
    hasRedZoneSamples,
    totalActions: actions.length,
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
      if (awaitingRecovery) {
        shiftLags.push(Math.max(movesSinceShift, 5));
      }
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
