"use client";

import type { ReactNode } from "react";
import { Clock } from "lucide-react";

interface TrialShellProps {
  title: string;
  subtitle: string;
  stepLabel?: string;
  timeRemainingSec?: number | null;
  totalTimeSec?: number | null;
  inRedZone?: boolean;
  progressLabel?: string;
  engineStatus?: "live" | "fallback" | "procedural";
  ariaAnnouncement?: string;
  children: ReactNode;
}

export function formatClock(seconds: number, showTenths = false): string {
  const safe = Math.max(0, seconds);
  const roundedTenths = Math.round(safe * 10) / 10;
  if (showTenths && roundedTenths < 10 && roundedTenths > 0) {
    return `0:${roundedTenths.toFixed(1).padStart(4, "0")}`;
  }
  const ceilSec = Math.ceil(safe);
  const mins = Math.floor(ceilSec / 60);
  const secs = ceilSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function TrialShell({
  title,
  subtitle,
  stepLabel,
  timeRemainingSec,
  totalTimeSec,
  inRedZone = false,
  progressLabel,
  engineStatus,
  ariaAnnouncement,
  children,
}: TrialShellProps) {
  const showBeam =
    typeof timeRemainingSec === "number" &&
    typeof totalTimeSec === "number" &&
    totalTimeSec > 0;
  const beamRatio = showBeam
    ? Math.max(0, Math.min(1, timeRemainingSec / totalTimeSec))
    : 0;
  const showTenths =
    inRedZone &&
    typeof totalTimeSec === "number" &&
    totalTimeSec <= 60 &&
    typeof timeRemainingSec === "number" &&
    timeRemainingSec > 0 &&
    Math.round(timeRemainingSec * 10) / 10 < 10;

  return (
    <section
      className={`relative mx-auto w-full max-w-5xl overflow-hidden rounded-2xl border transition-colors duration-200 ${
        inRedZone
          ? "border-redzone/75 bg-studio redzone-ambient"
          : "border-hairline bg-studio"
      }`}
    >
      {showBeam ? (
        <div
          className="h-[3px] w-full bg-hairline"
          aria-hidden="true"
        >
          <div
            className={`h-full w-full origin-left transition-transform duration-150 ease-linear ${
              inRedZone ? "bg-redzone" : "bg-brass"
            }`}
            style={{ transform: `scaleX(${beamRatio})` }}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-6 py-5 sm:px-8">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {stepLabel ? (
              <span className="text-sm font-medium text-ink-muted tabular-nums">
                {stepLabel}
              </span>
            ) : null}
            {engineStatus === "live" || engineStatus === "fallback" ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    engineStatus === "live" ? "bg-verified" : "bg-brass"
                  }`}
                />
                <span>
                  {engineStatus === "live" ? "Live Gemini cast" : "Offline studio engine"}
                </span>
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
              className={`flex min-w-[5.75rem] items-center justify-center gap-2 rounded-lg border px-3.5 py-2 tabular-nums transition-colors duration-200 ${
                inRedZone
                  ? "border-redzone bg-redzone-dim text-redzone-ink"
                  : "border-hairline-strong bg-panel text-ink"
              }`}
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span className="text-base font-semibold">
                {formatClock(timeRemainingSec, showTenths)}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {ariaAnnouncement ? (
        <div className="sr-only" role="status" aria-live="polite">
          {ariaAnnouncement}
        </div>
      ) : null}

      <div className="p-6 sm:p-8">{children}</div>
    </section>
  );
}
