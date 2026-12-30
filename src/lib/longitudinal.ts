import { computeCalibrationHonor } from "./scoring";
import {
  ARENA_DOMAINS,
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type ConfidenceTier,
  type ContestantProfile,
  type CoreSkillDomain,
  type DomainLongitudinalStat,
  type LongitudinalProfile,
  type RealLifePrediction,
  type RecurringWeakness,
  type SkillDomain,
  type WeaknessFlagId,
  type WeaknessSignal,
} from "./types";

interface TimedObservation {
  ts: number;
  score: number;
  sourceWeight: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeDomainStat(
  domain: SkillDomain,
  observations: TimedObservation[]
): DomainLongitudinalStat {
  if (observations.length === 0) {
    return {
      domain,
      label: DOMAIN_LABELS[domain],
      weightedMean: 0,
      latestScore: 0,
      firstScore: 0,
      bestScore: 0,
      trendDelta: 0,
      stdDev: 0,
      sampleCount: 0,
      stabilityLabel: "Single run",
    };
  }

  // Sort newest first so index 0 carries highest recency weight
  const sorted = [...observations].sort((a, b) => b.ts - a.ts);
  const latestScore = Math.round(sorted[0].score);
  const firstScore = Math.round(sorted[sorted.length - 1].score);
  const bestScore = Math.round(sorted.reduce((max, item) => Math.max(max, item.score), 0));
  const trendDelta = sorted.length >= 2 ? latestScore - firstScore : 0;

  let weightSum = 0;
  let weightedTotal = 0;
  sorted.forEach((obs, idx) => {
    const w = obs.sourceWeight * Math.pow(0.82, idx);
    weightSum += w;
    weightedTotal += obs.score * w;
  });
  const weightedMean = Math.round(weightSum > 0 ? weightedTotal / weightSum : latestScore);

  const plainMean = sorted.reduce((sum, item) => sum + item.score, 0) / sorted.length;
  const variance =
    sorted.reduce((sum, item) => sum + Math.pow(item.score - plainMean, 2), 0) / sorted.length;
  const stdDev = Number(Math.sqrt(variance).toFixed(1));

  let stabilityLabel: DomainLongitudinalStat["stabilityLabel"] = "Single run";
  if (sorted.length >= 2) {
    if (stdDev <= 6) stabilityLabel = "Rock-solid";
    else if (stdDev <= 12) stabilityLabel = "Consistent";
    else stabilityLabel = "Variable";
  }

  return {
    domain,
    label: DOMAIN_LABELS[domain],
    weightedMean,
    latestScore,
    firstScore,
    bestScore,
    trendDelta,
    stdDev,
    sampleCount: sorted.length,
    stabilityLabel,
  };
}

function confidenceLabelForTier(
  tier: ConfidenceTier
): RealLifePrediction["confidence"] {
  if (tier === "verified") return "High confidence";
  if (tier === "emerging") return "Emerging";
  return "Preliminary";
}

function buildRealLifePredictions(params: {
  meanCoreScores: Record<CoreSkillDomain, number>;
  avgIntegrity: number;
  avgResilience: number;
  avgSignedBias: number;
  recurringIds: Set<WeaknessFlagId>;
  confidenceTier: ConfidenceTier;
}): RealLifePrediction[] {
  const conf = confidenceLabelForTier(params.confidenceTier);
  const { meanCoreScores: m, avgIntegrity, avgResilience, avgSignedBias, recurringIds } = params;

  // 1. Tight deadline with cascading failures
  const pressureScore = m.pressure;
  const hasTilt = recurringIds.has("post_error_tilt") || recurringIds.has("redzone_collapse");
  const deadlinePrediction =
    pressureScore >= 78 && avgResilience >= 74 && !hasTilt
      ? "Likely to stay calm, triage critical issues first, and maintain near-baseline precision even when the clock turns critical."
      : pressureScore >= 64 && !hasTilt
        ? "Likely to handle normal urgency cleanly, with minor speed-accuracy trade-offs only when multiple failures stack at once."
        : "Likely to speed up impulsively or lose accuracy right when deadlines tighten; a deliberate 1-second scan before acting will protect your output.";

  // 2. Sudden rule shift or broken plan mid-project
  const adaptAvg = Math.round(m.adaptability * 0.6 + m.logic * 0.4);
  const rigidHabit =
    recurringIds.has("perseverative_rigidity") || recurringIds.has("slow_rule_detection");
  const pivotPrediction =
    adaptAvg >= 78 && !rigidHabit
      ? "Likely to spot broken assumptions early, discard outdated plans quickly, and lock onto the new rules faster than peers."
      : adaptAvg >= 62
        ? "Likely to pivot after clear feedback, though brief hesitation can occur before abandoning a familiar approach."
        : "Likely to keep pushing a familiar strategy past the point where conditions changed; explicitly testing a counter-hypothesis after two setbacks will help.";

  // 3. High-stakes financial risk or temptation
  const riskScore = m.risk;
  const cautiousHabit = recurringIds.has("loss_aversion_freeze");
  const recklessHabit = recurringIds.has("reckless_overreach");
  const riskPrediction =
    riskScore >= 76 && avgIntegrity >= 62
      ? "Likely to evaluate odds calmly, avoid negative-value traps, and keep long-term trust intact instead of grabbing short-sighted windfalls."
      : recklessHabit
        ? "Likely to chase high-upside gambles even when downside odds are unfavorable; pre-committing to a hard walk-away line will curb overreach."
        : cautiousHabit || riskScore < 58
          ? "Likely to favor guaranteed safety over higher expected value when stakes feel uncertain, leaving upside on the table under pressure."
          : "Likely to weigh trade-offs pragmatically, shifting toward opportunistic plays when personal upside outweighs group loyalty.";

  // 4. Group conflict, negotiation, or social scrutiny
  const socialAvg = Math.round(m.leadership * 0.48 + m.social * 0.52);
  const overconfident = avgSignedBias <= -12;
  const socialPrediction =
    socialAvg >= 76
      ? "Likely to bring structure to group deadlocks, assign clear ownership, and read hidden agendas before rivals can blindside you."
      : socialAvg >= 62
        ? overconfident
          ? "Likely to step up confidently in group settings, though self-assurance can occasionally mask quieter resistance in the room."
          : "Likely to collaborate constructively and hold steady in negotiations, with room to press harder for concrete commitments."
        : "Likely to under-delegate or miss concealed motives during heated group politics; asking targeted verification questions will sharpen your read.";

  return [
    {
      scenario: "Tight deadline with cascading failures",
      likelihoodLabel:
        pressureScore >= 78 ? "High composure" : pressureScore >= 64 ? "Steady baseline" : "Stress-sensitive",
      prediction: deadlinePrediction,
      confidence: conf,
      backingMetric: `Mean Pressure ${pressureScore}/100 · Resilience ${avgResilience}/100`,
      primaryDomain: "pressure",
    },
    {
      scenario: "Sudden rule shift or broken plan",
      likelihoodLabel:
        adaptAvg >= 78 ? "Rapid pivoter" : adaptAvg >= 62 ? "Measured adapter" : "Habit-anchored",
      prediction: pivotPrediction,
      confidence: conf,
      backingMetric: `Mean Adaptability ${m.adaptability}/100 · Logic ${m.logic}/100`,
      primaryDomain: "adaptability",
    },
    {
      scenario: "High-stakes risk or temptation",
      likelihoodLabel:
        riskScore >= 76 ? "EV disciplined" : recklessHabit ? "High-variance swinger" : "Safety-leaning",
      prediction: riskPrediction,
      confidence: conf,
      backingMetric: `Mean Risk ${riskScore}/100 · Integrity ${avgIntegrity}/100`,
      primaryDomain: "risk",
    },
    {
      scenario: "Group conflict and social scrutiny",
      likelihoodLabel:
        socialAvg >= 76 ? "Room commander" : socialAvg >= 62 ? "Balanced operator" : "Blindside-prone",
      prediction: socialPrediction,
      confidence: conf,
      backingMetric: `Mean Leadership ${m.leadership}/100 · Social ${m.social}/100`,
      primaryDomain: "social",
    },
  ];
}

export function computeLongitudinalProfile(profile: ContestantProfile): LongitudinalProfile {
  const runs = Array.isArray(profile.gauntletRuns) ? profile.gauntletRuns : [];
  const arenaHistory = Array.isArray(profile.arenaHistory) ? profile.arenaHistory : [];
  const totalGauntletRuns = runs.length;
  const totalArenaDrills = arenaHistory.length;
  const totalEvaluations = totalGauntletRuns + totalArenaDrills;

  // Gather observations per domain
  const domainObs: Record<SkillDomain, TimedObservation[]> = {
    pressure: [],
    adaptability: [],
    logic: [],
    risk: [],
    leadership: [],
    social: [],
    memory: [],
    observation: [],
    patience: [],
    creativity: [],
    negotiation: [],
    deception: [],
  };

  for (const run of runs) {
    for (const dom of CORE_DOMAINS) {
      const score = run.coreScores?.[dom];
      if (typeof score === "number") {
        domainObs[dom].push({ ts: run.createdAt, score, sourceWeight: 1.0 });
      }
    }
    for (const dom of ARENA_DOMAINS) {
      const score = run.arenaScores?.[dom];
      if (typeof score === "number") {
        domainObs[dom].push({ ts: run.createdAt, score, sourceWeight: 0.9 });
      }
    }
  }

  for (const drill of arenaHistory) {
    const dom = drill.primaryDomain;
    if (domainObs[dom]) {
      const isCore = (CORE_DOMAINS as string[]).includes(dom);
      domainObs[dom].push({
        ts: drill.completedAt || drill.startedAt || Date.now(),
        score: drill.rawScore,
        sourceWeight: isCore ? 0.75 : 1.0,
      });
    }
  }

  const coreStats = CORE_DOMAINS.map((dom) => computeDomainStat(dom, domainObs[dom]));
  const arenaStats = ARENA_DOMAINS.map((dom) => computeDomainStat(dom, domainObs[dom])).filter(
    (s) => s.sampleCount > 0
  );

  const meanCoreScores = {} as Record<CoreSkillDomain, number>;
  for (const stat of coreStats) {
    meanCoreScores[stat.domain as CoreSkillDomain] =
      stat.sampleCount > 0 ? stat.weightedMean : 50;
  }

  // Confidence tier
  let confidenceTier: ConfidenceTier = "uncalibrated";
  let confidenceTitle = "Uncalibrated profile";
  let confidenceNote = "Complete your first Season Gauntlet or Skill Arena drill to begin tracking behavioral habits.";

  if (totalGauntletRuns >= 3 || (totalGauntletRuns >= 2 && totalArenaDrills >= 4)) {
    confidenceTier = "verified";
    confidenceTitle = "Verified mean behavior";
    confidenceNote = `Built from ${totalGauntletRuns} season${totalGauntletRuns === 1 ? "" : "s"} and ${totalArenaDrills} arena drill${totalArenaDrills === 1 ? "" : "s"} across independent procedural seeds.`;
  } else if (totalGauntletRuns >= 2 || totalArenaDrills >= 3) {
    confidenceTier = "emerging";
    confidenceTitle = "Emerging behavioral pattern";
    confidenceNote = `Consistent habits are forming across ${totalEvaluations} evaluations. One more full season locks high-confidence real-life predictions.`;
  } else if (totalEvaluations >= 1) {
    confidenceTier = "snapshot";
    confidenceTitle = "Single-run snapshot";
    confidenceNote = "Based on one evaluation so far. Complete a second season or additional Skill Arena drills to separate true habits from one-off variance.";
  }

  // Overall consistency index across domains with >= 2 samples
  const multiSampleStats = [...coreStats, ...arenaStats].filter((s) => s.sampleCount >= 2);
  const avgStdDev =
    multiSampleStats.length > 0
      ? multiSampleStats.reduce((sum, s) => sum + s.stdDev, 0) / multiSampleStats.length
      : 9.5;
  const consistencyIndex =
    totalEvaluations === 0
      ? 0
      : Math.round(clamp(100 - avgStdDev * 3.1, 20, 98));

  // Aggregate recurring weaknesses across all runs & arena drills
  const weaknessBuckets = new Map<
    WeaknessFlagId,
    { latest: WeaknessSignal; occurrences: number }
  >();
  const allWeaknessSources: WeaknessSignal[] = [
    ...runs.flatMap((r) => r.weaknessSignals ?? []),
    ...arenaHistory.flatMap((a) => a.weaknessSignals ?? []),
  ];
  for (const w of allWeaknessSources) {
    const existing = weaknessBuckets.get(w.id);
    if (!existing) {
      weaknessBuckets.set(w.id, { latest: w, occurrences: 1 });
    } else {
      existing.occurrences += 1;
    }
  }

  const recurringWeaknesses: RecurringWeakness[] = [...weaknessBuckets.entries()]
    .filter(([, entry]) => entry.occurrences >= 2)
    .sort((a, b) => b[1].occurrences - a[1].occurrences)
    .slice(0, 4)
    .map(([id, entry]) => ({
      id,
      title: entry.latest.title,
      domain: entry.latest.domain,
      occurrences: entry.occurrences,
      totalRelevantRuns: Math.max(entry.occurrences, totalEvaluations),
      latestEvidence: entry.latest.evidence,
    }));

  // Aggregate cross-modifiers & calibration bias for real-life predictions
  const avgIntegrity =
    runs.length > 0
      ? Math.round(
          runs.reduce((sum, r) => sum + (r.crossModifiers?.integrityVsRuthlessness ?? 65), 0) /
            runs.length
        )
      : 65;
  const avgResilience =
    runs.length > 0
      ? Math.round(
          runs.reduce((sum, r) => sum + (r.crossModifiers?.stressResilience ?? 65), 0) /
            runs.length
        )
      : meanCoreScores.pressure;
  const avgSignedBias =
    runs.length > 0
      ? Number(
          (
            runs.reduce((sum, r) => {
              const honor =
                r.calibrationHonor ?? computeCalibrationHonor(r.coreScores, r.calibration);
              return sum + honor.meanSignedBias;
            }, 0) / runs.length
          ).toFixed(1)
        )
      : 0;

  const recurringIds = new Set(recurringWeaknesses.map((w) => w.id));
  const realLifePredictions =
    totalEvaluations > 0
      ? buildRealLifePredictions({
          meanCoreScores,
          avgIntegrity,
          avgResilience,
          avgSignedBias,
          recurringIds,
          confidenceTier,
        })
      : [];

  // Run-over-run growth summary (earliest Gauntlet run -> latest Gauntlet run)
  let growthSummary: LongitudinalProfile["growthSummary"] = {
    hasComparison: false,
    calibrationDelta: 0,
    strongestGain: null,
    biggestDip: null,
  };

  if (runs.length >= 2) {
    const latest = runs[0];
    const earliest = runs[runs.length - 1];
    const latestHonor =
      latest.calibrationHonor ?? computeCalibrationHonor(latest.coreScores, latest.calibration);
    const earliestHonor =
      earliest.calibrationHonor ??
      computeCalibrationHonor(earliest.coreScores, earliest.calibration);

    const deltas = CORE_DOMAINS.map((domain) => ({
      domain,
      label: DOMAIN_LABELS[domain],
      delta: latest.coreScores[domain] - earliest.coreScores[domain],
    })).sort((a, b) => b.delta - a.delta);

    growthSummary = {
      hasComparison: true,
      calibrationDelta: latestHonor.accuracyPercent - earliestHonor.accuracyPercent,
      strongestGain: deltas[0].delta > 0 ? deltas[0] : null,
      biggestDip: deltas[deltas.length - 1].delta < 0 ? deltas[deltas.length - 1] : null,
    };
  }

  return {
    totalGauntletRuns,
    totalArenaDrills,
    totalEvaluations,
    confidenceTier,
    confidenceTitle,
    confidenceNote,
    consistencyIndex,
    meanCoreScores,
    coreStats,
    arenaStats,
    recurringWeaknesses,
    realLifePredictions,
    growthSummary,
  };
}
