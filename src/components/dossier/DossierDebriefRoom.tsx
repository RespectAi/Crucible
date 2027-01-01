"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Send, Shield, WifiOff } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { requestDossierChat } from "@/lib/ai/client";
import { studioAudio } from "@/lib/audio";
import {
  DOMAIN_SHORT_LABELS,
  type StrengthDossier,
} from "@/lib/types";

interface DossierDebriefRoomProps {
  dossier: StrengthDossier;
}

type PersonaId = "analyst" | "kira" | "devon" | "amara" | "toby";

interface PersonaOption {
  id: PersonaId;
  name: string;
  shortName: string;
  roleTitle: string;
  isCastmate: boolean;
}

interface ChatMessage {
  id: string;
  role: "player" | "speaker";
  speaker: string;
  roleTitle: string;
  personaId: PersonaId;
  text: string;
  source?: "ai" | "fallback";
  degraded?: boolean;
}

const MAX_EXCHANGES = 5;

const PERSONA_OPTIONS: PersonaOption[] = [
  {
    id: "analyst",
    name: "Lead Behavioral Analyst",
    shortName: "Analyst",
    roleTitle: "Studio performance review",
    isCastmate: false,
  },
  {
    id: "kira",
    name: "Kira Vance",
    shortName: "Kira",
    roleTitle: "Operations analyst",
    isCastmate: true,
  },
  {
    id: "devon",
    name: "Devon Brooks",
    shortName: "Devon",
    roleTitle: "High-stakes trader",
    isCastmate: true,
  },
  {
    id: "amara",
    name: "Amara Okafor",
    shortName: "Amara",
    roleTitle: "Crisis mediator",
    isCastmate: true,
  },
  {
    id: "toby",
    name: "Toby Chen",
    shortName: "Toby",
    roleTitle: "Analytical observer",
    isCastmate: true,
  },
];

function buildQuickStarters(personaId: PersonaId, dossier: StrengthDossier): string[] {
  const topLabel = DOMAIN_SHORT_LABELS[dossier.dominantStrength.domain];
  const lowLabel = DOMAIN_SHORT_LABELS[dossier.primaryLiability.domain];

  if (personaId === "analyst") {
    return [
      `What single habit will raise my ${lowLabel} score fastest?`,
      `Where did my ${topLabel} edge break down under stress?`,
      `How accurate was my Trial 0 forecast compared to reality?`,
    ];
  }
  if (personaId === "kira") {
    return [
      `Give me your blunt read on my ${lowLabel} mistakes.`,
      `Did I earn your respect during the crisis war room?`,
      `Would you actually partner with me in a finals vote?`,
    ];
  }
  if (personaId === "devon") {
    return [
      `Did I play the buyout floor with enough nerve?`,
      `Where did I look timid or leave upside on the table?`,
      `How would you target my ${topLabel} edge if we rematched?`,
    ];
  }
  if (personaId === "amara") {
    return [
      `How did the room actually read my tone and loyalty?`,
      `When did I lose the table's trust, if at all?`,
      `What social blind spot do you think cost me votes?`,
    ];
  }
  return [
    `What quiet pattern gave away my thinking to you?`,
    `Who controlled the incentives best at our table?`,
    `Why should I trust or doubt my ${topLabel} reputation?`,
  ];
}

function createEmptyPersonaLogs(): Record<PersonaId, ChatMessage[]> {
  return {
    analyst: [],
    kira: [],
    devon: [],
    amara: [],
    toby: [],
  };
}

export function DossierDebriefRoom({ dossier }: DossierDebriefRoomProps) {
  const [selectedPersona, setSelectedPersona] = useState<PersonaId>("analyst");
  const [messagesByPersona, setMessagesByPersona] = useState<
    Record<PersonaId, ChatMessage[]>
  >(() => createEmptyPersonaLogs());
  const [exchangesUsed, setExchangesUsed] = useState(0);
  const [draft, setDraft] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const logEndRef = useRef<HTMLDivElement | null>(null);
  const activeRunIdRef = useRef<string>(dossier.runId);
  const nextIdRef = useRef(1);

  const activeMessages = messagesByPersona[selectedPersona];

  useEffect(() => {
    activeRunIdRef.current = dossier.runId;
    setMessagesByPersona(createEmptyPersonaLogs());
    setExchangesUsed(0);
    setDraft("");
    setErrorNote(null);
    setIsLoading(false);
    setSelectedPersona("analyst");
  }, [dossier.runId]);

  useEffect(() => {
    if (activeMessages.length > 0) {
      logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeMessages.length, isLoading]);

  const remaining = Math.max(0, MAX_EXCHANGES - exchangesUsed);
  const activeOption =
    PERSONA_OPTIONS.find((p) => p.id === selectedPersona) ?? PERSONA_OPTIONS[0];
  const quickStarters = useMemo(
    () => buildQuickStarters(selectedPersona, dossier),
    [selectedPersona, dossier]
  );

  const activeCastQuote = useMemo(() => {
    if (!activeOption.isCastmate) return null;
    return dossier.castDebrief.find((c) => c.castId === activeOption.id) ?? null;
  }, [activeOption, dossier.castDebrief]);

  const sendQuestion = useCallback(
    async (rawText: string) => {
      const question = rawText.trim();
      if (!question || isLoading || exchangesUsed >= MAX_EXCHANGES) return;

      const requestRunId = dossier.runId;
      const personaAtSend = selectedPersona;
      const playerMsgId = `p-${nextIdRef.current++}`;

      setErrorNote(null);
      setDraft("");
      setIsLoading(true);

      const historyPayload = messagesByPersona[personaAtSend].slice(-6).map((m) => ({
        speaker: m.speaker,
        message: m.text,
      }));

      setMessagesByPersona((prev) => ({
        ...prev,
        [personaAtSend]: [
          ...prev[personaAtSend],
          {
            id: playerMsgId,
            role: "player",
            speaker: dossier.contestantHandle,
            roleTitle: "Contestant",
            personaId: personaAtSend,
            text: question,
          },
        ],
      }));

      try {
        const result = await requestDossierChat({
          targetSpeaker: personaAtSend,
          playerQuestion: question,
          contestantHandle: dossier.contestantHandle,
          archetypeTitle: dossier.archetype.title,
          coreScores: dossier.coreScores,
          dominantDomain: dossier.dominantStrength.domain,
          weakestDomain: dossier.primaryLiability.domain,
          receipts: dossier.receipts.slice(0, 4).map((r) => `${r.headline} (${r.metricLabel})`),
          cast: dossier.castSnapshot,
          history: historyPayload,
        });

        if (activeRunIdRef.current !== requestRunId) return;

        const replyMsgId = `s-${nextIdRef.current++}`;
        setMessagesByPersona((prev) => ({
          ...prev,
          [personaAtSend]: [
            ...prev[personaAtSend],
            {
              id: replyMsgId,
              role: "speaker",
              speaker: result.data.speaker,
              roleTitle: result.data.roleTitle,
              personaId: personaAtSend,
              text: result.data.reply,
              source: result.data.source,
              degraded: result.degraded,
            },
          ],
        }));
        if (!result.degraded || result.degradedReason === "server_fallback") {
          setExchangesUsed((prev) => prev + 1);
        }
        studioAudio.play("comms");
      } catch {
        if (activeRunIdRef.current !== requestRunId) return;
        setErrorNote("Could not reach the debrief room. Please try again.");
      } finally {
        if (activeRunIdRef.current === requestRunId) {
          setIsLoading(false);
        }
      }
    },
    [dossier, exchangesUsed, isLoading, messagesByPersona, selectedPersona]
  );

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void sendQuestion(draft);
  }

  return (
    <section className="no-print space-y-5 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-hairline pb-5 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <div className="text-xs font-semibold tracking-wider text-brass uppercase">
            Post-season studio desk
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Ask the Analyst and confront the cast
          </h2>
          <p className="text-sm text-ink-muted">
            Switch seats below to interrogate your performance readout or challenge a castmate on
            their debrief verdict.
          </p>
        </div>

        <div className="shrink-0 rounded-lg border border-hairline-strong bg-panel px-3.5 py-2 text-sm font-semibold text-brass tabular-nums">
          {remaining} / {MAX_EXCHANGES} exchanges remaining
        </div>
      </div>

      {/* Persona Selector Tabs */}
      <div
        className="flex gap-2.5 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Debrief speaker selector"
      >
        {PERSONA_OPTIONS.map((persona) => {
          const isActive = persona.id === selectedPersona;
          return (
            <button
              key={persona.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedPersona(persona.id)}
              className={`flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
                isActive
                  ? "border-brass bg-brass-dim text-ink"
                  : "border-hairline bg-panel text-ink-muted hover:border-hairline-strong hover:text-ink"
              }`}
            >
              {persona.isCastmate ? (
                <CastPortrait
                  castId={persona.id}
                  name={persona.name}
                  size="sm"
                  activeSpeaker={isActive}
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brass/50 bg-obsidian text-brass">
                  <Shield className="h-4 w-4" />
                </span>
              )}
              <div className="pr-1">
                <div className="text-sm font-semibold text-ink">{persona.shortName}</div>
                <div className="text-xs text-ink-muted">{persona.roleTitle}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Speaker Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-obsidian/70 px-4 py-3 text-sm">
        <div className="flex items-center gap-2.5">
          <span className="font-semibold text-ink">{activeOption.name}</span>
          <span className="text-ink-muted">{activeOption.roleTitle}</span>
        </div>
        {activeCastQuote ? (
          <span
            className={`text-xs font-semibold capitalize ${
              activeCastQuote.verdict === "ally"
                ? "text-verified"
                : activeCastQuote.verdict === "rival"
                  ? "text-redzone-ink"
                  : "text-brass"
            }`}
          >
            Season verdict: {activeCastQuote.verdict}
          </span>
        ) : (
          <span className="text-xs font-semibold text-brass">Behavioral science desk</span>
        )}
      </div>

      {/* Message Log */}
      <div
        role="log"
        aria-live="polite"
        aria-label="Debrief room conversation"
        className="max-h-[360px] min-h-[160px] space-y-3 overflow-y-auto rounded-xl border border-hairline bg-obsidian/60 p-4"
      >
        {activeMessages.length === 0 ? (
          <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 text-center">
            <p className="max-w-md text-sm text-ink-muted">
              Ask {activeOption.shortName} a direct question below, or trigger one of the
              season-calibrated prompts to start immediately.
            </p>
          </div>
        ) : (
          activeMessages.map((msg) => {
            const isPlayer = msg.role === "player";
            const showFallbackBadge = !isPlayer && (msg.degraded || msg.source === "fallback");
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isPlayer ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl border px-4 py-3 sm:max-w-[78%] ${
                    isPlayer
                      ? "border-brass/40 bg-brass-dim text-ink"
                      : "border-hairline bg-panel text-ink"
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${isPlayer ? "text-brass" : "text-ink"}`}>
                      {msg.speaker}
                    </span>
                    <span className="text-ink-muted">{msg.roleTitle}</span>
                    {showFallbackBadge ? (
                      <span className="inline-flex items-center gap-1 rounded border border-hairline-strong bg-studio px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
                        <WifiOff className="h-3 w-3" />
                        Offline fallback
                      </span>
                    ) : null}
                  </div>
                  <p className="text-sm leading-relaxed text-ink">{msg.text}</p>
                </div>
              </div>
            );
          })
        )}

        {isLoading ? (
          <div className="flex items-center gap-2 px-1 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-brass" />
            <span>{activeOption.shortName} is reviewing your telemetry...</span>
          </div>
        ) : null}
        <div ref={logEndRef} />
      </div>

      {/* Quick Starters */}
      <div className="flex flex-wrap gap-2">
        {quickStarters.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={isLoading || remaining === 0}
            onClick={() => void sendQuestion(prompt)}
            className="rounded-lg border border-hairline bg-panel px-3 py-1.5 text-left text-xs font-medium text-ink-muted transition-colors duration-150 hover:border-brass/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-45"
          >
            {prompt}
          </button>
        ))}
      </div>

      {errorNote ? (
        <p role="alert" className="text-sm text-redzone-ink">
          {errorNote}
        </p>
      ) : null}

      {/* Input Bar */}
      <form onSubmit={handleFormSubmit} className="flex flex-col gap-2.5 sm:flex-row">
        <label htmlFor="debrief-question-input" className="sr-only">
          Ask {activeOption.name} a question
        </label>
        <input
          id="debrief-question-input"
          type="text"
          value={draft}
          maxLength={280}
          disabled={isLoading || remaining === 0}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={
            remaining === 0
              ? "Session exchange limit reached (5/5)."
              : `Ask ${activeOption.shortName} about your run...`
          }
          className="flex-1 rounded-xl border border-hairline-strong bg-obsidian px-4 py-3 text-sm text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isLoading || remaining === 0 || draft.trim().length === 0}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brass px-5 py-3 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          Send
        </button>
      </form>
    </section>
  );
}
