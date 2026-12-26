"use client";

import { DOMAIN_BENCHMARKS } from "@/lib/benchmarks";
import {
  CORE_DOMAINS,
  DOMAIN_SHORT_LABELS,
  type CoreSkillDomain,
} from "@/lib/types";

interface RadarComparisonChartProps {
  actual: Record<CoreSkillDomain, number>;
  predicted: Record<CoreSkillDomain, number>;
}

export function RadarComparisonChart({
  actual,
  predicted,
}: RadarComparisonChartProps) {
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

  const toPolygon = (values: Record<CoreSkillDomain, number>) =>
    CORE_DOMAINS.map((dom, idx) => {
      const pt = getPoint(idx, values[dom] ?? 50);
      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
    }).join(" ");

  const normPolygon = CORE_DOMAINS.map((dom, idx) => {
    const pt = getPoint(idx, DOMAIN_BENCHMARKS[dom].normMean);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(" ");

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-auto w-full max-w-[340px]"
        role="img"
        aria-label="Radar comparison of predicted self-belief scores versus demonstrated behavioral scores"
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
          return (
            <line
              key={dom}
              x1={center}
              y1={center}
              x2={outer.x}
              y2={outer.y}
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="1"
            />
          );
        })}

        {/* Real-World Population Norm Average Reference Polygon */}
        <polygon
          points={normPolygon}
          fill="none"
          stroke="rgba(16, 185, 129, 0.55)"
          strokeWidth="1.5"
          strokeDasharray="2 4"
        />

        {/* Self-Belief Polygon (Dashed) */}
        <polygon
          points={toPolygon(predicted)}
          fill="rgba(161, 161, 170, 0.08)"
          stroke="#a1a1aa"
          strokeWidth="1.75"
          strokeDasharray="5 4"
        />

        {/* Demonstrated Reality Polygon (Brass) */}
        <polygon
          points={toPolygon(actual)}
          fill="rgba(217, 164, 65, 0.24)"
          stroke="#d9a441"
          strokeWidth="2.25"
        />

        {/* Vertices */}
        {CORE_DOMAINS.map((dom, idx) => {
          const pt = getPoint(idx, actual[dom]);
          return <circle key={dom} cx={pt.x} cy={pt.y} r="4" fill="#e7b95e" />;
        })}

        {/* Axis Labels */}
        {CORE_DOMAINS.map((dom, idx) => {
          const labelPt = getPoint(idx, 134);
          return (
            <text
              key={dom}
              x={labelPt.x}
              y={labelPt.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#f4f4f5"
              fontSize="12"
              fontWeight="600"
            >
              {DOMAIN_SHORT_LABELS[dom]}
            </text>
          );
        })}
      </svg>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-5 text-sm text-ink-muted">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2.5 w-5 rounded-sm bg-brass" />
          <span>Demonstrated reality</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-ink-muted" />
          <span>Pre-game self-belief</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block h-0.5 w-5 border-t-2 border-dotted border-verified/80" />
          <span>Real-world norm avg</span>
        </div>
      </div>
    </div>
  );
}
