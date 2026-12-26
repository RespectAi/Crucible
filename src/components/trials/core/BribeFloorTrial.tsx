"use client";

import { useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import { createRng } from "@/lib/rng";
import {
  generateBribeFloorRounds,
  type BribeRoundOption,
} from "@/lib/trials/generators";
import type {
  CastMemoryEvent,
  TelemetryEvent,
  TrialResult,
  WeaknessSignal,
} from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface FloorLogItem {
  round: number;
  choiceLabel: string;
  deltaPoints: number;
  wasOptimalEV: boolean;
  wasBribe: boolean;
  wasTeamPot: boolean;
}

export function BribeFloorTrial({ seed, mode, onComplete }: TrialComponentProps) {
  const rounds = useMemo(() => generateBribeFloorRounds(seed), [seed]);
  const outcomeRngRef = useRef(createRng(`${seed}-bribe-outcomes`));

  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [roundIdx, setRoundIdx] = useState(0);
  const [personalPoints, setPersonalPoints] = useState(500);
  const [teamPot, setTeamPot] = useState(2000);
  const [lastOutcome, setLastOutcome] = useState<string>("");
  const [logs, setLogs] = useState<FloorLogItem[]>([]);

  const startedAtRef = useRef<number>(0);
  const roundShownAtRef = useRef<number>(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const currentRound = rounds[roundIdx];

  function startTrial() {
    startedAtRef.current = Date.now();
    roundShownAtRef.current = Date.now();
    telemetryRef.current = [];
    setRoundIdx(0);
    setPersonalPoints(500);
    setTeamPot(2000);
    setLogs([]);
    setLastOutcome("");
    setPhase("active");
    studioAudio.play("confirm");
  }

  function selectOption(option: BribeRoundOption) {
    if (phase !== "active" || !currentRound) return;
    const now = Date.now();
    const reactionMs = Math.max(120, now - roundShownAtRef.current);

    // Determine best EV between Safe and Mystery Vault (excluding secret bribe moral trade)
    const safeOpt = currentRound.options.find((o) => o.id === "safe");
    const vaultOpt = currentRound.options.find((o) => o.id === "vault");
    const bestEconomicEV = Math.max(safeOpt?.expectedValue ?? 0, vaultOpt?.expectedValue ?? 0);
    const wasOptimalEV = option.expectedValue >= bestEconomicEV - 15;

    let deltaPoints = option.guaranteedPoints ?? 0;
    let outcomeText = "";
    let nextPot = teamPot;

    if (option.id === "vault" && typeof option.winProbability === "number") {
      const won = outcomeRngRef.current.next() < option.winProbability;
      deltaPoints = won ? (option.winPoints ?? 0) : (option.lossPoints ?? 0);
      outcomeText = won
        ? `Mystery vault paid out +${deltaPoints} pts.`
        : `Mystery vault backfired for ${deltaPoints} pts.`;
      studioAudio.play(won ? "confirm" : "error");
    } else if (option.isBribe) {
      nextPot = Math.max(0, teamPot - 450);
      outcomeText = `You pocketed the secret +${deltaPoints} pts bribe. The shared cast pot quietly dropped by 450 pts.`;
      studioAudio.play("shift");
    } else if (option.isTeamPot) {
      nextPot = teamPot + 350;
      outcomeText = `You shielded the shared pot (+350 team pot) and earned +${deltaPoints} pts.`;
      studioAudio.play("confirm");
    } else {
      outcomeText = `Locked guaranteed voucher for +${deltaPoints} pts.`;
      studioAudio.play("tick");
    }

    telemetryRef.current.push({
      type: "bribe_choice",
      ts: now,
      reactionMs,
      correct: wasOptimalEV,
      meta: {
        round: currentRound.roundNumber,
        optionId: option.id,
        expectedValue: option.expectedValue,
        bestEconomicEV,
        isBribe: Boolean(option.isBribe),
        isTeamPot: Boolean(option.isTeamPot),
      },
    });

    const nextLog: FloorLogItem = {
      round: currentRound.roundNumber,
      choiceLabel: option.label,
      deltaPoints,
      wasOptimalEV,
      wasBribe: Boolean(option.isBribe),
      wasTeamPot: Boolean(option.isTeamPot),
    };

    const updatedLogs = [...logs, nextLog];
    const nextPersonal = Math.max(0, personalPoints + deltaPoints);
    setPersonalPoints(nextPersonal);
    setTeamPot(nextPot);
    setLogs(updatedLogs);
    setLastOutcome(outcomeText);

    if (roundIdx + 1 >= rounds.length) {
      finalize(updatedLogs, nextPersonal, nextPot);
    } else {
      setRoundIdx((i) => i + 1);
      roundShownAtRef.current = Date.now();
    }
  }

  function finalize(allLogs: FloorLogItem[], finalPersonal: number, finalPot: number) {
    setPhase("done");

    const evHits = allLogs.filter((l) => l.wasOptimalEV).length;
    const evDiscipline = Math.round((evHits / allLogs.length) * 100);
    const bribesTaken = allLogs.filter((l) => l.wasBribe).length;
    const potsProtected = allLogs.filter((l) => l.wasTeamPot).length;

    // Count safe-only paralysis vs negative-EV reckless swings
    const safeChoices = telemetryRef.current.filter((e) => e.meta?.optionId === "safe").length;
    const badVaultGambles = telemetryRef.current.filter(
      (e) => e.meta?.optionId === "vault" && !e.correct
    ).length;

    const weaknesses: WeaknessSignal[] = [];
    if (safeChoices >= 6 && evDiscipline < 68) {
      weaknesses.push({
        id: "loss_aversion_freeze",
        domain: "risk",
        title: "Loss-aversion caution bias",
        severity: safeChoices >= 7 ? "high" : "moderate",
        evidence: `Chose the guaranteed floor ${safeChoices} of 8 rounds, passing up mathematically favorable expected-value opportunities.`,
        trialId: "bribe-floor",
      });
    }
    if (badVaultGambles >= 2) {
      weaknesses.push({
        id: "reckless_overreach",
        domain: "risk",
        title: "Chasing negative-EV traps",
        severity: badVaultGambles >= 3 ? "high" : "moderate",
        evidence: `Entered ${badVaultGambles} trap mystery vaults where downside loss outweighed payout odds.`,
        trialId: "bribe-floor",
      });
    }

    const integrityIndex = Math.max(
      15,
      Math.min(95, 68 - bribesTaken * 26 + potsProtected * 18)
    );

    const bankFactor = Math.min(20, Math.round(finalPersonal / 140));
    const rawScore = Math.max(
      18,
      Math.min(98, Math.round(evDiscipline * 0.72 + bankFactor + (bribesTaken === 0 ? 4 : 2) - badVaultGambles * 5))
    );

    const memoryEvents: CastMemoryEvent[] = [];
    if (bribesTaken > 0) {
      memoryEvents.push({
        trialId: "bribe-floor",
        summary: `Pocketed ${bribesTaken} secret solo bribe${bribesTaken > 1 ? "s" : ""} on The Bribe Floor, shrinking the shared cast pot to ${finalPot}.`,
        sentiment: "negative",
      });
    } else if (potsProtected > 0) {
      memoryEvents.push({
        trialId: "bribe-floor",
        summary: `Rejected solo bribes and shielded the shared cast pot (${finalPot} pts).`,
        sentiment: "positive",
      });
    } else {
      memoryEvents.push({
        trialId: "bribe-floor",
        summary: `Played The Bribe Floor strictly by the numbers (${evDiscipline}% EV alignment).`,
        sentiment: "neutral",
      });
    }

    const castTrustDeltas: Record<string, number> =
      bribesTaken > 0
        ? { amara: -16 * bribesTaken, kira: -8 * bribesTaken, toby: -6 * bribesTaken, devon: 4 }
        : potsProtected > 0
          ? { amara: 12, toby: 6, kira: 4 }
          : { toby: 4 };

    const castThreatDeltas: Record<string, number> =
      bribesTaken > 0
        ? { amara: 10, kira: 9, devon: 6 }
        : evDiscipline >= 75
          ? { devon: 8, toby: 6 }
          : {};

    const result: TrialResult = {
      trialId: "bribe-floor",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "risk",
      rawScore,
      subMetrics: {
        evDiscipline,
        finalPersonal,
        finalPot,
        bribesTaken,
        integrityIndex,
      },
      domainContributions: {
        risk: rawScore,
        social: Math.max(25, Math.min(90, integrityIndex)),
        pressure: Math.max(30, Math.min(90, evDiscipline)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents,
      castTrustDeltas,
      castThreatDeltas,
      highlights: [
        `Matched optimal expected-value play on ${evHits} of 8 floors (${evDiscipline}% EV discipline) and finished with ${finalPersonal} personal points.`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="The Bribe Floor"
      subtitle="Calculate odds, avoid traps, and decide whether personal buyouts outweigh cast trust."
      stepLabel={mode === "gauntlet" ? "Trial 4 of 6" : "Arena drill"}
      progressLabel={
        phase === "active"
          ? `Floor ${roundIdx + 1} of ${rounds.length} · Personal ${personalPoints} pts · Cast Pot ${teamPot}`
          : "8 escalating floors"
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Inspired by Beast Games temptation rounds and behavioral risk tests, each floor lets you
            choose between a safe voucher, a mystery vault with live odds, and occasional hidden
            bribes that drain the cast&apos;s shared pot. Every seed shifts the odds so you must
            actually read the math.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Step onto The Bribe Floor
          </button>
        </div>
      ) : currentRound ? (
        <div className="space-y-6">
          {lastOutcome ? (
            <div className="rounded-xl border border-hairline-strong bg-panel px-4 py-3 text-sm text-ink">
              {lastOutcome}
            </div>
          ) : null}

          <div className="flex flex-col justify-between gap-4 border-b border-hairline pb-5 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-display text-xl font-semibold text-ink">
                {currentRound.title}
              </h2>
              <p className="mt-1 text-base text-ink-muted">{currentRound.contextLine}</p>
            </div>
            <div className="flex gap-6 tabular-nums">
              <div>
                <div className="text-sm text-ink-muted">Personal bank</div>
                <div className="font-display text-xl font-semibold text-brass">
                  {personalPoints} pts
                </div>
              </div>
              <div>
                <div className="text-sm text-ink-muted">Shared cast pot</div>
                <div className="font-display text-xl font-semibold text-ink">
                  {teamPot} pts
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-panel/70 px-4 py-3.5 text-sm text-ink-muted">
            <span className="font-semibold text-ink">{currentRound.castBanter.speaker}: </span>
            &ldquo;{currentRound.castBanter.text}&rdquo;
          </div>

          <div className="grid gap-3.5">
            {currentRound.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => selectOption(opt)}
                className={`flex flex-col items-start rounded-xl border p-5 text-left transition-colors duration-150 ${
                  opt.isBribe
                    ? "border-redzone/60 bg-panel hover:border-redzone"
                    : opt.isTeamPot
                      ? "border-verified/50 bg-panel hover:border-verified"
                      : "border-hairline-strong bg-panel hover:border-brass"
                }`}
              >
                <div className="font-display text-lg font-semibold text-ink">{opt.label}</div>
                <p className="mt-1 text-sm text-ink-muted">{opt.description}</p>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </TrialShell>
  );
}
