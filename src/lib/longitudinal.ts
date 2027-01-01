import { computeCalibrationHonor } from "./scoring";
import {
  ARENA_DOMAINS,
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type ClearedWeakness,
  type ConfidenceTier,
  type ContestantProfile,
  type CoreSkillDomain,
  type DomainLongitudinalStat,
  type LongitudinalProfile,
  type RealLifePrediction,
  type RecurringWeakness,
  type SkillDomain,
  type TrialId,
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

function studentTCritical90(df: number): number {
  if (df <= 4) return 2.132;
  if (df === 5) return 2.015;
  if (df === 6) return 1.943;
  if (df === 7) return 1.895;
  if (df === 8) return 1.86;
  if (df === 9) return 1.833;
  if (df <= 14) return 1.812;
  if (df <= 19) return 1.753;
  return 1.711;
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
    sorted.length >= 2
      ? sorted.reduce((sum, item) => sum + Math.pow(item.score - plainMean, 2), 0) /
        (sorted.length - 1)
      : 0;
  const stdDev = Number(Math.sqrt(variance).toFixed(1));
  const sem =
    sorted.length >= 2
      ? Number(Math.max(1.5, stdDev / Math.sqrt(sorted.length)).toFixed(1))
      : 6.5;

  let rawLow: number;
  let rawHigh: number;
  if (sorted.length >= 5) {
    const tCrit = studentTCritical90(sorted.length - 1);
    rawLow = clamp(Math.round(weightedMean - tCrit * sem), 5, 99);
    rawHigh = clamp(Math.round(weightedMean + tCrit * sem), 5, 99);
  } else if (sorted.length >= 2) {
    const scores = sorted.map((s) => s.score);
    rawLow = clamp(Math.round(Math.min(...scores)), 5, 99);
    rawHigh = clamp(Math.round(Math.max(...scores)), 5, 99);
  } else {
    rawLow = clamp(Math.round(weightedMean - 1.645 * sem), 5, 99);
    rawHigh = clamp(Math.round(weightedMean + 1.645 * sem), 5, 99);
  }
  const ciLow = Math.min(rawLow, weightedMean);
  const ciHigh = Math.max(rawHigh, weightedMean);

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
    sem,
    ciLow,
    ciHigh,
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
  const rawRuns = Array.isArray(profile.gauntletRuns) ? profile.gauntletRuns : [];
  // Sort runs explicitly newest-first by createdAt so trend and growth deltas are always chronological
  const runs = [...rawRuns].sort((a, b) => b.createdAt - a.createdAt);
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
    // Extract arena-domain observations strictly from run.trialResults (never run.arenaScores)
    // to prevent double-counting when standalone arena scores are merged into a dossier snapshot.
    const arenaTrialsInRun = (run.trialResults ?? []).filter((tr) =>
      (ARENA_DOMAINS as string[]).includes(tr.primaryDomain)
    );
    for (const tr of arenaTrialsInRun) {
      domainObs[tr.primaryDomain].push({
        ts: tr.completedAt || run.createdAt,
        score: tr.rawScore,
        sourceWeight: 0.9,
      });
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

  // Overall consistency index across domains with >= 2 samples (honest Run-1 pending state)
  const multiSampleStats = [...coreStats, ...arenaStats].filter((s) => s.sampleCount >= 2);
  const consistencyPending = multiSampleStats.length === 0;
  const avgStdDev = !consistencyPending
    ? multiSampleStats.reduce((sum, s) => sum + s.stdDev, 0) / multiSampleStats.length
    : 0;
  const consistencyIndex = consistencyPending
    ? 0
    : Math.round(clamp(100 - avgStdDev * 3.1, 20, 98));

  // Build chronological trial-level evaluations so totalRelevantRuns and clearedWeaknesses
  // are scoped strictly to evaluations that actually ran each weakness's trialId.
  interface TrialEvaluationRecord {
    ts: number;
    trialId: TrialId;
    weaknesses: WeaknessSignal[];
  }

  const trialEvalsByTrial = new Map<TrialId, TrialEvaluationRecord[]>();
  const pushTrialEval = (rec: TrialEvaluationRecord) => {
    const list = trialEvalsByTrial.get(rec.trialId) ?? [];
    list.push(rec);
    trialEvalsByTrial.set(rec.trialId, list);
  };

  for (const run of runs) {
    const runTrials = run.trialResults ?? [];
    const seenInRun = new Set<TrialId>();
    const runWeaknessesByTrial = new Map<TrialId, WeaknessSignal[]>();

    for (const w of run.weaknessSignals ?? []) {
      const list = runWeaknessesByTrial.get(w.trialId) ?? [];
      list.push(w);
      runWeaknessesByTrial.set(w.trialId, list);
    }

    for (const tr of runTrials) {
      seenInRun.add(tr.trialId);
      const merged = new Map<WeaknessFlagId, WeaknessSignal>();
      for (const w of tr.weaknessSignals ?? []) {
        merged.set(w.id, w);
      }
      for (const w of runWeaknessesByTrial.get(tr.trialId) ?? []) {
        merged.set(w.id, w);
      }
      pushTrialEval({
        ts: tr.completedAt || run.createdAt,
        trialId: tr.trialId,
        weaknesses: [...merged.values()],
      });
    }

    // Handle any dossier-level weakness whose trialId wasn't in run.trialResults (e.g. legacy saves)
    for (const [trialId, list] of runWeaknessesByTrial.entries()) {
      if (!seenInRun.has(trialId)) {
        pushTrialEval({
          ts: run.createdAt,
          trialId,
          weaknesses: list,
        });
      }
    }
  }

  for (const drill of arenaHistory) {
    pushTrialEval({
      ts: drill.completedAt || drill.startedAt || 0,
      trialId: drill.trialId,
      weaknesses: drill.weaknessSignals ?? [],
    });
  }

  // Sort each trial's evaluations oldest -> newest for chronological tracking
  for (const list of trialEvalsByTrial.values()) {
    list.sort((a, b) => a.ts - b.ts);
  }

  // Aggregate recurring weaknesses & cleared weaknesses by (id, trialId)
  const weaknessBuckets = new Map<
    string,
    { id: WeaknessFlagId; latest: WeaknessSignal; latestTs: number; occurrences: number; trialId: TrialId }
  >();
  const clearedWeaknesses: ClearedWeakness[] = [];

  for (const [trialId, evals] of trialEvalsByTrial.entries()) {
    const byId = new Map<
      WeaknessFlagId,
      { latest: WeaknessSignal; latestTs: number; occurrences: number; lastIdx: number }
    >();

    evals.forEach((ev, idx) => {
      for (const w of ev.weaknesses) {
        const entry = byId.get(w.id);
        if (!entry) {
          byId.set(w.id, { latest: w, latestTs: ev.ts, occurrences: 1, lastIdx: idx });
        } else {
          entry.occurrences += 1;
          entry.lastIdx = idx;
          if (ev.ts >= entry.latestTs) {
            entry.latest = w;
            entry.latestTs = ev.ts;
          }
        }

        const bucketKey = `${w.id}::${trialId}`;
        const globalEntry = weaknessBuckets.get(bucketKey);
        if (!globalEntry) {
          weaknessBuckets.set(bucketKey, {
            id: w.id,
            latest: w,
            latestTs: ev.ts,
            occurrences: 1,
            trialId,
          });
        } else {
          globalEntry.occurrences += 1;
          if (ev.ts >= globalEntry.latestTs) {
            globalEntry.latest = w;
            globalEntry.latestTs = ev.ts;
          }
        }
      }
    });

    // A weakness is cleared if it occurred >= 1 time earlier AND did NOT occur in the 2 most recent evaluations of this trialId
    for (const [id, info] of byId.entries()) {
      const cleanStreak = evals.length - 1 - info.lastIdx;
      if (info.occurrences >= 1 && cleanStreak >= 2) {
        clearedWeaknesses.push({
          id,
          title: info.latest.title,
          domain: info.latest.domain,
          trialId,
          priorOccurrences: info.occurrences,
          cleanStreak,
        });
      }
    }
  }

  const clearedKeySet = new Set(clearedWeaknesses.map((c) => `${c.id}::${c.trialId}`));

  const recurringWeaknesses: RecurringWeakness[] = [...weaknessBuckets.entries()]
    .filter(([key, entry]) => entry.occurrences >= 2 && !clearedKeySet.has(key))
    .sort((a, b) => b[1].occurrences - a[1].occurrences)
    .slice(0, 4)
    .map(([, entry]) => {
      const relevantCount = trialEvalsByTrial.get(entry.trialId)?.length ?? entry.occurrences;
      return {
        id: entry.id,
        title: entry.latest.title,
        domain: entry.latest.domain,
        occurrences: entry.occurrences,
        totalRelevantRuns: Math.max(entry.occurrences, relevantCount),
        latestEvidence: entry.latest.evidence,
      };
    });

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

  const clearedIds = new Set(clearedWeaknesses.map((c) => c.id));
  const recurringIds = new Set(
    recurringWeaknesses.map((w) => w.id).filter((id) => !clearedIds.has(id))
  );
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
    consistencyPending,
    meanCoreScores,
    coreStats,
    arenaStats,
    recurringWeaknesses,
    clearedWeaknesses,
    realLifePredictions,
    growthSummary,
  };
}
