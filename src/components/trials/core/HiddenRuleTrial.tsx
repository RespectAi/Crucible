"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studioAudio } from "@/lib/audio";
import {
  analyzeHiddenRuleTelemetry,
  analyzePostErrorTilt,
  buildWeaknessFromHiddenRule,
  buildWeaknessFromTilt,
} from "@/lib/telemetry";
import {
  generateHiddenRuleDeck,
  type CardBorder,
  type CardColor,
  type CardShape,
  type RuleCard,
} from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

const COLOR_HEX: Record<CardColor, string> = {
  brass: "#d9a441",
  crimson: "#ef4444",
  emerald: "#10b981",
  slate: "#94a3b8",
};

const BORDER_STYLE: Record<CardBorder, string> = {
  solid: "border-2 border-solid",
  dashed: "border-2 border-dashed",
  double: "border-[5px] border-double",
  dotted: "border-[3px] border-dotted",
};

function ShapeIcon({ shape, color }: { shape: CardShape; color: CardColor }) {
  const fill = COLOR_HEX[color];
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      {shape === "triangle" ? (
        <polygon points="14,3 25,24 3,24" fill={fill} />
      ) : shape === "circle" ? (
        <circle cx="14" cy="14" r="10" fill={fill} />
      ) : shape === "square" ? (
        <rect x="4" y="4" width="20" height="20" rx="2" fill={fill} />
      ) : (
        <polygon points="14,2 26,14 14,26 2,14" fill={fill} />
      )}
    </svg>
  );
}

function CardVisual({
  card,
  label,
  highlight,
  hotkey,
}: {
  card: RuleCard;
  label?: string;
  highlight?: "correct" | "wrong" | null;
  hotkey?: number;
}) {
  const borderClass = BORDER_STYLE[card.border];
  const colorBorder =
    highlight === "correct"
      ? "border-verified bg-verified-dim"
      : highlight === "wrong"
        ? "border-redzone bg-redzone-dim"
        : "border-hairline-strong bg-panel";

  return (
    <div
      className={`relative flex flex-col items-center justify-between rounded-xl px-4 py-4 transition-colors duration-150 ${borderClass} ${colorBorder}`}
    >
      {typeof hotkey === "number" ? (
        <kbd
          aria-hidden="true"
          className="absolute top-2 left-2 inline-flex h-5 min-w-5 items-center justify-center rounded border border-hairline-strong bg-obsidian/80 px-1 font-mono text-[11px] font-semibold text-ink-muted"
        >
          {hotkey}
        </kbd>
      ) : null}
      <div className="flex min-h-[68px] flex-wrap items-center justify-center gap-2">
        {Array.from({ length: card.count }).map((_, i) => (
          <ShapeIcon key={i} shape={card.shape} color={card.color} />
        ))}
      </div>
      <div className="mt-3 text-center text-sm text-ink-muted">
        {label ? <span className="font-medium text-ink">{label}</span> : null}
        <div className="text-xs capitalize text-ink-muted">
          {card.count} {card.color} {card.shape} · {card.border}
        </div>
      </div>
    </div>
  );
}

const CARD_PACE_LIMIT_SEC = 9;

export function HiddenRuleTrial({ seed, mode, stepLabel, onComplete }: TrialComponentProps) {
  const deck = useMemo(() => generateHiddenRuleDeck(seed), [seed]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [roundIdx, setRoundIdx] = useState(0);
  const [cardRemainingSec, setCardRemainingSec] = useState(CARD_PACE_LIMIT_SEC);
  const [feedback, setFeedback] = useState<{ slot: number | null; ok: boolean; timedOut?: boolean } | null>(null);
  const [streak, setStreak] = useState(0);

  const startedAtRef = useRef<number>(0);
  const roundShownAtRef = useRef<number>(0);
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const lockedRef = useRef(false);
  const finishedRef = useRef(false);
  const advanceTimerRef = useRef<number | null>(null);

  const currentRound = deck.rounds[roundIdx];

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  const finishTrial = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setPhase("done");
    const summary = analyzeHiddenRuleTelemetry(telemetryRef.current);
    const tilt = analyzePostErrorTilt(telemetryRef.current, ["rule_sort"]);
    const baseWeaknesses = buildWeaknessFromHiddenRule(summary, "hidden-rule");
    const tiltWeaknesses =
      tilt.tilted && summary.postErrorRecoveryRate < 55
        ? buildWeaknessFromTilt(tilt, "adaptability", "hidden-rule")
        : [];
    const weaknesses = [...baseWeaknesses, ...tiltWeaknesses];

    const lagPenalty = Math.max(0, summary.avgAdaptationLag - 1.8) * 6;
    const persevPenalty = summary.perseverativeErrors * 3.5;

    const rawScore = Math.max(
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

    const logicContribution = Math.max(
      18,
      Math.min(95, Math.round(summary.overallAccuracy * 0.8 + 14 - summary.perseverativeErrors * 2.5))
    );

    const result: TrialResult = {
      trialId: "hidden-rule",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "adaptability",
      rawScore,
      subMetrics: {
        overallAccuracy: summary.overallAccuracy,
        perseverativeErrors: summary.perseverativeErrors,
        avgAdaptationLag: summary.avgAdaptationLag,
        postErrorRecoveryRate: summary.postErrorRecoveryRate,
        postErrorTiltDrop: tilt.tiltDrop,
      },
      domainContributions: {
        adaptability: rawScore,
        logic: logicContribution,
        pressure: Math.max(25, Math.min(92, summary.postErrorRecoveryRate)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "hidden-rule",
          summary:
            summary.avgAdaptationLag <= 2.3
              ? `Detected silent rule changes in ${summary.avgAdaptationLag} moves on average.`
              : `Clung to outdated sorting rules (${summary.perseverativeErrors} perseverative errors).`,
          sentiment: summary.avgAdaptationLag <= 2.3 ? "positive" : "neutral",
        },
      ],
      castTrustDeltas: rawScore >= 70 ? { toby: 5, amara: 3 } : {},
      castThreatDeltas: rawScore >= 76 ? { toby: 6, kira: 5 } : {},
      highlights: [
        `Solved ${summary.overallAccuracy}% of hidden-rule sorts with an average adaptation lag of ${summary.avgAdaptationLag} moves after silent shifts.`,
      ],
      aiSource: "procedural",
    };

    onComplete(result);
  }, [mode, onComplete, seed]);

  const advanceRound = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
    }
    advanceTimerRef.current = window.setTimeout(() => {
      advanceTimerRef.current = null;
      setFeedback(null);
      lockedRef.current = false;
      if (roundIdx + 1 >= deck.rounds.length) {
        finishTrial();
      } else {
        setRoundIdx((i) => i + 1);
        roundShownAtRef.current = Date.now();
        setCardRemainingSec(CARD_PACE_LIMIT_SEC);
      }
    }, 360);
  }, [deck.rounds.length, finishTrial, roundIdx]);

  const handleSelectAnchor = useCallback(
    (slotIndex: number) => {
      if (phase !== "active" || lockedRef.current || finishedRef.current || !currentRound) return;
      lockedRef.current = true;

      const now = Date.now();
      const reactionMs = Math.max(100, now - roundShownAtRef.current);
      const isCorrect = slotIndex === currentRound.correctSlot;
      // Heaton WCST rule: never mark the first shift-onset card as perseverative
      const isPerseverative =
        !isCorrect &&
        !currentRound.justShifted &&
        currentRound.previousRuleSlot !== null &&
        slotIndex === currentRound.previousRuleSlot;

      telemetryRef.current.push({
        type: "rule_sort",
        ts: now,
        reactionMs,
        remainingMs: Math.max(0, CARD_PACE_LIMIT_SEC * 1000 - reactionMs),
        inRedZone: reactionMs >= (CARD_PACE_LIMIT_SEC - 3) * 1000,
        correct: isCorrect,
        meta: {
          roundIndex: currentRound.roundIndex,
          activeRule: currentRound.activeRule,
          justShifted: currentRound.justShifted,
          perseverative: isPerseverative,
        },
      });

      studioAudio.play(isCorrect ? "confirm" : "error");
      setFeedback({ slot: slotIndex, ok: isCorrect });
      setStreak((prev) => (isCorrect ? prev + 1 : 0));
      advanceRound();
    },
    [advanceRound, currentRound, phase]
  );

  const handleCardTimeout = useCallback(() => {
    if (phase !== "active" || lockedRef.current || finishedRef.current || !currentRound) return;
    lockedRef.current = true;

    const now = Date.now();
    telemetryRef.current.push({
      type: "rule_sort",
      ts: now,
      reactionMs: CARD_PACE_LIMIT_SEC * 1000,
      remainingMs: 0,
      inRedZone: true,
      correct: false,
      meta: {
        roundIndex: currentRound.roundIndex,
        activeRule: currentRound.activeRule,
        justShifted: currentRound.justShifted,
        perseverative: false,
        reason: "timeout",
      },
    });

    studioAudio.play("error");
    setFeedback({ slot: null, ok: false, timedOut: true });
    setStreak(0);
    advanceRound();
  }, [advanceRound, currentRound, phase]);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      if (lockedRef.current || finishedRef.current) return;
      const elapsedSec = (Date.now() - roundShownAtRef.current) / 1000;
      const left = Math.max(0, CARD_PACE_LIMIT_SEC - elapsedSec);
      setCardRemainingSec(left);
      if (left <= 0) {
        handleCardTimeout();
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [handleCardTimeout, phase, roundIdx]);

  useEffect(() => {
    if (phase !== "active") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key >= "1" && e.key <= "4") {
        handleSelectAnchor(Number(e.key) - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSelectAnchor, phase]);

  function startTrial() {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    const now = Date.now();
    startedAtRef.current = now;
    roundShownAtRef.current = now;
    telemetryRef.current = [];
    lockedRef.current = false;
    finishedRef.current = false;
    setRoundIdx(0);
    setCardRemainingSec(CARD_PACE_LIMIT_SEC);
    setFeedback(null);
    setStreak(0);
    setPhase("active");
    studioAudio.play("shift");
  }

  return (
    <TrialShell
      title="The Hidden Rule"
      subtitle="Match each vault card to the right anchor station. The hidden rule shifts silently mid-run."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 2 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? cardRemainingSec : CARD_PACE_LIMIT_SEC}
      totalTimeSec={CARD_PACE_LIMIT_SEC}
      inRedZone={phase === "active" && cardRemainingSec <= 3}
      progressLabel={
        phase === "active"
          ? `Card ${roundIdx + 1} of ${deck.rounds.length} · Streak ${streak}`
          : `${deck.rounds.length} cards · 9s pace`
      }
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Four anchor stations sit below. Every incoming card matches each station on a different
            attribute: Color, Shape, Count, or Border style. Only one rule is active at a time, and
            it will change silently without warning. Use instant match feedback to discover each
            shift fast.
          </p>

          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Begin sorting crucible
          </button>
        </div>
      ) : currentRound ? (
        <div className="space-y-8">
          {/* 4 Anchor Stations */}
          <div>
            <div className="mb-3 text-sm font-medium text-ink-muted">
              Select the matching anchor station (keys 1 to 4)
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {deck.anchors.map((anchor, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Station ${idx + 1}: ${anchor.count} ${anchor.color} ${anchor.shape}${anchor.count > 1 ? "s" : ""}, ${anchor.border} border`}
                  onClick={() => handleSelectAnchor(idx)}
                  className="text-left transition-transform duration-150 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass"
                >
                  <CardVisual
                    card={anchor}
                    label={`Station ${idx + 1}`}
                    hotkey={idx + 1}
                    highlight={
                      feedback?.slot === idx ? (feedback.ok ? "correct" : "wrong") : null
                    }
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Active Stimulus Vault Card */}
          <div className="flex flex-col items-center border-t border-hairline pt-6">
            <div className="mb-3 text-sm font-medium text-ink-muted">
              Incoming vault card
            </div>
            <div className="w-full max-w-xs">
              <CardVisual
                card={currentRound.card}
                label={
                  feedback
                    ? feedback.ok
                      ? "Rule matched"
                      : feedback.timedOut
                        ? "Time expired"
                        : "Mismatch detected"
                    : "Match by Color, Shape, Count, or Border"
                }
                highlight={feedback ? (feedback.ok ? "correct" : "wrong") : null}
              />
            </div>
          </div>
        </div>
      ) : null}
    </TrialShell>
  );
}
