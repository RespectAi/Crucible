"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { CastPortrait } from "@/components/cast/CastPortrait";
import { scrubNumericScoreText } from "@/lib/ai/antiCheese";
import { requestConfessional } from "@/lib/ai/client";
import type { ConfessionalResponse } from "@/lib/ai/fallback";
import { getTrialDefinition } from "@/lib/trials/registry";
import type { CastMember, TrialDefinition, TrialResult } from "@/lib/types";

export interface ControlRoomInterstitialProps {
  completedTrialIndex: number;
  totalTrials: number;
  lastResult: TrialResult;
  nextTrial: TrialDefinition;
  cast: CastMember[];
  contestantHandle: string;
  onEnterNext: () => void;
}

function getDirectionalHint(
  trustDelta: number,
  threatDelta: number
): { label: string; className: string } {
  if (trustDelta >= 4 && threatDelta < 4) {
    return { label: "Warming slightly", className: "text-verified" };
  }
  if (trustDelta <= -4) {
    return { label: "Quietly skeptical", className: "text-redzone-ink" };
  }
  if (threatDelta >= 4) {
    return { label: "Watching closer", className: "text-brass" };
  }
  if (trustDelta > 0) {
    return { label: "Warming slightly", className: "text-verified" };
  }
  if (threatDelta > 0) {
    return { label: "Watching closer", className: "text-brass" };
  }
  return { label: "Steady read", className: "text-ink-muted" };
}

function getStanceTextClass(stance?: string): string {
  switch (stance) {
    case "Warming":
      return "text-verified";
    case "Locked in":
      return "text-brass";
    case "Guarded":
      return "text-redzone-ink";
    default:
      return "text-ink-muted";
  }
}

export function ControlRoomInterstitial({
  completedTrialIndex,
  totalTrials,
  lastResult,
  nextTrial,
  cast,
  contestantHandle,
  onEnterNext,
}: ControlRoomInterstitialProps) {
  const [confessionalLines, setConfessionalLines] = useState<ConfessionalResponse["lines"]>([]);
  const [loadingConfessional, setLoadingConfessional] = useState(true);

  let completedTrialTitle: string = lastResult.trialId;
  try {
    completedTrialTitle = getTrialDefinition(lastResult.trialId).title;
  } catch {
    completedTrialTitle = lastResult.trialId;
  }

  useEffect(() => {
    let cancelled = false;
    setLoadingConfessional(true);
    setConfessionalLines([]);

    void requestConfessional({
      trialId: lastResult.trialId,
      trialTitle: completedTrialTitle,
      playerHandle: contestantHandle,
      rawScore: lastResult.rawScore,
      highlights: lastResult.highlights,
      weaknessNotes: lastResult.weaknessSignals.map((w) => w.title),
      cast,
    })
      .then(({ data }) => {
        if (cancelled) return;
        setConfessionalLines(data.lines.slice(0, 2));
      })
      .catch(() => {
        if (cancelled) return;
        setConfessionalLines([]);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingConfessional(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [lastResult, completedTrialTitle, contestantHandle, cast]);

  const sealedRecord =
    scrubNumericScoreText(lastResult.memoryEvents[0]?.summary ?? "") ||
    "Behavioral telemetry sealed for post-season synthesis.";

  const upcomingActNumber = completedTrialIndex + 2;

  return (
    <section className="space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-10">
      {/* Season Act Progress Rail */}
      <div className="space-y-2.5 border-b border-hairline pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
          <span>Control Room Feed</span>
          <span className="text-brass tabular-nums">
            Act {completedTrialIndex + 1} of {totalTrials} sealed
          </span>
        </div>

        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${totalTrials}, minmax(0, 1fr))` }}
          aria-label={`Season progress: ${completedTrialIndex + 1} of ${totalTrials} acts completed`}
        >
          {Array.from({ length: totalTrials }, (_, idx) => {
            const isCompleted = idx <= completedTrialIndex;
            const isUpcoming = idx === completedTrialIndex + 1;
            return (
              <div key={idx} className="space-y-1">
                <div
                  className={`h-2 rounded-sm ${
                    isCompleted
                      ? "bg-brass"
                      : isUpcoming
                        ? "border border-brass bg-brass-dim"
                        : "border border-hairline bg-panel"
                  }`}
                />
                <div
                  className={`text-center text-[10px] font-medium tabular-nums ${
                    isCompleted || isUpcoming ? "text-ink" : "text-ink-muted"
                  }`}
                >
                  Act {idx + 1}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2-Column Broadcast Control Room Layout */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Sealed Studio Record + Diary-Room Confessionals */}
        <div className="space-y-6 lg:col-span-7">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
              Telemetry sealed. The cast noticed your play.
            </h1>
            <p className="text-sm text-ink-muted">
              Psychometric scores remain locked until the full season concludes so your next read
              stays unbiased.
            </p>
          </div>

          <div className="space-y-2 rounded-xl border border-hairline bg-panel p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-brass">
              Sealed Studio Record
            </div>
            <p className="text-base leading-relaxed text-ink">{sealedRecord}</p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Diary-Room Confessionals
              </div>
              <span className="text-[11px] font-medium text-ink-muted">Off-camera feeds</span>
            </div>

            {loadingConfessional ? (
              <div className="space-y-3" aria-busy="true" aria-label="Loading confessionals">
                {[0, 1].map((row) => (
                  <div
                    key={row}
                    className="flex items-start gap-3 rounded-xl border border-hairline bg-panel p-4"
                  >
                    <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-panel-hover" />
                    <div className="flex-1 space-y-2 py-0.5">
                      <div className="h-3.5 w-36 animate-pulse rounded bg-panel-hover" />
                      <div className="h-3 w-full animate-pulse rounded bg-panel-hover" />
                      <div className="h-3 w-4/5 animate-pulse rounded bg-panel-hover" />
                    </div>
                  </div>
                ))}
              </div>
            ) : confessionalLines.length > 0 ? (
              <div className="space-y-3">
                {confessionalLines.map((line, idx) => {
                  const member =
                    cast.find((c) => c.id === line.castId) ??
                    cast.find((c) => c.name.toLowerCase() === line.speaker.toLowerCase());
                  const stanceLabel = member?.stanceLabel ?? "Watchful";

                  return (
                    <article
                      key={`${line.castId}-${idx}`}
                      className="flex items-start gap-3.5 rounded-xl border border-hairline bg-panel p-4"
                    >
                      <CastPortrait
                        castId={member?.id ?? line.castId}
                        name={member?.name ?? line.speaker}
                        initials={member?.initials}
                        size="sm"
                        stance={stanceLabel}
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-ink">
                            {line.speaker}
                          </span>
                          <span
                            className={`rounded-md border border-hairline-strong bg-studio px-2 py-0.5 text-[11px] font-medium ${getStanceTextClass(stanceLabel)}`}
                          >
                            {stanceLabel}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed text-ink">
                          &ldquo;{line.quote}&rdquo;
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-hairline bg-panel p-4 text-sm text-ink-muted">
                Diary-room cameras held off-record for this round. Proceed to the next trial.
              </div>
            )}
          </div>
        </div>

        {/* Right: Cast Room Pulse */}
        <div className="space-y-4 border-t border-hairline pt-6 lg:col-span-5 lg:border-t-0 lg:border-l lg:pl-7 lg:pt-0">
          <div className="space-y-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Cast Room Pulse
            </h2>
            <p className="text-xs text-ink-muted">
              Directional posture shifts only. Exact loyalties stay sealed.
            </p>
          </div>

          <div className="space-y-2.5">
            {cast.map((member) => {
              const trustDelta = lastResult.castTrustDeltas?.[member.id] ?? 0;
              const threatDelta = lastResult.castThreatDeltas?.[member.id] ?? 0;
              const hint = getDirectionalHint(trustDelta, threatDelta);
              const stanceLabel = member.stanceLabel ?? "Watchful";

              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-panel p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <CastPortrait
                      castId={member.id}
                      name={member.name}
                      initials={member.initials}
                      size="sm"
                      stance={stanceLabel}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold leading-snug text-ink">
                        {member.name}
                      </div>
                      <div className="text-xs leading-snug text-ink-muted">
                        {member.roleTitle}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div
                      className={`text-xs font-semibold ${getStanceTextClass(stanceLabel)}`}
                    >
                      {stanceLabel}
                    </div>
                    <div className={`text-[11px] ${hint.className}`}>{hint.label}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Footer: Up Next */}
      <div className="flex flex-col justify-between gap-5 border-t border-hairline pt-6 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Up Next
          </div>
          <div className="font-display text-2xl font-semibold text-ink tabular-nums">
            Trial {upcomingActNumber} of {totalTrials}: {nextTrial.title}
          </div>
          <p className="max-w-xl text-sm text-ink-muted">{nextTrial.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={onEnterNext}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
        >
          <span>Enter {nextTrial.title}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}
