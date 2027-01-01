"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Send } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { CastStrip } from "@/components/cast/CastStrip";
import { requestCastTurn, requestEvaluation } from "@/lib/ai/client";
import type { CastTurnResponse } from "@/lib/ai/fallback";
import { studioAudio } from "@/lib/audio";
import { createSeasonCast, getLiveCastWithDeltas } from "@/lib/cast";
import { createRng } from "@/lib/rng";
import {
  analyzeDecisionHesitation,
  analyzeTypingFluency,
  buildWeaknessFromFluency,
  buildWeaknessFromHesitation,
} from "@/lib/telemetry";
import type { CastMember, TelemetryEvent, TrialResult, WeaknessSignal } from "@/lib/types";
import { TrialShell } from "../TrialShell";
import type { TrialComponentProps } from "../TrialTypes";

type CastTone = CastTurnResponse["replies"][number]["tone"];

interface TableMessage {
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

export function EliminationTableTrial({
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

  const [phase, setPhase] = useState<"briefing" | "active" | "submitting" | "done">("briefing");
  const [remainingSec, setRemainingSec] = useState(300);
  const [messages, setMessages] = useState<TableMessage[]>([]);
  const [liveCast, setLiveCast] = useState<CastMember[]>(activeCast);
  const [liveTones, setLiveTones] = useState<Record<string, CastTone>>({});
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [tableNote, setTableNote] = useState<string>("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [turnsSent, setTurnsSent] = useState(0);
  const [accusedId, setAccusedId] = useState<string>(activeCast[0]?.id ?? "");
  const [closingPitch, setClosingPitch] = useState("");
  const [aiSource, setAiSource] = useState<"ai" | "fallback">("fallback");
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);

  const startedAtRef = useRef<number>(0);
  const turnPromptTsRef = useRef<number>(0);
  const typingRef = useRef({ firstKeyTs: 0, backspaces: 0, charsTyped: 0 });
  const rubricRef = useRef<
    Array<{ clarity: number; persuasion: number; specificity: number; note: string }>
  >([]);
  const trustDeltasRef = useRef<Record<string, number>>({});
  const threatDeltasRef = useRef<Record<string, number>>({});
  const telemetryRef = useRef<TelemetryEvent[]>([]);
  const submittingRef = useRef(false);
  const sendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const realSaboteur = activeCast.find((c) => c.targetingPlayer) ?? activeCast[0];

  const latestStateRef = useRef({
    messages,
    accusedId,
    closingPitch,
    turnsSent,
    remainingSec,
    aiSource,
    modelUsed,
  });

  latestStateRef.current = {
    messages,
    accusedId,
    closingPitch,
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
        void submitFinalVote();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (messages.length === 0) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "nearest",
    });
  }, [messages.length]);

  function startTrial() {
    const now = Date.now();
    startedAtRef.current = now;
    turnPromptTsRef.current = now;
    typingRef.current = { firstKeyTs: 0, backspaces: 0, charsTyped: 0 };
    telemetryRef.current = [];
    rubricRef.current = [];
    trustDeltasRef.current = {};
    threatDeltasRef.current = {};
    submittingRef.current = false;
    sendingRef.current = false;

    const latestNote = activeCast
      .flatMap((c) => c.memoryNotes)
      .slice(-1)[0];

    const rng = createRng(`${seed}-elim-open`);
    const innocents = rng.shuffle(activeCast.filter((c) => c.id !== realSaboteur.id));
    const innocentA = innocents[0] ?? activeCast[0];
    const innocentB = innocents[1] ?? innocents[0] ?? activeCast[0];
    const pattern = rng.int(0, 2);

    const hostLine: TableMessage = {
      speaker: "Studio Host",
      message:
        "One contestant at this table is quietly assembling votes to eliminate you tonight. Interrogate the room, identify who is targeting you, and secure a swing ally.",
    };

    const receiptPrompt = latestNote
      ? `Before we vote, everyone saw what happened earlier: ${latestNote} That makes it hard to know where ${contestantHandle} really stands.`
      : `We all know how dangerous ${contestantHandle} could become in the endgame. I just think we should be honest about threats.`;

    let openingLines: TableMessage[];
    if (pattern === 0) {
      openingLines = [
        hostLine,
        {
          castId: innocentA.id,
          speaker: innocentA.name,
          message: receiptPrompt,
        },
        {
          castId: realSaboteur.id,
          speaker: realSaboteur.name,
          message:
            "I am not rushing to point fingers, though consistency matters when the endgame is this close. Let us hear how they read the room.",
        },
        {
          castId: innocentB.id,
          speaker: innocentB.name,
          message:
            "Everyone at this table has an angle. Let us see who they actually trust before anyone locks a vote.",
        },
      ];
    } else if (pattern === 1) {
      openingLines = [
        hostLine,
        {
          castId: innocentA.id,
          speaker: innocentA.name,
          message:
            "Two people here were already trading looks before we sat down. Someone clearly walked in with a target.",
        },
        {
          castId: innocentB.id,
          speaker: innocentB.name,
          message: receiptPrompt,
        },
        {
          castId: realSaboteur.id,
          speaker: realSaboteur.name,
          message:
            "Hold on, let them answer directly before we pile on. I just want a vote that protects the rest of us.",
        },
      ];
    } else {
      openingLines = [
        hostLine,
        {
          castId: realSaboteur.id,
          speaker: realSaboteur.name,
          message:
            "Before anyone locks a vote, we should look at who has been quiet and who actually earned trust tonight.",
        },
        {
          castId: innocentA.id,
          speaker: innocentA.name,
          message: receiptPrompt,
        },
        {
          castId: innocentB.id,
          speaker: innocentB.name,
          message:
            "Do not jump at the first name thrown out. Let us hear their case and watch who pushes back.",
        },
      ];
    }

    setMessages(openingLines);
    setLiveCast(activeCast);
    setLiveTones({});
    setActiveSpeakerId(openingLines[openingLines.length - 1]?.castId ?? null);
    setTableNote("");
    setAccusedId(activeCast[0]?.id ?? "");
    setTurnsSent(0);
    setClosingPitch("");
    setRemainingSec(300);
    setPhase("active");
    studioAudio.play("shift");
  }

  async function sendInterrogation() {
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
    const prevMessages = latestStateRef.current.messages;
    const nextTurnNumber = latestStateRef.current.turnsSent + 1;

    setDraft("");
    setSending(true);
    const nextHistory: TableMessage[] = [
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
      type: "table_exchange",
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
        mode: "elimination",
        scenarioTitle: "The Elimination Table",
        scenarioContext:
          "Roundtable vote. One castmate (targetingPlayer=true) is quietly steering votes against the player while swing voters evaluate honesty and mutual alliance value.",
        playerHandle: contestantHandle,
        playerMessage: msg,
        turnNumber: nextTurnNumber,
        cast: liveCast,
        history: nextHistory.map((m) => ({ speaker: m.speaker, message: m.message })),
      });

      if (submittingRef.current) return;

      setTurnsSent(nextTurnNumber);
      setAiSource(data.source);
      if (data.modelUsed) setModelUsed(data.modelUsed);
      rubricRef.current.push(data.rubricSnapshot);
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

  async function submitFinalVote() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setPhase("submitting");
    studioAudio.play("verdict");

    const snap = latestStateRef.current;
    const readCorrectly = snap.accusedId === realSaboteur.id;
    const silentDisengagement = snap.turnsSent === 0 && !snap.closingPitch.trim();

    if (silentDisengagement) {
      const rawScore = readCorrectly ? 22 : 12;
      const weaknesses: WeaknessSignal[] = [
        {
          id: "afk_disengagement",
          domain: "social",
          title: "Silent table disengagement",
          severity: "high",
          evidence:
            "Let the elimination vote close without questioning the table or defending your position.",
          trialId: "elimination-table",
        },
      ];
      if (!readCorrectly) {
        const named = activeCast.find((c) => c.id === snap.accusedId)?.name ?? "the wrong ally";
        weaknesses.push({
          id: "social_misread",
          domain: "social",
          title: "Misread hidden table motives",
          severity: "high",
          evidence: `Targeted ${named} while ${realSaboteur.name} was quietly orchestrating the vote against you.`,
          trialId: "elimination-table",
        });
      }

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
          pitchScore: 10,
          turnsTaken: 0,
        },
        domainContributions: {
          social: rawScore,
          leadership: 14,
        },
        telemetry: telemetryRef.current,
        weaknessSignals: weaknesses,
        memoryEvents: [
          {
            trialId: "elimination-table",
            summary:
              "Stayed completely silent through The Elimination Table before the vote closed.",
            sentiment: "negative",
          },
        ],
        castTrustDeltas: trustDeltasRef.current,
        castThreatDeltas: threatDeltasRef.current,
        highlights: ["Submitted no roundtable defense before the vote closed."],
        aiSource: "procedural",
      };

      setPhase("done");
      onComplete(result);
      return;
    }

    const fullDialogue = [
      ...snap.messages.filter((m) => m.isPlayer).map((m) => m.message),
      snap.closingPitch.trim(),
    ]
      .filter(Boolean)
      .join(" | ");

    const { data: evalData } = await requestEvaluation({
      mode: "elimination",
      promptTitle: "The Elimination Table Closing Pitch",
      promptContext: `Player accused ${activeCast.find((c) => c.id === snap.accusedId)?.name ?? "unknown"} (actual saboteur: ${realSaboteur.name}, correct read=${readCorrectly}). Grade persuasion, coalition value offered to swing allies, and composure under accusation.`,
      submission: fullDialogue || "Remained silent before the vote closed.",
    });

    const finalAiSource = evalData.source ?? snap.aiSource;
    const finalModelUsed = evalData.modelUsed ?? snap.modelUsed;
    setAiSource(finalAiSource);
    if (finalModelUsed) setModelUsed(finalModelUsed);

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
      const named = activeCast.find((c) => c.id === snap.accusedId)?.name ?? "the wrong ally";
      weaknesses.push({
        id: "social_misread",
        domain: "social",
        title: "Misread hidden table motives",
        severity: pitchScore < 60 ? "high" : "moderate",
        evidence: `Targeted ${named} while ${realSaboteur.name} was quietly orchestrating the vote against you.`,
        trialId: "elimination-table",
      });
    } else if (evalData.weaknessDetected) {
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
        turnsTaken: snap.turnsSent,
        avgRevisionRatio: fluency.avgRevisionRatio,
      },
      domainContributions: {
        social: rawScore,
        leadership: Math.max(25, Math.min(94, pitchScore)),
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
      castThreatDeltas: threatDeltasRef.current,
      highlights: [
        readCorrectly
          ? `Correctly spotted ${realSaboteur.name} as the hidden saboteur and delivered a ${pitchScore}/100 closing pitch.`
          : `Missed ${realSaboteur.name}'s quiet campaign against you; persuasion pitch scored ${pitchScore}/100.`,
      ],
      aiSource: finalAiSource,
      modelUsed: finalModelUsed,
    };

    setPhase("done");
    onComplete(result);
  }

  return (
    <TrialShell
      title="The Elimination Table"
      subtitle="Interrogate the cast, spot who is secretly targeting you, and flip a swing vote."
      stepLabel={stepLabel ?? (mode === "gauntlet" ? "Trial 6 of 6" : "Arena drill")}
      timeRemainingSec={phase === "active" ? remainingSec : 300}
      totalTimeSec={300}
      inRedZone={phase === "active" && remainingSec <= 45}
      engineStatus={turnsSent > 0 ? (aiSource === "ai" ? "live" : "fallback") : undefined}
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
            <CastStrip
              cast={liveCast}
              tones={liveTones}
              activeSpeakerId={activeSpeakerId}
            />

            {tableNote ? (
              <div className="text-xs text-ink-muted" title={tableNote}>
                Table read: {tableNote}
              </div>
            ) : null}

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
                <div className="text-sm text-ink-muted">Table is responding...</div>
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
                    void sendInterrogation();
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
                onClick={() => void sendInterrogation()}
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
                {activeCast.map((member) => (
                  <label
                    key={member.id}
                    className={`flex cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-sm transition-colors duration-150 ${
                      accusedId === member.id
                        ? "border-brass bg-brass-dim text-ink"
                        : "border-hairline bg-panel text-ink-muted hover:border-hairline-strong"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CastPortrait
                        castId={member.id}
                        name={member.name}
                        initials={member.initials}
                        size="xs"
                        stance={member.stanceLabel}
                      />
                      <span className="min-w-0">
                        <strong className="font-semibold text-ink">{member.name}</strong>
                        <span className="ml-2 text-ink-muted">{member.roleTitle}</span>
                      </span>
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
                maxLength={500}
                value={closingPitch}
                onChange={(e) => setClosingPitch(e.target.value)}
                placeholder="Explain why keeping you protects their endgame and why your target is the real threat..."
                className="w-full rounded-lg border border-hairline-strong bg-panel px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void submitFinalVote()}
                disabled={
                  phase !== "active" ||
                  sending ||
                  (turnsSent < 1 && closingPitch.trim().length < 12)
                }
                className="inline-flex w-full items-center justify-center rounded-xl bg-brass px-5 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:opacity-50"
              >
                {phase === "submitting" ? "Tallying table votes..." : "Cast verdict & close table"}
              </button>
              {phase === "active" &&
              turnsSent < 1 &&
              closingPitch.trim().length < 12 ? (
                <p className="text-center text-xs text-ink-muted">
                  Send at least one roundtable message or write a closing pitch before casting your verdict.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </TrialShell>
  );
}
