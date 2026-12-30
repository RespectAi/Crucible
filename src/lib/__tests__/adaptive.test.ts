import { describe, expect, it } from "vitest";
import {
  computeDifficultyAdjustedAccuracy,
  createAdaptiveState,
  stepAdaptiveDifficulty,
} from "../adaptive";

describe("silent IRT adaptive difficulty engine", () => {
  it("climbs smoothly on accurate streaks, logs breaking point at high tier, and eases after consecutive misses", () => {
    let state = createAdaptiveState(1.0);
    // 2 fast accurate moves -> climb
    state = stepAdaptiveDifficulty(state, { correct: true, reactionMs: 900, fastThresholdMs: 1500 });
    expect(state.tier).toBe(1.0);
    state = stepAdaptiveDifficulty(state, { correct: true, reactionMs: 950, fastThresholdMs: 1500 });
    expect(state.tier).toBe(1.14);
    expect(state.peakTier).toBe(1.14);

    // 2 more fast hits -> climb to 1.28
    state = stepAdaptiveDifficulty(state, { correct: true, reactionMs: 1000 });
    state = stepAdaptiveDifficulty(state, { correct: true, reactionMs: 1000 });
    expect(state.tier).toBe(1.28);

    // Miss at >= 1.25 records breakingPointTier
    state = stepAdaptiveDifficulty(state, { correct: false });
    expect(state.breakingPointTier).toBe(1.28);
    expect(state.tier).toBe(1.28);

    // Second consecutive miss eases tier down
    state = stepAdaptiveDifficulty(state, { correct: false });
    expect(state.tier).toBe(1.16);
    expect(state.peakTier).toBe(1.28);
  });

  it("preserves monotonic elite scoring so elite performers at high tiers outscore baseline players", () => {
    const makeBatch = (count: number, hitRate: number, tier: number) => {
      const hits = Math.round(count * hitRate);
      return Array.from({ length: count }, (_, idx) => ({
        correct: idx < hits,
        difficultyTier: tier,
      }));
    };

    const avgPlayer = computeDifficultyAdjustedAccuracy(makeBatch(20, 0.65, 1.0));
    const solidBaseline = computeDifficultyAdjustedAccuracy(makeBatch(20, 0.8, 1.0));
    const goodAdaptive = computeDifficultyAdjustedAccuracy(makeBatch(20, 0.8, 1.35));
    const eliteAdaptive = computeDifficultyAdjustedAccuracy(makeBatch(20, 0.78, 1.7));

    expect(avgPlayer.difficultyAdjustedScore).toBe(65);
    expect(solidBaseline.difficultyAdjustedScore).toBe(80);
    expect(goodAdaptive.difficultyAdjustedScore).toBeGreaterThan(
      solidBaseline.difficultyAdjustedScore
    );
    expect(eliteAdaptive.difficultyAdjustedScore).toBeGreaterThanOrEqual(92);
    expect(eliteAdaptive.difficultyAdjustedScore).toBeGreaterThan(
      goodAdaptive.difficultyAdjustedScore
    );
  });
});
