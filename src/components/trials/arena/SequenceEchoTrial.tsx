"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import { generateSequenceEcho } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type SubPhase = "briefing" | "watch" | "distractor" | "recall" | "done";

export function SequenceEchoTrial({ seed, mode, onComplete }: TrialComponentProps) {
  const rounds = useMemo(() => generateSequenceEcho(seed), [seed]);
  const [phase, setPhase] = useState<SubPhase>("briefing");
  const [roundIdx, setRoundIdx] = useState(0);
  const [activeCell, setActiveCell] = useState<number | null>(null);
  const [userInput, setUserInput] = useState<number[]>([]);
  const [distractorOkCount, setDistractorOkCount] = useState(0);
  const [roundScores, setRoundScores] = useState<number[]>([]);
  const [banner, setBanner] = useState("");

  const stageRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const currentRound = rounds[roundIdx];

  // Auto-center the full 3x3 tile board smoothly before flashing begins so the player never scrolls mid-beep
  useEffect(() => {
    if (phase !== "watch" && phase !== "recall") return;
    const frame = window.requestAnimationFrame(() => {
      stageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [phase, roundIdx]);

  useEffect(() => {
    if (phase !== "watch" || !currentRound) return;
    let cancelled = false;
    const timers: number[] = [];

    // Give a clean 950ms lead-in so auto-centering settles completely before tile #1 lights up & beeps
    const initialDelayMs = 950;
    const stepIntervalMs = 680;
    const flashDurationMs = 430;

    currentRound.sequence.forEach((cell, stepIdx) => {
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
        setPhase("distractor");
      }
    }, initialDelayMs + currentRound.sequence.length * stepIntervalMs + 220);
    timers.push(endTimer);

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [phase, currentRound]);

  function startTrial() {
    startedAtRef.current = Date.now();
    telemetryRef.current = [];
    setRoundIdx(0);
    setRoundScores([]);
    setDistractorOkCount(0);
    setUserInput([]);
    setBanner("Focus on the centered grid. Sequence begins in a moment...");
    setPhase("watch");
  }

  function answerDistractor(choice: number) {
    if (!currentRound) return;
    const ok = choice === currentRound.distractorAnswer;
    studioAudio.play(ok ? "confirm" : "error");
    if (ok) setDistractorOkCount((c) => c + 1);

    telemetryRef.current.push({
      type: "memory_distractor",
      ts: Date.now(),
      correct: ok,
      meta: { round: currentRound.roundNumber },
    });

    setUserInput([]);
    setBanner(`Now reproduce the ${currentRound.sequence.length}-step sequence in exact order.`);
    setPhase("recall");
  }

  function handleCellTap(cellIdx: number) {
    if (phase !== "recall" || !currentRound) return;
    const nextInput = [...userInput, cellIdx];
    setUserInput(nextInput);
    studioAudio.play("tick");

    if (nextInput.length === currentRound.sequence.length) {
      let exactMatches = 0;
      for (let i = 0; i < currentRound.sequence.length; i += 1) {
        if (nextInput[i] === currentRound.sequence[i]) exactMatches += 1;
      }
      const accuracy = Math.round((exactMatches / currentRound.sequence.length) * 100);
      const perfect = exactMatches === currentRound.sequence.length;
      studioAudio.play(perfect ? "confirm" : "error");

      telemetryRef.current.push({
        type: "memory_recall",
        ts: Date.now(),
        correct: perfect,
        meta: {
          round: currentRound.roundNumber,
          length: currentRound.sequence.length,
          accuracy,
        },
      });

      const updatedScores = [...roundScores, accuracy];
      setRoundScores(updatedScores);

      if (roundIdx + 1 >= rounds.length) {
        finalize(updatedScores);
      } else {
        setRoundIdx((i) => i + 1);
        setUserInput([]);
        setBanner(
          perfect
            ? "Exact sequence recalled. Stepping up sequence length..."
            : `Matched ${exactMatches}/${currentRound.sequence.length}. Watch the next sequence...`
        );
        setPhase("watch");
      }
    }
  }

  function finalize(allScores: number[]) {
    setPhase("done");
    const avgRecall = Math.round(allScores.reduce((s, v) => s + v, 0) / allScores.length);
    const distractorRate = Math.round((distractorOkCount / rounds.length) * 100);
    const rawScore = Math.max(
      14,
      Math.min(98, Math.round(avgRecall * 0.8 + distractorRate * 0.2))
    );

    const lateAvg = Math.round((allScores[3] + allScores[4]) / 2);
    const weaknesses: WeaknessSignal[] = [];
    if (lateAvg < 60) {
      weaknesses.push({
        id: "detail_miss",
        domain: "memory",
        title: "Working-memory drop under interference",
        severity: lateAvg < 40 ? "high" : "moderate",
        evidence: `Recall accuracy fell to ${lateAvg}% on 6 and 7 step sequences after mental-math interference.`,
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
      },
      domainContributions: {
        memory: rawScore,
        pressure: Math.max(30, Math.min(92, distractorRate)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        `Averaged ${avgRecall}% recall across 3 to 7 step sequences with ${distractorRate}% interference accuracy.`,
      ],
      aiSource: "procedural",
    };
    onComplete(result);
  }

  return (
    <TrialShell
      title="Sequence Echo"
      subtitle="Hold spatial patterns in memory while solving sudden mental-math interference."
      stepLabel="Skill Arena · Memory"
      progressLabel={
        phase === "briefing"
          ? "5 escalating rounds"
          : `Round ${roundIdx + 1} of ${rounds.length} (${currentRound?.sequence.length ?? 0} steps)`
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
                  {userInput.length} / {currentRound.sequence.length} steps entered
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </TrialShell>
  );
}
