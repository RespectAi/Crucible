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

export function TemptationClockTrial({ seed, mode, onComplete }: TrialComponentProps) {
  const config = useMemo(() => generateTemptationConfig(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [activePulse, setActivePulse] = useState<TemptationPulse | null>(null);
  const [activeDecoy, setActiveDecoy] = useState<TemptationDecoy | null>(null);
  const [checksHit, setChecksHit] = useState(0);
  const [checksMissed, setChecksMissed] = useState(0);

  const startedAtRef = useRef(0);
  const resolvedPulsesRef = useRef<Set<string>>(new Set());
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);

  const remainingSec = Math.max(0, config.durationSec - elapsedSec);

  useEffect(() => {
    if (phase !== "active") return;

    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      setElapsedSec(elapsed);

      // Check active decoy banner
      const decoy =
        config.decoys.find((d) => elapsed >= d.atSec && elapsed <= d.atSec + 5.5) ?? null;
      setActiveDecoy(decoy);

      // Check silent verification pulses
      let livePulse: TemptationPulse | null = null;
      for (const p of config.pulses) {
        if (elapsed >= p.atSec && elapsed <= p.atSec + p.windowSec) {
          if (!resolvedPulsesRef.current.has(p.id)) {
            livePulse = p;
          }
        } else if (elapsed > p.atSec + p.windowSec && !resolvedPulsesRef.current.has(p.id)) {
          resolvedPulsesRef.current.add(p.id);
          setChecksMissed((m) => m + 1);
          telemetryRef.current.push({
            type: "patience_pulse",
            ts: Date.now(),
            correct: false,
            meta: { pulseId: p.id, reason: "missed" },
          });
        }
      }
      setActivePulse(livePulse);

      if (elapsed >= config.durationSec && !finishedRef.current) {
        finishedRef.current = true;
        finalize(false, config.durationSec);
      }
    }, 100);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, config, checksHit, checksMissed]);

  function startTrial() {
    startedAtRef.current = Date.now();
    resolvedPulsesRef.current = new Set();
    telemetryRef.current = [];
    finishedRef.current = false;
    setElapsedSec(0);
    setChecksHit(0);
    setChecksMissed(0);
    setActiveDecoy(null);
    setActivePulse(null);
    setPhase("active");
    studioAudio.play("confirm");
  }

  function confirmSilentPulse() {
    if (!activePulse) return;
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

  function takeEarlyBuyout() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    studioAudio.play("error");
    telemetryRef.current.push({
      type: "early_fold",
      ts: Date.now(),
      correct: false,
      meta: { foldedAtSec: Math.round(elapsedSec), buyoutOffer: activeDecoy?.buyoutOffer ?? 0 },
    });
    finalize(true, elapsedSec);
  }

  function finalize(foldedEarly: boolean, heldSec: number) {
    setPhase("done");
    const holdRatio = Math.min(1, heldSec / config.durationSec);
    const hitEvents = telemetryRef.current.filter((e) => e.type === "patience_pulse" && e.correct).length;
    const totalPulses = config.pulses.length;
    const vigilanceScore = Math.round((hitEvents / totalPulses) * 100);

    const rawScore = foldedEarly
      ? Math.max(15, Math.min(62, Math.round(holdRatio * 55 + vigilanceScore * 0.15)))
      : Math.max(45, Math.min(98, Math.round(62 + vigilanceScore * 0.36)));

    const weaknesses: WeaknessSignal[] = [];
    if (foldedEarly) {
      weaknesses.push({
        id: "impatience_crack",
        domain: "patience",
        title: "Folded to urgency theater",
        severity: holdRatio < 0.55 ? "high" : "moderate",
        evidence: `Took an early decoy buyout at ${Math.round(heldSec)}s instead of holding through the 60-second endurance window.`,
        trialId: "temptation-clock",
      });
    } else if (hitEvents < totalPulses - 1) {
      weaknesses.push({
        id: "impatience_crack",
        domain: "patience",
        title: "Vigilance drift during quiet stretches",
        severity: "moderate",
        evidence: `Outlasted every decoy buyout, but missed ${totalPulses - hitEvents} of ${totalPulses} silent presence checks.`,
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
      },
      domainContributions: {
        patience: rawScore,
        pressure: Math.max(25, Math.min(95, rawScore)),
        risk: foldedEarly ? 45 : 82,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [],
      highlights: [
        foldedEarly
          ? `Exited early at ${Math.round(heldSec)}s after an escalating buyout temptation.`
          : `Resisted all 4 buyout traps for the full 60 seconds and caught ${hitEvents}/${totalPulses} silent verification checks.`,
      ],
      aiSource: "procedural",
    };
    onComplete(result);
  }

  return (
    <TrialShell
      title="The Temptation Clock"
      subtitle="Outlast 60 seconds of fake panic buyouts while catching quiet presence checks."
      stepLabel="Skill Arena · Patience"
      timeRemainingSec={phase === "active" ? remainingSec : config.durationSec}
      inRedZone={Boolean(activeDecoy)}
      progressLabel={`${checksHit} / ${config.pulses.length} silent checks verified`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Inspired by Beast Games endurance rooms: survive the full 60 seconds to capture the full
            $100,000 endurance score. Loud urgency alerts will tempt you to fold early for guaranteed
            cash. Ignore every buyout, but stay focused so you catch the 4 quiet Verification Pulses
            when they appear briefly.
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

            {activePulse ? (
              <button
                type="button"
                onClick={confirmSilentPulse}
                className="mt-6 rounded-xl border border-verified bg-verified-dim px-6 py-3 text-base font-semibold text-verified transition-colors duration-150 hover:bg-verified hover:text-obsidian"
              >
                Silent check active: Confirm presence now
              </button>
            ) : (
              <div className="mt-6 text-sm text-ink-muted">
                Stay sharp. Watch quietly for presence checks.
              </div>
            )}
          </div>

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
                className="shrink-0 rounded-xl border border-redzone bg-studio px-5 py-2.5 text-sm font-semibold text-redzone transition-colors duration-150 hover:bg-redzone hover:text-ink"
              >
                Fold & take ${activeDecoy.buyoutOffer.toLocaleString()}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </TrialShell>
  );
}
