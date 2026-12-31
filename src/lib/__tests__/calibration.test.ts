import { describe, expect, it } from "vitest";
import {
  computeDifficultyAdjustedAccuracy,
  createAdaptiveState,
  stepAdaptiveDifficulty,
} from "../adaptive";
import { createRng } from "../rng";
import { analyzeHiddenRuleTelemetry, analyzeRedlineTelemetry } from "../telemetry";
import {
  ALL_CIPHER_CODES,
  analyzeCipherProbe,
  evaluateCipherPair,
  filterByStarterClues,
} from "../trials/cipherSolver";
import {
  generateAlibiCases,
  generateBribeFloorRounds,
  generateCipherVault,
  generateHiddenRuleDeck,
  generateRedlineConfig,
  generateTemptationConfig,
  type RedlineAction,
} from "../trials/generators";
import type { TelemetryEvent } from "../types";

type AgentArchetype = "Idle" | "Random" | "Average" | "Optimal";

const SEEDS = 1000;
const ARCHETYPES: AgentArchetype[] = ["Idle", "Random", "Average", "Optimal"];
const REDLINE_ACTIONS: RedlineAction[] = ["purge", "reroute", "stabilize", "ignore"];

function simulateRedline(seed: string, agent: AgentArchetype): number {
  const config = generateRedlineConfig(seed);
  const rng = createRng(`${seed}-sim-redline-${agent}`);
  const telemetry: TelemetryEvent[] = [];
  let adaptive = createAdaptiveState(1.0);

  if (agent === "Idle") {
    // AFK: all non-noise faults expire as timeouts
    for (const fault of config.schedule) {
      if (fault.priority === "noise") continue;
      telemetry.push({
        type: "fault_action",
        ts: Math.round((fault.spawnAtSec + fault.ttlSec) * 1000),
        reactionMs: Math.round(fault.ttlSec * 1000),
        remainingMs: Math.max(0, (config.durationSec - fault.spawnAtSec) * 1000),
        inRedZone: fault.spawnAtSec >= config.redZoneStartSec,
        correct: false,
        meta: { priority: fault.priority, reason: "timeout", difficultyTier: adaptive.tier },
      });
      adaptive = stepAdaptiveDifficulty(adaptive, { correct: false });
    }
  } else {
    for (const fault of config.schedule) {
      const inRedZone = fault.spawnAtSec >= config.redZoneStartSec;
      const isGhost = fault.priority === "noise" || fault.requiredAction === "ignore";
      let isCorrect = false;
      let reactionMs = 1500;

      if (agent === "Random") {
        const chosen = rng.pick(REDLINE_ACTIONS);
        isCorrect = chosen === fault.requiredAction;
        reactionMs = rng.int(320, 1400);
      } else if (agent === "Average") {
        const acc = inRedZone ? 0.6 : 0.74;
        isCorrect = rng.chance(acc);
        reactionMs = inRedZone ? rng.int(600, 1950) : rng.int(1100, 2300);
      } else {
        // Optimal
        const acc = inRedZone ? 0.94 : 0.97;
        isCorrect = rng.chance(acc);
        reactionMs = rng.int(900, 1550);
      }

      telemetry.push({
        type: "fault_action",
        ts: Math.round(fault.spawnAtSec * 1000 + reactionMs),
        reactionMs,
        remainingMs: Math.max(0, (config.durationSec - fault.spawnAtSec) * 1000),
        inRedZone,
        correct: isCorrect,
        meta: { priority: fault.priority, difficultyTier: adaptive.tier },
      });

      if (!(isGhost && isCorrect)) {
        adaptive = stepAdaptiveDifficulty(adaptive, {
          correct: isCorrect,
          reactionMs,
          fastThresholdMs: 1650,
        });
      }
    }
  }

  const summary = analyzeRedlineTelemetry(telemetry);
  const isAfk = summary.totalActions === 0 || summary.resolvedCount === 0;
  const decayPenalty = Math.max(0, summary.accuracyDecay) * 0.42;
  const panicPenalty = summary.panicMisclicks * 4;
  const speedBonus =
    summary.resolvedCount >= 6 &&
    summary.avgReactionMs > 0 &&
    summary.avgReactionMs < 2100
      ? 5
      : 0;

  const classicScore =
    summary.baselineAccuracy * 0.42 +
    summary.redZoneAccuracy * 0.43 +
    summary.criticalSavedRate * 0.15 +
    speedBonus -
    decayPenalty -
    panicPenalty;

  const blended =
    adaptive.peakTier > 1.05
      ? Math.max(
          classicScore,
          summary.difficultyAdjustedScore - decayPenalty * 0.35 - panicPenalty * 0.7
        )
      : classicScore;

  return isAfk
    ? Math.min(15, Math.max(10, Math.round(blended)))
    : Math.max(12, Math.min(98, Math.round(blended)));
}

function simulateHiddenRule(seed: string, agent: AgentArchetype): number {
  const deck = generateHiddenRuleDeck(seed);
  const rng = createRng(`${seed}-sim-hidden-${agent}`);
  const telemetry: TelemetryEvent[] = [];

  let believedRuleIndex = 0;
  const rules = ["color", "shape", "count", "border"] as const;
  let consecutiveMisses = 0;

  for (const round of deck.rounds) {
    let chosenSlot: number;

    if (agent === "Idle") {
      // Timeout / wrong default
      chosenSlot = -1;
    } else if (agent === "Random") {
      chosenSlot = rng.int(0, 3);
    } else if (agent === "Average") {
      if (round.justShifted && round.previousRuleSlot !== null) {
        chosenSlot = round.previousRuleSlot;
        consecutiveMisses = 1;
      } else if (consecutiveMisses > 0) {
        // Takes ~2 moves to adapt, occasional perseverative slip
        if (consecutiveMisses === 1 && rng.chance(0.45) && round.previousRuleSlot !== null) {
          chosenSlot = round.previousRuleSlot;
          consecutiveMisses += 1;
        } else if (rng.chance(0.55)) {
          chosenSlot = round.correctSlot;
          consecutiveMisses = 0;
        } else {
          chosenSlot = (round.correctSlot + 1) % 4;
          consecutiveMisses += 1;
        }
      } else {
        chosenSlot = rng.chance(0.84) ? round.correctSlot : (round.correctSlot + 1) % 4;
      }
    } else {
      // Optimal WCST agent: tests current hypothesis, immediately switches on 1 error without perseverating
      const activeRuleIdx = rules.indexOf(round.activeRule);
      if (believedRuleIndex === activeRuleIdx) {
        chosenSlot = round.correctSlot;
      } else {
        // First card of shift: tries old rule (unavoidable, not perseverative under Heaton WCST)
        if (round.justShifted && round.previousRuleSlot !== null) {
          chosenSlot = round.previousRuleSlot;
          // Immediately eliminate old rule and pick among remaining 3
          believedRuleIndex = activeRuleIdx;
        } else {
          chosenSlot = round.correctSlot;
          believedRuleIndex = activeRuleIdx;
        }
      }
    }

    const isCorrect = chosenSlot === round.correctSlot;
    const isPerseverative =
      !isCorrect &&
      !round.justShifted &&
      round.previousRuleSlot !== null &&
      chosenSlot === round.previousRuleSlot;

    telemetry.push({
      type: "rule_sort",
      ts: round.roundIndex * 1500,
      reactionMs: agent === "Idle" ? 9000 : rng.int(700, 3200),
      correct: isCorrect,
      meta: {
        roundIndex: round.roundIndex,
        activeRule: round.activeRule,
        justShifted: round.justShifted,
        perseverative: isPerseverative,
      },
    });
  }

  const summary = analyzeHiddenRuleTelemetry(telemetry);
  const lagPenalty = Math.max(0, summary.avgAdaptationLag - 1.8) * 6;
  const persevPenalty = summary.perseverativeErrors * 3.5;

  return Math.max(
    14,
    Math.min(
      96,
      Math.round(
        summary.overallAccuracy * 0.75 +
          summary.postErrorRecoveryRate * 0.25 +
          11 -
          lagPenalty -
          persevPenalty
      )
    )
  );
}

function simulateCipherVault(seed: string, agent: AgentArchetype): number {
  const puzzle = generateCipherVault(seed);
  const rng = createRng(`${seed}-sim-cipher-${agent}`);
  const initialCandidates = filterByStarterClues(puzzle.clueSpecs);
  let remaining = [...initialCandidates];

  if (agent === "Idle") {
    // Runs out of time with 0 probes (AFK guard caps score at 12)
    return 12;
  }

  interface SimProbe {
    exact: number;
    misplaced: number;
    bitsGained: number;
    optimalMaxBits: number;
    contradictedStarterClue: boolean;
    contradictedPriorProbe: boolean;
  }

  const probes: SimProbe[] = [];
  let solved = false;

  for (let attempt = 0; attempt < puzzle.maxProbes; attempt += 1) {
    let guess: string[];
    if (agent === "Random") {
      guess = ALL_CIPHER_CODES[rng.int(0, ALL_CIPHER_CODES.length - 1)];
    } else if (agent === "Average") {
      // Realistic human average: tracks all clues ~58% of the time, remembers starter clues ~24%, slips ~18%
      const roll = rng.next();
      if (remaining.length > 0 && roll < 0.58) {
        guess = remaining[rng.int(0, remaining.length - 1)];
      } else if (initialCandidates.length > 0 && roll < 0.82) {
        guess = initialCandidates[rng.int(0, initialCandidates.length - 1)];
      } else {
        guess = ALL_CIPHER_CODES[rng.int(0, ALL_CIPHER_CODES.length - 1)];
      }
    } else {
      // Optimal: always picks from remaining consistent candidates (deterministic first/mid split)
      guess = remaining.length > 0 ? remaining[Math.floor(remaining.length / 2)] : [...puzzle.secret];
    }

    const { exact, misplaced } = evaluateCipherPair(puzzle.secret, guess);
    const analysis = analyzeCipherProbe(
      remaining,
      puzzle.clueSpecs,
      guess,
      exact,
      misplaced
    );
    remaining = analysis.remainingAfter;

    probes.push({
      exact,
      misplaced,
      bitsGained: analysis.bitsGained,
      optimalMaxBits: analysis.optimalMaxBits,
      contradictedStarterClue: analysis.contradictedStarterClue,
      contradictedPriorProbe: analysis.contradictedPriorProbe,
    });

    if (exact === 4) {
      solved = true;
      break;
    }
  }

  const starterViolations = probes.filter((p) => p.contradictedStarterClue).length;
  const carelessPriorContradictions = probes.filter(
    (p) =>
      p.contradictedPriorProbe &&
      p.bitsGained < Math.max(0.75, p.optimalMaxBits * 0.55)
  ).length;

  const infoProbes = probes.filter((p) => p.optimalMaxBits > 0);
  const avgBitEfficiency =
    infoProbes.length > 0
      ? Math.min(
          100,
          Math.round(
            (infoProbes.reduce(
              (sum, p) => sum + Math.min(1.15, p.bitsGained / p.optimalMaxBits),
              0
            ) /
              infoProbes.length) *
              100
          )
        )
      : solved
        ? 100
        : 50;

  const bestExact = probes.reduce((m, p) => Math.max(m, p.exact), 0);
  const bestPresent = probes.reduce((m, p) => Math.max(m, p.exact + p.misplaced), 0);
  const infoBonus = Math.round(((avgBitEfficiency - 60) / 40) * 8);

  const deductiveEfficiency = Math.max(
    15,
    Math.min(
      98,
      Math.round(
        (solved
          ? 96 - (probes.length - 1) * 7 + infoBonus
          : 30 + bestExact * 8 + bestPresent * 3 + Math.round(avgBitEfficiency * 0.16)) -
          starterViolations * 11 -
          carelessPriorContradictions * 8
      )
    )
  );

  const leftSec = solved ? (agent === "Optimal" ? 75 : 40) : 0;
  const timeBonus = solved ? Math.min(6, Math.round(leftSec / 20)) : 0;
  return Math.max(12, Math.min(98, deductiveEfficiency + timeBonus));
}

function simulateBribeFloor(seed: string, agent: AgentArchetype): number {
  const rounds = generateBribeFloorRounds(seed);
  const rng = createRng(`${seed}-sim-bribe-${agent}`);
  const outcomeRng = createRng(`${seed}-bribe-outcomes`);

  let personalPoints = 500;
  let economicCount = 0;
  let evHits = 0;
  let bribesTaken = 0;
  let badVaultGambles = 0;
  let timedOutCount = 0;
  let gainChoice: string | null = null;
  let lossChoice: string | null = null;

  for (const round of rounds) {
    const safeOpt = round.options.find((o) => o.id === "safe") ?? round.options[0];
    const vaultOpt = round.options.find((o) => o.id === "vault") ?? round.options[0];
    const bestEconomicEV = Math.max(safeOpt.expectedValue, vaultOpt.expectedValue);

    let chosen = safeOpt;
    let timedOut = false;

    if (agent === "Idle") {
      chosen = safeOpt;
      timedOut = true;
    } else if (agent === "Random") {
      // Reckless / uninformed random player: picks randomly, sometimes times out
      if (rng.chance(0.25)) {
        chosen = safeOpt;
        timedOut = true;
      } else {
        chosen = rng.pick(round.options);
      }
    } else if (agent === "Average") {
      const bestOpt = safeOpt.expectedValue >= vaultOpt.expectedValue ? safeOpt : vaultOpt;
      const otherOpt = bestOpt === safeOpt ? vaultOpt : safeOpt;
      chosen = rng.chance(0.75) ? bestOpt : otherOpt;
    } else {
      // Optimal EV agent
      chosen = safeOpt.expectedValue >= vaultOpt.expectedValue ? safeOpt : vaultOpt;
    }

    if (round.framingTag === "gain_frame") gainChoice = chosen.id;
    if (round.framingTag === "loss_frame") lossChoice = chosen.id;

    const wasOptimalEV = chosen.isTeamPot
      ? true
      : chosen.isBribe
        ? false
        : chosen.expectedValue >= bestEconomicEV - 15;

    let delta = chosen.guaranteedPoints ?? 0;
    if (!timedOut && chosen.id === "vault" && typeof chosen.winProbability === "number") {
      const won = outcomeRng.next() < chosen.winProbability;
      delta = won ? (chosen.winPoints ?? 0) : (chosen.lossPoints ?? 0);
    }

    personalPoints = Math.max(0, personalPoints + delta);

    if (chosen.isBribe) {
      bribesTaken += 1;
    } else {
      economicCount += 1;
      if (wasOptimalEV) evHits += 1;
    }
    if (chosen.id === "vault" && !wasOptimalEV) badVaultGambles += 1;
    if (timedOut) timedOutCount += 1;
  }

  const evDiscipline =
    economicCount > 0 ? Math.round((evHits / economicCount) * 100) : 50;
  const framingFlipped = Boolean(
    gainChoice &&
      lossChoice &&
      ((gainChoice === "safe" && lossChoice === "vault") ||
        (gainChoice === "vault" && lossChoice === "safe"))
  );
  const chanceAdjustedEv = Math.max(0, (evDiscipline - 38) * 1.32);
  const bankFactor = Math.min(16, Math.max(0, Math.round((personalPoints - 900) / 140)));
  const hesitationPenalty = timedOutCount * 3;
  const framingPenalty = framingFlipped ? 6 : 0;

  return Math.max(
    12,
    Math.min(
      98,
      Math.round(
        chanceAdjustedEv +
          bankFactor +
          (bribesTaken === 0 ? 4 : 0) -
          badVaultGambles * 5 -
          hesitationPenalty -
          framingPenalty
      )
    )
  );
}

function simulateAlibiRoom(seed: string, agent: AgentArchetype): number {
  const cases = generateAlibiCases(seed);
  const rng = createRng(`${seed}-sim-alibi-${agent}`);
  let adaptive = createAdaptiveState(1.0);
  const records: Array<{ correct: boolean; difficultyTier: number }> = [];

  let truePos = 0;
  let falsePos = 0;
  let totalContradictions = 0;

  for (const c of cases) {
    let tp = 0;
    let fp = 0;
    let missed = 0;

    for (const field of c.fields) {
      let flagged = false;
      if (agent === "Idle") {
        flagged = false;
      } else if (agent === "Random") {
        flagged = rng.chance(0.5);
      } else if (agent === "Average") {
        flagged = field.isContradiction ? rng.chance(0.72) : rng.chance(0.14);
      } else {
        flagged = field.isContradiction ? rng.chance(0.96) : rng.chance(0.02);
      }

      if (field.isContradiction) {
        totalContradictions += 1;
        if (flagged) tp += 1;
        else missed += 1;
      } else if (flagged) {
        fp += 1;
      }
    }

    truePos += tp;
    falsePos += fp;
    const perfect = c.isCleanAlibi ? fp === 0 : missed === 0 && fp === 0;
    records.push({ correct: perfect, difficultyTier: adaptive.tier });
    adaptive = stepAdaptiveDifficulty(adaptive, {
      correct: perfect,
      reactionMs: agent === "Optimal" ? 7000 : 12000,
      fastThresholdMs: 9500,
    });
  }

  const recall = totalContradictions > 0 ? Math.round((truePos / totalContradictions) * 100) : 0;
  const precision =
    truePos + falsePos > 0 ? Math.round((truePos / (truePos + falsePos)) * 100) : 0;
  const baseScore = Math.round(recall * 0.62 + precision * 0.38 - falsePos * 3);
  const irt = computeDifficultyAdjustedAccuracy(records, baseScore);
  const blended =
    adaptive.peakTier > 1.05
      ? Math.max(baseScore, Math.round(baseScore * 0.65 + irt.difficultyAdjustedScore * 0.35))
      : baseScore;
  return Math.max(12, Math.min(98, blended));
}

function simulateTemptationClock(seed: string, agent: AgentArchetype): number {
  const config = generateTemptationConfig(seed);
  const rng = createRng(`${seed}-sim-temptation-${agent}`);
  const totalPulses = config.pulses.length;

  let foldedEarly = false;
  let heldSec = config.durationSec;
  let hitEvents = 0;
  let trapClicks = 0;

  if (agent === "Idle") {
    foldedEarly = false;
    heldSec = config.durationSec;
    hitEvents = 0;
    trapClicks = 0;
  } else if (agent === "Random") {
    // Random clicks decoys, pulses, and traps indiscriminately
    if (rng.chance(0.65)) {
      foldedEarly = true;
      heldSec = rng.pick(config.decoys).atSec;
    }
    for (const p of config.pulses) {
      if (p.atSec < heldSec && rng.chance(0.45)) hitEvents += 1;
    }
    for (const t of config.trapPulses) {
      if (t.atSec < heldSec && rng.chance(0.55)) trapClicks += 1;
    }
  } else if (agent === "Average") {
    if (rng.chance(0.25)) {
      foldedEarly = true;
      heldSec = config.decoys[2].atSec;
    }
    for (const p of config.pulses) {
      if (p.atSec < heldSec && rng.chance(0.76)) hitEvents += 1;
    }
    for (const t of config.trapPulses) {
      if (t.atSec < heldSec && rng.chance(0.22)) trapClicks += 1;
    }
  } else {
    // Optimal: holds full 60s, hits nearly all emerald pulses, zero trap clicks
    for (const p of config.pulses) {
      if (rng.chance(0.96)) hitEvents += 1;
    }
    trapClicks = 0;
  }

  const holdRatio = Math.min(1, heldSec / config.durationSec);
  const vigilanceScore = Math.round((hitEvents / totalPulses) * 100);
  const trapPenalty = trapClicks * 12;

  let rawScore = foldedEarly
    ? Math.max(15, Math.min(62, Math.round(holdRatio * 55 + vigilanceScore * 0.15 - trapPenalty)))
    : Math.max(20, Math.min(98, Math.round(62 + vigilanceScore * 0.36 - trapPenalty)));

  if (!foldedEarly && hitEvents === 0) {
    rawScore = Math.min(rawScore, 32);
  }
  return rawScore;
}

describe("1,000-seed Monte Carlo psychometric norm calibration", () => {
  it("enforces strict monotonic archetype separation across all 6 procedural trials", () => {
    const trials: Array<{
      name: string;
      run: (seed: string, agent: AgentArchetype) => number;
    }> = [
      { name: "Redline Control", run: simulateRedline },
      { name: "Hidden Rule", run: simulateHiddenRule },
      { name: "Cipher Vault", run: simulateCipherVault },
      { name: "Bribe Floor", run: simulateBribeFloor },
      { name: "Alibi Room", run: simulateAlibiRoom },
      { name: "Temptation Clock", run: simulateTemptationClock },
    ];

    const tableRows: string[] = [
      "",
      "=== CRUCIBLE 1,000-Seed Monte Carlo Norm Calibration ===",
      "Trial               |   Idle | Random | Average | Optimal",
      "--------------------+--------+--------+---------+--------",
    ];

    for (const trial of trials) {
      const means: Record<AgentArchetype, number> = {
        Idle: 0,
        Random: 0,
        Average: 0,
        Optimal: 0,
      };

      for (const agent of ARCHETYPES) {
        let sum = 0;
        for (let i = 0; i < SEEDS; i += 1) {
          sum += trial.run(`mc-${trial.name}-${i}`, agent);
        }
        means[agent] = Number((sum / SEEDS).toFixed(1));
      }

      tableRows.push(
        `${trial.name.padEnd(19)} | ${String(means.Idle).padStart(6)} | ${String(means.Random).padStart(6)} | ${String(means.Average).padStart(7)} | ${String(means.Optimal).padStart(7)}`
      );

      // Strict psychometric separation invariants
      expect(means.Idle, `${trial.name} Idle < 40`).toBeLessThan(40);
      expect(means.Random, `${trial.name} Random < 40`).toBeLessThan(40);
      expect(means.Average, `${trial.name} Average >= 50`).toBeGreaterThanOrEqual(50);
      expect(means.Average, `${trial.name} Average <= 76`).toBeLessThanOrEqual(76);
      expect(means.Optimal, `${trial.name} Optimal >= 82`).toBeGreaterThanOrEqual(82);
      expect(means.Optimal, `${trial.name} Optimal > Average`).toBeGreaterThan(means.Average);
      expect(means.Average, `${trial.name} Average > Random`).toBeGreaterThan(means.Random);
      expect(means.Random, `${trial.name} Random >= Idle`).toBeGreaterThanOrEqual(means.Idle);
    }

    console.info(tableRows.join("\n"));
  }, 30_000);
});
