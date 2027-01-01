"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import { createRng, generateSessionSeed } from "@/lib/rng";

export interface ColdOpenStageProps {
  contestantHandle: string;
  onEnterGauntlet: () => void;
}

type StationId = "power" | "coolant" | "airlock";
type FaultType = "Thermal spike" | "Voltage drift" | "Pressure drop";
type ActionType = "Purge" | "Reroute" | "Stabilize";
type StagePhase = "ready" | "active" | "result";

interface ScheduledFault {
  id: number;
  stationId: StationId;
  faultType: FaultType;
  requiredAction: ActionType;
  atSec: number;
  ttlSec: number;
}

interface LiveFault extends ScheduledFault {
  spawnedAtSec: number;
  expiresAtSec: number;
}

interface ColdOpenScenario {
  seed: string;
  protocol: Record<FaultType, ActionType>;
  faults: ScheduledFault[];
}

interface ColdOpenSummary {
  predictedAccuracy: number;
  actualAccuracy: number;
  correct: number;
  wrong: number;
  missed: number;
  total: number;
  avgReactionSec: number | null;
}

interface StationFeedback {
  stationId: StationId;
  outcome: "hit" | "miss" | "timeout";
  atMs: number;
}

const DURATION_SEC = 12;
const REDZONE_SEC = 5;

const STATIONS: ReadonlyArray<{ id: StationId; label: string }> = [
  { id: "power", label: "Power Grid" },
  { id: "coolant", label: "Coolant Core" },
  { id: "airlock", label: "Airlock Seal" },
];

const FAULT_TYPES: readonly FaultType[] = [
  "Thermal spike",
  "Voltage drift",
  "Pressure drop",
];

const ACTIONS: readonly ActionType[] = ["Purge", "Reroute", "Stabilize"];

const FAULT_SCHEDULE: ReadonlyArray<{ atSec: number; ttlSec: number }> = [
  { atSec: 0.6, ttlSec: 3.4 },
  { atSec: 3.2, ttlSec: 3.4 },
  { atSec: 6.2, ttlSec: 3.4 },
  { atSec: 8.8, ttlSec: 2.8 },
];

function buildScenario(seed: string): ColdOpenScenario {
  const rng = createRng(seed);
  const shuffledActions = rng.shuffle(ACTIONS);
  const protocol: Record<FaultType, ActionType> = {
    "Thermal spike": shuffledActions[0],
    "Voltage drift": shuffledActions[1],
    "Pressure drop": shuffledActions[2],
  };

  const stationOrder = rng.shuffle(STATIONS.map((s) => s.id));
  const fourthStation = rng.pick([stationOrder[0], stationOrder[1]]);
  const stationSequence: StationId[] = [
    stationOrder[0],
    stationOrder[1],
    stationOrder[2],
    fourthStation,
  ];

  const faultOrder = rng.shuffle(FAULT_TYPES);
  const faultSequence: FaultType[] = [
    faultOrder[0],
    faultOrder[1],
    faultOrder[2],
    rng.pick(FAULT_TYPES),
  ];

  const faults: ScheduledFault[] = FAULT_SCHEDULE.map((slot, idx) => {
    const faultType = faultSequence[idx];
    return {
      id: idx,
      stationId: stationSequence[idx],
      faultType,
      requiredAction: protocol[faultType],
      atSec: slot.atSec,
      ttlSec: slot.ttlSec,
    };
  });

  return { seed, protocol, faults };
}

function formatClock(remainingSec: number): string {
  const clamped = Math.max(0, remainingSec);
  if (clamped <= REDZONE_SEC) {
    return `0:${clamped.toFixed(1).padStart(4, "0")}`;
  }
  return `0:${String(Math.ceil(clamped)).padStart(2, "0")}`;
}

function getBehavioralVerdict(
  summary: ColdOpenSummary,
  contestantHandle: string
): string {
  const delta = summary.actualAccuracy - summary.predictedAccuracy;
  const label =
    contestantHandle.trim() && contestantHandle.trim() !== "Contestant"
      ? `${contestantHandle.trim()}, `
      : "";

  let base: string;
  if (delta <= -15) {
    base = `overconfidence blind spot: your self-estimate outran live execution by ${Math.abs(delta)} points once the fault surge hit.`;
  } else if (delta >= 15) {
    base = `hidden composure: you outperformed your own prediction by ${delta} points under live fault pressure.`;
  } else if (summary.actualAccuracy >= 75) {
    base = "calibrated mind under fire: your self-read matched live execution with steady reaction discipline.";
  } else {
    base = "honest self-read, exposed ceiling: you predicted the strain accurately, and the surge confirmed where pressure breaks focus.";
  }

  return label ? `${label}${base}` : base[0].toUpperCase() + base.slice(1);
}

export function ColdOpenStage({
  contestantHandle,
  onEnterGauntlet,
}: ColdOpenStageProps) {
  const [scenario, setScenario] = useState<ColdOpenScenario>(() =>
    buildScenario("cold-open-initial")
  );
  const [phase, setPhase] = useState<StagePhase>("ready");
  const [predictedAccuracy, setPredictedAccuracy] = useState<number>(75);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [activeFaults, setActiveFaults] = useState<LiveFault[]>([]);
  const [feedback, setFeedback] = useState<StationFeedback | null>(null);
  const [summary, setSummary] = useState<ColdOpenSummary | null>(null);

  const intervalRef = useRef<number | null>(null);
  const startPerfRef = useRef<number>(0);
  const liveFaultsRef = useRef<LiveFault[]>([]);
  const spawnedIdsRef = useRef<Set<number>>(new Set());
  const correctRef = useRef<number>(0);
  const wrongRef = useRef<number>(0);
  const missedRef = useRef<number>(0);
  const reactionTimesRef = useRef<number[]>([]);
  const finishedRef = useRef<boolean>(false);
  const lastRedzoneSecRef = useRef<number | null>(null);
  const scenarioRef = useRef<ColdOpenScenario>(scenario);
  const predictedRef = useRef<number>(predictedAccuracy);

  scenarioRef.current = scenario;
  predictedRef.current = predictedAccuracy;

  const clearLoop = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLoop();
    };
  }, [clearLoop]);

  const finishRun = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    clearLoop();

    if (liveFaultsRef.current.length > 0) {
      missedRef.current += liveFaultsRef.current.length;
      liveFaultsRef.current = [];
    }

    const total = scenarioRef.current.faults.length;
    const correct = correctRef.current;
    const actualAccuracy = Math.round((correct / total) * 100);
    const avgReactionSec =
      reactionTimesRef.current.length > 0
        ? reactionTimesRef.current.reduce((sum, ms) => sum + ms, 0) /
          reactionTimesRef.current.length /
          1000
        : null;

    setActiveFaults([]);
    const nextSummary: ColdOpenSummary = {
      predictedAccuracy: predictedRef.current,
      actualAccuracy,
      correct,
      wrong: wrongRef.current,
      missed: missedRef.current,
      total,
      avgReactionSec,
    };
    setSummary(nextSummary);
    try {
      window.sessionStorage.setItem(
        "crucible_cold_open_v1",
        JSON.stringify({
          predicted: nextSummary.predictedAccuracy,
          actual: nextSummary.actualAccuracy,
          gap: nextSummary.actualAccuracy - nextSummary.predictedAccuracy,
          avgReactionSec: nextSummary.avgReactionSec,
          completedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage errors
    }
    setPhase("result");
    studioAudio.play("verdict");
  }, [clearLoop]);

  const startCalibration = useCallback(() => {
    clearLoop();
    liveFaultsRef.current = [];
    spawnedIdsRef.current = new Set();
    correctRef.current = 0;
    wrongRef.current = 0;
    missedRef.current = 0;
    reactionTimesRef.current = [];
    finishedRef.current = false;
    lastRedzoneSecRef.current = null;
    startPerfRef.current = performance.now();

    setElapsedSec(0);
    setActiveFaults([]);
    setFeedback(null);
    setSummary(null);
    setPhase("active");
    studioAudio.play("shift");

    intervalRef.current = window.setInterval(() => {
      if (finishedRef.current) return;
      const elapsed = (performance.now() - startPerfRef.current) / 1000;
      const remaining = Math.max(0, DURATION_SEC - elapsed);

      if (remaining > 0 && remaining <= REDZONE_SEC) {
        const secBucket = Math.ceil(remaining);
        if (lastRedzoneSecRef.current !== secBucket) {
          lastRedzoneSecRef.current = secBucket;
          studioAudio.play("redzone");
        }
      }

      let mutated = false;
      for (const fault of scenarioRef.current.faults) {
        if (!spawnedIdsRef.current.has(fault.id) && elapsed >= fault.atSec) {
          spawnedIdsRef.current.add(fault.id);
          liveFaultsRef.current.push({
            ...fault,
            spawnedAtSec: elapsed,
            expiresAtSec: elapsed + fault.ttlSec,
          });
          mutated = true;
          studioAudio.play("alert");
        }
      }

      const surviving: LiveFault[] = [];
      let expiredStation: StationId | null = null;
      for (const live of liveFaultsRef.current) {
        if (elapsed >= live.expiresAtSec) {
          missedRef.current += 1;
          expiredStation = live.stationId;
          mutated = true;
          studioAudio.play("error");
        } else {
          surviving.push(live);
        }
      }

      if (expiredStation) {
        liveFaultsRef.current = surviving;
        setFeedback({
          stationId: expiredStation,
          outcome: "timeout",
          atMs: Date.now(),
        });
      }

      setElapsedSec(Math.min(DURATION_SEC, elapsed));
      if (mutated) {
        setActiveFaults([...liveFaultsRef.current]);
      }

      const allHandled =
        spawnedIdsRef.current.size === scenarioRef.current.faults.length &&
        liveFaultsRef.current.length === 0;

      if (elapsed >= DURATION_SEC || allHandled) {
        finishRun();
      }
    }, 50);
  }, [clearLoop, finishRun]);

  const handleActionClick = useCallback(
    (stationId: StationId, action: ActionType) => {
      if (finishedRef.current) return;
      const idx = liveFaultsRef.current.findIndex((f) => f.stationId === stationId);
      if (idx === -1) return;

      const fault = liveFaultsRef.current[idx];
      const elapsed = (performance.now() - startPerfRef.current) / 1000;
      const reactionMs = Math.max(80, Math.round((elapsed - fault.spawnedAtSec) * 1000));

      liveFaultsRef.current.splice(idx, 1);
      reactionTimesRef.current.push(reactionMs);

      if (action === fault.requiredAction) {
        correctRef.current += 1;
        studioAudio.play("confirm");
        setFeedback({ stationId, outcome: "hit", atMs: Date.now() });
      } else {
        wrongRef.current += 1;
        studioAudio.play("error");
        setFeedback({ stationId, outcome: "miss", atMs: Date.now() });
      }

      setActiveFaults([...liveFaultsRef.current]);

      if (
        spawnedIdsRef.current.size === scenarioRef.current.faults.length &&
        liveFaultsRef.current.length === 0
      ) {
        finishRun();
      }
    },
    [finishRun]
  );

  const handleRunAgain = useCallback(() => {
    clearLoop();
    const fresh = buildScenario(generateSessionSeed("cold-open"));
    scenarioRef.current = fresh;
    setScenario(fresh);
    setElapsedSec(0);
    setActiveFaults([]);
    setFeedback(null);
    setSummary(null);
    setPhase("ready");
  }, [clearLoop]);

  const remainingSec = Math.max(0, DURATION_SEC - elapsedSec);
  const inRedzone = phase === "active" && remainingSec <= REDZONE_SEC;
  const beamScale = phase === "active" ? Math.max(0, remainingSec / DURATION_SEC) : 1;

  return (
    <section
      aria-label="12-second live redline calibration test"
      className={`relative mt-10 w-full max-w-4xl overflow-hidden rounded-2xl border bg-studio/95 text-left transition-colors duration-200 ${
        inRedzone
          ? "redzone-ambient border-redzone/70"
          : "border-hairline-strong"
      }`}
    >
      {/* Flush 3px top countdown beam */}
      <div className="h-[3px] w-full bg-hairline">
        <div
          className={`h-full w-full origin-left transition-colors duration-150 ${
            inRedzone ? "bg-redzone" : "bg-brass"
          }`}
          style={{
            transform: `scaleX(${phase === "ready" ? 1 : phase === "result" ? 0 : beamScale})`,
          }}
        />
      </div>

      <div className="p-5 sm:p-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-hairline pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-ink sm:text-xl">
              12-Second Redline Calibration
            </h2>
            <p className="mt-0.5 text-sm text-ink-muted">
              {phase === "ready"
                ? "Bet on your accuracy, then clear four live station faults before their timers drain."
                : phase === "active"
                  ? "Match each live fault to its protocol action across the three studio stations."
                  : "Predicted versus actual calibration gap from your live 12-second fault surge."}
            </p>
          </div>

          <div
            className={`font-display text-2xl font-bold tabular-nums ${
              inRedzone ? "text-redzone-ink" : "text-brass"
            }`}
            aria-live={phase === "active" ? "off" : "polite"}
          >
            {phase === "ready"
              ? "0:12"
              : phase === "active"
                ? formatClock(remainingSec)
                : "DONE"}
          </div>
        </div>

        {/* Randomized 3-fault protocol strip (visible in ready & active) */}
        {phase !== "result" ? (
          <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-hairline bg-obsidian/80 p-3 sm:grid-cols-3">
            {FAULT_TYPES.map((fault) => (
              <div
                key={fault}
                className="flex items-center justify-between gap-2 rounded-lg bg-panel/70 px-3 py-2 text-sm"
              >
                <span className="text-ink-muted">{fault}</span>
                <span className="font-display font-semibold text-brass">
                  {scenario.protocol[fault]}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* READY STATE */}
        {phase === "ready" ? (
          <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <label
                  htmlFor="cold-open-prediction"
                  className="text-sm font-medium text-ink"
                >
                  Predicted accuracy under a 12-second fault surge
                </label>
                <span className="font-display text-lg font-bold text-brass tabular-nums">
                  {predictedAccuracy}%
                </span>
              </div>
              <input
                id="cold-open-prediction"
                type="range"
                min={25}
                max={100}
                step={5}
                value={predictedAccuracy}
                onChange={(e) => setPredictedAccuracy(Number(e.target.value))}
                aria-label="Predicted accuracy under a 12-second fault surge"
                className="brass-slider w-full"
              />
              <div className="flex justify-between text-xs text-ink-muted tabular-nums">
                <span>25%</span>
                <span>50%</span>
                <span>75%</span>
                <span>100%</span>
              </div>
            </div>

            <button
              type="button"
              onClick={startCalibration}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-brass bg-brass-dim px-6 py-3 text-sm font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian sm:text-base"
            >
              <span>Run 12-second calibration</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* ACTIVE 12S STATE */}
        {phase === "active" ? (
          <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {STATIONS.map((station) => {
              const liveFault = activeFaults.find((f) => f.stationId === station.id);
              const ttlRatio = liveFault
                ? Math.max(0, (liveFault.expiresAtSec - elapsedSec) / liveFault.ttlSec)
                : 0;
              const stationFeedback =
                feedback && feedback.stationId === station.id ? feedback : null;

              return (
                <div
                  key={station.id}
                  className={`relative flex flex-col justify-between overflow-hidden rounded-xl border bg-obsidian transition-colors duration-150 ${
                    liveFault
                      ? inRedzone
                        ? "border-redzone"
                        : "border-brass"
                      : "border-hairline"
                  }`}
                >
                  <div className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-ink">
                        {station.label}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          liveFault
                            ? inRedzone
                              ? "text-redzone-ink"
                              : "text-brass"
                            : stationFeedback?.outcome === "hit"
                              ? "text-verified"
                              : stationFeedback?.outcome === "miss" ||
                                  stationFeedback?.outcome === "timeout"
                                ? "text-redzone-ink"
                                : "text-ink-muted"
                        }`}
                      >
                        {liveFault
                          ? `${Math.max(0, liveFault.expiresAtSec - elapsedSec).toFixed(1)}s`
                          : stationFeedback?.outcome === "hit"
                            ? "Cleared"
                            : stationFeedback?.outcome === "miss"
                              ? "Wrong action"
                              : stationFeedback?.outcome === "timeout"
                                ? "Timed out"
                                : "Nominal"}
                      </span>
                    </div>

                    <div className="mt-2 min-h-[28px]">
                      {liveFault ? (
                        <div
                          className={`font-display text-lg font-bold ${
                            inRedzone ? "text-redzone-ink" : "text-brass"
                          }`}
                        >
                          {liveFault.faultType}
                        </div>
                      ) : (
                        <div className="text-sm text-ink-muted">Standby</div>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      {ACTIONS.map((action) => (
                        <button
                          key={action}
                          type="button"
                          disabled={!liveFault}
                          onClick={() => handleActionClick(station.id, action)}
                          className={`min-h-[44px] rounded-lg border px-2 py-2 text-xs font-semibold transition-colors duration-150 ${
                            liveFault
                              ? "border-hairline-strong bg-panel text-ink hover:border-brass hover:bg-panel-hover active:bg-brass active:text-obsidian"
                              : "cursor-not-allowed border-hairline bg-studio/50 text-ink-muted/50"
                          }`}
                        >
                          {action}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Live per-fault TTL drain bar */}
                  <div className="h-1 w-full bg-hairline">
                    <div
                      className={`h-full w-full origin-left ${
                        inRedzone ? "bg-redzone" : "bg-brass"
                      }`}
                      style={{ transform: `scaleX(${liveFault ? ttlRatio : 0})` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* RESULT STATE */}
        {phase === "result" && summary ? (
          <div className="mt-5 space-y-5">
            {(() => {
              const delta = summary.actualAccuracy - summary.predictedAccuracy;
              const signedDelta = `${delta >= 0 ? "+" : ""}${delta}%`;
              return (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-hairline bg-obsidian p-3.5">
                      <div className="text-xs text-ink-muted">Predicted</div>
                      <div className="mt-1 font-display text-2xl font-bold text-ink tabular-nums">
                        {summary.predictedAccuracy}%
                      </div>
                    </div>
                    <div className="rounded-xl border border-hairline bg-obsidian p-3.5">
                      <div className="text-xs text-ink-muted">Actual</div>
                      <div className="mt-1 font-display text-2xl font-bold text-ink tabular-nums">
                        {summary.actualAccuracy}%
                      </div>
                    </div>
                    <div className="rounded-xl border border-hairline bg-obsidian p-3.5">
                      <div className="text-xs text-ink-muted">Calibration gap</div>
                      <div
                        className={`mt-1 font-display text-2xl font-bold tabular-nums ${
                          delta >= 0 ? "text-verified" : "text-redzone-ink"
                        }`}
                      >
                        {signedDelta}
                      </div>
                    </div>
                    <div className="rounded-xl border border-hairline bg-obsidian p-3.5">
                      <div className="text-xs text-ink-muted">Avg reaction</div>
                      <div className="mt-1 font-display text-2xl font-bold text-brass tabular-nums">
                        {summary.avgReactionSec !== null
                          ? `${summary.avgReactionSec.toFixed(2)}s`
                          : "None"}
                      </div>
                    </div>
                  </div>

                  <p className="border-l-2 border-brass pl-4 text-sm text-ink sm:text-base">
                    {getBehavioralVerdict(summary, contestantHandle)}
                  </p>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={onEnterGauntlet}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brass px-6 py-3 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright sm:text-base"
                    >
                      <span>Enter full Season Gauntlet</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleRunAgain}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-hairline-strong bg-obsidian px-4 py-3 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass hover:text-brass"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Run again</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        ) : null}
      </div>
    </section>
  );
}
