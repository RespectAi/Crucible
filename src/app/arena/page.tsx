"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { StudioHeader } from "@/components/layout/StudioHeader";
import { PageBackBar } from "@/components/layout/PageBackBar";
import { loadProfile } from "@/lib/storage";
import { ARENA_BONUS_TRIALS, CORE_TRIALS, TRIAL_REGISTRY } from "@/lib/trials/registry";
import {
  DOMAIN_LABELS,
  type ArenaSkillDomain,
  type ContestantProfile,
  type CoreSkillDomain,
} from "@/lib/types";

type ArenaFilter = "all" | "bonus" | "core";

export default function SkillArenaPage() {
  const [filter, setFilter] = useState<ArenaFilter>("all");
  const [profile, setProfile] = useState<ContestantProfile | null>(null);

  useEffect(() => {
    setProfile(loadProfile());
  }, []);

  const visibleTrials =
    filter === "bonus"
      ? ARENA_BONUS_TRIALS
      : filter === "core"
        ? CORE_TRIALS
        : TRIAL_REGISTRY;

  function getBestScore(domain: string): number | undefined {
    if (!profile) return undefined;
    return (
      profile.bestArenaScores[domain as ArenaSkillDomain] ??
      profile.bestCoreScores[domain as CoreSkillDomain]
    );
  }

  return (
    <div className="min-h-screen bg-obsidian text-ink">
      <StudioHeader />

      <main className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
        <PageBackBar fallbackHref="/" backLabel="Back" showHomeLink />
        <div className="flex flex-col justify-between gap-6 border-b border-hairline pb-8 md:flex-row md:items-end">
          <div className="max-w-2xl space-y-2">
            <h1 className="font-display text-4xl font-bold tracking-tight text-ink">
              Skill Arena
            </h1>
            <p className="text-base text-ink-muted">
              Sharpen weak areas or test extra capabilities like working memory, observation,
              patience, creativity, and negotiation. Every attempt generates a fresh procedural seed
              so nothing can be memorized.
            </p>
          </div>

          {/* Connected segmented filter control */}
          <div
            role="tablist"
            aria-label="Filter trials"
            className="inline-flex shrink-0 rounded-xl border border-hairline bg-studio p-1"
          >
            {(
              [
                { id: "all", label: "All trials (12)" },
                { id: "bonus", label: "Bonus skills (6)" },
                { id: "core", label: "Core drills (6)" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors duration-150 ${
                  filter === tab.id
                    ? "bg-brass text-obsidian"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleTrials.map((trial) => {
            const best = getBestScore(trial.primaryDomain);
            return (
              <Link
                key={trial.id}
                href={`/arena/${trial.id}`}
                className="group flex flex-col justify-between rounded-2xl border border-hairline bg-studio p-6 transition-colors duration-150 hover:border-brass"
              >
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium text-brass">
                      {DOMAIN_LABELS[trial.primaryDomain]}
                    </span>
                    <span className="text-ink-muted tabular-nums">
                      {typeof best === "number" ? `Best ${best}/100` : `~${trial.estimatedMinutes} min`}
                    </span>
                  </div>

                  <h2 className="font-display text-xl font-semibold text-ink group-hover:text-brass">
                    {trial.title}
                  </h2>

                  <p className="text-sm text-ink-muted">{trial.subtitle}</p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-hairline pt-4 text-sm">
                  <span className="text-ink-muted">
                    {trial.usesAI ? "Live Gemini AI" : "Procedural generator"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-brass">
                    <span>Launch</span>
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
