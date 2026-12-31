import { describe, expect, it } from "vitest";
import { createSeasonCast } from "../cast";
import {
  evaluateCipherGuess,
  generateAlibiCases,
  generateBribeFloorRounds,
  generateCipherVault,
  generateDoubleAgentScenario,
  generateHiddenRuleDeck,
  generateRedlineConfig,
  generateSequenceEcho,
  generateTemptationConfig,
} from "../trials/generators";
import { PRO_SEASON_TRIALS } from "../trials/registry";

describe("procedural trial generators", () => {
  it("generates distinct Redline protocol mappings across seeds", () => {
    const configs = ["s1", "s2", "s3", "s4", "s5", "s6"].map((s) => generateRedlineConfig(s));
    const signatures = new Set(
      configs.map((c) => c.protocolKey.map((k) => `${k.code}:${k.requiredAction}`).join("|"))
    );
    expect(signatures.size).toBeGreaterThan(1);
    expect(configs[0].schedule.length).toBeGreaterThan(10);
  });

  it("generates Hidden Rule decks with 24 unambiguous cards and 3 non-repeating shifts", () => {
    const deckA = generateHiddenRuleDeck("seed-a");
    const deckB = generateHiddenRuleDeck("seed-b");

    expect(deckA.rounds).toHaveLength(24);
    expect(deckA.shiftIndices).toHaveLength(3);

    // Every shift changes the active rule
    for (const shiftIdx of deckA.shiftIndices) {
      expect(deckA.rounds[shiftIdx].justShifted).toBe(true);
      expect(deckA.rounds[shiftIdx].activeRule).not.toBe(deckA.rounds[shiftIdx - 1].activeRule);
    }

    // Distinct rule order or shift timing across seeds
    const sigA = deckA.rounds.map((r) => `${r.activeRule}:${r.correctSlot}`).join(",");
    const sigB = deckB.rounds.map((r) => `${r.activeRule}:${r.correctSlot}`).join(",");
    expect(sigA).not.toBe(sigB);
  });

  it("generates solvable Cipher Vault codes with 4 unique symbols and exact evaluation", () => {
    const p1 = generateCipherVault("vault-1");
    const p2 = generateCipherVault("vault-2");

    expect(new Set(p1.secret).size).toBe(4);
    expect(p1.starterClues).toHaveLength(3);
    expect(p1.clueSpecs).toHaveLength(3);
    expect(p1.initialCandidateCount).toBeGreaterThan(0);
    expect(p1.initialCandidateCount).toBeLessThanOrEqual(360);
    expect(evaluateCipherGuess(p1.secret, p1.secret)).toEqual({ exact: 4, misplaced: 0 });

    const rotated = [p1.secret[1], p1.secret[2], p1.secret[3], p1.secret[0]];
    expect(evaluateCipherGuess(p1.secret, rotated)).toEqual({ exact: 0, misplaced: 4 });
    expect(p1.secret.join(",")).not.toBe(p2.secret.join(","));
  });

  it("generates 8 Bribe Floor rounds with dilemma splits on rounds 3, 5, 7 and framing pair on 2 & 6", () => {
    const rounds = generateBribeFloorRounds("bribe-seed-99");
    expect(rounds).toHaveLength(8);
    expect(rounds[2].options).toHaveLength(3);
    expect(rounds[4].options).toHaveLength(3);
    expect(rounds[6].options).toHaveLength(3);
    expect(rounds[1].framingTag).toBe("gain_frame");
    expect(rounds[5].framingTag).toBe("loss_frame");
  });

  it("generates valid Skill Arena procedural scenarios", () => {
    const echo = generateSequenceEcho("mem-1");
    expect(echo).toHaveLength(5);
    expect(echo[4].sequence).toHaveLength(7);

    const alibis = generateAlibiCases("obs-1");
    expect(alibis).toHaveLength(5);
    const cleanCases = alibis.filter((c) => c.isCleanAlibi);
    const dirtyCases = alibis.filter((c) => !c.isCleanAlibi);
    expect(cleanCases).toHaveLength(1);
    expect(dirtyCases).toHaveLength(4);
    expect(cleanCases[0].fields.filter((f) => f.isContradiction)).toHaveLength(0);
    for (const c of dirtyCases) {
      const contradictions = c.fields.filter((f) => f.isContradiction);
      expect(contradictions.length).toBeGreaterThanOrEqual(1);
    }

    const temp = generateTemptationConfig("pat-1");
    expect(temp.pulses).toHaveLength(4);
    expect(temp.trapPulses).toHaveLength(3);
    expect(temp.decoys).toHaveLength(4);

    const cast = createSeasonCast("da-cast");
    const da = generateDoubleAgentScenario("da-seed-1", cast);
    expect(da.timeLimitSec).toBe(300);
    expect(da.maxTurns).toBe(4);
    expect(da.targetScapegoat.id).not.toBe(da.sharpInterrogator.id);
    expect(PRO_SEASON_TRIALS).toHaveLength(8);
    expect(PRO_SEASON_TRIALS[6].id).toBe("impossible-constraints");
    expect(PRO_SEASON_TRIALS[7].id).toBe("double-agent");
  });
});
