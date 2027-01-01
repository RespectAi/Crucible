"use client";

import { ShieldCheck } from "lucide-react";
import { DOMAIN_SHORT_LABELS, type LongitudinalProfile } from "@/lib/types";

interface LongitudinalProfileCardProps {
  longitudinal: LongitudinalProfile;
}

export function LongitudinalProfileCard({
  longitudinal,
}: LongitudinalProfileCardProps) {
  if (longitudinal.totalEvaluations === 0) return null;

  const {
    confidenceTier,
    confidenceTitle,
    confidenceNote,
    totalGauntletRuns,
    totalArenaDrills,
    consistencyIndex,
    consistencyPending,
    coreStats,
    recurringWeaknesses,
    clearedWeaknesses,
    realLifePredictions,
    growthSummary,
  } = longitudinal;

  const maxSamples = Math.max(0, ...coreStats.map((stat) => stat.sampleCount));
  const useStudentTCi = maxSamples >= 5;
  const rangeColumnLabel = useStudentTCi ? "Mean (90% CI)" : "Mean (Range)";

  const confidenceColor =
    confidenceTier === "verified"
      ? "text-verified"
      : confidenceTier === "emerging"
        ? "text-brass"
        : "text-ink-muted";

  return (
    <section className="space-y-8 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
      {/* Header strip */}
      <div className="flex flex-col justify-between gap-5 border-b border-hairline pb-6 md:flex-row md:items-end">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Longitudinal mean behavior and real-life forecast
          </h2>
          <p className="text-sm text-ink-muted">{confidenceNote}</p>
        </div>

        <div className="flex flex-wrap items-baseline gap-6 tabular-nums">
          <div>
            <div className="text-sm text-ink-muted">Baseline confidence</div>
            <div className={`font-display text-lg font-semibold ${confidenceColor}`}>
              {confidenceTitle}
            </div>
          </div>
          <div>
            <div className="text-sm text-ink-muted">Consistency index</div>
            {consistencyPending ? (
              <div className="font-display text-lg font-semibold text-ink-muted">
                Pending 2nd run
              </div>
            ) : (
              <div className="font-display text-2xl font-bold text-brass">
                {consistencyIndex}/100
              </div>
            )}
          </div>
          <div>
            <div className="text-sm text-ink-muted">Evaluations logged</div>
            <div className="font-display text-lg font-semibold text-ink">
              {totalGauntletRuns} season{totalGauntletRuns === 1 ? "" : "s"} · {totalArenaDrills}{" "}
              drill{totalArenaDrills === 1 ? "" : "s"}
            </div>
          </div>
        </div>
      </div>

      {/* Real-Life Behavior Predictions */}
      {realLifePredictions.length > 0 ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-lg font-semibold text-ink">
              What you would likely do in real life
            </h3>
            <p className="text-sm text-ink-muted">
              Derived from your recency-weighted behavioral averages, stress resilience, and
              repeated patterns rather than a single lucky or unlucky trial.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {realLifePredictions.map((item) => (
              <div
                key={item.scenario}
                className="flex flex-col justify-between space-y-3 rounded-xl border border-hairline bg-panel p-5"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-display text-base font-semibold text-ink">
                      {item.scenario}
                    </div>
                    <span className="text-sm font-semibold text-brass">
                      {item.likelihoodLabel}
                    </span>
                  </div>
                  <p className="text-sm text-ink">{item.prediction}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 text-sm text-ink-muted tabular-nums">
                  <span>{item.backingMetric}</span>
                  <span className={confidenceColor}>{item.confidence}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Mean Behavior & Run-over-Run Growth Table */}
      <div className="space-y-4 border-t border-hairline pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-ink">
              Habitual baseline and trend across runs
            </h3>
            <p className="text-sm text-ink-muted">
              Recent sessions carry higher weight while older runs anchor against one-off spikes.{" "}
              {useStudentTCi
                ? "Student-t 90% confidence intervals are active with 5+ logged runs."
                : "Observed range is shown under 5 runs; Student-t 90% CI unlocks at 5+ runs."}
            </p>
          </div>

          {growthSummary.hasComparison ? (
            <div className="text-sm text-ink-muted tabular-nums">
              Calibration trend:{" "}
              <span
                className={`font-semibold ${
                  growthSummary.calibrationDelta >= 0 ? "text-verified" : "text-redzone-ink"
                }`}
              >
                {growthSummary.calibrationDelta >= 0
                  ? `+${growthSummary.calibrationDelta}%`
                  : `${growthSummary.calibrationDelta}%`}
              </span>
              {growthSummary.strongestGain ? (
                <span>
                  {" "}
                  · Biggest gain: {growthSummary.strongestGain.label} (+{growthSummary.strongestGain.delta})
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Mobile stacked baseline cards (< sm) */}
        <div className="divide-y divide-hairline border-y border-hairline sm:hidden">
          {coreStats.map((stat) => {
            const hasRange =
              stat.sampleCount >= 2 &&
              typeof stat.ciLow === "number" &&
              typeof stat.ciHigh === "number";
            return (
              <div key={stat.domain} className="space-y-2 py-3.5 tabular-nums">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium text-ink">{stat.label}</span>
                  <span
                    className={`text-xs font-semibold ${
                      stat.sampleCount < 2
                        ? "text-ink-muted"
                        : stat.trendDelta > 0
                          ? "text-verified"
                          : stat.trendDelta < 0
                            ? "text-redzone-ink"
                            : "text-ink-muted"
                    }`}
                  >
                    {stat.sampleCount < 2
                      ? "Base"
                      : stat.trendDelta > 0
                        ? `+${stat.trendDelta}`
                        : `${stat.trendDelta}`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-md bg-panel px-2.5 py-1.5">
                    <div className="text-ink-muted">
                      {useStudentTCi ? "Mean / CI" : "Mean / Range"}
                    </div>
                    <div className="font-semibold text-ink">
                      {stat.sampleCount > 0 ? (
                        <>
                          {stat.weightedMean}{" "}
                          <span className="font-normal text-ink-muted">
                            {hasRange ? `(${stat.ciLow}-${stat.ciHigh})` : "(1 run)"}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-muted">N/A</span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-md bg-panel px-2.5 py-1.5">
                    <div className="text-ink-muted">Stability</div>
                    <div
                      className={`font-semibold ${
                        stat.stabilityLabel === "Rock-solid"
                          ? "text-verified"
                          : stat.stabilityLabel === "Variable"
                            ? "text-brass"
                            : "text-ink-muted"
                      }`}
                    >
                      {stat.stabilityLabel}
                    </div>
                  </div>
                  <div className="rounded-md bg-panel px-2.5 py-1.5">
                    <div className="text-ink-muted">Samples</div>
                    <div className="font-semibold text-ink">{stat.sampleCount}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Desktop 12-col table (>= sm) */}
        <div className="hidden divide-y divide-hairline border-y border-hairline sm:block">
          <div className="grid grid-cols-12 items-center gap-2 py-2.5 text-sm font-medium text-ink-muted">
            <div className="col-span-4">Pillar</div>
            <div className="col-span-3 text-right">{rangeColumnLabel}</div>
            <div className="col-span-1 text-right">N</div>
            <div className="col-span-2 text-right">Stability</div>
            <div className="col-span-2 text-right">Trend</div>
          </div>

          {coreStats.map((stat) => {
            const hasCi =
              stat.sampleCount >= 2 &&
              typeof stat.ciLow === "number" &&
              typeof stat.ciHigh === "number";
            return (
              <div
                key={stat.domain}
                className="grid grid-cols-12 items-center gap-2 py-3 text-sm tabular-nums"
              >
                <div className="col-span-4 font-medium text-ink">
                  {stat.label}
                </div>
                <div className="col-span-3 text-right">
                  {stat.sampleCount > 0 ? (
                    <div className="flex flex-wrap items-baseline justify-end gap-x-1.5">
                      <span className="font-semibold text-ink">{stat.weightedMean}</span>
                      <span className="text-xs text-ink-muted">
                        {hasCi ? `(${stat.ciLow}-${stat.ciHigh})` : "single run"}
                      </span>
                    </div>
                  ) : (
                    <span className="text-ink-muted">N/A</span>
                  )}
                </div>
                <div className="col-span-1 text-right text-ink-muted">
                  {stat.sampleCount}
                </div>
                <div
                  className={`col-span-2 text-right text-sm ${
                    stat.stabilityLabel === "Rock-solid"
                      ? "text-verified"
                      : stat.stabilityLabel === "Variable"
                        ? "text-brass"
                        : "text-ink-muted"
                  }`}
                >
                  {stat.stabilityLabel}
                </div>
                <div
                  className={`col-span-2 text-right font-semibold ${
                    stat.sampleCount < 2
                      ? "text-ink-muted"
                      : stat.trendDelta > 0
                        ? "text-verified"
                        : stat.trendDelta < 0
                          ? "text-redzone-ink"
                          : "text-ink-muted"
                  }`}
                >
                  {stat.sampleCount < 2
                    ? "Base"
                    : stat.trendDelta > 0
                      ? `+${stat.trendDelta}`
                      : `${stat.trendDelta}`}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Verified Cleared Habits */}
      {clearedWeaknesses && clearedWeaknesses.length > 0 ? (
        <div className="space-y-3 border-t border-hairline pt-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-verified">
            <ShieldCheck className="h-4 w-4" />
            <span>Verified cleared habits ({clearedWeaknesses.length})</span>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {clearedWeaknesses.map((cw) => (
              <div
                key={`${cw.id}-${cw.trialId}`}
                className="flex flex-col justify-between gap-2 rounded-xl border border-verified/30 bg-verified-dim/60 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-0.5">
                  <div className="font-display text-base font-semibold text-ink">
                    {cw.title}
                  </div>
                  <div className="text-xs text-ink-muted">
                    {DOMAIN_SHORT_LABELS[cw.domain]} · Prior flags: {cw.priorOccurrences}
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-verified/40 bg-obsidian/60 px-2.5 py-1 text-xs font-semibold text-verified tabular-nums">
                  {cw.cleanStreak} clean runs
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Recurring Weaknesses (only when seen 2+ times across runs) */}
      {recurringWeaknesses.length > 0 ? (
        <div className="space-y-3 border-t border-hairline pt-6">
          <div className="text-sm font-semibold text-redzone-ink">
            Verified recurring habits ({recurringWeaknesses.length})
          </div>
          <div className="divide-y divide-hairline">
            {recurringWeaknesses.map((w) => (
              <div
                key={w.id}
                className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-baseline"
              >
                <div className="space-y-0.5">
                  <div className="font-display text-base font-semibold text-ink">{w.title}</div>
                  <p className="text-sm text-ink-muted">{w.latestEvidence}</p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-redzone-ink tabular-nums">
                  Flagged in {w.occurrences} of {w.totalRelevantRuns} runs
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
