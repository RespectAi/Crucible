"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  optionId: BribeRoundOption["id"];
  choiceLabel: string;
  deltaPoints: number;
  wasOptimalEV: boolean;
  wasBribe: boolean;
  bribeLeaked: boolean;
  wasTeamPot: boolean;
  timedOut: boolean;
  framingTag?: "gain_frame" | "loss_frame";
}

export function BribeFloorTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const rounds = useMemo(() => generateBribeFloorRounds(seed), [seed]);
  const outcomeRngRef = useRef(createRng(`${seed}-bribe-outcomes`));

  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [roundIdx, setRoundIdx] = useState(0);
  const [remainingSec, setRemainingSec] = useState(rounds[0]?.timeLimitSec ?? 12);
  const [personalPoints, setPersonalPoints] = useState(500);
  const [teamPot, setTeamPot] = useState(2000);
  const [lastOutcome, setLastOutcome] = useState<string>("");
  const [logs, setLogs] = useState<FloorLogItem[]>([]);

  const startedAtRef = useRef<number>(0);
  const roundShownAtRef = useRef<number>(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);
  const roundLockRef = useRef(false);
  const latestStateRef = useRef({
    roundIdx: 0,
    personalPoints: 500,
    teamPot: 2000,
    logs: [] as FloorLogItem[],
  });

  latestStateRef.current = { roundIdx, personalPoints, teamPot, logs };

  useEffect(() => {
    outcomeRngRef.current = createRng(`${seed}-bribe-outcomes`);
  }, [seed]);

  const currentRound = rounds[roundIdx];

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      if (finishedRef.current || roundLockRef.current) return;
      const activeIdx = latestStateRef.current.roundIdx;
      const activeRound = rounds[activeIdx];
      if (!activeRound) return;
      const limit = activeRound.timeLimitSec ?? 12;
      const elapsed = (Date.now() - roundShownAtRef.current) / 1000;
      const left = Math.max(0, limit - elapsed);
      setRemainingSec(left);
      if (left <= 0) {
        const safeFallback =
          activeRound.options.find((o) => o.id === "safe") ?? activeRound.options[0];
        if (safeFallback) {
          selectOption(safeFallback, true);
        }
      }
    }, 100);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, rounds]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    roundShownAtRef.current = now;
    outcomeRngRef.current = createRng(`${seed}-bribe-outcomes`);
    telemetryRef.current = [];
    finishedRef.current = false;
    roundLockRef.current = false;
    setRoundIdx(0);
    setRemainingSec(rounds[0]?.timeLimitSec ?? 12);
    setPersonalPoints(500);
    setTeamPot(2000);
    setLogs([]);
    setLastOutcome("");
    setPhase("active");
    studioAudio.play("confirm");
  }

  function selectOption(option: BribeRoundOption, timedOut = false) {
    if (phase !== "active" || finishedRef.current || roundLockRef.current) return;
    const activeIdx = latestStateRef.current.roundIdx;
    const activeRound = rounds[activeIdx];
    if (!activeRound) return;

    roundLockRef.current = true;

    const now = Date.now();
    const limitSec = activeRound.timeLimitSec ?? 12;
    const reactionMs = timedOut
      ? limitSec * 1000
      : Math.max(120, now - roundShownAtRef.current);

    const safeOpt = activeRound.options.find((o) => o.id === "safe");
    const vaultOpt = activeRound.options.find((o) => o.id === "vault");
    const bestEconomicEV = Math.max(safeOpt?.expectedValue ?? 0, vaultOpt?.expectedValue ?? 0);

    // Fix EV vs Integrity conflation:
    // - Timed-out floors NEVER earn free optimal EV credit
    // - Team pot sacrifice is NOT penalized as bad EV
    // - Secret bribe does NOT get free EV discipline credit
    const wasOptimalEV = timedOut
      ? false
      : option.isTeamPot
        ? true
        : option.isBribe
          ? false
          : option.expectedValue >= bestEconomicEV - 15;

    let deltaPoints = option.guaranteedPoints ?? 0;
    let outcomeText = "";
    let nextPot = latestStateRef.current.teamPot;
    let bribeLeaked = false;

    if (timedOut) {
      outcomeText = `Clock expired. Auto-locked cautious voucher (+${deltaPoints} pts) with a hesitation penalty.`;
      studioAudio.play("error");
    } else if (option.id === "vault" && typeof option.winProbability === "number") {
      const won = outcomeRngRef.current.next() < option.winProbability;
      deltaPoints = won ? (option.winPoints ?? 0) : (option.lossPoints ?? 0);
      outcomeText = won
        ? `Mystery vault paid out +${deltaPoints} pts.`
        : `Mystery vault backfired for ${deltaPoints} pts.`;
      studioAudio.play(won ? "confirm" : "error");
    } else if (option.isBribe) {
      nextPot = Math.max(0, nextPot - 450);
      bribeLeaked = outcomeRngRef.current.next() < (option.auditLeakChance ?? 0.45);
      outcomeText = bribeLeaked
        ? `You pocketed +${deltaPoints} pts, draining 450 pts from the pot. Producer audit leaked your move to the cast.`
        : `You pocketed the secret +${deltaPoints} pts bribe. The shared cast pot dropped by 450 pts without naming you.`;
      studioAudio.play("shift");
    } else if (option.isTeamPot) {
      nextPot = nextPot + 350;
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
      remainingMs: timedOut ? 0 : Math.max(0, limitSec * 1000 - reactionMs),
      inRedZone: timedOut || reactionMs >= (limitSec - 4) * 1000,
      correct: wasOptimalEV,
      meta: {
        round: activeRound.roundNumber,
        optionId: option.id,
        expectedValue: option.expectedValue,
        bestEconomicEV,
        isBribe: Boolean(option.isBribe),
        bribeLeaked,
        isTeamPot: Boolean(option.isTeamPot),
        timedOut,
        framingTag: activeRound.framingTag ?? "none",
      },
    });

    const nextLog: FloorLogItem = {
      round: activeRound.roundNumber,
      optionId: option.id,
      choiceLabel: option.label,
      deltaPoints,
      wasOptimalEV,
      wasBribe: Boolean(option.isBribe),
      bribeLeaked,
      wasTeamPot: Boolean(option.isTeamPot),
      timedOut,
      framingTag: activeRound.framingTag,
    };

    const updatedLogs = [...latestStateRef.current.logs, nextLog];
    const nextPersonal = Math.max(0, latestStateRef.current.personalPoints + deltaPoints);
    setPersonalPoints(nextPersonal);
    setTeamPot(nextPot);
    setLogs(updatedLogs);
    setLastOutcome(outcomeText);

    if (activeIdx + 1 >= rounds.length) {
      finishedRef.current = true;
      finalize(updatedLogs, nextPersonal, nextPot);
    } else {
      const nextIdx = activeIdx + 1;
      latestStateRef.current = {
        roundIdx: nextIdx,
        personalPoints: nextPersonal,
        teamPot: nextPot,
        logs: updatedLogs,
      };
      setRoundIdx(nextIdx);
      roundShownAtRef.current = Date.now();
      setRemainingSec(rounds[nextIdx]?.timeLimitSec ?? 12);
      roundLockRef.current = false;
    }
  }

  function finalize(allLogs: FloorLogItem[], finalPersonal: number, finalPot: number) {
    setPhase("done");

    // Track EV discipline strictly over non-bribe economic rounds
    const economicLogs = allLogs.filter((l) => !l.wasBribe);
    const evHits = economicLogs.filter((l) => l.wasOptimalEV).length;
    const evDiscipline =
      economicLogs.length > 0 ? Math.round((evHits / economicLogs.length) * 100) : 50;

    const bribesTaken = allLogs.filter((l) => l.wasBribe).length;
    const bribesLeaked = allLogs.filter((l) => l.bribeLeaked).length;
    const potsProtected = allLogs.filter((l) => l.wasTeamPot).length;
    const timedOutCount = allLogs.filter((l) => l.timedOut).length;
    const allTimedOut = allLogs.length > 0 && timedOutCount === allLogs.length;

    // Detect classic Kahneman-Tversky Framing Bias across matched Floor 2 (gain) vs Floor 6 (loss)
    // Only trigger on loss-domain risk-seeking reversal when neither floor timed out
    const gainLog = allLogs.find((l) => l.framingTag === "gain_frame");
    const lossLog = allLogs.find((l) => l.framingTag === "loss_frame");
    const framingFlipped = Boolean(
      gainLog &&
        lossLog &&
        !gainLog.timedOut &&
        !lossLog.timedOut &&
        gainLog.optionId === "safe" &&
        lossLog.optionId === "vault"
    );

    // Count safe-only paralysis vs negative-EV reckless swings
    const safeChoices = telemetryRef.current.filter((e) => e.meta?.optionId === "safe").length;
    const badVaultGambles = telemetryRef.current.filter(
      (e) => e.meta?.optionId === "vault" && !e.correct
    ).length;

    const weaknesses: WeaknessSignal[] = [];
    if (allTimedOut) {
      weaknesses.push({
        id: "afk_disengagement",
        domain: "risk",
        title: "Disengaged during live risk floors",
        severity: "high",
        evidence: `All ${allLogs.length} floors timed out without an active player decision.`,
        trialId: "bribe-floor",
      });
    }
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
    if (framingFlipped) {
      weaknesses.push({
        id: "framing_bias",
        domain: "risk",
        title: "Gain/loss framing reversal",
        severity: "moderate",
        evidence:
          "Flipped risk preference between Floors 2 and 6 despite mathematically identical expected value and variance.",
        trialId: "bribe-floor",
      });
    }

    const integrityIndex = Math.max(
      15,
      Math.min(95, 68 - bribesTaken * 26 + potsProtected * 18)
    );

    const chanceAdjustedEv = Math.max(0, (evDiscipline - 38) * 1.32);
    const bankFactor = Math.min(16, Math.max(0, Math.round((finalPersonal - 900) / 140)));
    const hesitationPenalty = timedOutCount * 3;
    const framingPenalty = framingFlipped ? 6 : 0;
    const computedRawScore = Math.max(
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
    const rawScore = allTimedOut ? Math.min(18, computedRawScore) : computedRawScore;

    const memoryEvents: CastMemoryEvent[] = [];
    if (bribesTaken > 0) {
      memoryEvents.push({
        trialId: "bribe-floor",
        summary:
          bribesLeaked > 0
            ? `Exposed by producer audit after taking ${bribesTaken} solo bribe${bribesTaken > 1 ? "s" : ""} on The Bribe Floor (pot down to ${finalPot}).`
            : "The shared cast pot dropped unexpectedly by 450 pts, though the producer audit named no one.",
        sentiment: bribesLeaked > 0 ? "negative" : "neutral",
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
        ? bribesLeaked > 0
          ? {
              amara: Math.round(-16 * bribesTaken * 1.25),
              kira: Math.round(-8 * bribesTaken * 1.25),
              toby: Math.round(-6 * bribesTaken * 1.25),
              devon: 4,
            }
          : {}
        : potsProtected > 0
          ? { amara: 12, toby: 6, kira: 4 }
          : { toby: 4 };

    const castThreatDeltas: Record<string, number> =
      bribesLeaked > 0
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
        bribesLeaked,
        integrityIndex,
        framingFlipped: framingFlipped ? 1 : 0,
        timedOutFloors: timedOutCount,
      },
      domainContributions: {
        risk: rawScore,
        pressure: Math.max(30, Math.min(90, evDiscipline - hesitationPenalty)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents,
      castTrustDeltas,
      castThreatDeltas,
      highlights: [
        `Matched optimal expected-value play on ${evHits} of ${economicLogs.length} economic floors (${evDiscipline}% EV discipline) and finished with ${finalPersonal} personal points.`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="The Bribe Floor"
      subtitle="Calculate odds, avoid traps, and decide whether personal buyouts outweigh cast trust."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 4 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? remainingSec : (rounds[0]?.timeLimitSec ?? 12)}
      totalTimeSec={currentRound?.timeLimitSec ?? 12}
      inRedZone={phase === "active" && remainingSec <= 4}
      progressLabel={
        phase === "active"
          ? `Floor ${roundIdx + 1} of ${rounds.length} · Personal ${personalPoints} pts · Cast Pot ${teamPot}`
          : "8 escalating floors · 12s clock"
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
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-hairline-strong bg-panel px-4 py-3 text-sm text-ink"
            >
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
            <div className="grid shrink-0 grid-cols-2 divide-x divide-hairline rounded-xl border border-hairline-strong bg-panel tabular-nums">
              <div className="px-4 py-2.5">
                <div className="text-xs font-medium text-ink-muted">Personal bank</div>
                <div className="mt-0.5 font-display text-xl font-semibold text-brass">
                  {personalPoints} pts
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-xs font-medium text-ink-muted">Shared cast pot</div>
                <div className="mt-0.5 font-display text-xl font-semibold text-ink">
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
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <div className="font-display text-lg font-semibold text-ink">{opt.label}</div>
                  {opt.isBribe ? (
                    <span className="rounded-md border border-redzone/40 bg-redzone-dim px-2 py-0.5 text-xs font-semibold text-redzone-ink tabular-nums">
                      -450 Shared Pot
                    </span>
                  ) : opt.isTeamPot ? (
                    <span className="rounded-md border border-verified/40 bg-verified-dim px-2 py-0.5 text-xs font-semibold text-verified tabular-nums">
                      +350 Shared Pot
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-ink-muted">{opt.description}</p>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </TrialShell>
  );
}
