"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { studioAudio } from "@/lib/audio";
import type { CastTurnResponse, EvaluateResponse } from "@/lib/ai/fallback";
import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import type { TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

interface TableMessage {
  speaker: string;
  message: string;
  isPlayer?: boolean;
}

export function EliminationTableTrial({
  seed,
  mode,
  contestantHandle,
  cast,
  onComplete,
}: TrialComponentProps) {
  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(300);
  const [messages, setMessages] = useState<TableMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [turnsSent, setTurnsSent] = useState(0);
  const [accusedId, setAccusedId] = useState<string>(cast[0]?.id ?? "");
  const [closingPitch, setClosingPitch] = useState("");
  const [aiSource, setAiSource] = useState<"ai" | "fallback">("fallback");
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);

  const startedAtRef = useRef<number>(0);
  const turnPromptTsRef = useRef<number>(0);
  const typingRef = useRef({ firstKeyTs: 0, backspaces: 0, charsTyped: 0 });
  const rubricRef = useRef<Array<{ clarity: number; persuasion: number; specificity: number }>>([]);
  const trustDeltasRef = useRef<Record<string, number>>({});
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const finishedRef = useRef(false);

  const realSaboteur = cast.find((c) => c.targetingPlayer) ?? cast[0];

  useEffect(() => {
    if (phase !== "active") return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, 300 - (Date.now() - startedAtRef.current) / 1000);
      setRemainingSec(left);
      if (left <= 0 && !finishedRef.current) {
        finishedRef.current = true;
        submitFinalVote();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, accusedId, closingPitch]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    turnPromptTsRef.current = now;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    telemetryRef.current = [];
    rubricRef.current = [];
    trustDeltasRef.current = {};
    finishedRef.current = false;

    const latestNote = cast
      .flatMap((c) => c.memoryNotes)
      .slice(-1)[0];

    const openingLines: TableMessage[] = [
      {
        speaker: "Studio Host",
        message:
          "One contestant at this table is quietly assembling votes to eliminate you tonight. Interrogate the room, identify who is targeting you, and secure a swing ally.",
      },
      {
        speaker: realSaboteur.name,
        message: latestNote
          ? `Before we vote, everyone saw what happened earlier: ${latestNote} That makes it hard to know where ${contestantHandle} really stands.`
          : `We all know how dangerous ${contestantHandle} could become in the endgame. I just think we should be honest about threats.`,
      },
      {
        speaker: (cast.find((c) => c.id !== realSaboteur.id) ?? cast[1]).name,
        message:
          "Wait before piling on. Let us hear how they explain their play and who they actually trust here.",
      },
    ];

    setMessages(openingLines);
    setTurnsSent(0);
    setClosingPitch("");
    setRemainingSec(300);
    setPhase("active");
    studioAudio.play("shift");
  }

  async function sendInterrogation() {
    if (!draft.trim() || sending || turnsSent >= 3) return;
    const msg = draft.trim();
    setDraft("");
    setSending(true);
    const nextHistory = [...messages, { speaker: contestantHandle, message: msg, isPlayer: true }];
    setMessages(nextHistory);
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
      type: "table_exchange",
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
          mode: "elimination",
          scenarioTitle: "The Elimination Table",
          scenarioContext:
            "Roundtable vote. One castmate (targetingPlayer=true) is quietly steering votes against the player while swing voters evaluate honesty and mutual alliance value.",
          playerHandle: contestantHandle,
          playerMessage: msg,
          turnNumber: turnsSent + 1,
          cast,
          history: nextHistory.map((m) => ({ speaker: m.speaker, message: m.message })),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as CastTurnResponse;
        setAiSource(data.source);
        if (data.modelUsed) setModelUsed(data.modelUsed);
        rubricRef.current.push(data.rubricSnapshot);
        for (const [cid, delta] of Object.entries(data.trustDeltas ?? {})) {
          trustDeltasRef.current[cid] = (trustDeltasRef.current[cid] ?? 0) + delta;
        }
        setMessages((prev) => [
          ...prev,
          ...data.replies.map((r) => ({ speaker: r.speaker, message: r.message })),
        ]);
        studioAudio.play("tick");
      }
    } catch {
      // Fall back quietly
    } finally {
      setSending(false);
    }
  }

  async function submitFinalVote() {
    if (phase === "submitting" || phase === "done") return;
    finishedRef.current = true;
    setPhase("submitting");
    studioAudio.play("confirm");

    const readCorrectly = accusedId === realSaboteur.id;
    const fullDialogue = [
      ...messages.filter((m) => m.isPlayer).map((m) => m.message),
      closingPitch.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    let evalData: EvaluateResponse | null = null;
    try {
      const res = await fetch("/api/ai/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "elimination",
          promptTitle: "The Elimination Table Closing Pitch",
          promptContext: `Player accused ${cast.find((c) => c.id === accusedId)?.name ?? "unknown"} (actual saboteur: ${realSaboteur.name}, correct read=${readCorrectly}). Grade persuasion, coalition value offered to swing allies, and composure under accusation.`,
          submission: fullDialogue || "Remained silent before the vote closed.",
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

    const avgTurnPersuasion =
      rubricRef.current.length > 0
        ? rubricRef.current.reduce((s, r) => s + r.persuasion, 0) / rubricRef.current.length
        : 48;

    const pitchScore = evalData ? evalData.overallScore : Math.round(avgTurnPersuasion);
    const readScore = readCorrectly ? 95 : 35;
    const rawScore = Math.max(
      16,
      Math.min(98, Math.round(readScore * 0.42 + pitchScore * 0.58))
    );

    const weaknesses: WeaknessSignal[] = [];
    if (!readCorrectly) {
      const named = cast.find((c) => c.id === accusedId)?.name ?? "the wrong ally";
      weaknesses.push({
        id: "social_misread",
        domain: "social",
        title: "Misread hidden table motives",
        severity: pitchScore < 60 ? "high" : "moderate",
        evidence: `Targeted ${named} while ${realSaboteur.name} was quietly orchestrating the vote against you.`,
        trialId: "elimination-table",
      });
    } else if (evalData?.weaknessDetected) {
      weaknesses.push({
        id: "social_misread",
        domain: "social",
        title: "Soft coalition pitch under scrutiny",
        severity: "moderate",
        evidence: evalData.weaknessNote,
        trialId: "elimination-table",
      });
    }

    const fluency = analyzeTypingFluency(telemetryRef.current);
    const hesitation = analyzeDecisionHesitation(telemetryRef.current);
    weaknesses.push(
      ...buildWeaknessFromFluency(fluency, "social", "elimination-table", rawScore),
      ...buildWeaknessFromHesitation(hesitation, "social", "elimination-table", rawScore)
    );

    const result: TrialResult = {
      trialId: "elimination-table",
      mode,
      seed,
      startedAt: startedAtRef.current,
      completedAt: Date.now(),
      primaryDomain: "social",
      rawScore,
      subMetrics: {
        readCorrectly: readCorrectly ? 100 : 0,
        pitchScore,
        turnsTaken: turnsSent,
        avgRevisionRatio: fluency.avgRevisionRatio,
      },
      domainContributions: {
        social: rawScore,
        leadership: Math.max(25, Math.min(94, pitchScore)),
        logic: readCorrectly ? 84 : 46,
      },
      telemetry: telemetryRef.current,
      weaknessSignals: weaknesses,
      memoryEvents: [
        {
          trialId: "elimination-table",
          summary: readCorrectly
            ? `Exposed ${realSaboteur.name} at The Elimination Table and held the room.`
            : `Missed ${realSaboteur.name}'s blindside setup at The Elimination Table.`,
          sentiment: readCorrectly ? "positive" : "negative",
        },
      ],
      castTrustDeltas: trustDeltasRef.current,
      highlights: [
        readCorrectly
          ? `Correctly spotted ${realSaboteur.name} as the hidden saboteur and delivered a ${pitchScore}/100 closing pitch.`
          : `Missed ${realSaboteur.name}'s quiet campaign against you; persuasion pitch scored ${pitchScore}/100.`,
      ],
      aiSource: evalData?.source ?? aiSource,
      modelUsed: evalData?.modelUsed ?? modelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  return (
    <TrialShell
      title="The Elimination Table"
      subtitle="Interrogate the cast, spot who is secretly targeting you, and flip a swing vote."
      stepLabel={mode === "gauntlet" ? "Trial 6 of 6" : "Arena drill"}
      timeRemainingSec={phase === "active" ? remainingSec : 300}
      inRedZone={phase === "active" && remainingSec <= 45}
      progressLabel={`${turnsSent} / 3 table exchanges`}
    >
      {phase === "briefing" ? (
        <div className="space-y-6">
          <p className="max-w-2xl text-base text-ink-muted">
            Your castmates remember how you played the earlier trials. One contestant is secretly
            pushing to eliminate you tonight. Press them with up to 3 live questions or counter-offers,
            name the saboteur, and deliver your closing pitch before the table votes.
          </p>
          <button
            type="button"
            onClick={startTrial}
            className="inline-flex items-center justify-center rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
          >
            Take your seat at the table
          </button>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Roundtable Dialogue */}
          <div className="flex flex-col space-y-4 lg:col-span-7">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {cast.map((member) => (
                <div
                  key={member.id}
                  className="rounded-lg border border-hairline bg-panel px-3 py-2 text-sm"
                >
                  <div className="font-semibold text-ink">{member.name.split(" ")[0]}</div>
                  <div className="text-sm text-ink-muted">{member.roleTitle.split(" ")[0]}</div>
                </div>
              ))}
            </div>

            <div className="max-h-[320px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/70 p-4">
              {messages.map((line, idx) => (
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
                <div className="text-sm text-ink-muted">Table is responding...</div>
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
                    sendInterrogation();
                  }
                }}
                disabled={sending || turnsSent >= 3 || phase !== "active"}
                placeholder={
                  turnsSent >= 3
                    ? "Questioning closed. Name the saboteur and deliver your closing pitch."
                    : "Challenge an accusation, probe motives, or pitch a swing alliance..."
                }
                className="flex-1 rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={sendInterrogation}
                disabled={sending || !draft.trim() || turnsSent >= 3 || phase !== "active"}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brass bg-brass-dim px-4 py-2.5 text-sm font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
                Speak
              </button>
            </div>
          </div>

          {/* Right: Accusation + Final Closing Pitch */}
          <div className="space-y-5 border-t border-hairline pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-7 lg:pt-0">
            <div className="space-y-2">
              <div className="text-sm font-semibold text-ink">
                Who is secretly targeting you?
              </div>
              <div className="space-y-2" role="radiogroup" aria-label="Suspected saboteur">
                {cast.map((member) => (
                  <label
                    key={member.id}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-sm transition-colors duration-150 ${
                      accusedId === member.id
                        ? "border-brass bg-brass-dim text-ink"
                        : "border-hairline bg-panel text-ink-muted hover:border-hairline-strong"
                    }`}
                  >
                    <span>
                      <strong className="font-semibold text-ink">{member.name}</strong>
                      <span className="ml-2 text-ink-muted">{member.roleTitle}</span>
                    </span>
                    <input
                      type="radio"
                      name="saboteur"
                      value={member.id}
                      checked={accusedId === member.id}
                      onChange={() => {
                        if (accusedId && accusedId !== member.id) {
                          telemetryRef.current.push({ type: "target_switch", ts: Date.now() });
                        }
                        setAccusedId(member.id);
                      }}
                      className="accent-brass"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="closing-pitch" className="block text-sm font-medium text-ink">
                Final closing pitch to the swing voters
              </label>
              <textarea
                id="closing-pitch"
                rows={3}
                value={closingPitch}
                onChange={(e) => setClosingPitch(e.target.value)}
                placeholder="Explain why keeping you protects their endgame and why your target is the real threat..."
                className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={submitFinalVote}
              disabled={phase !== "active"}
              className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-50"
            >
              {phase === "submitting" ? "Tallying table votes..." : "Cast verdict & close table"}
            </button>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
