"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { loadProfile, updateContestantHandle } from "@/lib/storage";
import { ARENA_BONUS_TRIALS, CORE_TRIALS } from "@/lib/trials/registry";
import { DOMAIN_LABELS } from "@/lib/types";

export default function HomePage() {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [hasDossier, setHasDossier] = useState(false);

  useEffect(() => {
    const profile = loadProfile();
    if (profile.handle && profile.handle !== "Contestant") {
      setHandle(profile.handle);
    }
    setHasDossier(profile.gauntletRuns.length > 0);
  }, []);

  function handleEnterGauntlet(e: React.FormEvent) {
    e.preventDefault();
    if (handle.trim()) {
      updateContestantHandle(handle.trim());
    }
    router.push("/gauntlet");
  }

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      {/* Full-bleed studio opening stage bleeding to y = 0 */}
      <div className="studio-stage-bg relative">
        <StudioHeader transparentOverHero />

        <main>
          <section className="mx-auto flex max-w-5xl flex-col items-center px-5 pt-16 pb-24 text-center sm:px-8 sm:pt-24 sm:pb-32">
            <h1
              className="font-display font-bold tracking-tight text-ink"
              style={{
                fontSize: "clamp(2.85rem, 6.8vw, 5.75rem)",
                lineHeight: 0.96,
                letterSpacing: "-0.04em",
              }}
            >
              Find out who you really are when the clock starts.
            </h1>

            <p className="mt-6 max-w-2xl text-base text-ink-muted">
              Six core trials (or an eight-trial Pro Season with Creativity and The Double Agent)
              measure what you actually do under pressure, exposing strengths, weaknesses, and
              blind spots.
            </p>

            <form
              onSubmit={handleEnterGauntlet}
              className="mt-10 flex w-full max-w-lg flex-col gap-3 sm:flex-row"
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
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brass px-7 py-3.5 text-base font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
              >
                <span>Enter the Gauntlet</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {hasDossier ? (
              <p className="mt-5 text-sm text-ink-muted">
                Returning contestant:{" "}
                <Link
                  href="/dossier"
                  className="font-medium text-brass underline-offset-4 hover:underline"
                >
                  review your latest Performance Dossier
                </Link>{" "}
                or start a freshly generated season.
              </p>
            ) : null}
          </section>
        </main>
      </div>

      {/* Section 2: Why Self-Perception Lies + Anti-Gaming Calibration */}
      <section className="border-t border-hairline bg-studio/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-6">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Built so nobody can memorize or game the result
            </h2>
            <p className="max-w-xl text-base text-ink-muted">
              Standard personality quizzes ask what you want to believe about yourself. CRUCIBLE
              locks your self-predictions before the season begins, then drops you into procedurally
              generated stress trials and live Gemini-powered cast negotiations where hidden
              telemetry tracks how you actually hold up.
            </p>
            <ul className="space-y-3 pt-2 text-base text-ink">
              <li className="border-l-2 border-brass pl-4">
                Fresh procedural rules, fault streams, cipher codes, and risk curves every run.
              </li>
              <li className="border-l-2 border-brass pl-4">
                Live castmates remember whether you took solo bribes or protected the shared pot.
              </li>
              <li className="border-l-2 border-brass pl-4">
                Reports both your dominant superpower and concrete weaknesses with a targeted
                training plan.
              </li>
            </ul>
          </div>

          <div className="rounded-2xl border border-hairline bg-obsidian p-6 sm:p-8 lg:col-span-6">
            <div className="text-sm font-semibold text-brass">
              Sample calibration gap readout
            </div>
            <div className="mt-5 divide-y divide-hairline">
              {[
                {
                  label: "Pressure & composure",
                  predicted: 88,
                  actual: 61,
                  note: "Red-zone accuracy fell 34% in the final 15 seconds",
                },
                {
                  label: "Adaptability & agility",
                  predicted: 54,
                  actual: 89,
                  note: "Hidden superpower: caught silent rule flips in 1.7 moves",
                },
                {
                  label: "Social & persuasion",
                  predicted: 72,
                  actual: 79,
                  note: "Spotted the saboteur and flipped a swing vote",
                },
              ].map((row) => {
                const delta = row.actual - row.predicted;
                return (
                  <div key={row.label} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-display text-base font-semibold text-ink">
                        {row.label}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        <span className="text-ink-muted">Predicted {row.predicted}</span>
                        <span className="mx-2 text-ink-muted">/</span>
                        <span className={delta >= 0 ? "text-verified" : "text-redzone"}>
                          Actual {row.actual} ({delta >= 0 ? "+" : ""}
                          {delta})
                        </span>
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-ink-muted">{row.note}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Six Core Season Trials */}
      <section className="border-t border-hairline">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
              Six core trials in one cohesive season
            </h2>
            <p className="text-base text-ink-muted">
              Inspired by Beast Games, Survivor, The Traitors, and The Devil&apos;s Plan, every
              stage cross-validates both a primary skill and hidden behavioral habits.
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

      {/* Section 4: Expandable Skill Arena Spotlight */}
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
