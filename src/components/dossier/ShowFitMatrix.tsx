"use client";

import { CastPortrait } from "@/components/cast/CastPortrait";
import type { CastDebriefQuote, ShowFitEntry } from "@/lib/types";

interface ShowFitMatrixProps {
  showFits: ShowFitEntry[];
  castDebrief: CastDebriefQuote[];
}

export function ShowFitMatrix({ showFits, castDebrief }: ShowFitMatrixProps) {
  return (
    <div className="grid gap-8 lg:grid-cols-12">
      {/* Competition & Real-Life Fit */}
      <section className="space-y-4 lg:col-span-7">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Competition and real-life fit
          </h2>
          <p className="text-sm text-ink-muted">
            Where your behavioral profile thrives and exactly what could get you eliminated.
          </p>
        </div>

        <div className="divide-y divide-hairline rounded-2xl border border-hairline bg-studio">
          {showFits.map((entry) => (
            <div key={entry.showName} className="space-y-2.5 p-5">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-ink">
                    {entry.showName}
                  </h3>
                  <div className="text-sm text-ink-muted">{entry.roleTitle}</div>
                </div>
                <div className="font-display text-2xl font-bold text-brass tabular-nums">
                  {entry.fitScore}%
                </div>
              </div>
              <p className="text-sm text-ink">
                <span className="font-semibold text-verified">Edge: </span>
                {entry.edgeSummary}
              </p>
              <p className="text-sm text-ink-muted">
                <span className="font-semibold text-redzone-ink">Elimination risk: </span>
                {entry.eliminationRisk}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Castmate Debrief */}
      <section className="space-y-4 lg:col-span-5">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Castmate debrief
          </h2>
          <p className="text-sm text-ink-muted">
            How the studio cast read your strength and where they saw you crack.
          </p>
        </div>

        <div className="space-y-3.5">
          {castDebrief.map((item) => (
            <div
              key={item.castId}
              className="rounded-xl border border-hairline bg-studio p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CastPortrait
                    castId={item.castId}
                    name={item.name}
                    size="sm"
                  />
                  <div>
                    <div className="font-display text-base font-semibold text-ink">
                      {item.name}
                    </div>
                    <div className="text-sm text-ink-muted">{item.roleTitle}</div>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-sm font-semibold capitalize ${
                    item.verdict === "ally"
                      ? "text-verified"
                      : item.verdict === "rival"
                        ? "text-redzone-ink"
                        : "text-brass"
                  }`}
                >
                  {item.verdict}
                </span>
              </div>
              <p className="mt-3 text-sm text-ink">&ldquo;{item.quote}&rdquo;</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
