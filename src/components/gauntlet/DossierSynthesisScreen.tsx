"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";

export interface DossierSynthesisScreenProps {
  seasonFormat: "standard" | "pro";
  contestantHandle: string;
}

const SYNTHESIS_STAGES = [
  "Sealing hidden behavioral telemetry",
  "Auditing Hidden Trial 0 predictions",
  "Recording final castmate verdicts",
  "Assembling Performance Dossier",
] as const;

export function DossierSynthesisScreen({
  seasonFormat,
  contestantHandle,
}: DossierSynthesisScreenProps) {
  const [activeStageIndex, setActiveStageIndex] = useState(0);
  const [stillCompiling, setStillCompiling] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setActiveStageIndex(1), 600);
    const t2 = window.setTimeout(() => setActiveStageIndex(2), 1300);
    const tSlow = window.setTimeout(() => setStillCompiling(true), 5000);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(tSlow);
    };
  }, []);

  const progressScale = (activeStageIndex + 1) / SYNTHESIS_STAGES.length;
  const formatLabel = seasonFormat === "pro" ? "Pro Season (8 trials)" : "Standard Season (6 trials)";

  return (
    <section
      aria-live="polite"
      className="mx-auto max-w-2xl space-y-8 rounded-2xl border border-hairline bg-studio p-8 sm:p-10"
    >
      <div className="space-y-2 border-b border-hairline pb-6">
        <div className="text-xs font-semibold uppercase tracking-wider text-brass">
          Post-Season Synthesis · {formatLabel}
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          Compiling {contestantHandle}&apos;s Performance Dossier
        </h1>
        <p className="text-sm text-ink-muted">
          Keep this tab open while the control room verifies every sealed trial readout.
        </p>
      </div>

      {/* Brass rule-fill progress indicator (scaleX only) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-ink-muted tabular-nums">
          <span>Control room pipeline</span>
          <span className="text-brass">
            Stage {activeStageIndex + 1} of {SYNTHESIS_STAGES.length}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel">
          <div
            className="h-full w-full origin-left bg-brass transition-transform duration-500 ease-out motion-reduce:transition-none"
            style={{ transform: `scaleX(${progressScale})` }}
          />
        </div>
      </div>

      <ol className="space-y-3">
        {SYNTHESIS_STAGES.map((label, idx) => {
          const isComplete = idx < activeStageIndex;
          const isCurrent = idx === activeStageIndex;

          return (
            <li
              key={label}
              className={`flex items-center gap-3.5 rounded-xl border px-4 py-3 text-sm transition-colors duration-200 ${
                isCurrent
                  ? "border-brass/60 bg-brass-dim text-ink"
                  : isComplete
                    ? "border-hairline bg-panel text-ink"
                    : "border-hairline/60 bg-obsidian/50 text-ink-muted"
              }`}
            >
              <div
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold tabular-nums ${
                  isComplete
                    ? "border-verified/60 bg-verified-dim text-verified"
                    : isCurrent
                      ? "border-brass bg-studio text-brass"
                      : "border-hairline-strong bg-studio text-ink-muted"
                }`}
              >
                {isComplete ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  idx + 1
                )}
              </div>
              <span className={isCurrent ? "font-semibold text-ink" : "font-medium"}>
                {label}
              </span>
              {isCurrent ? (
                <span className="ml-auto h-2 w-2 shrink-0 animate-pulse rounded-full bg-brass motion-reduce:animate-none" />
              ) : null}
            </li>
          );
        })}
      </ol>

      {stillCompiling ? (
        <p className="border-t border-hairline pt-4 text-xs font-medium text-ink-muted">
          Live studio AI debrief is still compiling...
        </p>
      ) : null}
    </section>
  );
}
