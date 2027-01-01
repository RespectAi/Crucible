import { compareToBenchmark, DOMAIN_BENCHMARKS } from "./benchmarks";
import { CAST_VOICE_BIBLE } from "./cast";
import { buildForensicReport } from "./forensics";
import { analyzeDecisionHesitation } from "./telemetry";
import {
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type ArchetypeId,
  type ArchetypeSummary,
  type ArenaSkillDomain,
  type BehavioralReceipt,
  type CalibrationHonorScore,
  type CastDebriefQuote,
  type CastMember,
  type CoreSkillDomain,
  type CrossModifiers,
  type ImprovementArea,
  type ProfileShape,
  type SelfCalibration,
  type ShowFitEntry,
  type SkillDomain,
  type StandoutStrength,
  type StrengthDossier,
  type TrialId,
  type TrialResult,
  type WeaknessSignal,
} from "./types";

const ARCHETYPES: Record<ArchetypeId, ArchetypeSummary> = {
  ice_tactician: {
    id: "ice_tactician",
    title: "The Ice-Cold Tactician",
    tagline: "Calculates cleanly while everyone else loses their nerve.",
    description:
      "You combine sharp deductive analysis with steady composure under ticking clocks. When noise escalates, your signal-to-noise ratio stays intact.",
    signatureEdge: "Solving complex constraints accurately inside shrinking windows.",
    coreTrap: "Can over-index on pure logic and underestimate emotional politics.",
  },
  crisis_commander: {
    id: "crisis_commander",
    title: "The Crisis Commander",
    tagline: "Steps into chaos, assigns roles, and pulls the room into order.",
    description:
      "Your strength surfaces when a team stalls under pressure. You turn conflicting viewpoints into decisive execution rather than waiting for consensus.",
    signatureEdge: "Stabilizing panicked groups and making clear calls without freezing.",
    coreTrap: "Visible authority makes you an early target in social elimination games.",
  },
  silver_operator: {
    id: "silver_operator",
    title: "The Silver-Tongued Operator",
    tagline: "Reads motives faster than people realize they are showing them.",
    description:
      "You thrive when outcomes depend on alliances, persuasion, and spotting hidden agendas. Even from a weak board position, you talk your way into leverage.",
    signatureEdge: "Flipping swing votes and detecting insincerity during tense exchanges.",
    coreTrap: "May lean on charm when raw precision or solo execution is required.",
  },
  chaos_adapter: {
    id: "chaos_adapter",
    title: "The Chaos Adapter",
    tagline: "Pivots the moment the rules break instead of clinging to yesterday's plan.",
    description:
      "You detect silent shifts early and recover from wrong turns without spiraling. Unpredictable twists actually widen your advantage over rigid players.",
    signatureEdge: "Rapid rule discovery and mental agility after sudden shocks.",
    coreTrap: "Can abandon solid long-term commitments too early when patience pays more.",
  },
  calculated_shark: {
    id: "calculated_shark",
    title: "The Calculated Shark",
    tagline: "Sees expected value where others see fear or greed.",
    description:
      "You excel at sizing odds, timing exits, and resisting emotional traps. Tempting bribes and bluffing rivals rarely push you off mathematically sound plays.",
    signatureEdge: "Disciplined risk-reward judgment under escalating stakes.",
    coreTrap: "Cold optimization can erode alliance trust if teammates feel disposable.",
  },
  unshakable_anchor: {
    id: "unshakable_anchor",
    title: "The Unshakable Anchor",
    tagline: "Does not crack, flinch, or tilt when the room turns crimson.",
    description:
      "Your defining superpower is emotional regulation under stress. While competitors rush and misfire in the red zone, your baseline stays remarkably flat.",
    signatureEdge: "Near-zero performance decay under tight deadlines and sensory load.",
    coreTrap: "Steady defense alone may miss aggressive opportunistic swings.",
  },
  field_polymath: {
    id: "field_polymath",
    title: "The Field Polymath",
    tagline: "No obvious crack to exploit across logic, pressure, or people.",
    description:
      "You posted balanced, high-floor execution across cognitive, strategic, and social domains. Opponents struggle to trap you because you can win in multiple arenas.",
    signatureEdge: "Versatility across solo puzzles, team crises, and alliance politics.",
    coreTrap: "Without leaning into one signature spike, specialists can edge you out in narrow rounds.",
  },
  bold_wildcard: {
    id: "bold_wildcard",
    title: "The Bold Wildcard",
    tagline: "High-variance instinct that swings big when pressure spikes.",
    description:
      "You trust momentum and gut swings over cautious grinding. That produces dramatic peaks, alongside clear vulnerability when discipline or systematic checks matter.",
    signatureEdge: "Unpredictability that keeps analytical rivals guessing.",
    coreTrap: "Inconsistency under structured constraints or slow-burn endurance rounds.",
  },
};

const IMPROVEMENT_CATALOG: Record<
  SkillDomain,
  {
    habit: string;
    recommendedTrialId: TrialId;
    recommendedTrialTitle: string;
  }
> = {
  pressure: {
    habit:
      "Use a 1-second micro-pause before acting in the final 15 seconds of any deadline: scan priority order first, then click once deliberately instead of reacting to the loudest alert.",
    recommendedTrialId: "redline-control",
    recommendedTrialTitle: "Redline Control",
  },
  adaptability: {
    habit:
      "Treat two consecutive failures as proof that an underlying assumption changed. Force yourself to test a completely different variable on attempt three rather than retrying harder.",
    recommendedTrialId: "hidden-rule",
    recommendedTrialTitle: "The Hidden Rule",
  },
  logic: {
    habit:
      "Before committing to an answer, list what each move eliminates. Favor tests that cut the remaining possibility space in half rather than guessing from intuition.",
    recommendedTrialId: "cipher-vault",
    recommendedTrialTitle: "The Cipher Vault",
  },
  risk: {
    habit:
      "Translate choices into expected value before looking at emotional framing. Pre-commit to a walk-away threshold before stakes climb so loss aversion does not hijack you mid-round.",
    recommendedTrialId: "bribe-floor",
    recommendedTrialTitle: "The Bribe Floor",
  },
  leadership: {
    habit:
      "In group deadlocks, assign one specific owner per task based on demonstrated strengths, acknowledge one dissenting concern directly, and state a concrete deadline.",
    recommendedTrialId: "deadlock-command",
    recommendedTrialTitle: "Deadlock Command",
  },
  social: {
    habit:
      "Watch behavior history over spoken promises. Ask targeted verification questions that force suspects to commit to specifics, and offer swing allies a mutual win rather than a plea.",
    recommendedTrialId: "elimination-table",
    recommendedTrialTitle: "The Elimination Table",
  },
  memory: {
    habit:
      "Chunk multi-step sequences into spatial shapes or pairs immediately before distractions arrive so interference cannot wipe raw recall.",
    recommendedTrialId: "sequence-echo",
    recommendedTrialTitle: "Sequence Echo",
  },
  observation: {
    habit:
      "Audit evidence by comparing concrete anchors (times, quantities, sequences) systematically left-to-right instead of scanning for vibes.",
    recommendedTrialId: "alibi-room",
    recommendedTrialTitle: "The Alibi Room",
  },
  patience: {
    habit:
      "Separate genuine triggers from urgency theater. Decide in advance which conditions justify quitting so loud decoy alerts cannot provoke an early fold.",
    recommendedTrialId: "temptation-clock",
    recommendedTrialTitle: "The Temptation Clock",
  },
  creativity: {
    habit:
      "Repurpose constraints as the core mechanism of your solution rather than trying to work around them with generic textbook answers.",
    recommendedTrialId: "impossible-constraints",
    recommendedTrialTitle: "Impossible Constraints",
  },
  negotiation: {
    habit:
      "Anchor with a reasoned rationale, trade low-cost concessions for high-value commitments, and watch for walk-away tension before squeezing the final margin.",
    recommendedTrialId: "zero-sum-split",
    recommendedTrialTitle: "Zero-Sum Split",
  },
  deception: {
    habit:
      "Keep explanations shorter when pressured, acknowledge everyone's emotions calmly before redirecting, and plant subtle curiosity rather than accusing aggressively.",
    recommendedTrialId: "double-agent",
    recommendedTrialTitle: "The Double Agent",
  },
};

function clamp(v: number, min = 5, max = 99): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function computeCoreScores(trialResults: TrialResult[]): Record<CoreSkillDomain, number> {
  const primarySums: Record<CoreSkillDomain, number> = {
    pressure: 0,
    adaptability: 0,
    logic: 0,
    risk: 0,
    leadership: 0,
    social: 0,
  };
  const primaryWeights: Record<CoreSkillDomain, number> = {
    pressure: 0,
    adaptability: 0,
    logic: 0,
    risk: 0,
    leadership: 0,
    social: 0,
  };
  const secondarySums: Record<CoreSkillDomain, number> = {
    pressure: 0,
    adaptability: 0,
    logic: 0,
    risk: 0,
    leadership: 0,
    social: 0,
  };
  const secondaryWeights: Record<CoreSkillDomain, number> = {
    pressure: 0,
    adaptability: 0,
    logic: 0,
    risk: 0,
    leadership: 0,
    social: 0,
  };

  for (const result of trialResults) {
    // Primary domain carries weight 1.0
    if ((CORE_DOMAINS as string[]).includes(result.primaryDomain)) {
      const dom = result.primaryDomain as CoreSkillDomain;
      primarySums[dom] += result.rawScore * 1.0;
      primaryWeights[dom] += 1.0;
    }

    // Secondary cross-trial behavioral signals are capped in aggregate to <= 0.33 per domain
    // so the primary trial always retains >= 75% weight (1.0 / 1.33 = 75.2%).
    for (const [domainKey, score] of Object.entries(result.domainContributions)) {
      if (typeof score !== "number") continue;
      if ((CORE_DOMAINS as string[]).includes(domainKey) && domainKey !== result.primaryDomain) {
        const dom = domainKey as CoreSkillDomain;
        secondarySums[dom] += score * 0.35;
        secondaryWeights[dom] += 0.35;
      }
    }
  }

  const MAX_SECONDARY_WEIGHT = 0.33;
  const finalScores = {} as Record<CoreSkillDomain, number>;
  for (const domain of CORE_DOMAINS) {
    const pWeight = primaryWeights[domain];
    let sSum = secondarySums[domain];
    let sWeight = secondaryWeights[domain];

    if (pWeight > 0 && sWeight > MAX_SECONDARY_WEIGHT) {
      const scale = MAX_SECONDARY_WEIGHT / sWeight;
      sSum *= scale;
      sWeight = MAX_SECONDARY_WEIGHT;
    }

    const totalWeight = pWeight + sWeight;
    finalScores[domain] = totalWeight > 0 ? clamp((primarySums[domain] + sSum) / totalWeight) : 50;
  }
  return finalScores;
}

export function analyzeStandoutStrengths(scores: Record<CoreSkillDomain, number>): {
  standoutStrengths: StandoutStrength[];
  profileShape: ProfileShape;
} {
  const sorted = CORE_DOMAINS.map((domain) => ({ domain, score: scores[domain] })).sort(
    (a, b) => b.score - a.score
  );
  const topScore = sorted[0].score;

  // Co-dominant if tied or within 2 points of #1; also recognize every elite pillar (>= 78)
  const standouts: StandoutStrength[] = sorted
    .filter((item, idx) => idx === 0 || topScore - item.score <= 2 || item.score >= 78)
    .map((item, idx) => ({
      domain: item.domain,
      score: item.score,
      label: DOMAIN_LABELS[item.domain],
      isCoDominant: idx === 0 || topScore - item.score <= 2,
    }));

  const eliteCount = sorted.filter((item) => item.score >= 78).length;
  const coDomCount = standouts.filter((s) => s.isCoDominant).length;

  let profileShape: ProfileShape = "developing";
  if (eliteCount >= 5) {
    profileShape = "polymath";
  } else if (eliteCount >= 3) {
    profileShape = "multi_threat";
  } else if (coDomCount >= 2 && topScore >= 72) {
    profileShape = "dual_threat";
  } else if (topScore >= 70) {
    profileShape = "specialist";
  }

  return { standoutStrengths: standouts, profileShape };
}

export function selectArchetype(scores: Record<CoreSkillDomain, number>): ArchetypeSummary {
  const entries = CORE_DOMAINS.map((domain) => ({ domain, score: scores[domain] })).sort(
    (a, b) => b.score - a.score
  );
  const top = entries[0];
  const second = entries[1];
  const bottom = entries[entries.length - 1];
  const spread = top.score - bottom.score;
  const mean = entries.reduce((sum, item) => sum + item.score, 0) / entries.length;
  const eliteCount = entries.filter((e) => e.score >= 78).length;

  // Multifaceted high-performers (4+ elite pillars OR balanced 74+ mean) earn Field Polymath
  if (eliteCount >= 4 || (mean >= 74 && spread <= 15)) {
    return ARCHETYPES.field_polymath;
  }

  // High-variance specialists with sharp peaks and deep troughs earn Bold Wildcard
  const variance =
    entries.reduce((sum, item) => sum + Math.pow(item.score - mean, 2), 0) / entries.length;
  const interDomainSd = Math.sqrt(variance);
  if (interDomainSd >= 16 && spread >= 32 && mean < 74 && eliteCount < 4) {
    return ARCHETYPES.bold_wildcard;
  }

  if (
    (top.domain === "logic" && second.domain === "pressure") ||
    (top.domain === "pressure" && second.domain === "logic")
  ) {
    return ARCHETYPES.ice_tactician;
  }

  if (top.domain === "leadership") {
    return ARCHETYPES.crisis_commander;
  }

  if (top.domain === "social") {
    return ARCHETYPES.silver_operator;
  }

  if (top.domain === "adaptability") {
    return ARCHETYPES.chaos_adapter;
  }

  if (top.domain === "risk") {
    return ARCHETYPES.calculated_shark;
  }

  if (top.domain === "pressure") {
    return ARCHETYPES.unshakable_anchor;
  }

  if (top.domain === "logic") {
    return ARCHETYPES.ice_tactician;
  }

  return ARCHETYPES.bold_wildcard;
}

export function computeCrossModifiers(
  trialResults: TrialResult[],
  coreScores: Record<CoreSkillDomain, number>
): CrossModifiers {
  const bribeResult = trialResults.find((r) => r.trialId === "bribe-floor");
  const redlineResult = trialResults.find((r) => r.trialId === "redline-control");
  const cipherResult = trialResults.find((r) => r.trialId === "cipher-vault");

  const integrityBase =
    typeof bribeResult?.subMetrics.integrityIndex === "number"
      ? bribeResult.subMetrics.integrityIndex
      : 62;
  const socialBoost = (coreScores.social - 50) * 0.2;
  const integrityVsRuthlessness = clamp(integrityBase + socialBoost, 10, 95);

  const precisionFromRedline =
    typeof redlineResult?.subMetrics.baselineAccuracy === "number" &&
    redlineResult.subMetrics.baselineAccuracy > 0
      ? redlineResult.subMetrics.baselineAccuracy
      : coreScores.pressure;
  const precisionFromCipher =
    typeof cipherResult?.subMetrics.deductiveEfficiency === "number" &&
    cipherResult.subMetrics.deductiveEfficiency > 0
      ? cipherResult.subMetrics.deductiveEfficiency
      : coreScores.logic;
  const precisionBase = (precisionFromRedline + precisionFromCipher) / 2;

  // Incorporate real reaction-time pace & decision hesitation so slow inaccurate players
  // are not mislabeled as fast/impulsive.
  const redlineRtFromMetric =
    typeof redlineResult?.subMetrics.avgReactionMs === "number" &&
    redlineResult.subMetrics.avgReactionMs > 0
      ? redlineResult.subMetrics.avgReactionMs
      : 0;
  const redlineRtSamples = (redlineResult?.telemetry ?? [])
    .filter((e) => e.type === "fault_action" && typeof e.reactionMs === "number" && e.reactionMs > 0)
    .map((e) => e.reactionMs as number);
  const avgReactionMs =
    redlineRtFromMetric > 0
      ? redlineRtFromMetric
      : redlineRtSamples.length > 0
        ? redlineRtSamples.reduce((s, n) => s + n, 0) / redlineRtSamples.length
        : 0;

  const panicMisclicks =
    typeof redlineResult?.subMetrics.panicMisclicks === "number"
      ? redlineResult.subMetrics.panicMisclicks
      : 0;
  const allEvents = trialResults.flatMap((r) => r.telemetry ?? []);
  const hesitation = analyzeDecisionHesitation(allEvents);

  let speedVsPrecision: number;
  if (avgReactionMs > 0) {
    // Higher avgReactionMs -> more deliberate (closer to 100); very fast (<800ms) -> fast/impulsive
    const paceDeliberation = clamp((avgReactionMs - 450) / 18, 15, 95);
    const hesitationShift = hesitation.revisionsPerAction >= 2.0 ? 8 : 0;
    const panicPenalty = Math.min(20, panicMisclicks * 4);
    speedVsPrecision = clamp(
      precisionBase * 0.62 + paceDeliberation * 0.38 + hesitationShift - panicPenalty,
      12,
      95
    );
  } else {
    const panicPenalty = Math.min(18, panicMisclicks * 4);
    speedVsPrecision = clamp(precisionBase - panicPenalty, 12, 95);
  }

  const decayPenalty =
    typeof redlineResult?.subMetrics.accuracyDecay === "number"
      ? Math.max(0, redlineResult.subMetrics.accuracyDecay)
      : 10;
  const tiltPenalty =
    typeof redlineResult?.subMetrics.postErrorTiltDrop === "number"
      ? Math.max(0, redlineResult.subMetrics.postErrorTiltDrop - 12) * 0.25
      : 0;
  const stressResilience = clamp(
    coreScores.pressure * 0.65 +
      coreScores.adaptability * 0.35 -
      decayPenalty * 0.4 -
      tiltPenalty,
    10,
    98
  );

  return {
    integrityVsRuthlessness,
    speedVsPrecision,
    stressResilience,
  };
}

export function buildBehavioralReceipts(
  coreScores: Record<CoreSkillDomain, number>,
  calibration: SelfCalibration,
  weaknessSignals: WeaknessSignal[],
  trialResults: TrialResult[]
): {
  receipts: BehavioralReceipt[];
  calibrationDeltas: Record<CoreSkillDomain, number>;
  allWeaknesses: WeaknessSignal[];
} {
  const calibrationDeltas = {} as Record<CoreSkillDomain, number>;
  for (const domain of CORE_DOMAINS) {
    calibrationDeltas[domain] = coreScores[domain] - (calibration.ratings[domain] ?? 60);
  }

  const sortedByScore = CORE_DOMAINS.map((domain) => ({
    domain,
    score: coreScores[domain],
    predicted: calibration.ratings[domain] ?? 60,
    delta: calibrationDeltas[domain],
  })).sort((a, b) => b.score - a.score);

  const sortedByDelta = [...sortedByScore].sort((a, b) => b.delta - a.delta);
  const receipts: BehavioralReceipt[] = [];
  const allWeaknesses: WeaknessSignal[] = [...weaknessSignals];

  const { standoutStrengths } = analyzeStandoutStrengths(coreScores);
  const coDominant = standoutStrengths.filter((s) => s.isCoDominant);
  const supportingElite = standoutStrengths.filter((s) => !s.isCoDominant);

  // 1. Top demonstrated strength (recognizing co-dominant ties AND multifaceted mastery!)
  const top = sortedByScore[0];
  const topBench = compareToBenchmark(top.domain, top.score);
  const topTrial = trialResults.find((r) => r.primaryDomain === top.domain);

  if (coDominant.length >= 2) {
    const names = coDominant.map((s) => `${s.label} (${s.score})`).join(" & ");
    const supportNote =
      supportingElite.length > 0
        ? ` Backed by elite execution in ${supportingElite.map((s) => `${s.label} (${s.score})`).join(", ")}.`
        : "";
    receipts.push({
      kind: "strength",
      domain: top.domain,
      headline: `Co-dominant edges: ${coDominant.map((s) => s.label).join(" & ")}`,
      detail: `Multiple top pillars peaked together: ${names}, placing in the ${topBench.tierLabel.toLowerCase()} band against real-world norms.${supportNote}`,
      metricLabel: `${standoutStrengths.length} elite pillars`,
    });
  } else {
    receipts.push({
      kind: "strength",
      domain: top.domain,
      headline: `Dominant edge: ${DOMAIN_LABELS[top.domain]}`,
      detail:
        topTrial?.highlights[0] ??
        `Outperformed every other behavioral pillar in ${DOMAIN_LABELS[top.domain].toLowerCase()}, scoring ${top.score}/100 (real-world norm avg: ${DOMAIN_BENCHMARKS[top.domain].normMean}).`,
      metricLabel: `${top.score}/100 · ${topBench.tierLabel}`,
    });
  }

  // 2. Multi-pillar mastery OR Hidden superpower (most underrated domain)
  const underrated = sortedByDelta[0];
  if (standoutStrengths.length >= 3) {
    receipts.push({
      kind: "hidden_superpower",
      domain: standoutStrengths[1].domain,
      headline: `Multi-pillar mastery (${standoutStrengths.length} of 6 domains)`,
      detail: `You cleared elite benchmarks across ${standoutStrengths
        .map((s) => `${s.label} (${s.score})`)
        .join(", ")}. ${
        underrated.delta >= 6
          ? `Biggest positive surprise: ${DOMAIN_LABELS[underrated.domain]} beat your forecast by +${underrated.delta}.`
          : "Opponents cannot neutralize you by targeting just one skill."
      }`,
      metricLabel: `${standoutStrengths.length} domains >= 78`,
    });
  } else if (underrated.delta >= 8) {
    receipts.push({
      kind: "hidden_superpower",
      domain: underrated.domain,
      headline: `Hidden superpower: ${DOMAIN_LABELS[underrated.domain]}`,
      detail: `You rated yourself ${underrated.predicted}/100 here before the clock started, yet demonstrated ${underrated.score}/100 in live play (+${underrated.delta} above your own estimate).`,
      metricLabel: `+${underrated.delta} above self-estimate`,
    });
  } else {
    const second = sortedByScore[1];
    receipts.push({
      kind: "strength",
      domain: second.domain,
      headline: `Secondary pillar: ${DOMAIN_LABELS[second.domain]}`,
      detail: `Consistent execution kept ${DOMAIN_LABELS[second.domain].toLowerCase()} as your reliable backup weapon at ${second.score}/100.`,
      metricLabel: `${second.score}/100 demonstrated`,
    });
  }

  // 3. Primary weakness (lowest pillar + forensic evidence)
  const lowest = sortedByScore[sortedByScore.length - 1];
  const matchingWeakness = allWeaknesses.find((w) => w.domain === lowest.domain);
  receipts.push({
    kind: "weakness",
    domain: lowest.domain,
    headline: `Primary liability: ${DOMAIN_LABELS[lowest.domain]}`,
    detail:
      matchingWeakness?.evidence ??
      `Your lowest demonstrated domain at ${lowest.score}/100. High-pressure rivals would force you into ${DOMAIN_LABELS[lowest.domain].toLowerCase()} rounds to knock you off balance.`,
    metricLabel: `${lowest.score}/100 demonstrated`,
  });

  // 4. Biggest overconfidence blind spot
  const overrated = sortedByDelta[sortedByDelta.length - 1];
  if (overrated.delta <= -10) {
    receipts.push({
      kind: "blind_spot",
      domain: overrated.domain,
      headline: `Blind spot: ${DOMAIN_LABELS[overrated.domain]}`,
      detail: `You predicted ${overrated.predicted}/100 before entering, but live telemetry landed at ${overrated.score}/100 (${overrated.delta} gap between confidence and execution).`,
      metricLabel: `${overrated.delta} vs self-estimate`,
    });

    if (!allWeaknesses.some((w) => w.id === "overconfidence_blindspot")) {
      allWeaknesses.push({
        id: "overconfidence_blindspot",
        domain: overrated.domain,
        title: `Overconfidence gap in ${DOMAIN_LABELS[overrated.domain]}`,
        severity: overrated.delta <= -22 ? "high" : "moderate",
        evidence: `Predicted ${overrated.predicted}/100 before the season vs ${overrated.score}/100 actual performance.`,
        trialId: IMPROVEMENT_CATALOG[overrated.domain].recommendedTrialId,
      });
    }
  } else if (allWeaknesses.length > 0 && allWeaknesses[0].domain !== lowest.domain) {
    const w = allWeaknesses[0];
    receipts.push({
      kind: "weakness",
      domain: w.domain,
      headline: `Observed crack: ${w.title}`,
      detail: w.evidence,
      metricLabel: w.severity === "high" ? "High-impact leak" : "Moderate leak",
    });
  } else {
    receipts.push({
      kind: "blind_spot",
      domain: lowest.domain,
      headline: `Calibration check: realistic self-read`,
      detail: `Your self-estimates stayed relatively close to your real telemetry, though ${DOMAIN_LABELS[lowest.domain].toLowerCase()} remains the clearest bottleneck to raise next.`,
      metricLabel: `${overrated.delta >= 0 ? "+" : ""}${overrated.delta} max gap`,
    });
  }

  return { receipts, calibrationDeltas, allWeaknesses };
}

export function buildImprovementPlan(
  coreScores: Record<CoreSkillDomain, number>,
  weaknessSignals: WeaknessSignal[],
  arenaScores: Partial<Record<ArenaSkillDomain, number>>
): ImprovementArea[] {
  const candidates: Array<{ domain: SkillDomain; score: number; priority: number; evidence?: string }> = [];

  for (const domain of CORE_DOMAINS) {
    const score = coreScores[domain];
    const flag = weaknessSignals.find((w) => w.domain === domain);
    const priority = (100 - score) + (flag ? (flag.severity === "high" ? 24 : 12) : 0);
    candidates.push({ domain, score, priority, evidence: flag?.evidence });
  }

  for (const [domainKey, score] of Object.entries(arenaScores)) {
    if (typeof score === "number" && score < 68) {
      const dom = domainKey as ArenaSkillDomain;
      const flag = weaknessSignals.find((w) => w.domain === dom);
      candidates.push({
        domain: dom,
        score,
        priority: (100 - score) + (flag ? 14 : 0),
        evidence: flag?.evidence,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);

  return candidates.slice(0, 3).map((item) => {
    const guide = IMPROVEMENT_CATALOG[item.domain];
    const targetScore = Math.min(92, Math.max(75, item.score + 16));
    const diagnosis =
      item.evidence ??
      `Scored ${item.score}/100 under live evaluation constraints, creating an exploitable gap when trials lean on ${DOMAIN_LABELS[item.domain].toLowerCase()}.`;

    return {
      domain: item.domain,
      label: DOMAIN_LABELS[item.domain],
      currentScore: item.score,
      targetScore,
      diagnosis,
      realLifeHabit: guide.habit,
      recommendedTrialId: guide.recommendedTrialId,
      recommendedTrialTitle: guide.recommendedTrialTitle,
    };
  });
}

export function computeShowFits(
  coreScores: Record<CoreSkillDomain, number>,
  modifiers: CrossModifiers
): ShowFitEntry[] {
  const lowestCore = CORE_DOMAINS.reduce((low, dom) =>
    coreScores[dom] < coreScores[low] ? dom : low
  );

  const beastScore = clamp(
    coreScores.pressure * 0.34 +
      coreScores.risk * 0.32 +
      coreScores.adaptability * 0.18 +
      coreScores.social * 0.16
  );

  const survivorScore = clamp(
    coreScores.social * 0.34 +
      coreScores.leadership * 0.26 +
      coreScores.adaptability * 0.22 +
      coreScores.pressure * 0.18
  );

  const devilsPlanScore = clamp(
    coreScores.logic * 0.4 +
      coreScores.risk * 0.25 +
      coreScores.adaptability * 0.2 +
      coreScores.social * 0.15
  );

  const traitorsScore = clamp(
    coreScores.social * 0.42 +
      coreScores.pressure * 0.24 +
      coreScores.logic * 0.2 +
      (100 - modifiers.integrityVsRuthlessness) * 0.14
  );

  const realLifeScore = clamp(
    coreScores.leadership * 0.28 +
      coreScores.pressure * 0.26 +
      coreScores.logic * 0.24 +
      coreScores.adaptability * 0.22
  );

  return [
    {
      showName: "Beast Games",
      roleTitle: "High-stakes crowd & bribe rounds",
      fitScore: beastScore,
      edgeSummary:
        coreScores.risk >= coreScores.pressure
          ? "Strong instinct for buyout math and crowd leverage when temptations hit."
          : "Composure under chaotic mass countdowns separates you from panicked players.",
      eliminationRisk:
        coreScores.risk < 60
          ? "Vulnerable to taking an early panic buyout or misreading crowd bluff odds."
          : `Could stumble if forced into a pure ${DOMAIN_LABELS[lowestCore].toLowerCase()} showdown.`,
    },
    {
      showName: "Survivor",
      roleTitle: "Tribal politics & endurance",
      fitScore: survivorScore,
      edgeSummary:
        coreScores.social >= 70
          ? "Natural alliance builder able to steer votes without triggering instant panic."
          : "Challenge dependability and adaptability keep you useful through early tribals.",
      eliminationRisk:
        coreScores.social < 62
          ? "High blindside risk if rivals build quiet coalitions while you focus on tasks."
          : "High threat profile after the merge unless you deliberately lower your visibility.",
    },
    {
      showName: "The Devil's Plan",
      roleTitle: "Hidden-rule & combinatorial battles",
      fitScore: devilsPlanScore,
      edgeSummary:
        coreScores.logic >= 70
          ? "Built for hidden-rule puzzles, combinatorial math, and information asymmetry."
          : "Quick adaptation helps you stay alive while figuring out unfamiliar game rules.",
      eliminationRisk:
        coreScores.logic < 62
          ? "Death-match deduction puzzles could expose guesswork under strict clocks."
          : "Over-optimizing solo plays could leave you isolated in majority-token alliances.",
    },
    {
      showName: "The Traitors",
      roleTitle: "Deception detection & roundtables",
      fitScore: traitorsScore,
      edgeSummary:
        "Reads shifts in tone and inconsistency during heated accusations at the roundtable.",
      eliminationRisk:
        coreScores.pressure < 62
          ? "Defensive tension under direct cross-examination can draw misplaced suspicion."
          : "Speaking too analytically can make quieter players suspect you of hiding something.",
    },
    {
      showName: "Real-life crisis roles",
      roleTitle: "Founder, incident commander, negotiator",
      fitScore: realLifeScore,
      edgeSummary:
        "Transfers directly to emergency triage, executive negotiations, and ambiguous high-stakes calls.",
      eliminationRisk: `Primary real-world blind spot is ${DOMAIN_LABELS[lowestCore].toLowerCase()}, which should be paired with structured checklists or a complementary partner.`,
    },
  ].sort((a, b) => b.fitScore - a.fitScore);
}

export function buildFallbackCastDebrief(
  cast: CastMember[],
  coreScores: Record<CoreSkillDomain, number>,
  primaryLiability: CoreSkillDomain
): CastDebriefQuote[] {
  const sorted = CORE_DOMAINS.map((domain) => ({ domain, score: coreScores[domain] })).sort(
    (a, b) => b.score - a.score
  );

  // Give each castmate a distinct behavioral lens so 4 castmates highlight DIFFERENT strong pillars instead of parroting one!
  const lensMap: Record<string, CoreSkillDomain[]> = {
    kira: ["pressure", "logic", "leadership"],
    devon: ["risk", "leadership", "pressure"],
    amara: ["social", "leadership", "risk"],
    toby: ["logic", "adaptability", "social"],
  };

  return cast.map((member, idx) => {
    const verdict: CastDebriefQuote["verdict"] =
      member.trust >= 62 ? "ally" : member.threat >= 60 || member.targetingPlayer ? "rival" : "wary";

    const preferred = lensMap[member.id] ?? [sorted[idx % sorted.length].domain];
    const spotlightDomain =
      preferred
        .filter((d) => d !== primaryLiability)
        .sort((a, b) => coreScores[b] - coreScores[a])[0] ?? sorted[idx % 3].domain;
    const spotlightScore = coreScores[spotlightDomain];
    const spotLabel = DOMAIN_LABELS[spotlightDomain].toLowerCase();
    const liabLabel = DOMAIN_LABELS[primaryLiability].toLowerCase();
    const latestMemory =
      member.memoryNotes.length > 0
        ? member.memoryNotes[member.memoryNotes.length - 1].replace(/\.$/, "")
        : null;
    const hasVoiceBible = Boolean(CAST_VOICE_BIBLE[member.id]);

    let quote: string;
    if (member.id === "kira" && hasVoiceBible) {
      const receipt = latestMemory ? ` Log note: ${latestMemory}.` : "";
      quote =
        verdict === "ally"
          ? `Numbers do not lie. Your ${spotLabel} hit ${spotlightScore}/100, which earned my vote.${receipt} Close the gap in ${liabLabel} before an endgame audit exposes it.`
          : verdict === "rival"
            ? `Your ${spotLabel} (${spotlightScore}/100) flagged you as the highest-output threat on the board.${receipt} Pushing you into ${liabLabel} was the only mathematically sound play.`
            : `Solid ${spotLabel} at ${spotlightScore}/100, zero fluff.${receipt} Until your ${liabLabel} stabilizes, I am keeping a backup exit open.`;
    } else if (member.id === "devon" && hasVoiceBible) {
      const receipt = latestMemory ? ` I still remember when ${latestMemory.toLowerCase()}.` : "";
      quote =
        verdict === "ally"
          ? `You showed real nerve in ${spotLabel} (${spotlightScore}/100), and I back players who can hold the table.${receipt} Clean up your ${liabLabel} and nobody prices you out.`
          : verdict === "rival"
            ? `With ${spotLabel} running at ${spotlightScore}/100, letting you coast was bad odds.${receipt} I aimed straight at your ${liabLabel} because that is where the leverage sits.`
            : `I respect the ${spotLabel} (${spotlightScore}/100), no question.${receipt} Show me that same conviction in ${liabLabel} and we can actually cut a deal.`;
    } else if (member.id === "amara" && hasVoiceBible) {
      const receipt = latestMemory ? ` When ${latestMemory.toLowerCase()}, the whole room noticed.` : "";
      quote =
        verdict === "ally"
          ? `Your ${spotLabel} (${spotlightScore}/100) gave this coalition a steady pulse when tension spiked.${receipt} Guard your ${liabLabel} next season so rivals cannot rattle your footing.`
          : verdict === "rival"
            ? `You read the room well in ${spotLabel} (${spotlightScore}/100), which made you too dangerous to leave unchecked.${receipt} Testing your ${liabLabel} was the only way to shift the room.`
            : `Your ${spotLabel} (${spotlightScore}/100) kept me listening, even when the table got loud.${receipt} Still, uneven footing in ${liabLabel} made me pause before locking in.`;
    } else if (member.id === "toby" && hasVoiceBible) {
      const receipt = latestMemory ? ` Given that ${latestMemory.toLowerCase()}, the incentives were obvious.` : "";
      quote =
        verdict === "ally"
          ? `Quietly, your ${spotLabel} (${spotlightScore}/100) was the cleanest signal in the house.${receipt} Fix the leak in ${liabLabel} and your endgame math gets very hard to beat.`
          : verdict === "rival"
            ? `Anyone posting ${spotlightScore}/100 in ${spotLabel} warps the vote tree.${receipt} Steering the board toward ${liabLabel} was pure survival game theory.`
            : `Interesting split: ${spotlightScore}/100 in ${spotLabel}, yet ${liabLabel} stayed exposed.${receipt} I waited to see which version of you showed up before committing.`;
    } else {
      quote =
        verdict === "ally"
          ? `Watching your ${spotLabel} (${spotlightScore}/100) convinced me to work with you. Tighten your ${liabLabel} before a sharper room exploits that lone gap.`
          : verdict === "rival"
            ? `Your ${spotLabel} (${spotlightScore}/100) made you a serious threat across the board, so my only realistic opening was forcing you into ${liabLabel}.`
            : `You impressed me in ${spotLabel} (${spotlightScore}/100), but seeing uneven footing in ${liabLabel} kept me cautious about locking in early.`;
    }

    return {
      castId: member.id,
      name: member.name,
      roleTitle: member.roleTitle,
      quote,
      verdict,
    };
  });
}

function computeAverageRanks(values: number[]): number[] {
  const indexed = values.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].val === indexed[i].val) {
      j += 1;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k += 1) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

function computeSpearmanRho(predicted: number[], actual: number[]): number {
  if (predicted.length !== actual.length || predicted.length < 2) return 0;
  const rPred = computeAverageRanks(predicted);
  const rAct = computeAverageRanks(actual);

  const meanP = rPred.reduce((s, v) => s + v, 0) / rPred.length;
  const meanA = rAct.reduce((s, v) => s + v, 0) / rAct.length;

  let cov = 0;
  let varP = 0;
  let varA = 0;
  for (let i = 0; i < rPred.length; i += 1) {
    const dp = rPred[i] - meanP;
    const da = rAct[i] - meanA;
    cov += dp * da;
    varP += dp * dp;
    varA += da * da;
  }

  if (varP === 0 || varA === 0) return 0;
  return Number(Math.max(-1, Math.min(1, cov / Math.sqrt(varP * varA))).toFixed(2));
}

export function computeCalibrationHonor(
  coreScores: Record<CoreSkillDomain, number>,
  calibration: SelfCalibration
): CalibrationHonorScore {
  const sortedActual = CORE_DOMAINS.map((domain) => ({
    domain,
    score: coreScores[domain],
  })).sort((a, b) => b.score - a.score);

  const actualTopTwo = [sortedActual[0].domain, sortedActual[1].domain];
  const secondPlaceThreshold = sortedActual[1].score;
  const predictedTopTwo = calibration.topTwoPredicted.slice(0, 2);
  // Fair tie handling: any predicted domain tied with or above #2 counts as a Top-2 hit
  const topTwoHits = predictedTopTwo.filter(
    (dom) => coreScores[dom] >= secondPlaceThreshold
  ).length;

  let totalAbsErr = 0;
  let totalSigned = 0;
  const predictedVec: number[] = [];
  const actualVec: number[] = [];

  for (const domain of CORE_DOMAINS) {
    const predicted = calibration.ratings[domain] ?? 60;
    const actual = coreScores[domain];
    predictedVec.push(predicted);
    actualVec.push(actual);
    const diff = actual - predicted;
    totalAbsErr += Math.abs(diff);
    totalSigned += diff;
  }

  const meanAbsoluteError = Number((totalAbsErr / CORE_DOMAINS.length).toFixed(1));
  const meanSignedBias = Number((totalSigned / CORE_DOMAINS.length).toFixed(1));
  const spearmanRho = computeSpearmanRho(predictedVec, actualVec);
  const hasZeroVariance =
    new Set(predictedVec).size <= 1 || new Set(actualVec).size <= 1;
  const flatAccurateForecast = hasZeroVariance && meanAbsoluteError <= 10;
  const selfInsightLabel = flatAccurateForecast
    ? "Balanced self-read"
    : spearmanRho >= 0.55
      ? "Sharp self-ranker"
      : spearmanRho >= 0.15
        ? "Moderate self-read"
        : "Inverted self-image";

  // Proper scoring rule: proximity MAE (70%) + Spearman rank alignment (22%) + Top-2 bet bonus (8%)
  const proximityComponent = Math.max(0, Math.min(70, (100 - meanAbsoluteError * 2.35) * 0.7));
  const rankAlignment = flatAccurateForecast
    ? Math.round(22 * Math.max(0, 1 - meanAbsoluteError / 15))
    : ((spearmanRho + 1) / 2) * 22;
  const topTwoBonus = topTwoHits === 2 ? 8 : topTwoHits === 1 ? 4 : 0;
  const accuracyPercent = clamp(
    Math.round(proximityComponent + rankAlignment + topTwoBonus),
    5,
    100
  );

  let biasProfile: CalibrationHonorScore["biasProfile"] = "mixed";
  let honorTitle = "Split Self-Image";
  let verdictNote = `You averaged a ${meanAbsoluteError}-point gap across pillars, underrating some edges while overestimating others. Honest forecasts earn the highest Self-Awareness score.`;

  if (accuracyPercent >= 84) {
    biasProfile = "calibrated";
    honorTitle = "Calibrated Mind";
    verdictNote = `Hidden Trial 0 passed: your pre-game forecast stayed within an average of ${meanAbsoluteError} points of live performance, proving rare self-honesty under pressure.`;
  } else if (meanSignedBias >= 12) {
    biasProfile = "sandbagger";
    honorTitle = "Guarded Underplayer";
    verdictNote = `You underplayed your pre-game ratings by an average of +${meanSignedBias} points per pillar. Sandbagging lowers your Calibration Honor score just like overconfidence.`;
  } else if (meanSignedBias <= -12) {
    biasProfile = "overconfident";
    honorTitle = "Inflated Forecast";
    verdictNote = `Your pre-game confidence ran an average of ${Math.abs(meanSignedBias)} points ahead of demonstrated telemetry. Live pressure exposed blind spots your forecast missed.`;
  } else if (accuracyPercent >= 70) {
    biasProfile = "calibrated";
    honorTitle = "Sharp Self-Read";
    verdictNote = `Solid calibration with an average gap of ${meanAbsoluteError} points across the six pillars and ${topTwoHits} of 2 top-strength bets landing on target.`;
  }

  return {
    accuracyPercent,
    meanAbsoluteError,
    meanSignedBias,
    topTwoHits,
    actualTopTwo,
    predictedTopTwo,
    biasProfile,
    honorTitle,
    verdictNote,
    spearmanRho,
    selfInsightLabel,
  };
}

export function buildStrengthDossier(params: {
  runId: string;
  seed: string;
  contestantHandle: string;
  seasonFormat?: "standard" | "pro";
  calibration: SelfCalibration;
  trialResults: TrialResult[];
  cast: CastMember[];
  arenaScores?: Partial<Record<ArenaSkillDomain, number>>;
  aiDebrief?: {
    executiveSummary: string;
    aiCoachingNote?: string;
    castDebrief?: CastDebriefQuote[];
  };
}): StrengthDossier {
  const coreScores = computeCoreScores(params.trialResults);
  // Merge any arena-domain trial results from a Pro Season run into arenaScores
  const arenaScores: Partial<Record<ArenaSkillDomain, number>> = { ...(params.arenaScores ?? {}) };
  for (const r of params.trialResults) {
    if (
      r.primaryDomain === "creativity" ||
      r.primaryDomain === "deception" ||
      r.primaryDomain === "memory" ||
      r.primaryDomain === "observation" ||
      r.primaryDomain === "patience" ||
      r.primaryDomain === "negotiation"
    ) {
      arenaScores[r.primaryDomain] = r.rawScore;
    }
  }
  const { standoutStrengths, profileShape } = analyzeStandoutStrengths(coreScores);
  const archetype = selectArchetype(coreScores);
  const crossModifiers = computeCrossModifiers(params.trialResults, coreScores);

  const sortedDomains = CORE_DOMAINS.map((domain) => ({ domain, score: coreScores[domain] })).sort(
    (a, b) => b.score - a.score
  );
  const top = sortedDomains[0];
  const bottom = sortedDomains[sortedDomains.length - 1];

  const rawWeaknesses = params.trialResults.flatMap((r) => r.weaknessSignals);
  const { receipts, calibrationDeltas, allWeaknesses } = buildBehavioralReceipts(
    coreScores,
    params.calibration,
    rawWeaknesses,
    params.trialResults
  );
  const calibrationHonor = computeCalibrationHonor(coreScores, params.calibration);

  const improvementPlan = buildImprovementPlan(coreScores, allWeaknesses, arenaScores);
  const showFits = computeShowFits(coreScores, crossModifiers);
  const forensics = buildForensicReport(params.trialResults, coreScores, crossModifiers);
  const castDebrief =
    params.aiDebrief?.castDebrief && params.aiDebrief.castDebrief.length > 0
      ? params.aiDebrief.castDebrief
      : buildFallbackCastDebrief(params.cast, coreScores, bottom.domain);

  const strengthSummaryText =
    standoutStrengths.length >= 3
      ? `broad multi-pillar mastery across ${standoutStrengths
          .map((s) => `${s.label.toLowerCase()} (${s.score})`)
          .join(", ")}`
      : standoutStrengths.length === 2 && standoutStrengths[1].isCoDominant
        ? `co-dominant mastery in ${standoutStrengths[0].label.toLowerCase()} (${standoutStrengths[0].score}) and ${standoutStrengths[1].label.toLowerCase()} (${standoutStrengths[1].score})`
        : `${DOMAIN_LABELS[top.domain].toLowerCase()} (${top.score}/100)`;

  const trialLabel = params.seasonFormat === "pro" ? "eight" : "six";
  const executiveSummary =
    params.aiDebrief?.executiveSummary ||
    `Across ${trialLabel} live behavioral trials, you demonstrated ${strengthSummaryText}, defining you as ${archetype.title}. Your primary vulnerability surfaced in ${DOMAIN_LABELS[bottom.domain].toLowerCase()} (${bottom.score}/100, vs real-world norm avg ${DOMAIN_BENCHMARKS[bottom.domain].normMean}), making it your highest-leverage area to sharpen before entering real high-stakes competition.`;

  return {
    runId: params.runId,
    createdAt: Date.now(),
    contestantHandle: params.contestantHandle,
    seed: params.seed,
    seasonFormat: params.seasonFormat ?? "standard",
    archetype,
    dominantStrength: {
      domain: top.domain,
      score: top.score,
      label: DOMAIN_LABELS[top.domain],
    },
    standoutStrengths,
    profileShape,
    primaryLiability: {
      domain: bottom.domain,
      score: bottom.score,
      label: DOMAIN_LABELS[bottom.domain],
    },
    coreScores,
    arenaScores,
    calibration: params.calibration,
    calibrationDeltas,
    calibrationHonor,
    crossModifiers,
    receipts,
    weaknessSignals: allWeaknesses,
    improvementPlan,
    showFits,
    castDebrief,
    executiveSummary,
    aiCoachingNote: params.aiDebrief?.aiCoachingNote,
    trialResults: params.trialResults,
    castSnapshot: params.cast.map((c) => ({ ...c, memoryNotes: [...c.memoryNotes] })),
    forensics,
  };
}
