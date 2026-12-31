import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
} from "./telemetry";
import type {
  CognitiveStylePoint,
  CoreSkillDomain,
  CounterfactualBlunder,
  CrossModifiers,
  ForensicReport,
  StressSignature,
  TrialId,
  TrialResult,
} from "./types";

const TRIAL_TITLES: Record<TrialId, string> = {
  "redline-control": "Redline Control",
  "hidden-rule": "The Hidden Rule",
  "cipher-vault": "The Cipher Vault",
  "bribe-floor": "The Bribe Floor",
  "deadlock-command": "Deadlock Command",
  "elimination-table": "The Elimination Table",
  "sequence-echo": "Sequence Echo",
  "alibi-room": "The Alibi Room",
  "temptation-clock": "The Temptation Clock",
  "impossible-constraints": "Impossible Constraints",
  "zero-sum-split": "Zero-Sum Split",
  "double-agent": "The Double Agent",
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function meanPositive(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, n) => sum + n, 0) / values.length;
}

function classifyStressSignature(
  trialResults: TrialResult[],
  coreScores: Record<CoreSkillDomain, number>
): StressSignature {
  const redline = trialResults.find((r) => r.trialId === "redline-control");
  const allEvents = trialResults.flatMap((r) => r.telemetry ?? []);
  const hesitation = analyzeDecisionHesitation(allEvents);

  const baselineAcc =
    typeof redline?.subMetrics.baselineAccuracy === "number"
      ? redline.subMetrics.baselineAccuracy
      : coreScores.pressure;
  const redZoneAcc =
    typeof redline?.subMetrics.redZoneAccuracy === "number"
      ? redline.subMetrics.redZoneAccuracy
      : baselineAcc;
  const accuracyDecay =
    typeof redline?.subMetrics.accuracyDecay === "number"
      ? redline.subMetrics.accuracyDecay
      : Math.round(baselineAcc - redZoneAcc);
  const panicMisclicks =
    typeof redline?.subMetrics.panicMisclicks === "number"
      ? redline.subMetrics.panicMisclicks
      : 0;
  const tiltDrop =
    typeof redline?.subMetrics.postErrorTiltDrop === "number"
      ? redline.subMetrics.postErrorTiltDrop
      : 0;
  const postErrorAcc =
    typeof redline?.subMetrics.postErrorAccuracy === "number"
      ? redline.subMetrics.postErrorAccuracy
      : 0;

  const faultActions = (redline?.telemetry ?? []).filter(
    (e) => e.type === "fault_action" && typeof e.reactionMs === "number" && e.reactionMs > 0
  );
  const baselineRt = Math.round(
    meanPositive(faultActions.filter((e) => !e.inRedZone).map((e) => e.reactionMs as number))
  );
  const redZoneRt = Math.round(
    meanPositive(faultActions.filter((e) => e.inRedZone).map((e) => e.reactionMs as number))
  );

  const hasTiltWeakness = trialResults.some((r) =>
    r.weaknessSignals.some((w) => w.id === "post_error_tilt")
  );

  if (tiltDrop >= 18 || (postErrorAcc > 0 && postErrorAcc < 52) || hasTiltWeakness) {
    return {
      id: "tilt_cascade",
      title: "Tilt Cascade",
      headline: "One mistake triggers a measurable slide on the next move.",
      evidence:
        tiltDrop >= 18
          ? `Post-error accuracy dropped by ${tiltDrop} points (to ${postErrorAcc}% after a miss), compounding isolated errors into streaks.`
          : `Error-follow accuracy fell to ${postErrorAcc || Math.max(20, coreScores.pressure - 18)}%, showing momentum loss immediately after a setback.`,
      countermeasure:
        "After any red flash or wrong call, force a 1-second hard reset before touching the next control so one error never buys a second.",
    };
  }

  const spedUpInRedZone =
    baselineRt > 0 && redZoneRt > 0
      ? redZoneRt < baselineRt * 0.92
      : panicMisclicks >= 3;

  if ((accuracyDecay >= 15 || panicMisclicks >= 3) && spedUpInRedZone) {
    const rtNote =
      baselineRt > 0 && redZoneRt > 0
        ? `Response time sped up from ${baselineRt}ms to ${redZoneRt}ms while accuracy fell from ${baselineAcc}% to ${redZoneAcc}%.`
        : `Logged ${panicMisclicks} sub-650ms misfires as accuracy dropped ${accuracyDecay} points in the red zone.`;
    return {
      id: "choke_speedup",
      title: "Choke Speed-Up",
      headline: "Clock urgency pushes your hands faster than your verification loop.",
      evidence: rtNote,
      countermeasure:
        "Cap your click cadence during the final 15 seconds: read the fault code first, confirm the protocol mapping, then fire once.",
    };
  }

  const frozeInRedZone =
    (baselineRt > 0 && redZoneRt > 0 && redZoneRt > baselineRt * 1.2) ||
    accuracyDecay >= 15 ||
    (hesitation.highHesitation && coreScores.pressure < 68);

  if (frozeInRedZone) {
    const freezeEvidence =
      baselineRt > 0 && redZoneRt > 0
        ? `Response time slowed from ${baselineRt}ms to ${redZoneRt}ms under countdown pressure, with accuracy moving from ${baselineAcc}% to ${redZoneAcc}%.`
        : hesitation.highHesitation
          ? `Logged ${hesitation.totalRevisions} pre-commit revisions (${hesitation.revisionsPerAction} edits per locked move) as pressure climbed.`
          : `Red-zone accuracy dropped ${accuracyDecay} points (from ${baselineAcc}% to ${redZoneAcc}%) as alert density peaked.`;
    return {
      id: "freeze_lock",
      title: "Freeze Lock",
      headline: "Escalating pressure triggers over-checking and delayed commits.",
      evidence: freezeEvidence,
      countermeasure:
        "Pre-decide your triage hierarchy before the clock tightens so you execute a checklist instead of debating under fire.",
    };
  }

  if (accuracyDecay <= 0 && coreScores.pressure >= 74) {
    return {
      id: "clutch_sharpen",
      title: "Clutch Sharpen",
      headline: "Tight clocks narrow your focus instead of fragmenting it.",
      evidence: `Held ${redZoneAcc}% red-zone accuracy against a ${baselineAcc}% calm baseline (decay ${accuracyDecay} pts) with Pressure at ${coreScores.pressure}/100.`,
      countermeasure:
        "Protect this edge by keeping the same disciplined verification cadence during calm opening rounds so you never give away free early points.",
    };
  }

  return {
    id: "steady_baseline",
    title: "Steady Baseline",
    headline: "Output stayed largely flat from calm play into the final countdown.",
    evidence: `Baseline accuracy (${baselineAcc}%) and red-zone accuracy (${redZoneAcc}%) tracked within ${Math.abs(accuracyDecay)} points with ${panicMisclicks} panic misfires.`,
    countermeasure:
      "Raise your ceiling by pushing faster initial triage on critical alerts while keeping your flat error profile intact.",
  };
}

function extractCounterfactualBlunders(
  trialResults: TrialResult[]
): CounterfactualBlunder[] {
  const candidates: CounterfactualBlunder[] = [];

  for (const tr of trialResults) {
    const title = TRIAL_TITLES[tr.trialId] ?? tr.trialId;
    const sm = tr.subMetrics;
    const flagIds = new Set(tr.weaknessSignals.map((w) => w.id));

    if (tr.trialId === "redline-control") {
      if (flagIds.has("afk_disengagement") || (typeof sm.totalActions === "number" && sm.totalActions === 0)) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "pressure",
          momentLabel: "Unanswered board",
          whatHappened: "Zero live fault actions were logged during the countdown window, forfeiting Pressure credit.",
          estimatedPointCost: 22,
        });
      }
      if (typeof sm.accuracyDecay === "number" && sm.accuracyDecay >= 15) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "pressure",
          momentLabel: "Final 18-second red zone",
          whatHappened: `Accuracy fell ${sm.accuracyDecay} points (${sm.baselineAccuracy ?? "?"}% to ${sm.redZoneAccuracy ?? "?"}%) once alerts stacked.`,
          estimatedPointCost: clamp(sm.accuracyDecay * 0.35, 5, 18),
        });
      }
      if (typeof sm.panicMisclicks === "number" && sm.panicMisclicks >= 2) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "pressure",
          momentLabel: "Sub-650ms panic clicks",
          whatHappened: `Fired ${sm.panicMisclicks} impulsive misfires faster than 650ms before confirming the protocol key.`,
          estimatedPointCost: clamp(sm.panicMisclicks * 3, 5, 15),
        });
      }
      if (typeof sm.postErrorTiltDrop === "number" && sm.postErrorTiltDrop >= 18) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "pressure",
          momentLabel: "Post-error follow-up moves",
          whatHappened: `Accuracy dropped ${sm.postErrorTiltDrop} points on actions immediately after a mistake.`,
          estimatedPointCost: clamp(sm.postErrorTiltDrop * 0.32, 5, 14),
        });
      }
    } else if (tr.trialId === "hidden-rule") {
      if (typeof sm.perseverativeErrors === "number" && sm.perseverativeErrors >= 2) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "adaptability",
          momentLabel: "Outdated-rule repetition",
          whatHappened: `Kept applying the previous sorting rule ${sm.perseverativeErrors} times after the silent shift was already visible.`,
          estimatedPointCost: clamp(sm.perseverativeErrors * 3.5, 5, 18),
        });
      }
      if (typeof sm.avgAdaptationLag === "number" && sm.avgAdaptationLag >= 3.0) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "adaptability",
          momentLabel: "Slow shift recovery",
          whatHappened: `Averaged ${sm.avgAdaptationLag} rounds to lock onto each new rule after a silent flip.`,
          estimatedPointCost: clamp((sm.avgAdaptationLag - 1.5) * 4, 4, 14),
        });
      }
    } else if (tr.trialId === "cipher-vault") {
      const starterViolationsRaw =
        sm.starterViolations ?? sm.starterClueViolations ?? sm.contradictedStarterCount;
      const starterViolations =
        typeof starterViolationsRaw === "number" ? starterViolationsRaw : 0;
      if (starterViolations >= 1) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "logic",
          momentLabel: "Starter clue contradiction",
          whatHappened: `Submitted ${starterViolations} probe${starterViolations === 1 ? "" : "s"} that violated the given starter constraints, burning turns for zero information.`,
          estimatedPointCost: clamp(starterViolations * 6, 6, 16),
        });
      }
      if (typeof sm.deductiveEfficiency === "number" && sm.deductiveEfficiency < 65) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "logic",
          momentLabel: "Low-entropy probes",
          whatHappened: `Deductive efficiency landed at ${sm.deductiveEfficiency}/100, leaving too many candidate codes alive per probe.`,
          estimatedPointCost: clamp((75 - sm.deductiveEfficiency) * 0.35, 4, 14),
        });
      } else if (sm.solved === 0) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "logic",
          momentLabel: "Vault lockout",
          whatHappened: "Ran out of probes before locking the exact 4-symbol sequence.",
          estimatedPointCost: 12,
        });
      }
    } else if (tr.trialId === "bribe-floor") {
      const framingFlippedRaw = sm.framingFlipped ?? sm.framingBiasCount;
      if (
        flagIds.has("framing_bias") ||
        (typeof framingFlippedRaw === "number" && framingFlippedRaw >= 1)
      ) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "risk",
          momentLabel: "Loss-vs-gain framing trap",
          whatHappened: "Flipped risk posture across mathematically equivalent gain and loss frames instead of pricing expected value.",
          estimatedPointCost: 9,
        });
      }
      if (flagIds.has("reckless_overreach") || flagIds.has("loss_aversion_freeze") || tr.rawScore < 65) {
        const isReckless = flagIds.has("reckless_overreach");
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "risk",
          momentLabel: isReckless ? "Negative-EV gamble" : "Defensive EV leak",
          whatHappened: isReckless
            ? "Chased negative-expected-value trap vaults when disciplined exits paid higher long-run return."
            : "Folded into low-yield guarantees when positive-EV plays were available.",
          estimatedPointCost: clamp((78 - tr.rawScore) * 0.38, 5, 16),
        });
      }
    } else if (tr.trialId === "deadlock-command") {
      if (flagIds.has("unfocused_delegation") || tr.rawScore < 68) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "leadership",
          momentLabel: "Mismatched crisis delegation",
          whatHappened: "Station ownership did not cleanly align with each castmate's revealed war-room specialty.",
          estimatedPointCost: clamp((80 - tr.rawScore) * 0.38, 5, 16),
        });
      }
    } else if (tr.trialId === "elimination-table") {
      if (flagIds.has("social_misread") || tr.rawScore < 68) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "social",
          momentLabel: "Roundtable vote misread",
          whatHappened: "Missed the hidden saboteur's alignment or failed to lock a decisive swing coalition before the final vote.",
          estimatedPointCost: clamp((80 - tr.rawScore) * 0.38, 5, 16),
        });
      }
    } else if (tr.trialId === "double-agent") {
      if (flagIds.has("cover_blown") || flagIds.has("weak_misdirection") || tr.rawScore < 68) {
        candidates.push({
          trialId: tr.trialId,
          trialTitle: title,
          domain: "deception",
          momentLabel: "Cover crack under scrutiny",
          whatHappened: flagIds.has("cover_blown")
            ? "Over-aggressive pushing or tense explanations spiked suspicion and exposed your covert role."
            : "Failed to build enough subtle consensus onto the scapegoat before the vote closed.",
          estimatedPointCost: clamp((80 - tr.rawScore) * 0.36, 5, 16),
        });
      }
    } else if (tr.rawScore < 65 && tr.weaknessSignals.length > 0) {
      const w = tr.weaknessSignals[0];
      candidates.push({
        trialId: tr.trialId,
        trialTitle: title,
        domain: tr.primaryDomain,
        momentLabel: w.title,
        whatHappened: w.evidence,
        estimatedPointCost: clamp((76 - tr.rawScore) * 0.35, 4, 15),
      });
    }
  }

  // Deduplicate by trialId + momentLabel and rank by highest estimated point cost
  const seen = new Set<string>();
  const unique = candidates.filter((item) => {
    const key = `${item.trialId}:${item.momentLabel}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return unique.sort((a, b) => b.estimatedPointCost - a.estimatedPointCost).slice(0, 3);
}

function computeCognitiveStyle(
  trialResults: TrialResult[],
  coreScores: Record<CoreSkillDomain, number>,
  crossModifiers: CrossModifiers
): CognitiveStylePoint {
  const redline = trialResults.find((r) => r.trialId === "redline-control");
  const hiddenRule = trialResults.find((r) => r.trialId === "hidden-rule");
  const cipher = trialResults.find((r) => r.trialId === "cipher-vault");
  const deadlock = trialResults.find((r) => r.trialId === "deadlock-command");
  const doubleAgent = trialResults.find((r) => r.trialId === "double-agent");

  // Speed index from actual RT telemetry in Redline & Hidden Rule + hesitation churn
  const rtSamples: number[] = [];
  for (const e of redline?.telemetry ?? []) {
    if (e.type === "fault_action" && typeof e.reactionMs === "number" && e.reactionMs > 0) {
      rtSamples.push(e.reactionMs);
    }
  }
  for (const e of hiddenRule?.telemetry ?? []) {
    if (e.type === "rule_sort" && typeof e.reactionMs === "number" && e.reactionMs > 0) {
      rtSamples.push(e.reactionMs);
    }
  }

  let avgRt = meanPositive(rtSamples);
  if (avgRt === 0 && typeof redline?.subMetrics.avgReactionMs === "number" && redline.subMetrics.avgReactionMs > 0) {
    avgRt = redline.subMetrics.avgReactionMs;
  }

  const allEvents = trialResults.flatMap((r) => r.telemetry ?? []);
  const hesitation = analyzeDecisionHesitation(allEvents);
  const churnPenalty = hesitation.revisionsPerAction >= 1.5 ? Math.min(18, Math.round(hesitation.revisionsPerAction * 4)) : 0;

  const speedIndex =
    avgRt > 0
      ? clamp(115 - avgRt / 28 - churnPenalty, 10, 96)
      : clamp(58 - churnPenalty, 15, 85);

  const redlineAcc =
    typeof redline?.subMetrics.baselineAccuracy === "number" && redline.subMetrics.baselineAccuracy > 0
      ? redline.subMetrics.baselineAccuracy
      : coreScores.pressure;
  const cipherEff =
    typeof cipher?.subMetrics.deductiveEfficiency === "number" && cipher.subMetrics.deductiveEfficiency > 0
      ? cipher.subMetrics.deductiveEfficiency
      : coreScores.logic;

  const precisionIndex = clamp(
    redlineAcc * 0.4 + cipherEff * 0.4 + coreScores.adaptability * 0.2,
    10,
    98
  );

  const integrityIndex = crossModifiers.integrityVsRuthlessness;

  let quadrantLabel: string;
  if (speedIndex >= 55 && precisionIndex >= 65) {
    quadrantLabel = "Surgical Sprinter";
  } else if (speedIndex < 55 && precisionIndex >= 65) {
    quadrantLabel = "Deliberate Architect";
  } else if (speedIndex >= 55 && precisionIndex < 65) {
    quadrantLabel = "High-Tempo Gambler";
  } else {
    quadrantLabel = "Cautious Grinder";
  }

  let covertFluencyNote: string | undefined;
  if (deadlock && doubleAgent) {
    const honestFluency = analyzeTypingFluency(deadlock.telemetry ?? []);
    const covertFluency = analyzeTypingFluency(doubleAgent.telemetry ?? []);
    if (honestFluency.avgWordCount > 0 && covertFluency.avgWordCount > 0) {
      const revDiff = Math.round((covertFluency.avgRevisionRatio - honestFluency.avgRevisionRatio) * 100);
      if (revDiff >= 10 || covertFluency.avgHesitationMs > honestFluency.avgHesitationMs + 1200) {
        covertFluencyNote = `Covert deception increased your editing friction by +${Math.max(0, revDiff)}% backspaces vs open leadership in Deadlock Command.`;
      } else {
        covertFluencyNote = `Typed with steady composure under covert pressure (${Math.round(covertFluency.avgRevisionRatio * 100)}% revision rate vs ${Math.round(honestFluency.avgRevisionRatio * 100)}% in Deadlock Command).`;
      }
    }
  }

  let breakingPointTier: number | null = null;
  for (const tr of trialResults) {
    const bp = tr.subMetrics.breakingPointTier;
    const peak = tr.subMetrics.peakDifficultyTier;
    const candidate = typeof bp === "number" && bp > 0 ? bp : typeof peak === "number" && peak > 1.0 ? peak : null;
    if (candidate !== null && (breakingPointTier === null || candidate > breakingPointTier)) {
      breakingPointTier = Number(candidate.toFixed(2));
    }
  }

  return {
    speedIndex,
    precisionIndex,
    integrityIndex,
    quadrantLabel,
    ...(covertFluencyNote ? { covertFluencyNote } : {}),
    breakingPointTier,
  };
}

export function buildForensicReport(
  trialResults: TrialResult[],
  coreScores: Record<CoreSkillDomain, number>,
  crossModifiers: CrossModifiers
): ForensicReport {
  return {
    stressSignature: classifyStressSignature(trialResults, coreScores),
    blunders: extractCounterfactualBlunders(trialResults),
    cognitiveStyle: computeCognitiveStyle(trialResults, coreScores, crossModifiers),
  };
}
