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
  theta: number;
  standardError: number;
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

function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/**
 * 1PL Rasch MAP (Newton-Raphson) ability estimator with a mild normal prior N(0, 1.35^2).
 * Produces a smooth, strictly monotonic difficulty-adjusted score without cliff discontinuities
 * or divergence on 0% / 100% response vectors.
 */
export function computeDifficultyAdjustedAccuracy(
  items: ScoredAdaptiveItem[],
  fallbackScore = 60
): DifficultyAdjustedSummary {
  const priorSd = 1.35;
  const priorPrecision = 1 / (priorSd * priorSd);

  if (items.length === 0) {
    return {
      rawAccuracy: fallbackScore,
      difficultyAdjustedScore: fallbackScore,
      avgDifficultyTier: 1.0,
      peakDifficultyTier: 1.0,
      theta: 0,
      standardError: priorSd,
    };
  }

  let totalWeight = 0;
  let correctWeight = 0;
  let tierWeightSum = 0;
  let peakDifficultyTier = 1.0;

  const prepared: Array<{ y: number; b: number; w: number }> = [];

  for (const item of items) {
    const w = Math.max(0.01, item.weight ?? 1);
    const t = clamp(item.difficultyTier || 1.0, 0.85, 1.8);
    totalWeight += w;
    tierWeightSum += t * w;
    if (t > peakDifficultyTier) peakDifficultyTier = t;
    if (item.correct) correctWeight += w;

    // Map difficulty tier [0.85, 1.80] smoothly onto Rasch logit difficulty b_i
    const b = (t - 1.0) * 1.65;
    prepared.push({ y: item.correct ? 1 : 0, b, w });
  }

  // 8-iteration Newton-Raphson MAP estimation for latent ability theta
  let theta = 0;
  let fisherInfo = priorPrecision;

  for (let iter = 0; iter < 8; iter += 1) {
    let gradient = -theta * priorPrecision;
    fisherInfo = priorPrecision;

    for (const { y, b, w } of prepared) {
      const p = sigmoid(theta - b);
      gradient += w * (y - p);
      fisherInfo += w * p * (1 - p);
    }

    const step = clamp(gradient / fisherInfo, -1.5, 1.5);
    theta += step;
    if (Math.abs(step) < 1e-6) break;
  }

  // Recompute observed Fisher information at converged theta for SE
  fisherInfo = priorPrecision;
  for (const { b, w } of prepared) {
    const p = sigmoid(theta - b);
    fisherInfo += w * p * (1 - p);
  }
  const standardError = Number((1 / Math.sqrt(fisherInfo)).toFixed(3));

  const rawAccuracy = totalWeight > 0 ? (correctWeight / totalWeight) * 100 : fallbackScore;
  const avgDifficultyTier = totalWeight > 0 ? tierWeightSum / totalWeight : 1.0;

  // Smooth C-infinity link from MAP theta to 5..99 scale (calibrated so baseline tier 1.0 aligns with raw accuracy)
  const scaledProb = sigmoid(theta * 1.15) * 100;
  const difficultyAdjustedScore = Math.round(clamp(scaledProb, 5, 99));

  return {
    rawAccuracy: Math.round(rawAccuracy),
    difficultyAdjustedScore,
    avgDifficultyTier: Number(avgDifficultyTier.toFixed(2)),
    peakDifficultyTier: Number(peakDifficultyTier.toFixed(2)),
    theta: Number(theta.toFixed(3)),
    standardError,
  };
}
