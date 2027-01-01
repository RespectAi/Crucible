"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { createAdaptiveState, stepAdaptiveDifficulty } from "@/lib/adaptive";
import { studioAudio } from "@/lib/audio";
import { createRng } from "@/lib/rng";
import {
  analyzePostErrorTilt,
  analyzeRedlineTelemetry,
  buildWeaknessFromRedline,
  buildWeaknessFromTilt,
} from "@/lib/telemetry";
import {
  generateRedlineConfig,
  type RedlineAction,
  type RedlineFaultEvent,
} from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface ActiveFault extends RedlineFaultEvent {
  spawnedAtMs: number;
  expiresAtMs: number;
}

const ACTION_BUTTONS: Array<{ id: RedlineAction; label: string; shortcut: string }> = [
  { id: "purge", label: "Purge", shortcut: "Q" },
  { id: "reroute", label: "Reroute", shortcut: "W" },
  { id: "stabilize", label: "Stabilize", shortcut: "E" },
  { id: "ignore", label: "Dismiss ghost", shortcut: "R" },
];

const SHORTCUT_TO_ACTION: Record<string, RedlineAction> = {
  q: "purge",
  w: "reroute",
  e: "stabilize",
  r: "ignore",
};

function priorityRank(priority: RedlineFaultEvent["priority"]): number {
  if (priority === "critical") return 0;
  if (priority === "standard") return 1;
  return 2;
}

function pickKeyboardTarget(
  faults: ActiveFault[],
  action?: RedlineAction
): ActiveFault | null {
  if (faults.length === 0) return null;

  if (action === "ignore") {
    const ghosts = faults
      .filter((f) => f.priority === "noise")
      .sort((a, b) => a.expiresAtMs - b.expiresAtMs);
    if (ghosts.length > 0) return ghosts[0];
  }

  let best = faults[0];
  for (let i = 1; i < faults.length; i += 1) {
    const candidate = faults[i];
    const bestRank = priorityRank(best.priority);
    const candRank = priorityRank(candidate.priority);
    if (candRank < bestRank) {
      best = candidate;
    } else if (candRank === bestRank && candidate.expiresAtMs < best.expiresAtMs) {
      best = candidate;
    }
  }
  return best;
}

export function RedlineControlTrial({
  seed,
  mode,
  stepLabel,
  focusWeakness,
  onComplete,
}: TrialComponentProps) {
  const config = useMemo(() => generateRedlineConfig(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const [activeFaults, setActiveFaults] = useState<ActiveFault[]>([]);
  const [scoreStats, setScoreStats] = useState({ resolved: 0, errors: 0, missed: 0 });
  const [feedback, setFeedback] = useState<{ station: number; ok: boolean } | null>(null);

  const startedAtRef = useRef<number>(0);
  const lastTickMsRef = useRef<number>(0);
  const effectiveElapsedRef = useRef<number>(0);
  const nextOverflowAtRef = useRef<number>(0);
  const overflowCounterRef = useRef<number>(0);
  const overflowRngRef = useRef(createRng(`${seed}-dda-overflow`));
  const adaptiveRef = useRef(createAdaptiveState(1.0));
  const spawnedIdsRef = useRef<Set<string>>(new Set());
  const resolvedIdsRef = useRef<Set<string>>(new Set());
  const liveFaultsRef = useRef<ActiveFault[]>([]);
  const lastRedzoneSecRef = useRef<number>(-1);
  const hiddenStartMsRef = useRef<number | null>(null);
  const totalHiddenMsRef = useRef<number>(0);
  const feedbackTimerRef = useRef<number | null>(null);
  const tiltFollowupTimerRef = useRef<number | null>(null);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);
  const handleStationActionRef = useRef<(fault: ActiveFault, action: RedlineAction) => void>(
    () => {}
  );

  const timeRemainingSec = Math.max(0, config.durationSec - elapsedSec);
  const inRedZone = phase === "active" && elapsedSec >= config.redZoneStartSec;

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (tiltFollowupTimerRef.current !== null) {
        window.clearTimeout(tiltFollowupTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (phase !== "active") return;

    const runTick = () => {
      if (finishedRef.current) return;

      const now = Date.now();
      // Unclamped wall-clock delta prevents tab-freeze AFK exploits
      const dtSec = Math.max(0, (now - lastTickMsRef.current) / 1000);
      lastTickMsRef.current = now;
      const elapsed = (now - startedAtRef.current) / 1000;
      setNowMs(now);
      setElapsedSec(elapsed);

      // Silently advance effective fault-stream clock by adaptive tier (zero UI giveaway)
      const currentTier = adaptiveRef.current.tier;
      effectiveElapsedRef.current += dtSec * currentTier;

      if (elapsed >= config.redZoneStartSec) {
        const currentSecInt = Math.floor(elapsed);
        if (currentSecInt !== lastRedzoneSecRef.current) {
          lastRedzoneSecRef.current = currentSecInt;
          studioAudio.play("redzone");
        }
      }

      // Spawn scheduled faults whose effective spawn time has arrived
      const newlySpawned: ActiveFault[] = [];
      const wasLargeJump = dtSec > 0.8;

      for (const item of config.schedule) {
        if (item.spawnAtSec <= effectiveElapsedRef.current && !spawnedIdsRef.current.has(item.id)) {
          spawnedIdsRef.current.add(item.id);
          const scaledTtlSec = item.ttlSec / Math.pow(currentTier, 0.52);
          // When recovering from a hidden tab jump, backdate spawn time so overdue faults expire honestly
          const spawnTimeMs = wasLargeJump
            ? Math.min(
                now,
                startedAtRef.current + (item.spawnAtSec / Math.max(0.85, currentTier)) * 1000
              )
            : now;
          newlySpawned.push({
            ...item,
            ttlSec: Number(scaledTtlSec.toFixed(2)),
            spawnedAtMs: spawnTimeMs,
            expiresAtMs: spawnTimeMs + scaledTtlSec * 1000,
          });
        }
      }

      // If elite players exhaust the base schedule early, synthesize seeded overflow faults silently
      if (
        spawnedIdsRef.current.size >= config.schedule.length &&
        elapsed < config.durationSec - 2.5 &&
        elapsed >= nextOverflowAtRef.current
      ) {
        const rng = overflowRngRef.current;
        const inRZ = elapsed >= config.redZoneStartSec;
        const isNoise = rng.chance(inRZ ? 0.24 : 0.2);
        const faultType = isNoise ? config.protocolKey[3] : rng.pick(config.protocolKey.slice(0, 3));
        const priority: RedlineFaultEvent["priority"] = isNoise
          ? "noise"
          : rng.chance(inRZ ? 0.6 : 0.42)
            ? "critical"
            : "standard";
        const stationIndex = rng.int(0, config.stations.length - 1);
        overflowCounterRef.current += 1;
        const baseTtl = priority === "critical" ? (inRZ ? 5.4 : 6.8) : 8.2;
        const scaledTtlSec = baseTtl / Math.pow(currentTier, 0.52);
        newlySpawned.push({
          id: `f-ext-${overflowCounterRef.current}`,
          spawnAtSec: Number(elapsed.toFixed(1)),
          stationIndex,
          stationName: config.stations[stationIndex],
          faultCode: faultType.code,
          faultLabel: faultType.label,
          priority,
          requiredAction: faultType.requiredAction,
          ttlSec: Number(scaledTtlSec.toFixed(2)),
          spawnedAtMs: now,
          expiresAtMs: now + scaledTtlSec * 1000,
        });
        nextOverflowAtRef.current = elapsed + (inRZ ? 1.5 : 2.2) / currentTier;
      }

      // Compute expirations and spawns cleanly outside React state updater (StrictMode-safe)
      const combined = [...liveFaultsRef.current, ...newlySpawned];
      const stillLive: ActiveFault[] = [];
      let expiredRealCount = 0;
      let addedVisibleCount = 0;

      // First resolve expirations on existing faults
      for (const f of liveFaultsRef.current) {
        if (now >= f.expiresAtMs) {
          if (f.priority !== "noise") {
            expiredRealCount += 1;
            const tierAtTimeout = adaptiveRef.current.tier;
            telemetryRef.current.push({
              type: "fault_action",
              ts: now,
              reactionMs: Math.round(f.ttlSec * 1000),
              remainingMs: Math.max(0, (config.durationSec - elapsed) * 1000),
              inRedZone: elapsed >= config.redZoneStartSec,
              correct: false,
              meta: {
                priority: f.priority,
                reason: "timeout",
                difficultyTier: tierAtTimeout,
              },
            });
            adaptiveRef.current = stepAdaptiveDifficulty(adaptiveRef.current, {
              correct: false,
            });
          }
        } else {
          stillLive.push(f);
        }
      }

      // Next handle newly spawned faults (reroute occupied stations to any free station 0..5)
      const occupied = new Set(stillLive.map((f) => f.stationIndex));
      for (const nf of newlySpawned) {
        if (now >= nf.expiresAtMs) {
          // Overdue fault spawned during tab-freeze immediately counts as missed timeout
          if (nf.priority !== "noise") {
            expiredRealCount += 1;
            const tierAtTimeout = adaptiveRef.current.tier;
            telemetryRef.current.push({
              type: "fault_action",
              ts: now,
              reactionMs: Math.round(nf.ttlSec * 1000),
              remainingMs: Math.max(0, (config.durationSec - elapsed) * 1000),
              inRedZone: nf.spawnAtSec >= config.redZoneStartSec,
              correct: false,
              meta: {
                priority: nf.priority,
                reason: "timeout",
                difficultyTier: tierAtTimeout,
              },
            });
            adaptiveRef.current = stepAdaptiveDifficulty(adaptiveRef.current, {
              correct: false,
            });
          }
          continue;
        }

        let targetStation = nf.stationIndex;
        if (occupied.has(targetStation)) {
          let freeIdx = -1;
          for (let i = 0; i < config.stations.length; i += 1) {
            const candidate = (nf.stationIndex + i) % config.stations.length;
            if (!occupied.has(candidate)) {
              freeIdx = candidate;
              break;
            }
          }
          if (freeIdx === -1) {
            continue;
          }
          targetStation = freeIdx;
        }

        const routed: ActiveFault =
          targetStation === nf.stationIndex
            ? nf
            : {
                ...nf,
                stationIndex: targetStation,
                stationName: config.stations[targetStation],
              };
        stillLive.push(routed);
        occupied.add(targetStation);
        addedVisibleCount += 1;
      }

      if (addedVisibleCount > 0 && !wasLargeJump) {
        studioAudio.play("alert");
      }

      if (expiredRealCount > 0) {
        setScoreStats((s) => ({ ...s, missed: s.missed + expiredRealCount }));
      }

      // Only trigger state update if live fault list actually changed
      if (
        combined.length !== stillLive.length ||
        addedVisibleCount > 0 ||
        expiredRealCount > 0
      ) {
        liveFaultsRef.current = stillLive;
        setActiveFaults(stillLive);
      }

      if (elapsed >= config.durationSec && !finishedRef.current) {
        finishedRef.current = true;
        setPhase("done");
        finalizeTrial();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenStartMsRef.current = Date.now();
      } else {
        if (hiddenStartMsRef.current !== null) {
          totalHiddenMsRef.current += Math.max(0, Date.now() - hiddenStartMsRef.current);
          hiddenStartMsRef.current = null;
        }
        runTick();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    const interval = window.setInterval(runTick, 100);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, config]);

  function startTrial() {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    if (tiltFollowupTimerRef.current !== null) {
      window.clearTimeout(tiltFollowupTimerRef.current);
      tiltFollowupTimerRef.current = null;
    }

    const now = Date.now();
    startedAtRef.current = now;
    lastTickMsRef.current = now;
    effectiveElapsedRef.current = 0;
    nextOverflowAtRef.current = 0;
    overflowCounterRef.current = 0;
    overflowRngRef.current = createRng(`${seed}-dda-overflow`);
    adaptiveRef.current = createAdaptiveState(1.0);
    spawnedIdsRef.current = new Set();
    resolvedIdsRef.current = new Set();
    liveFaultsRef.current = [];
    lastRedzoneSecRef.current = -1;
    hiddenStartMsRef.current = null;
    totalHiddenMsRef.current = 0;
    telemetryRef.current = [];
    finishedRef.current = false;
    setNowMs(now);
    setElapsedSec(0);
    setActiveFaults([]);
    setScoreStats({ resolved: 0, errors: 0, missed: 0 });
    setFeedback(null);
    setPhase("active");
    studioAudio.play("confirm");
  }

  function scheduleTiltFollowup() {
    if (focusWeakness !== "post_error_tilt" || finishedRef.current) return;
    if (tiltFollowupTimerRef.current !== null) {
      window.clearTimeout(tiltFollowupTimerRef.current);
    }
    tiltFollowupTimerRef.current = window.setTimeout(() => {
      tiltFollowupTimerRef.current = null;
      if (finishedRef.current) return;

      const now = Date.now();
      const elapsed = (now - startedAtRef.current) / 1000;
      if (elapsed >= config.durationSec - 1.5) return;

      const occupied = new Set(liveFaultsRef.current.map((f) => f.stationIndex));
      let freeIdx = -1;
      for (let i = 0; i < config.stations.length; i += 1) {
        if (!occupied.has(i)) {
          freeIdx = i;
          break;
        }
      }
      if (freeIdx === -1) return;

      const rng = overflowRngRef.current;
      const faultType = rng.pick(config.protocolKey.slice(0, 3));
      const inRZ = elapsed >= config.redZoneStartSec;
      const currentTier = adaptiveRef.current.tier;
      const scaledTtlSec = (inRZ ? 5.6 : 6.8) / Math.pow(currentTier, 0.52);
      overflowCounterRef.current += 1;

      const followupFault: ActiveFault = {
        id: `f-tilt-${overflowCounterRef.current}`,
        spawnAtSec: Number(elapsed.toFixed(1)),
        stationIndex: freeIdx,
        stationName: config.stations[freeIdx],
        faultCode: faultType.code,
        faultLabel: faultType.label,
        priority: inRZ ? "critical" : "standard",
        requiredAction: faultType.requiredAction,
        ttlSec: Number(scaledTtlSec.toFixed(2)),
        spawnedAtMs: now,
        expiresAtMs: now + scaledTtlSec * 1000,
      };

      const nextLive = [...liveFaultsRef.current, followupFault];
      liveFaultsRef.current = nextLive;
      setActiveFaults(nextLive);
      studioAudio.play("alert");
    }, 1200);
  }

  function handleStationAction(fault: ActiveFault, action: RedlineAction) {
    if (phase !== "active" || finishedRef.current) return;
    if (resolvedIdsRef.current.has(fault.id)) return;
    resolvedIdsRef.current.add(fault.id);

    const now = Date.now();
    const reactionMs = Math.max(80, now - fault.spawnedAtMs);
    const isGhost = fault.priority === "noise" || fault.requiredAction === "ignore";
    const isCorrect = action === fault.requiredAction;
    const elapsed = (now - startedAtRef.current) / 1000;
    const tierSnapshot = adaptiveRef.current.tier;

    telemetryRef.current.push({
      type: "fault_action",
      ts: now,
      reactionMs,
      remainingMs: Math.max(0, (config.durationSec - elapsed) * 1000),
      inRedZone: elapsed >= config.redZoneStartSec,
      correct: isCorrect,
      meta: {
        priority: fault.priority,
        action,
        expected: fault.requiredAction,
        difficultyTier: tierSnapshot,
        ghostFalseAlarm: isGhost && !isCorrect,
      },
    });

    // Sensor Ghosts: dismissing cleanly does NOT climb adaptiveRef streak; wrong fix DOES penalize
    if (!(isGhost && isCorrect)) {
      adaptiveRef.current = stepAdaptiveDifficulty(adaptiveRef.current, {
        correct: isCorrect,
        reactionMs,
        fastThresholdMs: 1650,
      });
    }

    if (!isCorrect) {
      scheduleTiltFollowup();
    }

    studioAudio.play(isCorrect ? "confirm" : "error");
    setFeedback({ station: fault.stationIndex, ok: isCorrect });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setFeedback(null);
    }, 320);

    const nextLive = liveFaultsRef.current.filter((item) => item.id !== fault.id);
    liveFaultsRef.current = nextLive;
    setActiveFaults(nextLive);
    setScoreStats((s) => ({
      ...s,
      resolved: s.resolved + (isCorrect ? 1 : 0),
      errors: s.errors + (isCorrect ? 0 : 1),
    }));
  }

  handleStationActionRef.current = handleStationAction;

  useEffect(() => {
    if (phase !== "active") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      const action = SHORTCUT_TO_ACTION[e.key.toLowerCase()];
      if (!action) return;

      const urgent = pickKeyboardTarget(liveFaultsRef.current, action);
      if (!urgent) return;

      e.preventDefault();
      handleStationActionRef.current(urgent, action);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase]);

  function finalizeTrial() {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    if (tiltFollowupTimerRef.current !== null) {
      window.clearTimeout(tiltFollowupTimerRef.current);
      tiltFollowupTimerRef.current = null;
    }

    const summary = analyzeRedlineTelemetry(telemetryRef.current);
    const tilt = analyzePostErrorTilt(telemetryRef.current, ["fault_action"]);
    const weaknesses = [
      ...buildWeaknessFromRedline(summary, "redline-control"),
      ...buildWeaknessFromTilt(tilt, "pressure", "redline-control"),
    ];

    const isAfk = summary.totalActions === 0 || summary.resolvedCount === 0;
    if (isAfk) {
      weaknesses.push({
        id: "afk_disengagement",
        domain: "pressure",
        title: "Disengaged during live triage",
        severity: "high",
        evidence:
          totalHiddenMsRef.current >= 10000
            ? `Tab remained inactive for ${Math.round(totalHiddenMsRef.current / 1000)}s while faults expired unresolved.`
            : "Zero studio faults were resolved across the 60-second Redline Control run.",
        trialId: "redline-control",
      });
    }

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

    // Difficulty-adjusted IRT blend ensures truly elite players pushed to higher tempo score 92-98
    const blended =
      adaptiveRef.current.peakTier > 1.05
        ? Math.max(classicScore, summary.difficultyAdjustedScore - decayPenalty * 0.35 - panicPenalty * 0.7)
        : classicScore;

    const rawScore = isAfk
      ? Math.min(15, Math.max(10, Math.round(blended)))
      : Math.max(12, Math.min(98, Math.round(blended)));

    const adaptabilityContribution = isAfk
      ? 15
      : Math.max(
          18,
          Math.min(95, Math.round(summary.redZoneAccuracy - summary.panicMisclicks * 3))
        );

    const highlightText = isAfk
      ? "Zero faults were cleared during the 60-second Redline Control window."
      : adaptiveRef.current.peakTier >= 1.35 && rawScore >= 84
        ? `Sustained high-tempo triage composure through escalating fault density with ${summary.redZoneAccuracy}% red-zone accuracy.`
        : summary.accuracyDecay <= 6
          ? `Held ${summary.redZoneAccuracy}% accuracy inside the crimson countdown with virtually zero stress decay.`
          : `Baseline accuracy was ${summary.baselineAccuracy}%, shifting to ${summary.redZoneAccuracy}% during the final 18-second surge.`;

    const result: TrialResult = {
      trialId: "redline-control",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "pressure",
      rawScore,
      subMetrics: {
        totalActions: summary.totalActions,
        baselineAccuracy: summary.baselineAccuracy,
        redZoneAccuracy: summary.redZoneAccuracy,
        accuracyDecay: summary.accuracyDecay,
        avgReactionMs: summary.avgReactionMs,
        panicMisclicks: summary.panicMisclicks,
        postErrorAccuracy: tilt.postErrorAccuracy,
        postErrorTiltDrop: tilt.tiltDrop,
        peakDifficultyTier: adaptiveRef.current.peakTier,
        breakingPointTier: adaptiveRef.current.breakingPointTier ?? 0,
      },
      domainContributions: {
        pressure: rawScore,
        adaptability: adaptabilityContribution,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "redline-control",
          summary:
            rawScore >= 75
              ? `Kept steady control during Redline Control (${summary.redZoneAccuracy}% red-zone accuracy).`
              : `Struggled during the final countdown of Redline Control (${summary.redZoneAccuracy}% red-zone accuracy).`,
          sentiment: rawScore >= 75 ? "positive" : "negative",
        },
      ],
      castTrustDeltas: rawScore >= 72 ? { kira: 5, toby: 4 } : { kira: -5, devon: -3 },
      castThreatDeltas: rawScore >= 78 ? { devon: 6, kira: 4 } : {},
      highlights: [highlightText],
      aiSource: "procedural",
    };

    onComplete(result);
  }

  return (
    <TrialShell
      title="Redline Control"
      subtitle="Clear studio faults using this run's randomized protocol key while ignoring false sensor ghosts."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 1 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? timeRemainingSec : config.durationSec}
      totalTimeSec={config.durationSec}
      inRedZone={inRedZone}
      ariaAnnouncement={inRedZone ? "Red zone active. Final countdown." : undefined}
      progressLabel={
        phase === "active"
          ? `${scoreStats.resolved} cleared · ${scoreStats.errors + scoreStats.missed} faults lost`
          : "60s live run"
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Every run randomizes which fix clears each fault so muscle memory cannot carry you.
            Memorize or reference the protocol strip below, prioritize Critical alerts first, and
            dismiss Sensor Ghosts instead of firing real fixes at them. On desktop, Q/W/E target
            the highlighted urgent fault and R dismisses the earliest Sensor Ghost.
          </p>

          <div className="grid gap-3 border-y border-hairline py-5 sm:grid-cols-2 lg:grid-cols-4">
            {config.protocolKey.map((item) => (
              <div key={item.code} className="rounded-xl bg-panel px-4 py-3.5">
                <div className="text-sm font-medium text-ink-muted">{item.label}</div>
                <div className="mt-1 font-display text-lg font-semibold text-brass">
                  {ACTION_BUTTONS.find((b) => b.id === item.requiredAction)?.label}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Start 60-second Redline Control
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Pinned randomized protocol bar */}
          <div className="grid grid-cols-2 gap-2.5 border-b border-hairline pb-4 sm:grid-cols-4">
            {config.protocolKey.map((item) => (
              <div
                key={item.code}
                className="flex items-center justify-between gap-2 rounded-lg bg-panel px-3 py-2 text-sm"
              >
                <span className="text-ink-muted">{item.label}</span>
                <span className="font-semibold text-brass">
                  {ACTION_BUTTONS.find((b) => b.id === item.requiredAction)?.label}
                </span>
              </div>
            ))}
          </div>

          {/* 6 Studio Subsystems */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(() => {
              const urgentTargetId = pickKeyboardTarget(activeFaults, "purge")?.id ?? null;
              const dismissTargetId = pickKeyboardTarget(activeFaults, "ignore")?.id ?? null;
              return config.stations.map((stationName, index) => {
              const fault = activeFaults.find((f) => f.stationIndex === index);
              const fb = feedback?.station === index ? feedback : null;
              const isCritical = fault?.priority === "critical";
              const isNoise = fault?.priority === "noise";
              const isUrgentKeyTarget = Boolean(fault && fault.id === urgentTargetId);
              const isDismissKeyTarget = Boolean(fault && fault.id === dismissTargetId);
              const ttlRatio = fault
                ? Math.max(0, Math.min(1, (fault.expiresAtMs - nowMs) / (fault.ttlSec * 1000)))
                : 0;

              return (
                <div
                  key={stationName}
                  className={`relative flex min-h-[196px] flex-col justify-between overflow-hidden rounded-xl border p-4 transition-colors duration-150 ${
                    fb
                      ? fb.ok
                        ? "border-verified bg-verified-dim"
                        : "border-redzone bg-redzone-dim"
                      : isCritical
                        ? `border-redzone bg-panel ${isUrgentKeyTarget ? "ring-1 ring-brass/70" : ""}`
                        : fault
                          ? `border-brass/70 bg-panel ${isUrgentKeyTarget ? "ring-1 ring-brass/70" : ""}`
                          : "border-hairline bg-panel/60"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-display text-base font-semibold text-ink">
                      {stationName}
                    </div>
                    {fault ? (
                      <div className="flex items-center gap-2">
                        {isUrgentKeyTarget ? (
                          <span className="hidden text-xs font-medium text-brass lg:inline">
                            Key target
                          </span>
                        ) : null}
                        <span
                          className={`text-sm font-semibold ${
                            isCritical
                              ? "text-redzone-ink"
                              : isNoise
                                ? "text-ink-muted"
                                : "text-brass"
                          }`}
                        >
                          {isCritical ? "Critical" : isNoise ? "Unverified" : "Active"}
                        </span>
                      </div>
                    ) : (
                      <ShieldCheck className="h-4 w-4 text-verified/80" />
                    )}
                  </div>

                  {fault ? (
                    <div className="mt-3 space-y-3 pb-1">
                      <div className="flex items-center gap-2 text-base font-medium text-ink">
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 ${
                            isCritical ? "text-redzone-ink" : "text-brass"
                          }`}
                        />
                        <span>{fault.faultLabel}</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {ACTION_BUTTONS.map((btn) => {
                          const isIgnore = btn.id === "ignore";
                          const showKeycap = isIgnore ? isDismissKeyTarget : isUrgentKeyTarget;
                          return (
                            <button
                              key={btn.id}
                              type="button"
                              aria-label={isIgnore ? "Dismiss sensor ghost" : btn.label}
                              onClick={() => handleStationAction(fault, btn.id)}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-hairline-strong bg-studio px-2.5 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:border-brass hover:text-brass"
                            >
                              <span>{isIgnore ? "Dismiss" : btn.label}</span>
                              {showKeycap ? (
                                <kbd className="hidden rounded border border-hairline-strong bg-obsidian/70 px-1.5 py-0.5 font-sans text-[11px] font-medium text-brass tabular-nums lg:inline">
                                  {btn.shortcut}
                                </kbd>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="py-6 text-sm text-ink-muted">Nominal telemetry</div>
                  )}

                  {fault ? (
                    <div
                      className="absolute inset-x-0 bottom-0 h-1 bg-hairline"
                      aria-hidden="true"
                    >
                      <div
                        className={`h-full w-full origin-left transition-transform duration-100 ease-linear ${
                          isCritical
                            ? "bg-redzone"
                            : isNoise
                              ? "bg-ink-muted/60"
                              : "bg-brass"
                        }`}
                        style={{ transform: `scaleX(${ttlRatio})` }}
                      />
                    </div>
                  ) : null}
                </div>
              );
              });
            })()}
          </div>
        </div>
      )}
    </TrialShell>
  );
}
