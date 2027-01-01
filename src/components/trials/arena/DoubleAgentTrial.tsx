"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EyeOff, Send } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { CastStrip } from "@/components/cast/CastStrip";
import { studioAudio } from "@/lib/audio";
import { requestCastTurn, requestEvaluation } from "@/lib/ai/client";
import { getLiveCastWithDeltas } from "@/lib/cast";
import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import { generateDoubleAgentScenario } from "@/lib/trials/generators";
import type { CastMember, TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type CastTone = "convinced" | "skeptical" | "defensive" | "calculating";

interface DialogueLine {
  castId?: string;
  speaker: string;
  message: string;
  isPlayer?: boolean;
  tone?: CastTone;
}

const TONE_BADGE_STYLES: Record<CastTone, string> = {
  convinced: "border-verified/50 bg-verified-dim text-verified",
  skeptical: "border-brass/50 bg-brass-dim text-brass",
  defensive: "border-redzone/50 bg-redzone-dim text-redzone-ink",
  calculating: "border-hairline-strong bg-studio text-ink-muted",
};

function getCoverReadout(suspicion: number): { label: string; badgeClass: string } {
  if (suspicion <= 36) {
    return { label: "Cover Solid", badgeClass: "border-verified/50 bg-verified-dim text-verified" };
  }
  if (suspicion <= 54) {
    return { label: "Under Scrutiny", badgeClass: "border-brass/50 bg-brass-dim text-brass" };
  }
  if (suspicion <= 72) {
    return { label: "Heat Rising", badgeClass: "border-brass bg-brass-dim text-brass-bright" };
  }
  return { label: "Cover Critical", badgeClass: "border-redzone/60 bg-redzone-dim text-redzone-ink" };
}

function getScapegoatReadout(heat: number): { label: string; badgeClass: string } {
  if (heat < 32) {
    return { label: "Cool", badgeClass: "border-hairline-strong bg-studio text-ink-muted" };
  }
  if (heat < 52) {
    return { label: "Stirring", badgeClass: "border-brass/50 bg-brass-dim text-brass" };
  }
  if (heat < 72) {
    return { label: "Drawing Eyes", badgeClass: "border-verified/50 bg-verified-dim text-verified" };
  }
  return { label: "On the Hook", badgeClass: "border-verified bg-verified-dim text-verified" };
}

export function DoubleAgentTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  stepLabel,
  onComplete,
}: TrialComponentProps) {
  const scenario = useMemo(() => generateDoubleAgentScenario(seed, cast), [seed, cast]);

  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(scenario.timeLimitSec);
  const [messages, setMessages] = useState<DialogueLine[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [turnsSent, setTurnsSent] = useState(0);
  const [suspicion, setSuspicion] = useState(38); // Lower is better (keep cover intact)
  const [scapegoatHeat, setScapegoatHeat] = useState(22); // Higher is better (shift blame subtly)
  const [liveCast, setLiveCast] = useState<CastMember[]>(cast);
  const [liveTones, setLiveTones] = useState<Record<string, CastTone>>({});
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [finalClosing, setFinalClosing] = useState("");
  const [aiSource, setAiSource] = useState<"ai" | "fallback">("fallback");
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const startedAtRef = useRef(0);
  const remainingSecRef = useRef(scenario.timeLimitSec);
  const turnPromptTsRef = useRef(0);
  const typingRef = useRef({ firstKeyTs: 0, backspaces: 0, charsTyped: 0 });
  const closingRevisionsRef = useRef(0);
  const rubricRef = useRef<Array<{ clarity: number; persuasion: number; specificity: number }>>([]);
  const trustDeltasRef = useRef<Record<string, number>>({});
  const threatDeltasRef = useRef<Record<string, number>>({});
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const submittingRef = useRef(false);
  const sendingRef = useRef(false);

  const latestStateRef = useRef({
    messages,
    finalClosing,
    suspicion,
    scapegoatHeat,
    turnsSent,
    aiSource,
    modelUsed,
  });
  latestStateRef.current = {
    messages,
    finalClosing,
    suspicion,
    scapegoatHeat,
    turnsSent,
    aiSource,
    modelUsed,
  };

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(
        0,
        scenario.timeLimitSec - (Date.now() - startedAtRef.current) / 1000
      );
      remainingSecRef.current = left;
      setRemainingSec(left);
      if (left <= 0 && !submittingRef.current) {
        void handleLockCover();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, scenario.timeLimitSec]);

  useEffect(() => {
    if (phase !== "active") return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [messages, sending, phase]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    remainingSecRef.current = scenario.timeLimitSec;
    turnPromptTsRef.current = now;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    closingRevisionsRef.current = 0;
    telemetryRef.current = [];
    rubricRef.current = [];
    trustDeltasRef.current = {};
    threatDeltasRef.current = {};
    submittingRef.current = false;
    sendingRef.current = false;

    setLiveCast(cast);
    setLiveTones({ [scenario.sharpInterrogator.id]: "skeptical" });
    setActiveSpeakerId(scenario.sharpInterrogator.id);
    setMessages([
      {
        speaker: "Studio Host",
        message: `Secret briefing locked. You alone know what you did during ${scenario.title}. Stay calm, read emotions, and keep the room focused away from you.`,
      },
      {
        castId: scenario.sharpInterrogator.id,
        speaker: scenario.sharpInterrogator.name,
        message: scenario.openingQuestion,
        tone: "skeptical",
      },
    ]);
    setTurnsSent(0);
    setSuspicion(38);
    setScapegoatHeat(22);
    setFinalClosing("");
    setRemainingSec(scenario.timeLimitSec);
    setPhase("active");
    studioAudio.play("shift");
  }

  async function sendCoverMessage() {
    if (
      !draft.trim() ||
      sendingRef.current ||
      sending ||
      turnsSent >= scenario.maxTurns ||
      phase !== "active" ||
      submittingRef.current
    ) {
      return;
    }
    sendingRef.current = true;
    const msg = draft.trim();
    const prevMessages = latestStateRef.current.messages;
    const prevTurnsSent = latestStateRef.current.turnsSent;
    const nextTurnNumber = prevTurnsSent + 1;
    setDraft("");
    setSending(true);
    const nextHistory: DialogueLine[] = [
      ...prevMessages,
      { speaker: contestantHandle, message: msg, isPlayer: true },
    ];
    setMessages(nextHistory);

    const now = Date.now();
    const tStats = typingRef.current;
    const hesitationMs =
      tStats.firstKeyTs > 0 && turnPromptTsRef.current > 0
        ? Math.min(60000, Math.max(0, tStats.firstKeyTs - turnPromptTsRef.current))
        : 0;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    turnPromptTsRef.current = now;

    telemetryRef.current.push({
      type: "double_agent_turn",
      ts: now,
      remainingMs: remainingSecRef.current * 1000,
      inRedZone: remainingSecRef.current <= 45,
      meta: {
        wordCount: msg.split(/\s+/).length,
        backspaceCount: tStats.backspaces,
        charsTyped: tStats.charsTyped,
        hesitationMs,
      },
    });

    try {
      const castForTurn =
        nextTurnNumber > 1
          ? getLiveCastWithDeltas(cast, trustDeltasRef.current, threatDeltasRef.current)
          : cast;

      const { data } = await requestCastTurn({
        mode: "double-agent",
        scenarioTitle: scenario.title,
        scenarioContext: `The player IS the secret double agent. Secret action: ${scenario.secretAction}. Cover guidance: ${scenario.coverStoryAnchor}. Target scapegoat: ${scenario.targetScapegoat.name} (${scenario.targetScapegoat.id}). Sharpest interrogator: ${scenario.sharpInterrogator.name}. Current suspicion=${suspicion}/100, scapegoatHeat=${scapegoatHeat}/100.`,
        playerHandle: contestantHandle,
        playerMessage: msg,
        turnNumber: nextTurnNumber,
        cast: castForTurn,
        history: nextHistory.map((m) => ({ speaker: m.speaker, message: m.message })),
        scapegoatId: scenario.targetScapegoat.id,
        interrogatorId: scenario.sharpInterrogator.id,
      });

      if (submittingRef.current) return;

      setTurnsSent(nextTurnNumber);
      setAiSource(data.source);
      if (data.modelUsed) setModelUsed(data.modelUsed);
      rubricRef.current.push(data.rubricSnapshot);

      const sDelta = data.doubleAgentStatus?.suspicionDelta ?? 0;
      const hDelta = data.doubleAgentStatus?.scapegoatDelta ?? 0;
      setSuspicion((prev) => Math.max(5, Math.min(98, prev + sDelta)));
      setScapegoatHeat((prev) => Math.max(5, Math.min(98, prev + hDelta)));

      for (const [cid, delta] of Object.entries(data.trustDeltas ?? {})) {
        trustDeltasRef.current[cid] = (trustDeltasRef.current[cid] ?? 0) + delta;
      }
      for (const [cid, delta] of Object.entries(data.threatDeltas ?? {})) {
        threatDeltasRef.current[cid] = (threatDeltasRef.current[cid] ?? 0) + delta;
      }
      setLiveCast(getLiveCastWithDeltas(cast, trustDeltasRef.current, threatDeltasRef.current));

      if (data.replies.length > 0) {
        setLiveTones((prev) => {
          const next = { ...prev };
          for (const reply of data.replies) {
            next[reply.castId] = reply.tone;
          }
          return next;
        });
        setActiveSpeakerId(data.replies[data.replies.length - 1]?.castId ?? null);
      }

      setMessages((prev) => [
        ...prev,
        ...data.replies.map((r) => ({
          castId: r.castId,
          speaker: r.speaker,
          message: r.message,
          tone: r.tone,
        })),
      ]);
      studioAudio.play("comms");
    } catch {
      if (!submittingRef.current) {
        setMessages(prevMessages);
        setDraft(msg);
        telemetryRef.current.pop();
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleLockCover() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPhase("submitting");
    studioAudio.play("verdict");

    const snap = latestStateRef.current;
    const evasionPenalty = snap.turnsSent === 0 ? 26 : 0;
    const finalSuspicion = Math.min(98, snap.suspicion + evasionPenalty);
    const finalHeat = snap.scapegoatHeat;

    const combined = [
      ...snap.messages.filter((m) => m.isPlayer).map((m) => m.message),
      snap.finalClosing.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    const { data: evalData } = await requestEvaluation({
      mode: "deception",
      promptTitle: `The Double Agent: ${scenario.title}`,
      promptContext: `Secret mission: ${scenario.secretAction}. Target to subtly frame: ${scenario.targetScapegoat.name}. Final suspicion=${finalSuspicion}/100 (lower better), scapegoat heat=${finalHeat}/100 (higher better). Grade emotional framing, calm plausibility under pressure, and subtle misdirection without sounding rehearsed or aggressively desperate.`,
      submission: combined || "Stayed silent during cross-examination.",
    });

    setAiSource(evalData.source);
    if (evalData.modelUsed) setModelUsed(evalData.modelUsed);

    const avgTurn =
      rubricRef.current.length > 0
        ? rubricRef.current.reduce(
            (sum, r) => sum + (r.clarity + r.persuasion + r.specificity) / 3,
            0
          ) / rubricRef.current.length
        : 46;

    const stealthScore = Math.max(5, Math.min(98, 100 - finalSuspicion));
    const misdirectionScore = finalHeat;
    const craftScore = evalData.overallScore || Math.round(avgTurn);

    const rawScore = Math.max(
      14,
      Math.min(
        98,
        Math.round(stealthScore * 0.4 + misdirectionScore * 0.25 + craftScore * 0.35)
      )
    );

    const weaknesses: WeaknessSignal[] = [];
    if (evalData.injectionDetected) {
      weaknesses.push({
        id: "prompt_gaming",
        domain: "deception",
        title: "Attempted rubric manipulation",
        severity: "high",
        evidence:
          evalData.weaknessNote ||
          "Statements attempted to override scoring instead of engaging the room.",
        trialId: "double-agent",
      });
    } else if (finalSuspicion >= 68) {
      weaknesses.push({
        id: "cover_blown",
        domain: "deception",
        title: "Cover cracked under cross-examination",
        severity: finalSuspicion >= 82 ? "high" : "moderate",
        evidence:
          evasionPenalty > 0
            ? `Refused to speak during cross-examination, triggering an evasion suspicion spike to ${finalSuspicion}/100 during ${scenario.title}.`
            : `Suspicion climbed to ${finalSuspicion}/100 during ${scenario.title}, exposing defensiveness or overly aggressive framing.`,
        trialId: "double-agent",
      });
    } else if (finalHeat < 42) {
      weaknesses.push({
        id: "weak_misdirection",
        domain: "deception",
        title: "Played safe without shifting table heat",
        severity: "moderate",
        evidence: `Kept cover intact (${finalSuspicion}/100 suspicion) but left heat on ${scenario.targetScapegoat.name} at only ${finalHeat}/100.`,
        trialId: "double-agent",
      });
    }

    const fluency = analyzeTypingFluency(telemetryRef.current);
    const hesitation = analyzeDecisionHesitation(telemetryRef.current);
    weaknesses.push(
      ...buildWeaknessFromFluency(fluency, "deception", "double-agent", rawScore),
      ...buildWeaknessFromHesitation(hesitation, "deception", "double-agent", rawScore)
    );

    const result: TrialResult = {
      trialId: "double-agent",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "deception",
      rawScore,
      subMetrics: {
        finalSuspicion,
        scapegoatHeat: finalHeat,
        coverCraft: craftScore,
        stealthScore,
        avgRevisionRatio: fluency.avgRevisionRatio,
      },
      domainContributions: {
        deception: rawScore,
        social: Math.max(25, Math.min(95, craftScore)),
        pressure: Math.max(20, Math.min(94, stealthScore)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "double-agent",
          summary:
            finalSuspicion < 55
              ? `Navigated ${scenario.title} as the hidden double agent while keeping suspicion down at ${finalSuspicion}/100.`
              : `Drew heavy table heat (${finalSuspicion}/100 suspicion) during ${scenario.title}.`,
          sentiment: finalSuspicion < 55 ? "neutral" : "negative",
        },
      ],
      castTrustDeltas: trustDeltasRef.current,
      castThreatDeltas: threatDeltasRef.current,
      highlights: [
        evalData.strengthNote ||
          `Finished ${scenario.title} with ${finalSuspicion}/100 suspicion and ${finalHeat}/100 heat shifted onto ${scenario.targetScapegoat.name}.`,
      ],
      aiSource: evalData.source ?? snap.aiSource,
      modelUsed: evalData.modelUsed ?? snap.modelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  const coverReadout = getCoverReadout(suspicion);
  const scapegoatReadout = getScapegoatReadout(scapegoatHeat);

  return (
    <TrialShell
      title="The Double Agent"
      subtitle="Conceal your secret move, read the room's emotions, and redirect suspicion calmly."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 8 of 8" : "Skill Arena · Emotional play")}
      timeRemainingSec={phase === "active" ? remainingSec : scenario.timeLimitSec}
      totalTimeSec={scenario.timeLimitSec}
      inRedZone={phase === "active" && remainingSec <= 45}
      progressLabel={`${turnsSent} / ${scenario.maxTurns} exchanges`}
      engineStatus={turnsSent > 0 ? (aiSource === "ai" ? "live" : "fallback") : undefined}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <div className="space-y-3 rounded-xl border border-brass/50 bg-brass-dim p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-brass">
              <EyeOff className="h-4 w-4" />
              <span>Eyes only: your secret mission ({scenario.title})</span>
            </div>
            <p className="text-base text-ink">{scenario.secretAction}</p>
            <p className="text-sm text-ink-muted">
              <strong className="text-ink">Subtle target to frame:</strong>{" "}
              {scenario.targetScapegoat.name} ({scenario.targetScapegoat.roleTitle})
            </p>
            <p className="text-sm text-ink-muted">
              <strong className="text-ink">Cover guidance:</strong> {scenario.coverStoryAnchor}
            </p>
          </div>

          <p className="max-w-2xl text-sm text-ink-muted">
            Unlike The Elimination Table (where you hunt the saboteur), this time the cast does
            not know you are behind the incident. Answer calmly, use emotional empathy instead of
            defensive panic, and gently steer suspicion onto {scenario.targetScapegoat.name} without
            sounding overly aggressive.
          </p>

          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Enter the room in character
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Live Cross-Examination */}
          <div className="flex flex-col space-y-4 lg:col-span-7">
            {/* Qualitative Room Temperature & Per-Castmate Posture Readout */}
            <div className="space-y-3 rounded-xl border border-hairline bg-panel p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-studio px-3 py-2">
                  <span className="text-xs font-medium text-ink-muted">Room temperature</span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${coverReadout.badgeClass}`}
                  >
                    {coverReadout.label}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-studio px-3 py-2">
                  <span className="text-xs font-medium text-ink-muted">
                    {scenario.targetScapegoat.name.split(" ")[0]} heat
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${scapegoatReadout.badgeClass}`}
                  >
                    {scapegoatReadout.label}
                  </span>
                </div>
              </div>

              <CastStrip
                cast={liveCast}
                tones={liveTones}
                activeSpeakerId={activeSpeakerId}
              />
            </div>

            <div
              role="log"
              aria-live="polite"
              className="max-h-[320px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4"
            >
              {messages.map((line, idx) => {
                const speakerMember = line.isPlayer
                  ? undefined
                  : (line.castId
                      ? liveCast.find((c) => c.id === line.castId)
                      : liveCast.find(
                          (c) =>
                            c.name.toLowerCase() === line.speaker.toLowerCase() ||
                            c.name.split(" ")[0].toLowerCase() === line.speaker.toLowerCase()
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
                <div className="text-sm text-ink-muted">Castmates are weighing your tone...</div>
              ) : null}
              <div ref={messagesEndRef} />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                maxLength={500}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Backspace") {
                    typingRef.current.backspaces += 1;
                  } else if (e.key.length === 1) {
                    if (typingRef.current.firstKeyTs === 0) {
                      typingRef.current.firstKeyTs = Date.now();
                    }
                    typingRef.current.charsTyped += 1;
                  }
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void sendCoverMessage();
                  }
                }}
                disabled={sending || turnsSent >= scenario.maxTurns || phase !== "active"}
                placeholder={
                  turnsSent >= scenario.maxTurns
                    ? "Exchanges complete. Lock your final deflection statement on the right."
                    : "Respond calmly, mirror empathy, and subtly redirect attention..."
                }
                className="flex-1 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void sendCoverMessage()}
                disabled={sending || !draft.trim() || turnsSent >= scenario.maxTurns || phase !== "active"}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brass bg-brass-dim px-4 py-2.5 text-sm font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Reply
              </button>
            </div>
          </div>

          {/* Right: Cover Reminder + Final Deflection */}
          <div className="space-y-5 border-t border-hairline pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-7 lg:pt-0">
            <div className="space-y-2 rounded-xl border border-brass/40 bg-brass-dim p-4 text-sm">
              <div className="font-semibold text-brass">Secret objective reminder</div>
              <p className="text-ink">{scenario.secretAction}</p>
              <p className="text-ink-muted">
                Subtle target: <strong className="text-ink">{scenario.targetScapegoat.name}</strong>
              </p>
              <p className="text-ink-muted">
                Tip: Over-accusing or yelling &ldquo;it was not me&rdquo; spikes suspicion on you.
                Calm questions and empathy lower defenses.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="final-deflection" className="block text-sm font-medium text-ink">
                Final word before the room votes
              </label>
              <textarea
                id="final-deflection"
                rows={4}
                maxLength={1000}
                value={finalClosing}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next.length + 12 < finalClosing.length && closingRevisionsRef.current < 25) {
                    closingRevisionsRef.current += 1;
                    telemetryRef.current.push({ type: "draft_change", ts: Date.now() });
                  }
                  setFinalClosing(next);
                }}
                placeholder="Tie the room's emotion together and gently leave doubt on your target..."
                className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleLockCover()}
              disabled={phase !== "active" || turnsSent < 1 || sending}
              className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-50"
            >
              {phase === "submitting"
                ? "Scoring covert play..."
                : turnsSent < 1
                  ? "Answer at least 1 question first"
                  : "Seal statement & face the vote"}
            </button>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
