"use client";

import type { BehavioralReceipt } from "@/lib/types";

interface BehavioralReceiptsProps {
  receipts: BehavioralReceipt[];
}

export function BehavioralReceipts({ receipts }: BehavioralReceiptsProps) {
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
          Forensic behavioral receipts
        </h2>
        <p className="text-sm text-ink-muted">
          What live telemetry actually proved about your edges, hidden strengths, and blind spots.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {receipts.map((item, idx) => {
          const accentClass =
            item.kind === "strength" || item.kind === "hidden_superpower"
              ? "border-l-verified"
              : "border-l-redzone";

          const metricClass =
            item.kind === "strength" || item.kind === "hidden_superpower"
              ? "text-verified"
              : "text-redzone-ink";

          return (
            <div
              key={idx}
              className={`rounded-xl border border-hairline border-l-4 bg-studio p-5 ${accentClass}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-ink">
                  {item.headline}
                </h3>
                <span className={`text-sm font-semibold tabular-nums ${metricClass}`}>
                  {item.metricLabel}
                </span>
              </div>
              <p className="mt-2 text-sm text-ink-muted">{item.detail}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
