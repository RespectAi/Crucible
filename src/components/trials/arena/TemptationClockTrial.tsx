"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import {
  generateTemptationConfig,
  type TemptationDecoy,
  type TemptationPulse,
} from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

export function TemptationClockTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const config = useMemo(() => generateTemptationConfig(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [activePulse, setActivePulse] = useState<TemptationPulse | null>(null);
  const [activeTrap, setActiveTrap] = useState<TemptationPulse | null>(null);
  const [activeDecoy, setActiveDecoy] = useState<TemptationDecoy | null>(null);
  const [checksHit, setChecksHit] = useState(0);

  const startedAtRef = useRef(0);
  const elapsedSecRef = useRef(0);
  const resolvedPulsesRef = useRef<Set<string>>(new Set());
  const resolvedTrapsRef = useRef<Set<string>>(new Set());
  const trapClicksRef = useRef(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);

  const remainingSec = Math.max(0, config.durationSec - elapsedSec);

  useEffect(() => {
    if (phase !== "active") return;

    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      elapsedSecRef.current = elapsed;
      setElapsedSec(elapsed);

      // Check active decoy banner
      const decoy =
        config.decoys.find((d) => elapsed >= d.atSec && elapsed <= d.atSec + 5.5) ?? null;
      setActiveDecoy(decoy);

      // Check silent verification pulses (Go)
      let livePulse: TemptationPulse | null = null;
      for (const p of config.pulses) {
        if (elapsed >= p.atSec && elapsed <= p.atSec + p.windowSec) {
          if (!resolvedPulsesRef.current.has(p.id)) {
            livePulse = p;
          }
        } else if (elapsed > p.atSec + p.windowSec && !resolvedPulsesRef.current.has(p.id)) {
          resolvedPulsesRef.current.add(p.id);
          telemetryRef.current.push({
            type: "patience_pulse",
            ts: Date.now(),
            correct: false,
            meta: { pulseId: p.id, reason: "missed" },
          });
        }
      }
      setActivePulse(livePulse);

      // Check inhibitory trap pulses (No-Go)
      let liveTrap: TemptationPulse | null = null;
      for (const t of config.trapPulses) {
        if (elapsed >= t.atSec && elapsed <= t.atSec + t.windowSec) {
          if (!resolvedTrapsRef.current.has(t.id)) {
            liveTrap = t;
          }
        }
      }
      setActiveTrap(liveTrap);

      if (elapsed >= config.durationSec && !finishedRef.current) {
        finishedRef.current = true;
        finalize(false, config.durationSec);
      }
    }, 100);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, config]);

  useEffect(() => {
    if (phase !== "active" || !activePulse) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        confirmSilentPulse();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, activePulse]);

  function startTrial() {
    startedAtRef.current = Date.now();
    elapsedSecRef.current = 0;
    resolvedPulsesRef.current = new Set();
    resolvedTrapsRef.current = new Set();
    trapClicksRef.current = 0;
    telemetryRef.current = [];
    finishedRef.current = false;
    setElapsedSec(0);
    setChecksHit(0);
    setActiveDecoy(null);
    setActivePulse(null);
    setActiveTrap(null);
    setPhase("active");
    studioAudio.play("confirm");
  }

  function confirmSilentPulse() {
    if (!activePulse || finishedRef.current) return;
    resolvedPulsesRef.current.add(activePulse.id);
    setChecksHit((c) => c + 1);
    setActivePulse(null);
    studioAudio.play("confirm");

    telemetryRef.current.push({
      type: "patience_pulse",
      ts: Date.now(),
      correct: true,
      meta: { pulseId: activePulse.id },
    });
  }

  function triggerTrapPulse() {
    if (!activeTrap || finishedRef.current) return;
    resolvedTrapsRef.current.add(activeTrap.id);
    trapClicksRef.current += 1;
    setActiveTrap(null);
    studioAudio.play("error");

    telemetryRef.current.push({
      type: "inhibitory_false_alarm",
      ts: Date.now(),
      correct: false,
      meta: { pulseId: activeTrap.id },
    });
  }

  function takeEarlyBuyout() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    studioAudio.play("error");
    const held = elapsedSecRef.current;
    telemetryRef.current.push({
      type: "early_fold",
      ts: Date.now(),
      correct: false,
      meta: { foldedAtSec: Math.round(held), buyoutOffer: activeDecoy?.buyoutOffer ?? 0 },
    });
    finalize(true, held);
  }

  function finalize(foldedEarly: boolean, heldSec: number) {
    setPhase("done");
    const holdRatio = Math.min(1, heldSec / config.durationSec);
    const hitEvents = telemetryRef.current.filter(
      (e) => e.type === "patience_pulse" && e.correct
    ).length;
    const totalPulses = config.pulses.length;
    const vigilanceScore = Math.round((hitEvents / totalPulses) * 100);
    const trapClicks = trapClicksRef.current;
    const trapPenalty = trapClicks * 12;

    let rawScore = foldedEarly
      ? Math.max(15, Math.min(62, Math.round(holdRatio * 55 + vigilanceScore * 0.15 - trapPenalty)))
      : Math.max(20, Math.min(98, Math.round(62 + vigilanceScore * 0.36 - trapPenalty)));

    const isAfkHold = !foldedEarly && hitEvents === 0;
    if (isAfkHold) {
      rawScore = Math.min(rawScore, 32);
    }

    const weaknesses: WeaknessSignal[] = [];
    if (foldedEarly) {
      weaknesses.push({
        id: "impatience_crack",
        domain: "patience",
        title: "Folded to urgency theater",
        severity: holdRatio < 0.55 ? "high" : "moderate",
        evidence: `Took an early buyout at ${Math.round(heldSec)}s instead of holding through the 60-second endurance window.`,
        trialId: "temptation-clock",
      });
    } else if (isAfkHold) {
      weaknesses.push({
        id: "afk_disengagement",
        domain: "patience",
        title: "Absent or disengaged during vigilance checks",
        severity: "high",
        evidence: `Held through the 60-second clock without confirming a single live presence check (0 of ${totalPulses}).`,
        trialId: "temptation-clock",
      });
    } else if (hitEvents < totalPulses - 1) {
      weaknesses.push({
        id: "impatience_crack",
        domain: "patience",
        title: "Vigilance drift during quiet stretches",
        severity: "moderate",
        evidence: `Outlasted every buyout offer, but missed ${totalPulses - hitEvents} of ${totalPulses} silent presence checks.`,
        trialId: "temptation-clock",
      });
    }

    if (trapClicks > 0) {
      weaknesses.push({
        id: "inhibitory_false_alarm",
        domain: "patience",
        title: "Triggered inhibitory false-alarm trap",
        severity: trapClicks >= 2 ? "high" : "moderate",
        evidence: `Clicked ${trapClicks} amber Quick-Exit Override trap${trapClicks === 1 ? "" : "s"} during the vigilance window, signaling impulsive trigger-pulling.`,
        trialId: "temptation-clock",
      });
    }

    const result: TrialResult = {
      trialId: "temptation-clock",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "patience",
      rawScore,
      subMetrics: {
        heldSeconds: Math.round(heldSec),
        foldedEarly: foldedEarly ? 1 : 0,
        vigilanceScore,
        trapClicks,
      },
      domainContributions: {
        patience: rawScore,
        pressure: Math.max(25, Math.min(95, rawScore)),
        risk: foldedEarly ? 45 : isAfkHold ? 32 : 82,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        foldedEarly
          ? `Exited early at ${Math.round(heldSec)}s after an escalating buyout offer.`
          : isAfkHold
            ? `Ran out the 60-second clock with 0/${totalPulses} presence checks confirmed (disengaged hold).`
            : `Held for the full 60 seconds, caught ${hitEvents}/${totalPulses} emerald presence checks, and logged ${trapClicks} override false alarm${trapClicks === 1 ? "" : "s"}.`,
      ],
      aiSource: "procedural",
    };
    onComplete(result);
  }

  return (
    <TrialShell
      title="The Temptation Clock"
      subtitle="Hold composure through escalating buyout pressure while distinguishing real checks from traps."
      stepLabel={stepLabel ?? "Skill Arena · Patience"}
      timeRemainingSec={phase === "active" ? remainingSec : config.durationSec}
      totalTimeSec={config.durationSec}
      inRedZone={Boolean(activeDecoy)}
      progressLabel={`${checksHit} / ${config.pulses.length} presence checks verified`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Hold the endurance room for 60 seconds to chase the full $100,000 target, or weigh live
            buyout offers as pressure escalates. Staying sharp matters as much as holding out: tap
            the emerald Confirm Presence pulses quickly when they appear, and withhold clicks on
            amber Quick-Exit Override traps.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Enter the room
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col items-center justify-center rounded-2xl border border-hairline bg-obsidian/70 px-6 py-10 text-center">
            <div className="text-sm text-ink-muted">Full-distance prize target</div>
            <div className="mt-1 font-display text-5xl font-bold text-brass tabular-nums">
              $100,000
            </div>
            <div className="mt-3 text-sm text-ink-muted tabular-nums">
              Elapsed {Math.floor(elapsedSec)}s of {config.durationSec}s
            </div>

            <div className="mt-6 flex min-h-[88px] w-full max-w-sm flex-col items-center justify-center">
              {activePulse ? (
                <div role="alert" aria-live="assertive" className="w-full space-y-2.5">
                  <button
                    type="button"
                    onClick={confirmSilentPulse}
                    className="w-full rounded-xl border border-verified bg-verified-dim px-6 py-3 text-base font-semibold text-verified transition-colors duration-150 hover:bg-verified hover:text-obsidian"
                  >
                    Confirm Presence
                    <span className="hidden text-xs font-medium opacity-80 sm:inline">
                      {" "}
                      (Space)
                    </span>
                  </button>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-hairline"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full w-full origin-left bg-verified transition-transform duration-100 ease-linear"
                      style={{
                        transform: `scaleX(${Math.max(
                          0,
                          Math.min(
                            1,
                            (activePulse.atSec + activePulse.windowSec - elapsedSec) /
                              activePulse.windowSec
                          )
                        )})`,
                      }}
                    />
                  </div>
                </div>
              ) : activeTrap ? (
                <div className="w-full space-y-2.5">
                  <button
                    type="button"
                    onClick={triggerTrapPulse}
                    className="w-full rounded-xl border border-brass bg-brass-dim px-6 py-3 text-base font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian"
                  >
                    Quick-Exit Override
                  </button>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-hairline"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full w-full origin-left bg-brass transition-transform duration-100 ease-linear"
                      style={{
                        transform: `scaleX(${Math.max(
                          0,
                          Math.min(
                            1,
                            (activeTrap.atSec + activeTrap.windowSec - elapsedSec) /
                              activeTrap.windowSec
                          )
                        )})`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="text-sm text-ink-muted">
                  Stay sharp. Confirm emerald checks; hold back on amber overrides.
                </div>
              )}
            </div>
          </div>

          <div className="min-h-[92px]">
            {activeDecoy ? (
              <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-redzone bg-redzone-dim p-5 sm:flex-row sm:items-center">
                <div>
                  <div className="font-display text-lg font-semibold text-ink">
                    Buyout offer: ${activeDecoy.buyoutOffer.toLocaleString()}
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">{activeDecoy.headline}</p>
                </div>
                <button
                  type="button"
                  onClick={takeEarlyBuyout}
                  className="shrink-0 rounded-xl border border-redzone bg-studio px-5 py-2.5 text-sm font-semibold text-redzone-ink transition-colors duration-150 hover:bg-redzone hover:text-ink"
                >
                  Fold &amp; take ${activeDecoy.buyoutOffer.toLocaleString()}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </TrialShell>
  );
}
