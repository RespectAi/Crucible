"use client";

import type { ReactNode } from "react";
import { Clock } from "lucide-react";

interface TrialShellProps {
  title: string;
  subtitle: string;
  stepLabel?: string;
  timeRemainingSec?: number | null;
  inRedZone?: boolean;
  progressLabel?: string;
  children: ReactNode;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function TrialShell({
  title,
  subtitle,
  stepLabel,
  timeRemainingSec,
  inRedZone = false,
  progressLabel,
  children,
}: TrialShellProps) {
  return (
    <section
      className={`mx-auto w-full max-w-5xl rounded-2xl border transition-colors duration-200 ${
        inRedZone
          ? "border-redzone/70 bg-studio redzone-ambient"
          : "border-hairline bg-studio"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-6 py-5 sm:px-8">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {stepLabel ? (
              <span className="text-sm font-medium text-ink-muted tabular-nums">
                {stepLabel}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
        </div>

        <div className="flex items-center gap-5">
          {progressLabel ? (
            <div className="text-right">
              <div className="text-sm font-medium text-ink tabular-nums">
                {progressLabel}
              </div>
            </div>
          ) : null}

          {typeof timeRemainingSec === "number" ? (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 tabular-nums transition-colors duration-200 ${
                inRedZone
                  ? "border-redzone bg-redzone-dim text-redzone"
                  : "border-hairline-strong bg-panel text-ink"
              }`}
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span className="text-base font-semibold">
                {formatClock(timeRemainingSec)}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="p-6 sm:p-8">{children}</div>
    </section>
  );
}
