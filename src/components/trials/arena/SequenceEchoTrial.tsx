"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  computeDifficultyAdjustedAccuracy,
  createAdaptiveState,
  stepAdaptiveDifficulty,
} from "@/lib/adaptive";
import { studioAudio } from "@/lib/audio";
import { createRng } from "@/lib/rng";
import { generateSequenceEcho } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type SubPhase = "briefing" | "watch" | "distractor" | "recall" | "done";

const DISTRACTOR_LIMIT_SEC = 12;
const RECALL_LIMIT_SEC = 20;

export function SequenceEchoTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const rounds = useMemo(() => generateSequenceEcho(seed), [seed]);
  const [phase, setPhase] = useState<SubPhase>("briefing");
  const [roundIdx, setRoundIdx] = useState(0);
  const [activeCell, setActiveCell] = useState<number | null>(null);
  const [userInput, setUserInput] = useState<number[]>([]);
  const [effectiveSequence, setEffectiveSequence] = useState<number[]>([]);
  const [remainingSec, setRemainingSec] = useState<number | undefined>(undefined);
  const [banner, setBanner] = useState("");

  const stageRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef(0);
  const phaseStartedAtRef = useRef(0);
  const recallStartedAtRef = useRef(0);
  const adaptiveRef = useRef(createAdaptiveState(1.0));
  const extRngRef = useRef(createRng(`${seed}-memory-ext`));
  const roundRecordsRef = useRef<Array<{ accuracy: number; difficultyTier: number; length: number }>>([]);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const distractorOkRef = useRef(0);
  const roundScoresRef = useRef<number[]>([]);
  const userInputRef = useRef<number[]>([]);
  const distractorHandledRef = useRef(false);
  const recallHandledRef = useRef(false);
  const finishedRef = useRef(false);

  const currentRound = rounds[roundIdx];
  const activeSeq =
    effectiveSequence.length > 0 ? effectiveSequence : (currentRound?.sequence ?? []);
  const activeSeqRef = useRef<number[]>(activeSeq);
  activeSeqRef.current = activeSeq;
  const roundIdxRef = useRef(roundIdx);
  roundIdxRef.current = roundIdx;

  function buildRoundSequence(idx: number): number[] {
    const base = rounds[idx]?.sequence ?? [];
    if (idx >= 3 && adaptiveRef.current.tier >= 1.25) {
      const rng = extRngRef.current;
      let extra = rng.int(0, 8);
      if (base.length > 0 && extra === base[base.length - 1]) {
        extra = (extra + rng.int(1, 7)) % 9;
      }
      return [...base, extra];
    }
    return base;
  }

  // Auto-center the full 3x3 tile board smoothly before flashing begins so the player never scrolls mid-beep
  useEffect(() => {
    if (phase !== "watch" && phase !== "recall") return;
    const frame = window.requestAnimationFrame(() => {
      const prefersReduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stageRef.current?.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "center",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [phase, roundIdx]);

  useEffect(() => {
    if (phase !== "watch" || !currentRound) return;
    let cancelled = false;
    const timers: number[] = [];

    // Give a clean 950ms lead-in so auto-centering settles completely before tile #1 lights up & beeps
    const seq = activeSeq;
    const tier = adaptiveRef.current.tier;
    const initialDelayMs = 950;
    const stepIntervalMs = Math.max(430, Math.min(740, Math.round(680 / Math.pow(tier, 0.55))));
    const flashDurationMs = Math.max(280, Math.min(470, Math.round(430 / Math.pow(tier, 0.5))));

    seq.forEach((cell, stepIdx) => {
      const startAt = initialDelayMs + stepIdx * stepIntervalMs;
      const t1 = window.setTimeout(() => {
        if (cancelled) return;
        setActiveCell(cell);
        studioAudio.play("tick");
      }, startAt);

      const t2 = window.setTimeout(() => {
        if (cancelled) return;
        setActiveCell(null);
      }, startAt + flashDurationMs);

      timers.push(t1, t2);
    });

    const endTimer = window.setTimeout(() => {
      if (!cancelled) {
        setActiveCell(null);
        distractorHandledRef.current = false;
        phaseStartedAtRef.current = Date.now();
        setRemainingSec(DISTRACTOR_LIMIT_SEC);
        setPhase("distractor");
      }
    }, initialDelayMs + seq.length * stepIntervalMs + 220);
    timers.push(endTimer);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [phase, currentRound, activeSeq]);

  useEffect(() => {
    if (phase !== "distractor" && phase !== "recall") return;
    const limitSec = phase === "distractor" ? DISTRACTOR_LIMIT_SEC : RECALL_LIMIT_SEC;
    const timer = window.setInterval(() => {
      const left = Math.max(0, limitSec - (Date.now() - phaseStartedAtRef.current) / 1000);
      setRemainingSec(left);
      if (left <= 0) {
        if (phase === "distractor") {
          handleDistractorTimeout();
        } else {
          handleRecallTimeout();
        }
      }
    }, 150);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, roundIdx]);

  function enterRecallPhase(seqLen: number) {
    recallHandledRef.current = false;
    userInputRef.current = [];
    setUserInput([]);
    const now = Date.now();
    recallStartedAtRef.current = now;
    phaseStartedAtRef.current = now;
    setRemainingSec(RECALL_LIMIT_SEC);
    setBanner(`Now reproduce the ${seqLen}-step sequence in exact order.`);
    setPhase("recall");
  }

  function startTrial() {
    startedAtRef.current = Date.now();
    adaptiveRef.current = createAdaptiveState(1.0);
    extRngRef.current = createRng(`${seed}-memory-ext`);
    roundRecordsRef.current = [];
    telemetryRef.current = [];
    distractorOkRef.current = 0;
    roundScoresRef.current = [];
    userInputRef.current = [];
    distractorHandledRef.current = false;
    recallHandledRef.current = false;
    finishedRef.current = false;
    setRoundIdx(0);
    setUserInput([]);
    setRemainingSec(undefined);
    setEffectiveSequence(rounds[0]?.sequence ?? []);
    setBanner("Focus on the centered grid. Sequence begins in a moment...");
    setPhase("watch");
  }

  function handleDistractorTimeout() {
    if (distractorHandledRef.current || finishedRef.current) return;
    const round = rounds[roundIdxRef.current];
    if (!round) return;
    distractorHandledRef.current = true;
    studioAudio.play("error");

    telemetryRef.current.push({
      type: "memory_distractor",
      ts: Date.now(),
      correct: false,
      meta: { round: round.roundNumber, difficultyTier: adaptiveRef.current.tier, timeout: true },
    });

    enterRecallPhase(activeSeqRef.current.length);
  }

  function answerDistractor(choice: number) {
    if (phase !== "distractor" || distractorHandledRef.current || finishedRef.current || !currentRound) {
      return;
    }
    distractorHandledRef.current = true;
    const ok = choice === currentRound.distractorAnswer;
    studioAudio.play(ok ? "confirm" : "error");
    if (ok) distractorOkRef.current += 1;

    telemetryRef.current.push({
      type: "memory_distractor",
      ts: Date.now(),
      correct: ok,
      meta: { round: currentRound.roundNumber, difficultyTier: adaptiveRef.current.tier },
    });

    enterRecallPhase(activeSeq.length);
  }

  function completeRecallRound(entered: number[], timedOut: boolean) {
    if (recallHandledRef.current || finishedRef.current) return;
    const idx = roundIdxRef.current;
    const round = rounds[idx];
    const seq = activeSeqRef.current;
    if (!round) return;
    recallHandledRef.current = true;

    let exactMatches = 0;
    for (let i = 0; i < seq.length; i += 1) {
      if (entered[i] === seq[i]) exactMatches += 1;
    }
    const accuracy = timedOut && entered.length < seq.length
      ? Math.round((exactMatches / seq.length) * 100)
      : Math.round((exactMatches / seq.length) * 100);
    const perfect = !timedOut && exactMatches === seq.length;
    const tierSnapshot = adaptiveRef.current.tier;
    const recallElapsedMs = Math.max(250, Date.now() - recallStartedAtRef.current);
    const avgStepMs = Math.round(recallElapsedMs / Math.max(1, seq.length));
    studioAudio.play(perfect ? (seq.length >= 5 ? "vault_unlock" : "confirm") : "error");

    telemetryRef.current.push({
      type: "memory_recall",
      ts: Date.now(),
      reactionMs: avgStepMs,
      correct: perfect,
      meta: {
        round: round.roundNumber,
        length: seq.length,
        accuracy,
        difficultyTier: tierSnapshot,
        avgStepMs,
        timeout: timedOut,
      },
    });

    roundRecordsRef.current.push({ accuracy, difficultyTier: tierSnapshot, length: seq.length });
    adaptiveRef.current = stepAdaptiveDifficulty(adaptiveRef.current, {
      correct: perfect,
      reactionMs: perfect ? avgStepMs : undefined,
      fastThresholdMs: 1500,
    });

    const updatedScores = [...roundScoresRef.current, accuracy];
    roundScoresRef.current = updatedScores;

    if (idx + 1 >= rounds.length) {
      finalize(updatedScores);
    } else {
      const nextIdx = idx + 1;
      setRoundIdx(nextIdx);
      setEffectiveSequence(buildRoundSequence(nextIdx));
      userInputRef.current = [];
      setUserInput([]);
      setRemainingSec(undefined);
      setBanner(
        timedOut
          ? `Recall clock expired (${exactMatches}/${seq.length} matched). Watch the next sequence...`
          : perfect
            ? "Exact sequence recalled. Stepping up sequence length..."
            : `Matched ${exactMatches}/${seq.length}. Watch the next sequence...`
      );
      setPhase("watch");
    }
  }

  function handleRecallTimeout() {
    completeRecallRound(userInputRef.current, true);
  }

  function handleCellTap(cellIdx: number) {
    if (phase !== "recall" || finishedRef.current || recallHandledRef.current || !currentRound) {
      return;
    }
    const nextInput = [...userInputRef.current, cellIdx];
    userInputRef.current = nextInput;
    setUserInput(nextInput);
    studioAudio.play("tick");

    if (nextInput.length === activeSeq.length) {
      completeRecallRound(nextInput, false);
    }
  }

  function finalize(allScores: number[]) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase("done");
    setRemainingSec(undefined);
    const avgRecall = Math.round(allScores.reduce((s, v) => s + v, 0) / allScores.length);
    const distractorRate = Math.round((distractorOkRef.current / rounds.length) * 100);
    const irtItems = roundRecordsRef.current.flatMap((rec) => {
      const hits = Math.round(rec.accuracy / 20);
      const total = 5;
      const weight = Number((rec.length / 4).toFixed(2));
      return Array.from({ length: total }, (_, idx) => ({
        correct: idx < hits,
        difficultyTier: rec.difficultyTier,
        weight,
      }));
    });
    const irt = computeDifficultyAdjustedAccuracy(irtItems, avgRecall);
    const recallComponent =
      adaptiveRef.current.peakTier > 1.05
        ? Math.max(avgRecall, irt.difficultyAdjustedScore)
        : avgRecall;
    const rawScore = Math.max(
      14,
      Math.min(98, Math.round(recallComponent * 0.8 + distractorRate * 0.2))
    );

    const lateAvg = Math.round(((allScores[3] ?? 0) + (allScores[4] ?? 0)) / 2);
    const weaknesses: WeaknessSignal[] = [];
    if (lateAvg < 60) {
      weaknesses.push({
        id: "detail_miss",
        domain: "memory",
        title: "Working-memory drop under interference",
        severity: lateAvg < 40 ? "high" : "moderate",
        evidence: `Recall accuracy fell to ${lateAvg}% on late-round sequences after mental-math interference.`,
        trialId: "sequence-echo",
      });
    }

    const result: TrialResult = {
      trialId: "sequence-echo",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "memory",
      rawScore,
      subMetrics: {
        avgRecall,
        distractorRate,
        lateSequenceRecall: lateAvg,
        peakDifficultyTier: adaptiveRef.current.peakTier,
        breakingPointTier: adaptiveRef.current.breakingPointTier ?? 0,
      },
      domainContributions: {
        memory: rawScore,
        pressure: Math.max(30, Math.min(92, distractorRate)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        `Averaged ${avgRecall}% recall across escalating interference sequences with ${distractorRate}% distractor accuracy.`,
      ],
      aiSource: "procedural",
    };
    onComplete(result);
  }

  return (
    <TrialShell
      title="Sequence Echo"
      subtitle="Hold spatial patterns in memory while solving sudden mental-math interference."
      stepLabel={stepLabel ?? "Skill Arena · Memory"}
      timeRemainingSec={phase === "distractor" || phase === "recall" ? remainingSec : undefined}
      totalTimeSec={phase === "distractor" ? DISTRACTOR_LIMIT_SEC : phase === "recall" ? RECALL_LIMIT_SEC : null}
      inRedZone={(phase === "distractor" || phase === "recall") && (remainingSec ?? 99) <= 4}
      progressLabel={
        phase === "briefing"
          ? "5 escalating rounds"
          : `Round ${roundIdx + 1} of ${rounds.length} (${activeSeq.length} steps)`
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Watch the brass pulses across the 3x3 grid. The tile board automatically centers on your
            screen before the first pulse fires. Immediately after, clear a rapid math distractor,
            then tap back the exact grid sequence.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Start Sequence Echo
          </button>
        </div>
      ) : (
        <div
          ref={stageRef}
          className="flex min-h-[380px] flex-col items-center justify-center space-y-5 py-2"
        >
          <div className="text-center text-base font-medium text-ink">{banner}</div>

          {phase === "distractor" && currentRound ? (
            <div className="w-full max-w-md space-y-5 rounded-xl border border-brass/60 bg-panel p-6 text-center">
              <div className="text-sm font-semibold text-brass">Interference flash</div>
              <div className="font-display text-3xl font-bold text-ink tabular-nums">
                {currentRound.distractorPrompt}
              </div>
              <div className="grid grid-cols-3 gap-3">
                {currentRound.distractorChoices.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => answerDistractor(choice)}
                    className="rounded-xl border border-hairline-strong bg-studio py-3 font-display text-lg font-semibold text-ink tabular-nums transition-colors duration-150 hover:border-brass hover:text-brass"
                  >
                    {choice}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="w-full max-w-[310px] sm:max-w-[336px]">
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {Array.from({ length: 9 }).map((_, idx) => {
                  const isLit = activeCell === idx;
                  const tapOrder = phase === "recall" ? userInput.lastIndexOf(idx) : -1;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={phase !== "recall"}
                      onClick={() => handleCellTap(idx)}
                      className={`flex aspect-square items-center justify-center rounded-xl border font-display text-lg font-semibold tabular-nums transition-colors duration-150 ${
                        isLit
                          ? "border-brass bg-brass text-obsidian"
                          : tapOrder !== -1
                            ? "border-brass/70 bg-brass-dim text-brass"
                            : "border-hairline-strong bg-panel text-ink-muted hover:border-brass disabled:cursor-default"
                      }`}
                    >
                      {tapOrder !== -1 ? tapOrder + 1 : idx + 1}
                    </button>
                  );
                })}
              </div>
              {phase === "recall" && currentRound ? (
                <div className="mt-3 text-center text-sm text-ink-muted tabular-nums">
                  {userInput.length} / {activeSeq.length} steps entered
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </TrialShell>
  );
}
