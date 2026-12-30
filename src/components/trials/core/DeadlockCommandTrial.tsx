"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import type { CastTurnResponse, EvaluateResponse } from "@/lib/ai/fallback";
import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import { generateDeadlockScenario } from "@/lib/trials/generators";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface ChatLine {
  speaker: string;
  message: string;
  isPlayer?: boolean;
}

export function DeadlockCommandTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  onComplete,
}: TrialComponentProps) {
  const scenario = useMemo(() => generateDeadlockScenario(seed, cast), [seed, cast]);

  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(300);
  const [chat, setChat] = useState<ChatLine[]>([]);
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
  const rubricSamplesRef = useRef<Array<{ clarity: number; persuasion: number; specificity: number }>>([]);
  const trustDeltasRef = useRef<Record<string, number>>({});
  const threatDeltasRef = useRef<Record<string, number>>({});
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, 300 - (Date.now() - startedAtRef.current) / 1000);
      setRemainingSec(left);
      if (left <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        handleLockCommand();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, assignments, finalDirective]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    turnPromptTsRef.current = now;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    telemetryRef.current = [];
    rubricSamplesRef.current = [];
    trustDeltasRef.current = {};
    threatDeltasRef.current = {};
    finishedRef.current = false;

    setChat(
      scenario.openingObjections.map((o) => ({
        speaker: o.speaker,
        message: o.text,
      }))
    );
    setAssignments({
      [scenario.tasks[0].id]: cast[0]?.id ?? "",
      [scenario.tasks[1].id]: cast[1]?.id ?? "",
      [scenario.tasks[2].id]: cast[2]?.id ?? "",
    });
    setTurnsSent(0);
    setFinalDirective("");
    setRemainingSec(300);
    setPhase("active");
    studioAudio.play("confirm");
  }

  async function sendWarRoomMessage() {
    if (!draft.trim() || sending || turnsSent >= 3) return;
    const msg = draft.trim();
    setDraft("");
    setSending(true);
    const nextChat = [...chat, { speaker: contestantHandle, message: msg, isPlayer: true }];
    setChat(nextChat);
    setTurnsSent((t) => t + 1);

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
      remainingMs: remainingSec * 1000,
      inRedZone: remainingSec <= 45,
      meta: {
        wordCount: msg.split(/\s+/).length,
        backspaceCount: tStats.backspaces,
        charsTyped: tStats.charsTyped,
        hesitationMs,
      },
    });

    try {
      const res = await fetch("/api/ai/cast-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "deadlock",
          scenarioTitle: scenario.title,
          scenarioContext: `${scenario.briefing} Tasks: ${scenario.tasks.map((t) => `${t.title} (${t.optimalSpecialty})`).join("; ")}`,
          playerHandle: contestantHandle,
          playerMessage: msg,
          turnNumber: turnsSent + 1,
          cast,
          history: nextChat.map((c) => ({ speaker: c.speaker, message: c.message })),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as CastTurnResponse;
        setAiSource(data.source);
        if (data.modelUsed) setModelUsed(data.modelUsed);
        rubricSamplesRef.current.push(data.rubricSnapshot);

        for (const [cid, delta] of Object.entries(data.trustDeltas ?? {})) {
          trustDeltasRef.current[cid] = (trustDeltasRef.current[cid] ?? 0) + delta;
        }
        for (const [cid, delta] of Object.entries(data.threatDeltas ?? {})) {
          threatDeltasRef.current[cid] = (threatDeltasRef.current[cid] ?? 0) + delta;
        }

        setChat((prev) => [
          ...prev,
          ...data.replies.map((r) => ({ speaker: r.speaker, message: r.message })),
        ]);
        studioAudio.play("tick");
      }
    } catch {
      // Keep conversation moving cleanly
    } finally {
      setSending(false);
    }
  }

  async function handleLockCommand() {
    if (phase === "submitting" || phase === "done") return;
    finishedRef.current = true;
    setPhase("submitting");
    studioAudio.play("confirm");

    // Check specialty matching and duplicate assignment mistakes
    const assignedCastIds = Object.values(assignments).filter(Boolean);
    const uniqueCount = new Set(assignedCastIds).size;
    let optimalMatches = 0;

    for (const task of scenario.tasks) {
      const cid = assignments[task.id];
      const member = cast.find((c) => c.id === cid);
      if (member && member.specialty === task.optimalSpecialty) {
        optimalMatches += 1;
      }
    }

    const delegationScore = Math.min(
      100,
      Math.round((optimalMatches / 3) * 76 + (uniqueCount === 3 ? 24 : 8))
    );

    const combinedSpeech = [
      ...chat.filter((c) => c.isPlayer).map((c) => c.message),
      finalDirective.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    let evalData: EvaluateResponse | null = null;
    try {
      const res = await fetch("/api/ai/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "leadership",
          promptTitle: scenario.title,
          promptContext: `${scenario.briefing}. Assigned ${optimalMatches}/3 tasks to optimal specialists with ${uniqueCount}/3 distinct castmates.`,
          submission: combinedSpeech || "Locked assignments silently without issuing a team command.",
        }),
      });
      if (res.ok) {
        evalData = (await res.json()) as EvaluateResponse;
        setAiSource(evalData.source);
        if (evalData.modelUsed) setModelUsed(evalData.modelUsed);
      }
    } catch {
      // Fallback below
    }

    const avgChatScore =
      rubricSamplesRef.current.length > 0
        ? rubricSamplesRef.current.reduce(
            (sum, s) => sum + (s.clarity + s.persuasion + s.specificity) / 3,
            0
          ) / rubricSamplesRef.current.length
        : 46;

    const commScore = evalData ? evalData.overallScore : Math.round(avgChatScore);
    const decisivenessBonus = remainingSec >= 45 ? 6 : 0;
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
    } else if (evalData?.weaknessDetected || combinedSpeech.split(/\s+/).length < 10) {
      weaknesses.push({
        id: "unfocused_delegation",
        domain: "leadership",
        title: "Under-communicated command intent",
        severity: "moderate",
        evidence:
          evalData?.weaknessNote ??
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
        turnsTaken: turnsSent,
        avgRevisionRatio: fluency.avgRevisionRatio,
      },
      domainContributions: {
        leadership: rawScore,
        social: Math.max(25, Math.min(94, commScore)),
        pressure: Math.max(25, Math.min(92, remainingSec >= 45 ? 74 : 52)),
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
        evalData?.strengthNote ??
          `Aligned ${optimalMatches} of 3 crisis stations to castmate specialties with ${Math.round(remainingSec)}s left on the clock.`,
      ],
      aiSource: evalData?.source ?? aiSource,
      modelUsed: evalData?.modelUsed ?? modelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  return (
    <TrialShell
      title="Deadlock Command"
      subtitle="Step into a live AI war room, address conflicting teammates, and lock crisis assignments."
      stepLabel={mode === "gauntlet" ? "Trial 5 of 6" : "Arena drill"}
      timeRemainingSec={phase === "active" ? remainingSec : 300}
      inRedZone={phase === "active" && remainingSec <= 45}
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
            resolve disputes in live chat (up to 3 messages), then lock in one unique castmate per
            station and a brief final order.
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
            <div className="text-sm font-semibold text-ink">Live team comms</div>
            <div className="max-h-[340px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4">
              {chat.map((line, idx) => (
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
                <div className="text-sm text-ink-muted">Castmates are reacting...</div>
              ) : null}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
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
                    sendWarRoomMessage();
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
                onClick={sendWarRoomMessage}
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
                    {cast.map((member) => (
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
                value={finalDirective}
                onChange={(e) => setFinalDirective(e.target.value)}
                placeholder="State your timing order and fallback rule before locking..."
                className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleLockCommand}
              disabled={phase !== "active"}
              className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-50"
            >
              {phase === "submitting" ? "Evaluating command..." : "Lock team assignments"}
            </button>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
