import { describe, expect, it } from "vitest";
import {
  buildArenaDuelUrl,
  buildGauntletDuelUrl,
  parseChallengeParams,
} from "../challenge";
import type { CoreSkillDomain } from "../types";

describe("challenge URL builder & parser", () => {
  it("roundtrips Arena duel URLs cleanly", () => {
    const urlStr = buildArenaDuelUrl({
      origin: "https://crucible.studio",
      trialId: "alibi-room",
      seed: "ARENA-SEED_42",
      handle: "NovaPrime",
      score: 88.4,
    });

    const parsedUrl = new URL(urlStr);
    expect(parsedUrl.pathname).toBe("/arena/alibi-room");

    const params = parseChallengeParams(parsedUrl.searchParams);
    expect(params.seed).toBe("ARENA-SEED_42");
    expect(params.challengerHandle).toBe("NovaPrime");
    expect(params.challengerScore).toBe(88);
    expect(params.format).toBeNull();
  });

  it("roundtrips Gauntlet duel URLs with format, score vector, and focus weakness", () => {
    const coreScores: Record<CoreSkillDomain, number> = {
      pressure: 82,
      adaptability: 76,
      logic: 91,
      risk: 68,
      leadership: 74,
      social: 85,
    };

    const urlStr = buildGauntletDuelUrl({
      origin: "https://crucible.studio",
      seed: "SEASON_2026_PRO",
      format: "pro",
      handle: "KiraFan",
      coreScores,
    });

    const parsedUrl = new URL(urlStr);
    parsedUrl.searchParams.set("focus", "post_error_tilt");

    const params = parseChallengeParams(parsedUrl.searchParams);
    expect(params.seed).toBe("SEASON_2026_PRO");
    expect(params.format).toBe("pro");
    expect(params.challengerHandle).toBe("KiraFan");
    expect(params.challengerScore).toBe(79);
    expect(params.challengerCoreScores).toEqual(coreScores);
    expect(params.focusWeakness).toBe("post_error_tilt");
  });

  it("rejects invalid seeds, strips control characters from handles, and rejects out-of-range scores", () => {
    const shortSeed = parseChallengeParams(new URLSearchParams("seed=ab"));
    expect(shortSeed.seed).toBeNull();

    const badCharsSeed = parseChallengeParams(new URLSearchParams("seed=bad!seed"));
    expect(badCharsSeed.seed).toBeNull();

    const controlHandle = parseChallengeParams({
      from: "\u0000<script>Viper\u0007\u001F",
      score: "150",
      scores: "10,20,30,40,50,120",
      focus: "not_a_real_flag",
    });
    expect(controlHandle.challengerHandle).toBe("scriptViper");
    expect(controlHandle.challengerScore).toBeNull();
    expect(controlHandle.challengerCoreScores).toBeUndefined();
    expect(controlHandle.focusWeakness).toBeNull();

    const negativeScore = parseChallengeParams(new URLSearchParams("score=-5"));
    expect(negativeScore.challengerScore).toBeNull();

    // Builder clamps scores into [0, 100]
    const clampedUrl = buildArenaDuelUrl({
      origin: "https://crucible.studio",
      trialId: "cipher-vault",
      seed: "VALID-99",
      handle: "   ",
      score: 145,
    });
    const clampedParams = parseChallengeParams(new URL(clampedUrl).searchParams);
    expect(clampedParams.challengerScore).toBe(100);
    expect(clampedParams.challengerHandle).toBe("Contestant");
  });
});
