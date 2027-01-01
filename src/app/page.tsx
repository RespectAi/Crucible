"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { ColdOpenStage } from "@/components/landing/ColdOpenStage";
import { loadActiveSeason, type ActiveGauntletSession } from "@/lib/session";
import { loadProfile, updateContestantHandle } from "@/lib/storage";
import { ARENA_BONUS_TRIALS, CORE_TRIALS } from "@/lib/trials/registry";
import { DOMAIN_LABELS } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [hasDossier, setHasDossier] = useState(false);
  const [activeSeason, setActiveSeason] = useState<ActiveGauntletSession | null>(null);

  useEffect(() => {
    const profile = loadProfile();
    if (profile.handle && profile.handle !== "Contestant") {
      setHandle(profile.handle);
    }
    setHasDossier(profile.gauntletRuns.length > 0);
    setActiveSeason(loadActiveSeason());
  }, []);

  function enterGauntlet() {
    if (handle.trim()) {
      updateContestantHandle(handle.trim());
    }
    router.push("/gauntlet");
  }

  function handleEnterGauntlet(e: React.FormEvent) {
    e.preventDefault();
    enterGauntlet();
  }

  const activeTotalTrials = activeSeason?.seasonFormat === "pro" ? 8 : 6;
  const activeCurrentTrial = activeSeason
    ? Math.min(activeTotalTrials, activeSeason.trialIndex + 1)
    : 1;

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      {/* Full-bleed studio opening stage bleeding to y = 0 */}
      <div className="studio-stage-bg relative">
        <StudioHeader transparentOverHero />

        <main id="main-content">
          <section className="mx-auto flex max-w-5xl flex-col items-center px-5 pt-12 pb-16 text-center sm:px-8 sm:pt-16 sm:pb-20">
            <h1
              className="font-display font-bold tracking-tight text-ink"
              style={{
                fontSize: "clamp(2.55rem, 5.8vw, 4.75rem)",
                lineHeight: 0.96,
                letterSpacing: "-0.04em",
              }}
            >
              Find out who you really are when the clock starts.
            </h1>

            <p className="mt-5 max-w-2xl text-base text-ink-muted">
              Live behavioral trials measure what you actually do under pressure, exposing
              strengths, weaknesses, and blind spots.
            </p>

            <form
              onSubmit={handleEnterGauntlet}
              className="mt-8 flex w-full max-w-lg flex-col gap-3 sm:flex-row"
            >
              <label htmlFor="contestant-handle" className="sr-only">
                Contestant name
              </label>
              <input
                id="contestant-handle"
                type="text"
                maxLength={28}
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="Enter your contestant name"
                className="flex-1 rounded-xl border border-hairline-strong bg-studio/90 px-4 py-3.5 text-base text-ink placeholder:text-ink-muted focus:border-brass focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
              >
                <span>Enter the Gauntlet</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {activeSeason || hasDossier ? (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-ink-muted">
                {activeSeason ? (
                  <Link
                    href="/gauntlet"
                    className="font-medium text-brass underline-offset-4 hover:underline"
                  >
                    Resume Season in progress (Trial {activeCurrentTrial} of {activeTotalTrials})
                  </Link>
                ) : null}
                {hasDossier ? (
                  <span>
                    Returning contestant:{" "}
                    <Link
                      href="/dossier"
                      className="font-medium text-brass underline-offset-4 hover:underline"
                    >
                      review your latest Performance Dossier
                    </Link>
                  </span>
                ) : null}
              </div>
            ) : null}

            <ColdOpenStage
              contestantHandle={handle.trim() || "Contestant"}
              onEnterGauntlet={enterGauntlet}
            />
          </section>
        </main>
      </div>

      {/* Section 2: Six Core Season Trials */}
      <section className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Six core trials in one cohesive season
            </h2>
            <p className="text-base text-ink-muted">
              Inspired by Beast Games, Survivor, The Traitors, and The Devil&apos;s Plan, every
              stage cross-validates primary skill and hidden behavioral habits. Select the
              eight-trial Pro Season at kickoff to add Applied Creativity and The Double Agent.
            </p>
          </div>

          <div className="mt-10 divide-y divide-hairline border-y border-hairline">
            {CORE_TRIALS.map((trial) => (
              <div
                key={trial.id}
                className="grid gap-3 py-5 sm:grid-cols-12 sm:items-baseline"
              >
                <div className="font-display text-base font-semibold text-brass tabular-nums sm:col-span-1">
                  {trial.order}
                </div>
                <div className="sm:col-span-3">
                  <div className="font-display text-base font-semibold text-ink">
                    {trial.title}
                  </div>
                  <div className="text-sm text-ink-muted">
                    {DOMAIN_LABELS[trial.primaryDomain]}
                  </div>
                </div>
                <p className="text-sm text-ink-muted sm:col-span-6">{trial.subtitle}</p>
                <div className="text-sm text-ink-muted sm:col-span-2 sm:text-right">
                  {trial.usesAI ? "Live Gemini AI" : "Procedural engine"}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Expandable Skill Arena Spotlight */}
      <section className="border-t border-hairline bg-studio/60">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                Expand your profile in the Skill Arena
              </h2>
              <p className="text-base text-ink-muted">
                Want to test memory, forensic observation, endurance under temptation, applied
                creativity, zero-sum negotiation, or covert emotional play? Train any standalone
                trial on demand to sharpen weak spots.
              </p>
            </div>
            <Link
              href="/arena"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-brass px-5 py-3 text-sm font-semibold text-brass transition-colors duration-150 hover:bg-brass hover:text-obsidian"
            >
              <span>Open Skill Arena</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ARENA_BONUS_TRIALS.map((trial) => (
              <Link
                key={trial.id}
                href={`/arena/${trial.id}`}
                className="group flex flex-col justify-between rounded-xl border border-hairline bg-obsidian p-5 transition-colors duration-150 hover:border-brass"
              >
                <div>
                  <div className="text-sm font-medium text-brass">
                    {DOMAIN_LABELS[trial.primaryDomain]}
                  </div>
                  <h3 className="mt-1 font-display text-base font-semibold text-ink group-hover:text-brass">
                    {trial.title}
                  </h3>
                  <p className="mt-2 text-sm text-ink-muted">{trial.subtitle}</p>
                </div>
                <div className="mt-4 text-sm font-medium text-ink-muted tabular-nums">
                  ~{trial.estimatedMinutes} min
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-hairline py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 text-sm text-ink-muted sm:px-8">
          <span className="font-display font-semibold text-ink">CRUCIBLE</span>
          <span>Procedural behavioral trials and Gemini AI cast evaluation.</span>
        </div>
      </footer>
    </div>
  );
}
