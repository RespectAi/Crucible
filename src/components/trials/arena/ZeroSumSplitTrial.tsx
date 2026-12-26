"use client";

import { useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import type { CastTurnResponse } from "@/lib/ai/fallback";
import { generateNegotiationScenario } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface DealLine {
  speaker: string;
  message: string;
  isPlayer?: boolean;
}

export function ZeroSumSplitTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  onComplete,
}: TrialComponentProps) {
  const scenario = useMemo(() => generateNegotiationScenario(seed, cast), [seed, cast]);
  const [phase, setPhase] = useState<"briefing" | "active" | "done">("briefing");
  const [turn, setTurn] = useState(1);
  const [proposedPct, setProposedPct] = useState(55);
  const [rationale, setRationale] = useState("");
  const [sending, setSending] = useState(false);
  const [lines, setLines] = useState<DealLine[]>([]);

  const startedAtRef = useRef(0);
  const persuasionScoresRef = useRef<number[]>([]);
  const telemetryRef = useRef<TelemetryEvent[]>([]);

  const currentPool = Math.round(
    scenario.initialPool * Math.pow(1 - scenario.shrinkRatePerTurn, turn - 1)
  );

  function startTrial() {
    startedAtRef.current = Date.now();
    telemetryRef.current = [];
    persuasionScoresRef.current = [];
    setTurn(1);
    setProposedPct(55);
    setRationale("");
    setLines([
      {
        speaker: scenario.rival.name,
        message: `There is $${scenario.initialPool.toLocaleString()} on the table, and we lose 10% every round we stall. Make me an offer I can actually sign.`,
      },
    ]);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function sendOffer() {
    if (sending || !rationale.trim() || phase !== "active") return;
    setSending(true);

    const playerMsg = `Offer: ${proposedPct}% to me / ${100 - proposedPct}% to you. ${rationale.trim()}`;
    const updatedLines = [...lines, { speaker: contestantHandle, message: playerMsg, isPlayer: true }];
    setLines(updatedLines);
    setRationale("");

    telemetryRef.current.push({
      type: "negotiation_offer",
      ts: Date.now(),
      meta: { turn, proposedPct, currentPool },
    });

    try {
      const res = await fetch("/api/ai/cast-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "negotiation",
          scenarioTitle: "Zero-Sum Split",
          scenarioContext: `Shrinking-pie cash split. Rival has hidden walkaway floor of ${scenario.rivalWalkawayPct}%.`,
          playerHandle: contestantHandle,
          playerMessage: playerMsg,
          turnNumber: turn,
          cast: [scenario.rival],
          history: updatedLines.map((l) => ({ speaker: l.speaker, message: l.message })),
          negotiationOfferPct: proposedPct,
          rivalWalkawayPct: scenario.rivalWalkawayPct,
          currentPool,
        }),
      });

      if (res.ok) {
        const data = (await res.json()) as CastTurnResponse;
        persuasionScoresRef.current.push(data.rubricSnapshot.persuasion);
        const reply = data.replies[0];
        if (reply) {
          setLines((prev) => [...prev, { speaker: reply.speaker, message: reply.message }]);
        }

        const accepted = data.negotiationStatus?.accepted ?? false;
        const walkedAway =
          data.negotiationStatus?.walkedAway || (turn >= scenario.maxTurns && !accepted);

        if (accepted) {
          studioAudio.play("confirm");
          finalize({
            outcome: "signed",
            finalPlayerPct: proposedPct,
            finalPool: currentPool,
            turnsUsed: turn,
            source: data.source,
            modelUsed: data.modelUsed,
          });
          return;
        }

        if (walkedAway) {
          studioAudio.play("error");
          finalize({
            outcome: "walked_away",
            finalPlayerPct: 0,
            finalPool: 0,
            turnsUsed: turn,
            source: data.source,
            modelUsed: data.modelUsed,
          });
          return;
        }

        studioAudio.play("tick");
        setTurn((t) => t + 1);
      }
    } catch {
      setTurn((t) => t + 1);
    } finally {
      setSending(false);
    }
  }

  function finalize(params: {
    outcome: "signed" | "walked_away";
    finalPlayerPct: number;
    finalPool: number;
    turnsUsed: number;
    source: "ai" | "fallback";
    modelUsed?: string;
  }) {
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
      memoryEvents: [],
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
      stepLabel="Skill Arena · Negotiation"
      progressLabel={`Turn ${turn} of ${scenario.maxTurns} · Pool $${currentPool.toLocaleString()}`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            You and {scenario.rival.name} ({scenario.rival.roleTitle}) must sign a split of a{" "}
            ${scenario.initialPool.toLocaleString()} pool within 4 turns. Every unsigned round burns
            10% of the total pool. Your rival has a hidden walk-away floor: anchor hard enough to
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

          <div className="max-h-[260px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className={`rounded-lg px-3.5 py-2.5 text-sm ${
                  line.isPlayer
                    ? "ml-6 border border-brass/50 bg-brass-dim text-ink"
                    : "mr-4 bg-panel text-ink"
                }`}
              >
                <div className="font-semibold text-brass">{line.speaker}</div>
                <p className="mt-0.5 text-ink">{line.message}</p>
              </div>
            ))}
            {sending ? (
              <div className="text-sm text-ink-muted">
                {scenario.rival.name} is weighing your offer...
              </div>
            ) : null}
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-ink-muted">Adjust your share</span>
                <span className="font-semibold text-brass tabular-nums">
                  You {proposedPct}% / Rival {100 - proposedPct}%
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={75}
                step={1}
                value={proposedPct}
                onChange={(e) => setProposedPct(Number(e.target.value))}
                className="brass-slider w-full"
              />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    sendOffer();
                  }
                }}
                disabled={sending || phase !== "active"}
                placeholder="State why they should sign this split now..."
                className="flex-1 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
              <button
                type="button"
                onClick={sendOffer}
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
