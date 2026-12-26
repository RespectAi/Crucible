"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { RotateCcw, Trophy } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { PageBackBar } from "@/components/layout/PageBackBar";
import { TrialRunner } from "@/components/trials/TrialRunner";
import { compareToBenchmark } from "@/lib/benchmarks";
import { createSeasonCast } from "@/lib/cast";
import { generateSessionSeed } from "@/lib/rng";
import { loadProfile, recordArenaResult } from "@/lib/storage";
import { getTrialDefinition } from "@/lib/trials/registry";
import {
  ARENA_DOMAINS,
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type ArenaSkillDomain,
  type CastMember,
  type CoreSkillDomain,
  type TrialDefinition,
  type TrialId,
  type TrialResult,
} from "@/lib/types";

interface RecordBadgeState {
  kind: "new_record" | "first" | "tied" | "none";
  previousBest: number | null;
  gain: number | null;
}

export default function ArenaTrialPage() {
  const params = useParams<{ trialId: string }>();
  const trialId = params?.trialId as TrialId;

  const [definition, setDefinition] = useState<TrialDefinition | null>(null);
  const [seed, setSeed] = useState(() => generateSessionSeed("arena"));
  const [handle, setHandle] = useState("Contestant");
  const [cast, setCast] = useState<CastMember[]>([]);
  const [result, setResult] = useState<TrialResult | null>(null);
  const [recordBadge, setRecordBadge] = useState<RecordBadgeState>({
    kind: "none",
    previousBest: null,
    gain: null,
  });

  useEffect(() => {
    try {
      const def = getTrialDefinition(trialId);
      setDefinition(def);
    } catch {
      setDefinition(null);
    }
    const profile = loadProfile();
    setHandle(profile.handle || "Contestant");
    const freshSeed = generateSessionSeed("arena");
    setSeed(freshSeed);
    setCast(createSeasonCast(freshSeed));
    setResult(null);
    setRecordBadge({ kind: "none", previousBest: null, gain: null });
  }, [trialId]);

  function handleComplete(trialResult: TrialResult) {
    const profileBefore = loadProfile();
    let previousBest: number | undefined;

    if ((ARENA_DOMAINS as string[]).includes(trialResult.primaryDomain)) {
      previousBest = profileBefore.bestArenaScores[trialResult.primaryDomain as ArenaSkillDomain];
    } else if ((CORE_DOMAINS as string[]).includes(trialResult.primaryDomain)) {
      previousBest = profileBefore.bestCoreScores[trialResult.primaryDomain as CoreSkillDomain];
    }

    if (typeof previousBest !== "number") {
      setRecordBadge({ kind: "first", previousBest: null, gain: null });
    } else if (trialResult.rawScore > previousBest) {
      setRecordBadge({
        kind: "new_record",
        previousBest,
        gain: trialResult.rawScore - previousBest,
      });
    } else if (trialResult.rawScore === previousBest) {
      setRecordBadge({ kind: "tied", previousBest, gain: 0 });
    } else {
      setRecordBadge({
        kind: "none",
        previousBest,
        gain: trialResult.rawScore - previousBest,
      });
    }

    recordArenaResult(trialResult);
    setResult(trialResult);
  }

  function replayFreshSeed() {
    const freshSeed = generateSessionSeed("arena");
    setSeed(freshSeed);
    setCast(createSeasonCast(freshSeed));
    setResult(null);
    setRecordBadge({ kind: "none", previousBest: null, gain: null });
  }

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      <StudioHeader />

      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <PageBackBar fallbackHref="/arena" backLabel="Back to Skill Arena" showHomeLink />

        {!definition ? (
          <div className="rounded-2xl border border-hairline bg-studio p-8">
            <h1 className="font-display text-2xl font-semibold text-ink">Trial not found</h1>
            <p className="mt-2 text-sm text-ink-muted">
              Select a valid trial from the Skill Arena hub.
            </p>
          </div>
        ) : result ? (
          <section className="space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-10">
            {recordBadge.kind === "new_record" || recordBadge.kind === "first" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brass bg-brass-dim px-5 py-4">
                <div className="flex items-center gap-3">
                  <Trophy className="h-5 w-5 shrink-0 text-brass" />
                  <div>
                    <div className="font-display text-base font-bold text-brass">
                      {recordBadge.kind === "new_record"
                        ? "New personal record set"
                        : "First personal record established"}
                    </div>
                    <p className="text-sm text-ink">
                      {recordBadge.kind === "new_record" && recordBadge.previousBest !== null
                        ? `Beat your previous best of ${recordBadge.previousBest}/100 by +${recordBadge.gain} points.`
                        : `Your benchmark for ${DOMAIN_LABELS[result.primaryDomain]} is now locked at ${result.rawScore}/100.`}
                    </p>
                  </div>
                </div>
                <span className="font-display text-xl font-bold text-brass tabular-nums">
                  {result.rawScore}/100
                </span>
              </div>
            ) : recordBadge.kind === "tied" && recordBadge.previousBest !== null ? (
              <div className="rounded-xl border border-hairline-strong bg-panel px-5 py-3 text-sm text-ink">
                Matched your personal record of {recordBadge.previousBest}/100 in{" "}
                {DOMAIN_LABELS[result.primaryDomain]}.
              </div>
            ) : null}

            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-hairline pb-6">
              <div>
                <div className="text-sm font-medium text-brass">
                  {DOMAIN_LABELS[result.primaryDomain]} readout
                </div>
                <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink">
                  {definition.title} complete
                </h1>
                {(() => {
                  const bench = compareToBenchmark(result.primaryDomain, result.rawScore);
                  return (
                    <p className="mt-1.5 text-sm text-ink-muted tabular-nums">
                      Real-world norm avg: {bench.normMean}/100 ·{" "}
                      <span className="font-semibold text-ink">
                        Est. {bench.percentile}th percentile ({bench.tierLabel})
                      </span>
                    </p>
                  );
                })()}
              </div>
              <div className="font-display text-5xl font-bold text-brass tabular-nums">
                {result.rawScore}
                <span className="text-xl font-medium text-ink-muted">/100</span>
              </div>
            </div>

            {result.highlights.length > 0 ? (
              <div className="space-y-1">
                <div className="text-sm font-semibold text-verified">Strength signal</div>
                <p className="text-base text-ink">{result.highlights[0]}</p>
              </div>
            ) : null}

            {result.weaknessSignals.length > 0 ? (
              <div className="space-y-2 rounded-xl border border-redzone/50 bg-redzone-dim p-5">
                <div className="text-sm font-semibold text-redzone">Weakness detected</div>
                {result.weaknessSignals.map((w, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="font-display text-base font-semibold text-ink">{w.title}</div>
                    <p className="text-sm text-ink-muted">{w.evidence}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-verified/40 bg-verified-dim p-4 text-sm text-ink">
                Clean run: zero major behavioral cracks flagged in this trial.
              </div>
            )}

            <div className="grid gap-3 border-y border-hairline py-5 sm:grid-cols-3">
              {Object.entries(result.subMetrics)
                .slice(0, 6)
                .map(([key, value]) => (
                  <div key={key}>
                    <div className="text-sm capitalize text-ink-muted">
                      {key.replace(/([A-Z])/g, " $1").toLowerCase()}
                    </div>
                    <div className="font-display text-xl font-semibold text-ink tabular-nums">
                      {value}
                    </div>
                  </div>
                ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <button
                type="button"
                onClick={replayFreshSeed}
                className="inline-flex items-center gap-2 rounded-xl bg-brass px-6 py-3 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
              >
                <RotateCcw className="h-4 w-4" />
                Replay with fresh seed
              </button>

              <Link
                href="/dossier"
                className="text-sm font-semibold text-brass underline-offset-4 hover:underline"
              >
                View updated Performance Dossier
              </Link>
            </div>
          </section>
        ) : (
          <TrialRunner
            key={seed}
            trialId={definition.id}
            seed={seed}
            mode="arena"
            contestantHandle={handle}
            cast={cast}
            onComplete={handleComplete}
          />
        )}
      </main>
    </div>
  );
}
