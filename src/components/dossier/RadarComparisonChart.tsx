"use client";

import { useState } from "react";
import { compareToBenchmark, DOMAIN_BENCHMARKS } from "@/lib/benchmarks";
import {
  CORE_DOMAINS,
  DOMAIN_LABELS,
  DOMAIN_SHORT_LABELS,
  type CoreSkillDomain,
} from "@/lib/types";

interface RadarComparisonChartProps {
  actual: Record<CoreSkillDomain, number>;
  predicted: Record<CoreSkillDomain, number>;
  compareScores?: Partial<Record<CoreSkillDomain, number>> | null;
  compareLabel?: string;
  calibrationDeltas?: Record<CoreSkillDomain, number>;
}

export function RadarComparisonChart({
  actual,
  predicted,
  compareScores,
  compareLabel = "Comparison run",
  calibrationDeltas,
}: RadarComparisonChartProps) {
  const [showBelief, setShowBelief] = useState(true);
  const [showNorm, setShowNorm] = useState(true);
  const [showCompare, setShowCompare] = useState(true);
  const [selectedDomain, setSelectedDomain] = useState<CoreSkillDomain>("pressure");

  const hasCompare = Boolean(
    compareScores &&
      CORE_DOMAINS.some((dom) => typeof compareScores[dom] === "number")
  );

  const size = 380;
  const center = size / 2;
  const maxRadius = 112;
  const rings = [25, 50, 75, 100];

  const getPoint = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / CORE_DOMAINS.length - Math.PI / 2;
    const radius = (Math.max(0, Math.min(100, value)) / 100) * maxRadius;
    return {
      x: center + radius * Math.cos(angle),
      y: center + radius * Math.sin(angle),
    };
  };

  const toPolygon = (getter: (dom: CoreSkillDomain) => number) =>
    CORE_DOMAINS.map((dom, idx) => {
      const pt = getPoint(idx, getter(dom));
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(" ");

  const selectedActual = actual[selectedDomain];
  const selectedPredicted = predicted[selectedDomain];
  const selectedDelta =
    calibrationDeltas?.[selectedDomain] ?? Math.round(selectedActual - selectedPredicted);
  const selectedBench = compareToBenchmark(selectedDomain, selectedActual);
  const selectedCompareVal = hasCompare ? compareScores?.[selectedDomain] : undefined;
  const selectedCompareDiff =
    typeof selectedCompareVal === "number"
      ? Math.round(selectedActual - selectedCompareVal)
      : null;

  return (
    <div className="flex flex-col items-center space-y-4">
      {/* Layer Toggles */}
      <div
        className="no-print flex flex-wrap items-center justify-center gap-2"
        role="group"
        aria-label="Radar overlay layers"
      >
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-brass/50 bg-brass-dim px-2.5 py-1 text-xs font-medium text-ink">
          <span className="inline-block h-2 w-3.5 rounded-xs bg-brass" />
          Actual
        </span>

        <button
          type="button"
          aria-pressed={showBelief}
          onClick={() => setShowBelief((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
            showBelief
              ? "border-hairline-strong bg-panel text-ink"
              : "border-hairline bg-obsidian text-ink-muted opacity-60 hover:opacity-100"
          }`}
        >
          <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-ink-muted" />
          Pre-game belief
        </button>

        <button
          type="button"
          aria-pressed={showNorm}
          onClick={() => setShowNorm((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
            showNorm
              ? "border-verified/40 bg-verified-dim text-ink"
              : "border-hairline bg-obsidian text-ink-muted opacity-60 hover:opacity-100"
          }`}
        >
          <span className="inline-block h-0.5 w-3.5 border-t-2 border-dotted border-verified" />
          Adult norm
        </button>

        {hasCompare ? (
          <button
            type="button"
            aria-pressed={showCompare}
            onClick={() => setShowCompare((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
              showCompare
                ? "border-[#38bdf8]/50 bg-[#38bdf8]/12 text-ink"
                : "border-hairline bg-obsidian text-ink-muted opacity-60 hover:opacity-100"
            }`}
          >
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-[#38bdf8]" />
            Compare
          </button>
        ) : null}
      </div>

      {/* Radar SVG */}
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-auto w-full max-w-[340px]"
        role="img"
        aria-label="Interactive radar comparison of behavioral pillars against self-belief and adult norms"
      >
        {/* Concentric grid rings */}
        {rings.map((ring) => {
          const pts = CORE_DOMAINS.map((_, idx) => {
            const p = getPoint(idx, ring);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(" ");
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="1"
            />
          );
        })}

        {/* Axis spokes */}
        {CORE_DOMAINS.map((dom, idx) => {
          const outer = getPoint(idx, 100);
          const isSelected = dom === selectedDomain;
          return (
            <line
              key={dom}
              x1={center}
              y1={center}
              x2={outer.x}
              y2={outer.y}
              stroke={isSelected ? "rgba(217, 164, 65, 0.72)" : "rgba(255,255,255,0.10)"}
              strokeWidth={isSelected ? "2" : "1"}
            />
          );
        })}

        {/* Adult Norm Polygon */}
        {showNorm ? (
          <polygon
            points={toPolygon((dom) => DOMAIN_BENCHMARKS[dom].normMean)}
            fill="none"
            stroke="rgba(16, 185, 129, 0.65)"
            strokeWidth="1.5"
            strokeDasharray="2 4"
          />
        ) : null}

        {/* Compare Run / Challenger Polygon */}
        {hasCompare && showCompare && compareScores ? (
          <polygon
            points={toPolygon((dom) => compareScores[dom] ?? 50)}
            fill="rgba(56, 189, 248, 0.08)"
            stroke="#38bdf8"
            strokeWidth="1.9"
            strokeDasharray="6 3"
          />
        ) : null}

        {/* Pre-game Self-Belief Polygon */}
        {showBelief ? (
          <polygon
            points={toPolygon((dom) => predicted[dom] ?? 50)}
            fill="rgba(161, 161, 170, 0.08)"
            stroke="#a1a1aa"
            strokeWidth="1.75"
            strokeDasharray="5 4"
          />
        ) : null}

        {/* Demonstrated Reality Polygon (Brass) */}
        <polygon
          points={toPolygon((dom) => actual[dom] ?? 50)}
          fill="rgba(217, 164, 65, 0.24)"
          stroke="#d9a441"
          strokeWidth="2.25"
        />

        {/* Interactive Vertices */}
        {CORE_DOMAINS.map((dom, idx) => {
          const pt = getPoint(idx, actual[dom]);
          const isSelected = dom === selectedDomain;
          return (
            <g
              key={dom}
              role="button"
              tabIndex={0}
              aria-label={`Inspect ${DOMAIN_LABELS[dom]} (${actual[dom]}/100)`}
              onClick={() => setSelectedDomain(dom)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedDomain(dom);
                }
              }}
              className="cursor-pointer focus:outline-none"
            >
              {isSelected ? (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="10"
                  fill="rgba(217, 164, 65, 0.22)"
                  stroke="#e7b95e"
                  strokeWidth="1.25"
                />
              ) : null}
              <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? "5" : "4"}
                fill={isSelected ? "#e7b95e" : "#d9a441"}
                stroke="#09090b"
                strokeWidth="1.5"
              />
            </g>
          );
        })}

        {/* Clickable Axis Labels */}
        {CORE_DOMAINS.map((dom, idx) => {
          const labelPt = getPoint(idx, 134);
          const isSelected = dom === selectedDomain;
          return (
            <text
              key={dom}
              x={labelPt.x}
              y={labelPt.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={isSelected ? "#e7b95e" : "#f4f4f5"}
              fontSize="12"
              fontWeight={isSelected ? "700" : "600"}
              onClick={() => setSelectedDomain(dom)}
              className="cursor-pointer select-none"
            >
              {DOMAIN_SHORT_LABELS[dom]}
            </text>
          );
        })}
      </svg>

      {/* Compact Pillar Selector Pills */}
      <div
        className="no-print grid w-full grid-cols-3 gap-1.5"
        role="group"
        aria-label="Select pillar readout"
      >
        {CORE_DOMAINS.map((dom) => {
          const isSelected = dom === selectedDomain;
          return (
            <button
              key={dom}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedDomain(dom)}
              className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
                isSelected
                  ? "border-brass bg-brass-dim text-brass-bright"
                  : "border-hairline bg-panel text-ink-muted hover:text-ink"
              }`}
            >
              {DOMAIN_SHORT_LABELS[dom]}
            </button>
          );
        })}
      </div>

      {/* Inline Forensic Readout Card */}
      <div className="w-full rounded-xl border border-hairline bg-obsidian/75 p-4 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-2.5">
          <div>
            <div className="font-display text-base font-bold text-ink">
              {DOMAIN_LABELS[selectedDomain]}
            </div>
            <div className="text-xs text-ink-muted">
              {DOMAIN_BENCHMARKS[selectedDomain].paradigmReference}
            </div>
          </div>
          <span
            className={`text-xs font-semibold tabular-nums ${
              selectedBench.percentile >= 85
                ? "text-verified"
                : selectedBench.percentile < 38
                  ? "text-redzone-ink"
                  : "text-brass"
            }`}
          >
            {selectedBench.percentile}th pct · {selectedBench.tierLabel}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 tabular-nums">
          <div>
            <div className="text-xs text-ink-muted">Actual</div>
            <div className="font-display text-lg font-bold text-brass">{selectedActual}</div>
          </div>
          <div>
            <div className="text-xs text-ink-muted">Pred / Gap</div>
            <div className="font-display text-lg font-bold text-ink">
              {selectedPredicted}{" "}
              <span
                className={`text-xs font-semibold ${
                  selectedDelta >= 6
                    ? "text-verified"
                    : selectedDelta <= -8
                      ? "text-redzone-ink"
                      : "text-ink-muted"
                }`}
              >
                ({selectedDelta >= 0 ? `+${selectedDelta}` : selectedDelta})
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-ink-muted">Adult Norm</div>
            <div className="font-display text-lg font-bold text-verified">
              {selectedBench.normMean}
            </div>
          </div>
        </div>

        {hasCompare && showCompare && typeof selectedCompareVal === "number" ? (
          <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-ink-muted">
              <span className="inline-block h-2 w-2 rounded-full bg-[#38bdf8]" />
              {compareLabel}
            </span>
            <span className="font-semibold text-ink">
              {selectedCompareVal}/100{" "}
              <span
                className={
                  selectedCompareDiff !== null && selectedCompareDiff > 0
                    ? "text-verified"
                    : selectedCompareDiff !== null && selectedCompareDiff < 0
                      ? "text-redzone-ink"
                      : "text-ink-muted"
                }
              >
                (
                {selectedCompareDiff !== null
                  ? selectedCompareDiff >= 0
                    ? `+${selectedCompareDiff}`
                    : selectedCompareDiff
                  : 0}
                )
              </span>
            </span>
          </div>
        ) : null}
      </div>

      {/* Static Legend for Print */}
      <div className="hidden flex-wrap items-center justify-center gap-4 text-xs text-ink-muted print:flex">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2 w-4 rounded-xs bg-brass" />
          Demonstrated reality
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-ink-muted" />
          Pre-game belief
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 border-t-2 border-dotted border-verified" />
          Adult norm
        </span>
        {hasCompare ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#38bdf8]" />
            {compareLabel}
          </span>
        ) : null}
      </div>
    </div>
  );
}
