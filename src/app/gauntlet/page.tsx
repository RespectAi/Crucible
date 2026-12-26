"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { PageBackBar } from "@/components/layout/PageBackBar";
import { TrialRunner } from "@/components/trials/TrialRunner";
import { studioAudio } from "@/lib/audio";
import { applyCastUpdates, createSeasonCast } from "@/lib/cast";
import { generateSessionSeed } from "@/lib/rng";
import { buildStrengthDossier, computeCoreScores, selectArchetype } from "@/lib/scoring";
import { loadProfile, recordGauntletRun, updateContestantHandle } from "@/lib/storage";
import { CORE_TRIALS, PRO_SEASON_TRIALS } from "@/lib/trials/registry";
import type { DebriefResponse } from "@/lib/ai/fallback";
import {
  CORE_DOMAINS,
  DOMAIN_LABELS,
  type CastMember,
  type CoreSkillDomain,
  type SelfCalibration,
  type TrialResult,
} from "@/lib/types";

type GauntletStage = "calibrate" | "cast" | "trial" | "interstitial" | "synthesizing";

export default function GauntletPage() {
  const router = useRouter();
  const [stage, setStage] = useState<GauntletStage>("calibrate");
  const [handle, setHandle] = useState("Contestant");
  const [seasonSeed, setSeasonSeed] = useState(() => generateSessionSeed("season"));
  const [seasonFormat, setSeasonFormat] = useState<"standard" | "pro">("standard");
  const [cast, setCast] = useState<CastMember[]>([]);
  const [trialIndex, setTrialIndex] = useState(0);
  const [results, setResults] = useState<TrialResult[]>([]);
  const [lastResult, setLastResult] = useState<TrialResult | null>(null);

  const [ratings, setRatings] = useState<Record<CoreSkillDomain, number>>({
    pressure: 70,
    adaptability: 65,
    logic: 72,
    risk: 62,
    leadership: 66,
    social: 68,
  });
  const [topTwo, setTopTwo] = useState<CoreSkillDomain[]>(["pressure", "logic"]);

  useEffect(() => {
    const profile = loadProfile();
    setHandle(profile.handle || "Contestant");
    const freshSeed = generateSessionSeed("season");
    setSeasonSeed(freshSeed);
    setCast(createSeasonCast(freshSeed));
  }, []);

  function toggleTopTwo(domain: CoreSkillDomain) {
    setTopTwo((prev) => {
      if (prev.includes(domain)) {
        return prev.filter((d) => d !== domain);
      }
      if (prev.length >= 2) {
        return [prev[1], domain];
      }
      return [...prev, domain];
    });
  }

  function confirmCalibration() {
    if (handle.trim()) {
      updateContestantHandle(handle.trim());
    }
    studioAudio.play("confirm");
    setStage("cast");
  }

  function startTrialStage(idx: number) {
    setTrialIndex(idx);
    setStage("trial");
  }

  const activeSequence = seasonFormat === "pro" ? PRO_SEASON_TRIALS : CORE_TRIALS;

  async function handleTrialComplete(result: TrialResult) {
    const updatedResults = [...results, result];
    const updatedCast = applyCastUpdates(cast, result);
    setResults(updatedResults);
    setCast(updatedCast);
    setLastResult(result);

    if (trialIndex + 1 >= activeSequence.length) {
      await finishSeason(updatedResults, updatedCast);
    } else {
      setStage("interstitial");
    }
  }

  async function finishSeason(allResults: TrialResult[], finalCast: CastMember[]) {
    setStage("synthesizing");

    const calibration: SelfCalibration = {
      ratings,
      topTwoPredicted: topTwo.length > 0 ? topTwo : ["pressure", "logic"],
    };

    const previewScores = computeCoreScores(allResults);
    const previewArchetype = selectArchetype(previewScores);
    const sorted = CORE_DOMAINS.map((d) => ({ d, s: previewScores[d] })).sort((a, b) => b.s - a.s);
    const calibrationDeltas = {} as Record<CoreSkillDomain, number>;
    for (const d of CORE_DOMAINS) {
      calibrationDeltas[d] = previewScores[d] - calibration.ratings[d];
    }

    let aiDebrief: DebriefResponse | undefined;
    try {
      const res = await fetch("/api/ai/debrief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contestantHandle: handle.trim() || "Contestant",
          archetypeTitle: previewArchetype.title,
          coreScores: previewScores,
          calibrationDeltas,
          dominantDomain: sorted[0].d,
          weakestDomain: sorted[sorted.length - 1].d,
          weaknessSignals: allResults.flatMap((r) => r.weaknessSignals),
          cast: finalCast,
          highlights: allResults.flatMap((r) => r.highlights),
        }),
      });
      if (res.ok) {
        aiDebrief = (await res.json()) as DebriefResponse;
      }
    } catch {
      // Deterministic dossier synthesis runs seamlessly below
    }

    const profile = loadProfile();
    const dossier = buildStrengthDossier({
      runId: generateSessionSeed("dossier"),
      seed: seasonSeed,
      contestantHandle: handle.trim() || "Contestant",
      seasonFormat,
      calibration,
      trialResults: allResults,
      cast: finalCast,
      arenaScores: profile.bestArenaScores,
      aiDebrief: aiDebrief
        ? {
            executiveSummary: aiDebrief.executiveSummary,
            aiCoachingNote: aiDebrief.aiCoachingNote,
            castDebrief: aiDebrief.castDebrief,
          }
        : undefined,
    });

    recordGauntletRun(dossier);
    router.push("/dossier");
  }

  const activeTrial = activeSequence[trialIndex];
  const nextTrial = activeSequence[trialIndex + 1];
  const isLockedInGame =
    stage === "trial" || stage === "interstitial" || stage === "synthesizing";

  useEffect(() => {
    if (!isLockedInGame) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isLockedInGame]);

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      <StudioHeader locked={isLockedInGame} />

      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        {!isLockedInGame ? (
          <PageBackBar fallbackHref="/" backLabel="Back" showHomeLink />
        ) : null}
        {stage === "calibrate" ? (
          <section className="space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-10">
            <div className="space-y-2 border-b border-hairline pb-6">
              <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
                Place your bets before the clock starts
              </h1>
              <p className="max-w-2xl text-base text-ink-muted">
                Rate how strong you honestly believe you are across the six core pillars and mark
                your top two predicted strengths. Be candid rather than modest or inflated so your
                post-season calibration readout reflects the real gap.
              </p>
            </div>

            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
              <div className="max-w-md flex-1 space-y-2">
                <label htmlFor="gauntlet-handle" className="block text-sm font-medium text-ink">
                  Contestant name
                </label>
                <input
                  id="gauntlet-handle"
                  type="text"
                  maxLength={28}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full rounded-xl border border-hairline-strong bg-panel px-4 py-2.5 text-base text-ink focus:border-brass focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium text-ink">Season length</div>
                <div
                  role="tablist"
                  aria-label="Season format"
                  className="inline-flex rounded-xl border border-hairline bg-panel p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={seasonFormat === "standard"}
                    onClick={() => setSeasonFormat("standard")}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                      seasonFormat === "standard"
                        ? "bg-brass text-obsidian"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Standard (6 trials)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={seasonFormat === "pro"}
                    onClick={() => setSeasonFormat("pro")}
                    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                      seasonFormat === "pro"
                        ? "bg-brass text-obsidian"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    Pro Season (8 trials)
                  </button>
                </div>
              </div>
            </div>

            {seasonFormat === "pro" ? (
              <p className="rounded-xl border border-brass/40 bg-brass-dim px-4 py-3 text-sm text-ink">
                <strong className="text-brass">Pro Season active:</strong> Adds{" "}
                <strong>Trial 7: Impossible Constraints</strong> (Applied creativity) and{" "}
                <strong>Trial 8: The Double Agent</strong> (Emotional play &amp; covert manipulation)
                after the six core trials.
              </p>
            ) : null}

            <div className="grid gap-6 md:grid-cols-2">
              {CORE_DOMAINS.map((domain) => {
                const isTop = topTwo.includes(domain);
                return (
                  <div
                    key={domain}
                    className="space-y-3 rounded-xl border border-hairline bg-panel p-5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-display text-base font-semibold text-ink">
                        {DOMAIN_LABELS[domain]}
                      </span>
                      <span className="font-display text-lg font-bold text-brass tabular-nums">
                        {ratings[domain]}/100
                      </span>
                    </div>

                    <input
                      type="range"
                      min={15}
                      max={98}
                      step={1}
                      aria-label={`Self-estimate for ${DOMAIN_LABELS[domain]}`}
                      value={ratings[domain]}
                      onChange={(e) =>
                        setRatings((prev) => ({ ...prev, [domain]: Number(e.target.value) }))
                      }
                      className="brass-slider w-full"
                    />

                    <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-muted">
                      <input
                        type="checkbox"
                        checked={isTop}
                        onChange={() => toggleTopTwo(domain)}
                        className="h-4 w-4 accent-brass"
                      />
                      <span>Mark as one of my top 2 strengths</span>
                    </label>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6">
              <div className="text-sm text-ink-muted tabular-nums">
                Top-2 strength bet:{" "}
                <span className={topTwo.length === 2 ? "font-semibold text-verified" : "font-semibold text-brass"}>
                  {topTwo.length} / 2 selected
                </span>
                {topTwo.length !== 2 ? " (pick exactly 2 strengths to lock your forecast)" : ""}
              </div>
              <button
                type="button"
                onClick={confirmCalibration}
                disabled={topTwo.length !== 2}
                className="inline-flex items-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Lock predictions and meet the cast</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        ) : null}

        {stage === "cast" ? (
          <section className="space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-10">
            <div className="space-y-2 border-b border-hairline pb-6">
              <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
                Meet your Season Cast
              </h1>
              <p className="max-w-2xl text-base text-ink-muted">
                These four contestants will track your composure, risk choices, and loyalty across
                all {activeSequence.length} trials. Their hidden specialties and agendas are freshly
                randomized for this season.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {cast.map((member) => (
                <div
                  key={member.id}
                  className="rounded-xl border border-hairline bg-panel p-5 space-y-2"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-brass/50 bg-brass-dim font-display text-base font-bold text-brass">
                      {member.initials}
                    </div>
                    <div>
                      <div className="font-display text-lg font-semibold text-ink">
                        {member.name}
                      </div>
                      <div className="text-sm text-ink-muted">{member.roleTitle}</div>
                    </div>
                  </div>
                  <p className="text-sm text-ink-muted">{member.personality}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-6">
              <button
                type="button"
                onClick={() => setStage("calibrate")}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition-colors duration-150 hover:text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Adjust predictions</span>
              </button>
              <button
                type="button"
                onClick={() => startTrialStage(0)}
                className="inline-flex items-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
              >
                <span>Begin Trial 1: {CORE_TRIALS[0].title}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        ) : null}

        {stage === "trial" && activeTrial ? (
          <TrialRunner
            trialId={activeTrial.id}
            seed={`${seasonSeed}-${activeTrial.id}`}
            mode="gauntlet"
            contestantHandle={handle.trim() || "Contestant"}
            cast={cast}
            onComplete={handleTrialComplete}
          />
        ) : null}

        {stage === "interstitial" && lastResult && nextTrial ? (
          <section className="mx-auto max-w-3xl space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-10">
            <div className="space-y-2 border-b border-hairline pb-6">
              <div className="text-sm font-semibold text-brass tabular-nums">
                Trial {trialIndex + 1} of {activeSequence.length} logged
              </div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
                Telemetry sealed. The cast noticed your play.
              </h1>
              <p className="text-base text-ink-muted">
                Psychometric scores stay hidden until the full season concludes so you stay
                unbiased, but here is what entered the studio record:
              </p>
            </div>

            {lastResult.memoryEvents.length > 0 ? (
              <div className="rounded-xl border border-hairline bg-panel p-5 text-base text-ink">
                {lastResult.memoryEvents[0].summary}
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="text-sm font-semibold text-ink-muted">Up next</div>
              <div className="font-display text-2xl font-semibold text-ink">
                Trial {trialIndex + 2}: {nextTrial.title}
              </div>
              <p className="text-base text-ink-muted">{nextTrial.subtitle}</p>
            </div>

            <div className="flex justify-end border-t border-hairline pt-6">
              <button
                type="button"
                onClick={() => startTrialStage(trialIndex + 1)}
                className="inline-flex items-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
              >
                <span>Enter {nextTrial.title}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        ) : null}

        {stage === "synthesizing" ? (
          <section className="mx-auto max-w-2xl rounded-2xl border border-hairline bg-studio p-10 text-center">
            <h1 className="font-display text-2xl font-semibold text-ink">
              Compiling your Performance Dossier
            </h1>
            <p className="mt-3 text-base text-ink-muted">
              Cross-validating hidden behavioral telemetry, extracting weaknesses, and gathering
              final castmate debrief quotes...
            </p>
          </section>
        ) : null}
      </main>
    </div>
  );
}
