"use client";

import type { LongitudinalProfile } from "@/lib/types";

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
    coreStats,
    recurringWeaknesses,
    realLifePredictions,
    growthSummary,
  } = longitudinal;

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
            <div className="font-display text-2xl font-bold text-brass">
              {consistencyIndex}/100
            </div>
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
              Recent sessions carry higher weight while older runs anchor against one-off spikes.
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
                  · Biggest gain: {growthSummary.strongestGain.label} (
                  +{growthSummary.strongestGain.delta})
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="divide-y divide-hairline border-y border-hairline">
          <div className="grid grid-cols-12 items-center gap-2 py-2.5 text-sm font-medium text-ink-muted">
            <div className="col-span-5 sm:col-span-4">Pillar</div>
            <div className="col-span-2 text-right">Mean</div>
            <div className="hidden text-right sm:col-span-2 sm:block">Samples</div>
            <div className="col-span-3 text-right sm:col-span-2">Stability</div>
            <div className="col-span-2 text-right">Trend</div>
          </div>

          {coreStats.map((stat) => (
            <div
              key={stat.domain}
              className="grid grid-cols-12 items-center gap-2 py-3 text-sm tabular-nums"
            >
              <div className="col-span-5 font-medium text-ink sm:col-span-4">{stat.label}</div>
              <div className="col-span-2 text-right font-semibold text-ink">
                {stat.sampleCount > 0 ? stat.weightedMean : "N/A"}
              </div>
              <div className="hidden text-right text-ink-muted sm:col-span-2 sm:block">
                {stat.sampleCount}
              </div>
              <div
                className={`col-span-3 text-right sm:col-span-2 ${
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
          ))}
        </div>
      </div>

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
                  Flagged in {w.occurrences} evaluations
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
