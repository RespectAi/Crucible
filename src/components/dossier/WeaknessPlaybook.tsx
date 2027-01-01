"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ImprovementArea, WeaknessSignal } from "@/lib/types";

interface WeaknessPlaybookProps {
  weaknesses: WeaknessSignal[];
  improvementPlan: ImprovementArea[];
  aiCoachingNote?: string;
}

export function WeaknessPlaybook({
  weaknesses,
  improvementPlan,
  aiCoachingNote,
}: WeaknessPlaybookProps) {
  return (
    <section className="space-y-6 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
          Weaknesses and areas to improve
        </h2>
        <p className="max-w-3xl text-sm text-ink-muted">
          Every detected failure pattern from your run, paired with concrete habits and targeted
          Skill Arena drills to raise your floor before real competition.
        </p>
      </div>

      {aiCoachingNote ? (
        <div className="rounded-xl border border-brass/40 bg-brass-dim px-5 py-4 text-sm text-ink">
          <span className="font-semibold text-brass">Coach readout: </span>
          {aiCoachingNote}
        </div>
      ) : null}

      {/* Detected Telemetry Weaknesses */}
      {weaknesses.length > 0 ? (
        <div className="space-y-3 border-b border-hairline pb-6">
          <div className="text-sm font-semibold text-redzone-ink">
            Detected telemetry cracks ({weaknesses.length})
          </div>
          <div className="divide-y divide-hairline">
            {weaknesses.map((w, idx) => (
              <div
                key={`${w.id}-${idx}`}
                className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-baseline"
              >
                <div className="space-y-1">
                  <div className="font-display text-base font-semibold text-ink">
                    {w.title}
                  </div>
                  <p className="text-sm text-ink-muted">{w.evidence}</p>
                </div>
                <span
                  className={`shrink-0 text-sm font-semibold ${
                    w.severity === "high" ? "text-redzone-ink" : "text-brass"
                  }`}
                >
                  {w.severity === "high" ? "High priority" : "Moderate leak"}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Ranked Improvement Plan */}
      <div className="space-y-4">
        <div className="text-sm font-semibold text-ink">Actionable training plan</div>
        <div className="grid gap-4 lg:grid-cols-3">
          {improvementPlan.map((area) => {
            const matchingWeakness =
              weaknesses.find(
                (w) => w.domain === area.domain && w.severity === "high"
              ) ?? weaknesses.find((w) => w.domain === area.domain);
            const href = matchingWeakness
              ? `/arena/${area.recommendedTrialId}?focus=${encodeURIComponent(matchingWeakness.id)}`
              : `/arena/${area.recommendedTrialId}`;

            return (
              <div
                key={area.domain}
                className="flex flex-col justify-between rounded-xl border border-hairline bg-panel p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-ink">
                      {area.label}
                    </h3>
                    <span className="text-sm font-semibold text-brass tabular-nums">
                      {area.currentScore} to {area.targetScore}
                    </span>
                  </div>
                  <p className="text-sm text-ink-muted">{area.diagnosis}</p>
                  <div className="border-t border-hairline pt-3 text-sm text-ink">
                    <span className="font-semibold text-brass">Real-life adjustment: </span>
                    {area.realLifeHabit}
                  </div>
                </div>

                <Link
                  href={href}
                  className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brass transition-colors duration-150 hover:text-brass-bright"
                >
                  <span>Train with {area.recommendedTrialTitle}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
