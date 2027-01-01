"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { CastStrip } from "@/components/cast/CastStrip";
import { requestCastTurn, requestEvaluation } from "@/lib/ai/client";
import type { CastTurnResponse } from "@/lib/ai/fallback";
import { studioAudio } from "@/lib/audio";
import { createSeasonCast, getLiveCastWithDeltas } from "@/lib/cast";
import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import { generateDeadlockScenario } from "@/lib/trials/generators";
import type { CastMember, TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type CastTone = CastTurnResponse["replies"][number]["tone"];

interface ChatLine {
  castId?: string;
  speaker: string;
  message: string;
  tone?: CastTone;
  isPlayer?: boolean;
}

const TONE_BADGE_STYLES: Record<CastTone, string> = {
  convinced: "border-verified/40 bg-verified-dim text-verified",
  skeptical: "border-brass/40 bg-brass-dim text-brass",
  defensive: "border-redzone/40 bg-redzone-dim text-redzone-ink",
  calculating: "border-hairline-strong bg-studio text-ink-muted",
};

export function DeadlockCommandTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  stepLabel,
  onComplete,
}: TrialComponentProps) {
  const activeCast = useMemo(
    () => (cast.length > 0 ? cast : createSeasonCast(seed)),
    [cast, seed]
  );
  const scenario = useMemo(() => generateDeadlockScenario(seed, activeCast), [seed, activeCast]);

  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(300);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [liveCast, setLiveCast] = useState<CastMember[]>(activeCast);
  const [liveTones, setLiveTones] = useState<Record<string, CastTone>>({});
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [tableNote, setTableNote] = useState<string>("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [turnsSent, setTurnsSent] = useState(0);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [finalDirective, setFinalDirective] = useState("");
  const [aiSource, setAiSource] = useState<"ai" | "fallback">("fallback");
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);

  const startedAtRef = useRef<number>(0);
  const turnPromptTsRef = useRef<number>(0);
  const typingRef = useRef({ firstKeyTs: 0, backspaces: 0, charsTyped: 0 });
  const rubricSamplesRef = useRef<
    Array<{ clarity: number; persuasion: number; specificity: number; note: string }>
  >([]);
  const trustDeltasRef = useRef<Record<string, number>>({});
  const threatDeltasRef = useRef<Record<string, number>>({});
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const submittingRef = useRef(false);
  const sendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const latestStateRef = useRef({
    chat,
    assignments,
    finalDirective,
    turnsSent,
    remainingSec,
    aiSource,
    modelUsed,
  });

  latestStateRef.current = {
    chat,
    assignments,
    finalDirective,
    turnsSent,
    remainingSec,
    aiSource,
    modelUsed,
  };

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, 300 - (Date.now() - startedAtRef.current) / 1000);
      setRemainingSec(left);
      if (left <= 0 && !submittingRef.current) {
        void handleLockCommand(true);
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (chat.length === 0) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [chat.length]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    turnPromptTsRef.current = now;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    telemetryRef.current = [];
    rubricSamplesRef.current = [];
    trustDeltasRef.current = {};
    threatDeltasRef.current = {};
    submittingRef.current = false;
    sendingRef.current = false;

    setChat(
      scenario.openingObjections.map((o) => ({
        castId: o.castId,
        speaker: o.speaker,
        message: o.text,
      }))
    );
    setLiveCast(activeCast);
    setLiveTones({});
    setActiveSpeakerId(scenario.openingObjections[scenario.openingObjections.length - 1]?.castId ?? null);
    setTableNote("");
    setAssignments({
      [scenario.tasks[0].id]: activeCast[0]?.id ?? "",
      [scenario.tasks[1].id]: activeCast[1]?.id ?? "",
      [scenario.tasks[2].id]: activeCast[2]?.id ?? "",
    });
    setTurnsSent(0);
    setFinalDirective("");
    setRemainingSec(300);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function sendWarRoomMessage() {
    if (
      !draft.trim() ||
      sendingRef.current ||
      sending ||
      turnsSent >= 3 ||
      phase !== "active" ||
      submittingRef.current
    ) {
      return;
    }
    sendingRef.current = true;
    const msg = draft.trim();
    const prevChat = latestStateRef.current.chat;
    const nextTurnNumber = latestStateRef.current.turnsSent + 1;

    setDraft("");
    setSending(true);
    const nextChat: ChatLine[] = [
      ...prevChat,
      { speaker: contestantHandle, message: msg, isPlayer: true },
    ];
    setChat(nextChat);

    const now = Date.now();
    const tStats = typingRef.current;
    const hesitationMs =
      tStats.firstKeyTs > 0 && turnPromptTsRef.current > 0
        ? Math.min(60000, Math.max(0, tStats.firstKeyTs - turnPromptTsRef.current))
        : 0;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    turnPromptTsRef.current = now;

    telemetryRef.current.push({
      type: "warroom_message",
      ts: now,
      remainingMs: latestStateRef.current.remainingSec * 1000,
      inRedZone: latestStateRef.current.remainingSec <= 45,
      meta: {
        wordCount: msg.split(/\s+/).length,
        backspaceCount: tStats.backspaces,
        charsTyped: tStats.charsTyped,
        hesitationMs,
      },
    });

    try {
      const liveCast = getLiveCastWithDeltas(
        activeCast,
        trustDeltasRef.current,
        threatDeltasRef.current
      );
      const { data } = await requestCastTurn({
        mode: "deadlock",
        scenarioTitle: scenario.title,
        scenarioContext: `${scenario.briefing} Tasks: ${scenario.tasks.map((t) => `${t.title} (${t.optimalSpecialty})`).join("; ")}`,
        playerHandle: contestantHandle,
        playerMessage: msg,
        turnNumber: nextTurnNumber,
        cast: liveCast,
        history: nextChat.map((c) => ({ speaker: c.speaker, message: c.message })),
      });

      if (submittingRef.current) return;

      setTurnsSent(nextTurnNumber);
      setAiSource(data.source);
      if (data.modelUsed) setModelUsed(data.modelUsed);
      rubricSamplesRef.current.push(data.rubricSnapshot);
      if (data.rubricSnapshot?.note) {
        setTableNote(data.rubricSnapshot.note);
      }

      for (const [cid, delta] of Object.entries(data.trustDeltas ?? {})) {
        trustDeltasRef.current[cid] = (trustDeltasRef.current[cid] ?? 0) + delta;
      }
      for (const [cid, delta] of Object.entries(data.threatDeltas ?? {})) {
        threatDeltasRef.current[cid] = (threatDeltasRef.current[cid] ?? 0) + delta;
      }
      setLiveCast(
        getLiveCastWithDeltas(
          activeCast,
          trustDeltasRef.current,
          threatDeltasRef.current
        )
      );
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

      setChat((prev) => [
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
        // Do not burn the player's turn if an unexpected client failure occurs
        setChat(prevChat);
        setDraft(msg);
        telemetryRef.current.pop();
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  async function handleLockCommand(fromTimerExpiry = false) {
    if (submittingRef.current) return;
    const snap = latestStateRef.current;
    if (!fromTimerExpiry && snap.turnsSent < 1) return;

    submittingRef.current = true;
    setPhase("submitting");
    studioAudio.play("verdict");

    // Check specialty matching and duplicate assignment mistakes
    const assignedCastIds = Object.values(snap.assignments).filter(Boolean);
    const uniqueCount = new Set(assignedCastIds).size;
    let optimalMatches = 0;

    for (const task of scenario.tasks) {
      const cid = snap.assignments[task.id];
      const member = activeCast.find((c) => c.id === cid);
      if (member && member.specialty === task.optimalSpecialty) {
        optimalMatches += 1;
      }
    }

    const delegationScore = Math.min(
      100,
      Math.round((optimalMatches / 3) * 76 + (uniqueCount === 3 ? 24 : 8))
    );

    const combinedSpeech = [
      ...snap.chat.filter((c) => c.isPlayer).map((c) => c.message),
      snap.finalDirective.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    const { data: evalData } = await requestEvaluation({
      mode: "leadership",
      promptTitle: scenario.title,
      promptContext: `${scenario.briefing}. Assigned ${optimalMatches}/3 tasks to optimal specialists with ${uniqueCount}/3 distinct castmates.`,
      submission: combinedSpeech || "Locked assignments silently without issuing a team command.",
    });

    const finalAiSource = evalData.source ?? snap.aiSource;
    const finalModelUsed = evalData.modelUsed ?? snap.modelUsed;
    setAiSource(finalAiSource);
    if (finalModelUsed) setModelUsed(finalModelUsed);

    const avgChatScore =
      rubricSamplesRef.current.length > 0
        ? rubricSamplesRef.current.reduce(
            (sum, s) => sum + (s.clarity + s.persuasion + s.specificity) / 3,
            0
          ) / rubricSamplesRef.current.length
        : 46;

    const rawCommScore = evalData ? evalData.overallScore : Math.round(avgChatScore);
    const silentPenaltyApplied = snap.turnsSent === 0;
    const commScore = silentPenaltyApplied ? Math.min(rawCommScore, 30) : rawCommScore;
    const decisivenessBonus = !silentPenaltyApplied && snap.remainingSec >= 45 ? 6 : 0;
    const rawScore = Math.max(
      15,
      Math.min(98, Math.round(delegationScore * 0.48 + commScore * 0.52 + decisivenessBonus))
    );

    const weaknesses: WeaknessSignal[] = [];
    if (optimalMatches <= 1 || uniqueCount < 3) {
      weaknesses.push({
        id: "unfocused_delegation",
        domain: "leadership",
        title: "Mismatched crisis delegation",
        severity: uniqueCount < 3 || optimalMatches === 0 ? "high" : "moderate",
        evidence:
          uniqueCount < 3
            ? "Assigned the same castmate to overlapping crisis stations instead of dividing ownership cleanly."
            : `Matched only ${optimalMatches} of 3 tasks to teammates' stated specialties despite clues in the war room.`,
        trialId: "deadlock-command",
      });
    } else if (
      silentPenaltyApplied ||
      evalData.weaknessDetected ||
      combinedSpeech.split(/\s+/).length < 10
    ) {
      weaknesses.push({
        id: "unfocused_delegation",
        domain: "leadership",
        title: "Under-communicated command intent",
        severity: silentPenaltyApplied ? "high" : "moderate",
        evidence: silentPenaltyApplied
          ? "Timer expired with zero war-room messages sent to align conflicting teammates."
          : evalData.weaknessNote ??
            "Issued minimal verbal alignment to conflicting teammates before locking roles.",
        trialId: "deadlock-command",
      });
    }

    const fluency = analyzeTypingFluency(telemetryRef.current);
    const hesitation = analyzeDecisionHesitation(telemetryRef.current);
    weaknesses.push(
      ...buildWeaknessFromFluency(fluency, "leadership", "deadlock-command", rawScore),
      ...buildWeaknessFromHesitation(hesitation, "leadership", "deadlock-command", rawScore)
    );

    const result: TrialResult = {
      trialId: "deadlock-command",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "leadership",
      rawScore,
      subMetrics: {
        delegationScore,
        commScore,
        optimalMatches,
        turnsTaken: snap.turnsSent,
        avgRevisionRatio: fluency.avgRevisionRatio,
      },
      domainContributions: {
        leadership: rawScore,
        social: Math.max(25, Math.min(94, commScore)),
        pressure: Math.max(25, Math.min(92, snap.remainingSec >= 45 && !silentPenaltyApplied ? 74 : 52)),
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "deadlock-command",
          summary:
            rawScore >= 72
              ? `Took command cleanly in ${scenario.title} (${optimalMatches}/3 optimal role matches).`
              : `Left friction unresolved during ${scenario.title} (${optimalMatches}/3 specialty matches).`,
          sentiment: rawScore >= 72 ? "positive" : "negative",
        },
      ],
      castTrustDeltas: {
        ...trustDeltasRef.current,
        kira: (trustDeltasRef.current.kira ?? 0) + (optimalMatches >= 2 ? 6 : -5),
      },
      castThreatDeltas: {
        ...threatDeltasRef.current,
        devon: (threatDeltasRef.current.devon ?? 0) + (rawScore >= 75 ? 6 : 0),
      },
      highlights: [
        evalData.strengthNote ??
          `Aligned ${optimalMatches} of 3 crisis stations to castmate specialties with ${Math.round(snap.remainingSec)}s left on the clock.`,
      ],
      aiSource: finalAiSource,
      modelUsed: finalModelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  const assignedValues = Object.values(assignments).filter(Boolean);
  const hasDuplicateAssignment = new Set(assignedValues).size < assignedValues.length;

  return (
    <TrialShell
      title="Deadlock Command"
      subtitle="Step into a live AI war room, address conflicting teammates, and lock crisis assignments."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 5 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? remainingSec : 300}
      totalTimeSec={300}
      inRedZone={phase === "active" && remainingSec <= 45}
      engineStatus={turnsSent > 0 ? (aiSource === "ai" ? "live" : "fallback") : undefined}
      progressLabel={`${turnsSent} / 3 command messages`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <div className="space-y-2">
            <h2 className="font-display text-xl font-semibold text-brass">{scenario.title}</h2>
            <p className="max-w-2xl text-base text-ink-muted">{scenario.briefing}</p>
          </div>
          <p className="max-w-2xl text-sm text-ink-muted">
            Listen carefully to what each castmate claims they excel at, issue direct orders or
            resolve disputes in live chat (1 to 3 messages required), then lock in one unique
            castmate per station and a brief final order.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Enter the war room
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Live AI War-Room Chat */}
          <div className="flex flex-col space-y-4 lg:col-span-7">
            <CastStrip
              cast={liveCast}
              tones={liveTones}
              activeSpeakerId={activeSpeakerId}
            />

            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-ink">Live team comms</div>
              {tableNote ? (
                <span className="truncate text-xs text-ink-muted" title={tableNote}>
                  Room read: {tableNote}
                </span>
              ) : null}
            </div>
            <div
              role="log"
              aria-live="polite"
              className="max-h-[340px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4"
            >
              {chat.map((line, idx) => {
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
                              className={`rounded-md border px-1.5 py-0.5 text-[11px] font-medium capitalize ${TONE_BADGE_STYLES[line.tone]}`}
                            >
                              {line.tone}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-ink">{line.message}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
              {sending ? (
                <div className="text-sm text-ink-muted">Castmates are reacting...</div>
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
                    void sendWarRoomMessage();
                  }
                }}
                disabled={sending || turnsSent >= 3 || phase !== "active"}
                placeholder={
                  turnsSent >= 3
                    ? "Comms limit reached. Lock your assignments on the right."
                    : "Address the room directly (e.g., assign roles, settle friction)..."
                }
                className="flex-1 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void sendWarRoomMessage()}
                disabled={sending || !draft.trim() || turnsSent >= 3 || phase !== "active"}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brass bg-brass-dim px-4 py-2.5 text-sm font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </div>
          </div>

          {/* Right: Delegation Board */}
          <div className="space-y-5 border-t border-hairline pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-7 lg:pt-0">
            <div className="text-sm font-semibold text-ink">Assign station owners</div>

            <div className="space-y-4">
              {scenario.tasks.map((task) => (
                <div key={task.id} className="space-y-1.5">
                  <label
                    htmlFor={task.id}
                    className="block text-sm font-medium text-ink"
                  >
                    {task.title}
                  </label>
                  <p className="text-sm text-ink-muted">{task.description}</p>
                  <select
                    id={task.id}
                    value={assignments[task.id] ?? ""}
                    onChange={(e) => {
                      if (assignments[task.id] && assignments[task.id] !== e.target.value) {
                        telemetryRef.current.push({ type: "target_switch", ts: Date.now() });
                      }
                      setAssignments((prev) => ({ ...prev, [task.id]: e.target.value }));
                    }}
                    className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink focus:border-brass focus:outline-none"
                  >
                    {activeCast.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name} ({member.roleTitle})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="final-directive" className="block text-sm font-medium text-ink">
                Final execution order (one sentence)
              </label>
              <textarea
                id="final-directive"
                rows={2}
                maxLength={500}
                value={finalDirective}
                onChange={(e) => setFinalDirective(e.target.value)}
                placeholder="State your timing order and fallback rule before locking..."
                className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
            </div>

            {hasDuplicateAssignment && phase === "active" ? (
              <p role="alert" className="text-xs font-medium text-redzone-ink">
                Duplicate station owner detected. Assign a unique castmate to each station before locking.
              </p>
            ) : null}

            {turnsSent < 1 && phase === "active" ? (
              <p className="text-xs text-ink-muted">
                Send at least 1 war-room message before locking team assignments.
              </p>
            ) : null}

            <button
              type="button"
              onClick={() => void handleLockCommand(false)}
              disabled={phase !== "active" || turnsSent < 1 || sending}
              className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-50"
            >
              {phase === "submitting" ? "Evaluating command..." : "Lock team assignments"}
            </button>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
