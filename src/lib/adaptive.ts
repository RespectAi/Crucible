export interface AdaptiveState {
  tier: number;
  peakTier: number;
  streak: number;
  missStreak: number;
  breakingPointTier: number | null;
}

export interface ScoredAdaptiveItem {
  correct: boolean;
  difficultyTier: number;
  weight?: number;
}

export interface DifficultyAdjustedSummary {
  rawAccuracy: number;
  difficultyAdjustedScore: number;
  avgDifficultyTier: number;
  peakDifficultyTier: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createAdaptiveState(initialTier = 1.0): AdaptiveState {
  const safeTier = Number(clamp(initialTier, 0.85, 1.8).toFixed(2));
  return {
    tier: safeTier,
    peakTier: safeTier,
    streak: 0,
    missStreak: 0,
    breakingPointTier: null,
  };
}

export function stepAdaptiveDifficulty(
  state: AdaptiveState,
  params: {
    correct: boolean;
    reactionMs?: number;
    fastThresholdMs?: number;
    minTier?: number;
    maxTier?: number;
  }
): AdaptiveState {
  const minTier = params.minTier ?? 0.85;
  const maxTier = params.maxTier ?? 1.8;
  const fastThresholdMs = params.fastThresholdMs ?? 1500;

  if (params.correct) {
    const nextStreak = state.streak + 1;
    const isFast =
      typeof params.reactionMs === "number" &&
      params.reactionMs > 0 &&
      params.reactionMs <= fastThresholdMs;

    const shouldClimb = nextStreak >= 3 || (nextStreak >= 2 && isFast);
    if (shouldClimb) {
      const nextTier = Number(clamp(state.tier + 0.14, minTier, maxTier).toFixed(2));
      return {
        tier: nextTier,
        peakTier: Number(Math.max(state.peakTier, nextTier).toFixed(2)),
        streak: 0,
        missStreak: 0,
        breakingPointTier: state.breakingPointTier,
      };
    }

    return {
      ...state,
      streak: nextStreak,
      missStreak: 0,
    };
  }

  const nextMissStreak = state.missStreak + 1;
  const breakingPointTier =
    state.tier >= 1.25 && state.breakingPointTier === null
      ? Number(state.tier.toFixed(2))
      : state.breakingPointTier;

  if (nextMissStreak >= 2) {
    const nextTier = Number(clamp(state.tier - 0.12, minTier, maxTier).toFixed(2));
    return {
      tier: nextTier,
      peakTier: state.peakTier,
      streak: 0,
      missStreak: 0,
      breakingPointTier,
    };
  }

  return {
    ...state,
    streak: 0,
    missStreak: nextMissStreak,
    breakingPointTier,
  };
}

export function computeDifficultyAdjustedAccuracy(
  items: ScoredAdaptiveItem[],
  fallbackScore = 60
): DifficultyAdjustedSummary {
  if (items.length === 0) {
    return {
      rawAccuracy: fallbackScore,
      difficultyAdjustedScore: fallbackScore,
      avgDifficultyTier: 1.0,
      peakDifficultyTier: 1.0,
    };
  }

  let totalWeight = 0;
  let correctWeight = 0;
  let earnedCorrectCredit = 0;
  let weightedMissPenalty = 0;
  let tierWeightSum = 0;
  let peakDifficultyTier = 1.0;

  for (const item of items) {
    const w = item.weight ?? 1;
    const t = clamp(item.difficultyTier || 1.0, 0.8, 2.0);
    totalWeight += w;
    tierWeightSum += t * w;
    if (t > peakDifficultyTier) peakDifficultyTier = t;

    if (item.correct) {
      correctWeight += w;
      earnedCorrectCredit += w * (1 + (t - 1.0) * 0.65);
    } else {
      const missAttenuation = 1 + Math.max(0, t - 1.0) * 0.45;
      weightedMissPenalty += w / missAttenuation;
    }
  }

  const rawAccuracy = totalWeight > 0 ? (correctWeight / totalWeight) * 100 : fallbackScore;
  const avgDifficultyTier = totalWeight > 0 ? tierWeightSum / totalWeight : 1.0;

  const denom = earnedCorrectCredit + weightedMissPenalty;
  const irtRatio = denom > 0 ? (earnedCorrectCredit / denom) * 100 : fallbackScore;
  const ceilingBonus = rawAccuracy >= 65 ? Math.max(0, (peakDifficultyTier - 1.0) * 8) : 0;

  const difficultyAdjustedScore = Math.round(clamp(irtRatio + ceilingBonus, 5, 99));

  return {
    rawAccuracy: Math.round(rawAccuracy),
    difficultyAdjustedScore,
    avgDifficultyTier: Number(avgDifficultyTier.toFixed(2)),
    peakDifficultyTier: Number(peakDifficultyTier.toFixed(2)),
  };
}
