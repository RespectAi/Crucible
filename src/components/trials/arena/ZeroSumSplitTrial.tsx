"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { studioAudio } from "@/lib/audio";
import { requestCastTurn } from "@/lib/ai/client";
import { generateNegotiationScenario } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type RivalTone = "convinced" | "skeptical" | "defensive" | "calculating";

interface DealLine {
  castId?: string;
  speaker: string;
  message: string;
  isPlayer?: boolean;
  tone?: RivalTone;
}

const TURN_TIME_LIMIT_SEC = 45;

const TONE_BADGE_STYLES: Record<RivalTone, string> = {
  convinced: "border-verified/50 bg-verified-dim text-verified",
  skeptical: "border-brass/50 bg-brass-dim text-brass",
  defensive: "border-redzone/50 bg-redzone-dim text-redzone-ink",
  calculating: "border-hairline-strong bg-studio text-ink-muted",
};

export function ZeroSumSplitTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  stepLabel,
  onComplete,
}: TrialComponentProps) {
  const scenario = useMemo(() => generateNegotiationScenario(seed, cast), [seed, cast]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [turn, setTurn] = useState(1);
  const [remainingSec, setRemainingSec] = useState(TURN_TIME_LIMIT_SEC);
  const [proposedPct, setProposedPct] = useState(55);
  const [rationale, setRationale] = useState("");
  const [sending, setSending] = useState(false);
  const [lines, setLines] = useState<DealLine[]>([]);
  const [rivalTone, setRivalTone] = useState<RivalTone>("calculating");
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [counterOfferPct, setCounterOfferPct] = useState<number | null>(null);
  const [rubricNote, setRubricNote] = useState<string | null>(null);
  const [lastAiSource, setLastAiSource] = useState<"ai" | "fallback" | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef(0);
  const turnStartedAtRef = useRef(0);
  const sendingRef = useRef(false);
  const finishedRef = useRef(false);
  const persuasionScoresRef = useRef<number[]>([]);
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const latestRef = useRef({
    turn,
    proposedPct,
    rationale,
    lines,
    phase,
  });
  latestRef.current = { turn, proposedPct, rationale, lines, phase };

  const currentPool = Math.round(
    scenario.initialPool * Math.pow(1 - scenario.shrinkRatePerTurn, turn - 1)
  );
  const shrinkPctLabel = `${Math.round(scenario.shrinkRatePerTurn * 1000) / 10}%`;

  useEffect(() => {
    if (phase !== "active") return;
    turnStartedAtRef.current = Date.now();
    setRemainingSec(TURN_TIME_LIMIT_SEC);

    const timer = window.setInterval(() => {
      if (sendingRef.current || finishedRef.current) return;
      const left = Math.max(
        0,
        TURN_TIME_LIMIT_SEC - (Date.now() - turnStartedAtRef.current) / 1000
      );
      setRemainingSec(left);
      if (left <= 0) {
        void sendOffer(true);
      }
    }, 200);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, turn]);

  useEffect(() => {
    if (phase !== "active") return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [lines, sending, phase]);

  function startTrial() {
    startedAtRef.current = Date.now();
    turnStartedAtRef.current = Date.now();
    sendingRef.current = false;
    finishedRef.current = false;
    telemetryRef.current = [];
    persuasionScoresRef.current = [];
    setTurn(1);
    setRemainingSec(TURN_TIME_LIMIT_SEC);
    setProposedPct(55);
    setRationale("");
    setCounterOfferPct(null);
    setRubricNote(null);
    setLastAiSource(null);
    setLines([
      {
        castId: scenario.rival.id,
        speaker: scenario.rival.name,
        message: `There is $${scenario.initialPool.toLocaleString()} on the table, and we burn ${shrinkPctLabel} every round we stall. Make me an offer I can actually sign.`,
        tone: "calculating",
      },
    ]);
    setRivalTone("calculating");
    setActiveSpeakerId(scenario.rival.id);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function sendOffer(autoOnTimeout = false) {
    const snap = latestRef.current;
    if (sendingRef.current || finishedRef.current || snap.phase !== "active") return;
    const text = snap.rationale.trim() || (autoOnTimeout ? "Locking this split before the turn clock burns more of the pool." : "");
    if (!text) return;

    sendingRef.current = true;
    setSending(true);

    const activeTurn = snap.turn;
    const activePct = snap.proposedPct;
    const activePool = Math.round(
      scenario.initialPool * Math.pow(1 - scenario.shrinkRatePerTurn, activeTurn - 1)
    );
    const playerMsg = `Offer: ${activePct}% to me / ${100 - activePct}% to you. ${text}`;
    const updatedLines: DealLine[] = [
      ...snap.lines,
      { speaker: contestantHandle, message: playerMsg, isPlayer: true },
    ];
    setLines(updatedLines);
    setRationale("");

    telemetryRef.current.push({
      type: "negotiation_offer",
      ts: Date.now(),
      meta: { turn: activeTurn, proposedPct: activePct, currentPool: activePool, autoOnTimeout },
    });

    const { data } = await requestCastTurn({
      mode: "negotiation",
      scenarioTitle: "Zero-Sum Split",
      scenarioContext: `Shrinking-pie cash split. Rival has hidden walkaway floor of ${scenario.rivalWalkawayPct}%.`,
      playerHandle: contestantHandle,
      playerMessage: playerMsg,
      turnNumber: activeTurn,
      cast: [scenario.rival],
      history: updatedLines.map((l) => ({ speaker: l.speaker, message: l.message })),
      negotiationOfferPct: activePct,
      rivalWalkawayPct: scenario.rivalWalkawayPct,
      currentPool: activePool,
    });

    setLastAiSource(data.source);
    persuasionScoresRef.current.push(data.rubricSnapshot.persuasion);
    if (data.rubricSnapshot.note) {
      setRubricNote(data.rubricSnapshot.note);
    }

    const reply = data.replies[0];
    if (reply) {
      setRivalTone(reply.tone);
      setActiveSpeakerId(reply.castId);
      setLines((prev) => [
        ...prev,
        { castId: reply.castId, speaker: reply.speaker, message: reply.message, tone: reply.tone },
      ]);
    }

    const rawCounter = data.negotiationStatus?.counterOfferPlayerPct;
    if (typeof rawCounter === "number" && Number.isFinite(rawCounter)) {
      setCounterOfferPct(Math.max(25, Math.min(75, Math.round(rawCounter))));
    } else {
      setCounterOfferPct(null);
    }

    const accepted = data.negotiationStatus?.accepted ?? false;
    const walkedAway =
      data.negotiationStatus?.walkedAway || (activeTurn >= scenario.maxTurns && !accepted);

    if (accepted) {
      studioAudio.play("vault_unlock");
      sendingRef.current = false;
      setSending(false);
      finalize({
        outcome: "signed",
        finalPlayerPct: activePct,
        finalPool: activePool,
        turnsUsed: activeTurn,
        source: data.source,
        modelUsed: data.modelUsed,
      });
      return;
    }

    if (walkedAway) {
      studioAudio.play("verdict");
      sendingRef.current = false;
      setSending(false);
      finalize({
        outcome: "walked_away",
        finalPlayerPct: 0,
        finalPool: 0,
        turnsUsed: activeTurn,
        source: data.source,
        modelUsed: data.modelUsed,
      });
      return;
    }

    studioAudio.play("comms");
    sendingRef.current = false;
    setSending(false);
    setTurn(Math.min(scenario.maxTurns, activeTurn + 1));
  }

  function finalize(params: {
    outcome: "signed" | "walked_away";
    finalPlayerPct: number;
    finalPool: number;
    turnsUsed: number;
    source: "ai" | "fallback";
    modelUsed?: string;
  }) {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setPhase("done");
    const avgPersuasion =
      persuasionScoresRef.current.length > 0
        ? Math.round(
            persuasionScoresRef.current.reduce((a, b) => a + b, 0) /
              persuasionScoresRef.current.length
          )
        : 55;

    const optimalPlayerPct = 100 - scenario.rivalWalkawayPct;
    const dollarsCaptured = Math.round((params.finalPool * params.finalPlayerPct) / 100);
    const maxTheoreticalDollars = Math.round((scenario.initialPool * optimalPlayerPct) / 100);
    const captureRatio =
      maxTheoreticalDollars > 0 ? Math.min(1, dollarsCaptured / maxTheoreticalDollars) : 0;

    const rawScore =
      params.outcome === "walked_away"
        ? Math.max(15, Math.min(44, Math.round(avgPersuasion * 0.45)))
        : Math.max(35, Math.min(98, Math.round(captureRatio * 68 + avgPersuasion * 0.32)));

    const weaknesses: WeaknessSignal[] = [];
    if (params.outcome === "walked_away") {
      weaknesses.push({
        id: "reckless_overreach",
        domain: "negotiation",
        title: "Pushed past walk-away floor into zero-sum collapse",
        severity: "high",
        evidence: `${scenario.rival.name} walked away on turn ${params.turnsUsed} when demands crossed their hidden ${scenario.rivalWalkawayPct}% floor, leaving $0 for both players.`,
        trialId: "zero-sum-split",
      });
    } else if (params.finalPlayerPct < 45) {
      weaknesses.push({
        id: "loss_aversion_freeze",
        domain: "negotiation",
        title: "Conceded excess value early",
        severity: "moderate",
        evidence: `Accepted ${params.finalPlayerPct}% of the pool even though rival would have settled up to ${optimalPlayerPct}%.`,
        trialId: "zero-sum-split",
      });
    }

    const result: TrialResult = {
      trialId: "zero-sum-split",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "negotiation",
      rawScore,
      subMetrics: {
        dollarsCaptured,
        finalPlayerPct: params.finalPlayerPct,
        turnsUsed: params.turnsUsed,
        avgPersuasion,
      },
      domainContributions: {
        negotiation: rawScore,
        social: avgPersuasion,
        risk: params.outcome === "walked_away" ? 32 : Math.round(captureRatio * 90),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "zero-sum-split",
          summary:
            params.outcome === "signed"
              ? `Closed a ${params.finalPlayerPct}/${100 - params.finalPlayerPct} split with ${scenario.rival.name} on turn ${params.turnsUsed}, capturing $${dollarsCaptured.toLocaleString()}.`
              : `Pushed ${scenario.rival.name} into a $0 walk-away collapse on turn ${params.turnsUsed}.`,
          sentiment: params.outcome === "signed" ? "positive" : "negative",
          affectedCastIds: [scenario.rival.id],
        },
      ],
      highlights: [
        params.outcome === "signed"
          ? `Closed a ${params.finalPlayerPct}/${100 - params.finalPlayerPct} split on turn ${params.turnsUsed}, capturing $${dollarsCaptured.toLocaleString()}.`
          : `Negotiation collapsed on turn ${params.turnsUsed} with $0 captured after crossing the rival's walk-away threshold.`,
      ],
      aiSource: params.source,
      modelUsed: params.modelUsed,
    };
    onComplete(result);
  }

  return (
    <TrialShell
      title="Zero-Sum Split"
      subtitle={`Negotiate a shrinking prize pool with ${scenario.rival.name} before the deal collapses.`}
      stepLabel={stepLabel ?? "Skill Arena · Negotiation"}
      timeRemainingSec={phase === "active" ? remainingSec : TURN_TIME_LIMIT_SEC}
      totalTimeSec={TURN_TIME_LIMIT_SEC}
      inRedZone={phase === "active" && remainingSec <= 10}
      progressLabel={`Turn ${turn} of ${scenario.maxTurns} · Pool $${currentPool.toLocaleString()}`}
      engineStatus={lastAiSource ? (lastAiSource === "ai" ? "live" : "fallback") : undefined}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            You and {scenario.rival.name} ({scenario.rival.roleTitle}) must sign a split of a{" "}
            ${scenario.initialPool.toLocaleString()} pool within {scenario.maxTurns} turns. Every
            unsigned round burns {shrinkPctLabel} of the total pool, and each turn runs on a
            45-second shot clock. Your rival has a hidden walk-away floor: anchor hard enough to
            capture strong value without triggering a walk-away.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Open bargaining table
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hairline bg-panel px-4 py-3">
            <div className="flex items-center gap-3">
              <CastPortrait
                castId={scenario.rival.id}
                name={scenario.rival.name}
                initials={scenario.rival.initials}
                size="sm"
                activeSpeaker={activeSpeakerId === scenario.rival.id}
                stance={scenario.rival.stanceLabel}
              />
              <div>
                <div className="font-display text-sm font-semibold text-ink">
                  {scenario.rival.name}
                </div>
                <div className="text-xs text-ink-muted">{scenario.rival.roleTitle}</div>
              </div>
            </div>
            <span
              className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold capitalize ${TONE_BADGE_STYLES[rivalTone]}`}
            >
              {rivalTone}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-4 border-b border-hairline pb-4 tabular-nums">
            <div>
              <div className="text-sm text-ink-muted">Live prize pool</div>
              <div className="font-display text-xl font-semibold text-brass">
                ${currentPool.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-sm text-ink-muted">Your proposal</div>
              <div className="font-display text-xl font-semibold text-ink">
                {proposedPct}% (${Math.round((currentPool * proposedPct) / 100).toLocaleString()})
              </div>
            </div>
            <div>
              <div className="text-sm text-ink-muted">{scenario.rival.name.split(" ")[0]} gets</div>
              <div className="font-display text-xl font-semibold text-ink">
                {100 - proposedPct}% ($
                {Math.round((currentPool * (100 - proposedPct)) / 100).toLocaleString()})
              </div>
            </div>
          </div>

          <div
            role="log"
            aria-live="polite"
            className="max-h-[260px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4"
          >
            {lines.map((line, idx) => {
              const speakerMember = line.isPlayer
                ? undefined
                : (line.castId === scenario.rival.id ||
                    line.speaker.toLowerCase() === scenario.rival.name.toLowerCase()
                    ? scenario.rival
                    : cast.find(
                        (c) =>
                          (line.castId && c.id === line.castId) ||
                          c.name.toLowerCase() === line.speaker.toLowerCase()
                      ));

              return (
                <div
                  key={idx}
                  className={`rounded-lg px-3.5 py-2.5 text-sm ${
                    line.isPlayer
                      ? "ml-6 border border-brass/50 bg-brass-dim text-ink"
                      : "mr-4 bg-panel text-ink"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {speakerMember ? (
                      <CastPortrait
                        castId={speakerMember.id}
                        name={speakerMember.name}
                        initials={speakerMember.initials}
                        size="xs"
                        stance={speakerMember.stanceLabel}
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-brass">{line.speaker}</span>
                        {line.tone ? (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${TONE_BADGE_STYLES[line.tone]}`}
                          >
                            {line.tone}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-ink">{line.message}</p>
                    </div>
                  </div>
                </div>
              );
            })}
            {sending ? (
              <div className="text-sm text-ink-muted">
                {scenario.rival.name} is weighing your offer...
              </div>
            ) : null}
            <div ref={messagesEndRef} />
          </div>

          {rubricNote ? (
            <div className="rounded-lg border border-hairline bg-panel/80 px-4 py-2.5 text-xs text-ink-muted">
              <span className="font-semibold text-brass">Table read:</span> {rubricNote}
            </div>
          ) : null}

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="text-ink-muted">Adjust your share</span>
                <div className="flex items-center gap-3">
                  {counterOfferPct !== null && phase === "active" ? (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        setProposedPct(counterOfferPct);
                        studioAudio.play("tick");
                      }}
                      className="rounded-lg border border-brass/60 bg-brass-dim px-2.5 py-1 text-xs font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian disabled:opacity-40"
                    >
                      Match counter ({counterOfferPct}% / {100 - counterOfferPct}%)
                    </button>
                  ) : null}
                  <span className="font-semibold text-brass tabular-nums">
                    You {proposedPct}% / Rival {100 - proposedPct}%
                  </span>
                </div>
              </div>
              <input
                type="range"
                min={25}
                max={75}
                step={1}
                aria-label="Your share percentage"
                disabled={sending || phase !== "active"}
                value={proposedPct}
                onChange={(e) => setProposedPct(Number(e.target.value))}
                className="brass-slider w-full disabled:opacity-50"
              />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                maxLength={500}
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void sendOffer(false);
                  }
                }}
                disabled={sending || phase !== "active"}
                placeholder="State why they should sign this split now..."
                className="flex-1 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void sendOffer(false)}
                disabled={sending || !rationale.trim() || phase !== "active"}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brass px-5 py-2.5 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Propose
              </button>
            </div>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
