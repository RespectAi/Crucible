"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { buildForensicReport } from "@/lib/forensics";
import { getTrialDefinition } from "@/lib/trials/registry";
import {
  DOMAIN_SHORT_LABELS,
  type TelemetryEvent,
  type TrialId,
  type TrialResult,
} from "@/lib/types";

interface ForensicReplayTimelineProps {
  dossier: Parameters<typeof buildForensicReport>[0] extends TrialResult[]
    ? {
        runId: string;
        trialResults: TrialResult[];
        coreScores: Parameters<typeof buildForensicReport>[1];
        crossModifiers: Parameters<typeof buildForensicReport>[2];
        forensics?: ReturnType<typeof buildForensicReport>;
      }
    : never;
}

function getTrialTitle(trialId: TrialId): string {
  try {
    return getTrialDefinition(trialId).title;
  } catch {
    return trialId;
  }
}

function formatDurationSec(startedAt: number, completedAt: number): string {
  const diffMs = Math.max(0, completedAt - startedAt);
  const sec = Math.round(diffMs / 1000);
  if (sec <= 0) return "0s";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

const AI_TURN_TYPES = new Set([
  "warroom_message",
  "table_exchange",
  "double_agent_turn",
  "negotiation_offer",
  "creativity_submission",
]);

function formatSubMetricLabel(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatSubMetricValue(key: string, value: number): string {
  if (/Accuracy|Rate|Decay|Drop/.test(key)) {
    const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
    return `${formatted}%`;
  }
  if (/Ms/.test(key)) {
    return `${Math.round(value)}ms`;
  }
  if (/Tier/.test(key)) {
    return `${value.toFixed(2)}x`;
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatTitleCase(snake: string): string {
  return snake
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function RedlineSvgTimeline({
  events,
  startedAt,
}: {
  events: TelemetryEvent[];
  startedAt?: number;
}) {
  const actions = events.filter(
    (e) => e.type === "fault_action" && typeof e.ts === "number"
  );
  if (actions.length === 0) return null;

  const firstTs =
    typeof startedAt === "number" && startedAt > 0 && startedAt <= actions[0].ts
      ? startedAt
      : actions[0].ts;
  const lastTs = actions[actions.length - 1].ts;
  const spanMs = Math.max(15000, lastTs - firstTs + 2000);
  const maxRt = Math.max(
    2500,
    ...actions.map((e) => (typeof e.reactionMs === "number" ? e.reactionMs : 0))
  );

  const w = 640;
  const h = 210;
  const padL = 48;
  const padR = 18;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xFor = (ts: number) => padL + ((ts - firstTs) / spanMs) * plotW;
  const yFor = (rt: number) => padT + plotH - (Math.min(maxRt, Math.max(0, rt)) / maxRt) * plotH;

  const firstRedZone = actions.find((e) => e.inRedZone);
  const redZoneX = firstRedZone
    ? Math.max(padL, Math.min(w - padR - 40, xFor(firstRedZone.ts) - 4))
    : null;

  const polylinePoints = actions
    .filter((e) => typeof e.reactionMs === "number" && e.reactionMs > 0)
    .map((e) => `${xFor(e.ts).toFixed(1)},${yFor(e.reactionMs ?? 0).toFixed(1)}`)
    .join(" ");

  const yTicks = [0, Math.round(maxRt / 2), Math.round(maxRt)];

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-auto w-full min-w-[460px]"
          role="img"
          aria-label="Redline Control reaction time timeline showing calm baseline and crimson red-zone actions"
        >
          {/* Red-zone shaded window (only when red-zone telemetry exists) */}
          {redZoneX !== null ? (
            <>
              <rect
                x={redZoneX}
                y={padT}
                width={w - padR - redZoneX}
                height={plotH}
                fill="rgba(220, 38, 38, 0.14)"
              />
              <line
                x1={redZoneX}
                y1={padT}
                x2={redZoneX}
                y2={padT + plotH}
                stroke="rgba(248, 113, 113, 0.55)"
                strokeWidth="1"
                strokeDasharray="4 3"
              />
              <text
                x={Math.min(w - padR - 4, redZoneX + 6)}
                y={padT + 12}
                fill="#f87171"
                fontSize="10"
                fontWeight="600"
              >
                RED ZONE
              </text>
            </>
          ) : null}

          {/* Horizontal guide lines */}
          {yTicks.map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={w - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#a1a1aa"
                  fontSize="10"
                >
                  {tick}ms
                </text>
              </g>
            );
          })}

          {/* Axes labels */}
          <text x={padL} y={h - 10} fill="#a1a1aa" fontSize="10">
            0s
          </text>
          <text x={padL + plotW / 2} y={h - 10} textAnchor="middle" fill="#a1a1aa" fontSize="10">
            Trial Window ({Math.round(spanMs / 1000)}s)
          </text>
          <text x={w - padR} y={h - 10} textAnchor="end" fill="#a1a1aa" fontSize="10">
            {Math.round(spanMs / 1000)}s
          </text>

          {/* Reaction-time polyline */}
          {polylinePoints ? (
            <polyline
              points={polylinePoints}
              fill="none"
              stroke="rgba(217, 164, 65, 0.5)"
              strokeWidth="1.5"
            />
          ) : null}

          {/* Action dots */}
          {actions.map((ev, idx) => {
            const cx = xFor(ev.ts);
            const rt = typeof ev.reactionMs === "number" ? ev.reactionMs : 0;
            const cy = yFor(rt);
            const isTimeout = ev.meta?.reason === "timeout";
            const isHit = ev.correct === true;
            const color = isTimeout ? "#d9a441" : isHit ? "#10b981" : "#f87171";

            return isTimeout ? (
              <rect
                key={`${ev.ts}-${idx}`}
                x={cx - 4.5}
                y={cy - 4.5}
                width="9"
                height="9"
                rx="1.5"
                fill="#09090b"
                stroke={color}
                strokeWidth="2"
                transform={`rotate(45 ${cx} ${cy})`}
              >
                <title>
                  Action {idx + 1}: Timeout ({rt}ms)
                  {ev.inRedZone ? " in Red Zone" : ""}
                </title>
              </rect>
            ) : (
              <circle
                key={`${ev.ts}-${idx}`}
                cx={cx}
                cy={cy}
                r={ev.meta?.priority === "critical" ? 5.5 : 4}
                fill={color}
                stroke="#09090b"
                strokeWidth="1.5"
              >
                <title>
                  Action {idx + 1}: {isHit ? "Hit" : "Miss"} ({rt}ms)
                  {ev.inRedZone ? " in Red Zone" : ""}
                </title>
              </circle>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-verified" />
          Hit ({actions.filter((e) => e.correct === true).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-redzone-ink" />
          Miss ({actions.filter((e) => e.correct === false && e.meta?.reason !== "timeout").length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rotate-45 border border-brass bg-obsidian" />
          Timeout ({actions.filter((e) => e.meta?.reason === "timeout").length})
        </span>
        {redZoneX !== null ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-xs border border-redzone-ink/40 bg-redzone-dim" />
            Final red zone
          </span>
        ) : null}
      </div>
    </div>
  );
}

function HiddenRuleSvgRibbon({ events }: { events: TelemetryEvent[] }) {
  const moves = events.filter((e) => e.type === "rule_sort");
  if (moves.length === 0) return null;

  const total = moves.length;
  const w = 640;
  const h = 112;
  const padX = 16;
  const slotGap = 4;
  const slotW = Math.max(12, Math.floor((w - padX * 2 - slotGap * (total - 1)) / total));
  const totalWidth = total * slotW + (total - 1) * slotGap;
  const startX = Math.max(padX, (w - totalWidth) / 2);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-auto w-full min-w-[460px]"
          role="img"
          aria-label="Hidden Rule card sequence showing silent rule shifts, hits, misses, and perseverative blocks"
        >
          <text x={startX} y={16} fill="#a1a1aa" fontSize="10" fontWeight="600">
            SEQUENCE ({total} CARDS)
          </text>

          {moves.map((ev, idx) => {
            const x = startX + idx * (slotW + slotGap);
            const justShifted = ev.meta?.justShifted === true;
            const perseverative = ev.meta?.perseverative === true;
            const isHit = ev.correct === true;
            const fill = perseverative
              ? "#dc2626"
              : isHit
                ? "#10b981"
                : "#d9a441";

            return (
              <g key={`${ev.ts}-${idx}`}>
                {justShifted ? (
                  <>
                    <line
                      x1={x - slotGap / 2}
                      y1={24}
                      x2={x - slotGap / 2}
                      y2={96}
                      stroke="#e7b95e"
                      strokeWidth="2"
                      strokeDasharray="3 2"
                    />
                    <text
                      x={x - slotGap / 2}
                      y={106}
                      textAnchor="middle"
                      fill="#e7b95e"
                      fontSize="9"
                      fontWeight="700"
                    >
                      SHIFT
                    </text>
                  </>
                ) : null}

                <rect
                  x={x}
                  y={34}
                  width={slotW}
                  height={48}
                  rx="4"
                  fill={fill}
                  fillOpacity={perseverative ? 0.9 : 0.82}
                  stroke={justShifted ? "#e7b95e" : "rgba(255,255,255,0.12)"}
                  strokeWidth={justShifted ? 1.5 : 1}
                >
                  <title>
                    Card {idx + 1}:{" "}
                    {perseverative
                      ? "Perseverative error (old rule)"
                      : isHit
                        ? "Correct sort"
                        : "Exploratory miss"}
                    {justShifted ? " | Silent shift occurred" : ""}
                  </title>
                </rect>

                {perseverative ? (
                  <rect
                    x={x + slotW / 2 - 2}
                    y={26}
                    width="4"
                    height="5"
                    rx="1"
                    fill="#f87171"
                  />
                ) : null}

                {(idx === 0 || idx === total - 1 || (idx + 1) % 6 === 0) ? (
                  <text
                    x={x + slotW / 2}
                    y={94}
                    textAnchor="middle"
                    fill="#a1a1aa"
                    fontSize="9"
                  >
                    {idx + 1}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-verified" />
          Hit ({moves.filter((e) => e.correct === true).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-redzone" />
          Perseverative error ({moves.filter((e) => e.meta?.perseverative === true).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-brass" />
          Miss ({moves.filter((e) => e.correct === false && e.meta?.perseverative !== true).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-0.5 border-l-2 border-dashed border-brass-bright" />
          Silent shift
        </span>
      </div>
    </div>
  );
}

function CipherVaultRows({ events }: { events: TelemetryEvent[] }) {
  const probes = events.filter((e) => e.type === "cipher_probe");
  if (probes.length === 0) return null;

  const maxBits = Math.max(
    1,
    ...probes.map((e) => {
      const opt = typeof e.meta?.optimalMaxBits === "number" ? e.meta.optimalMaxBits : 0;
      const got = typeof e.meta?.bitsGained === "number" ? e.meta.bitsGained : 0;
      return Math.max(opt, got, 2);
    })
  );

  return (
    <div className="space-y-2.5">
      <div className="hidden grid-cols-12 items-center gap-2 border-b border-hairline pb-2 text-xs font-medium text-ink-muted sm:grid">
        <div className="col-span-2">Probe</div>
        <div className="col-span-4">4-pin feedback</div>
        <div className="col-span-4">Shannon bits gained</div>
        <div className="col-span-2 text-right">Status</div>
      </div>

      {probes.map((ev, idx) => {
        const exact = typeof ev.meta?.exact === "number" ? Math.min(4, Math.max(0, ev.meta.exact)) : 0;
        const misplaced =
          typeof ev.meta?.misplaced === "number"
            ? Math.min(4 - exact, Math.max(0, ev.meta.misplaced))
            : 0;
        const empty = Math.max(0, 4 - exact - misplaced);
        const bits = typeof ev.meta?.bitsGained === "number" ? ev.meta.bitsGained : 0;
        const optBits = typeof ev.meta?.optimalMaxBits === "number" ? ev.meta.optimalMaxBits : null;
        const contradicted = ev.meta?.contradictedPrior === true || ev.meta?.contradictedStarterClue === true;
        const widthPct = Math.min(100, Math.max(0, Math.round((bits / maxBits) * 100)));
        const attemptNum = typeof ev.meta?.attempt === "number" ? ev.meta.attempt : idx + 1;

        const pinDots = (
          <div className="flex items-center gap-1.5" aria-label={`${exact} exact, ${misplaced} misplaced`}>
            {Array.from({ length: exact }).map((_, i) => (
              <span
                key={`e-${i}`}
                className="h-3.5 w-3.5 rounded-full bg-verified"
                title="Exact pin"
              />
            ))}
            {Array.from({ length: misplaced }).map((_, i) => (
              <span
                key={`m-${i}`}
                className="h-3.5 w-3.5 rounded-full bg-brass"
                title="Misplaced pin"
              />
            ))}
            {Array.from({ length: empty }).map((_, i) => (
              <span
                key={`x-${i}`}
                className="h-3.5 w-3.5 rounded-full border border-hairline-strong bg-panel"
                title="No match"
              />
            ))}
            <span className="ml-1 text-xs text-ink-muted">
              {exact}E / {misplaced}M
            </span>
          </div>
        );

        const statusBadge =
          exact === 4 ? (
            <span className="text-verified">Solved</span>
          ) : contradicted ? (
            <span className="text-redzone-ink">Conflict</span>
          ) : (
            <span className="text-ink-muted">Live</span>
          );

        return (
          <div key={`${ev.ts}-${idx}`}>
            {/* Mobile compact 2-row card (< sm) */}
            <div className="space-y-2 rounded-lg border border-hairline bg-obsidian/70 px-3 py-2.5 text-sm tabular-nums sm:hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold text-ink">#{attemptNum}</span>
                  {pinDots}
                </div>
                <div className="text-xs font-semibold">{statusBadge}</div>
              </div>
              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                  <div
                    className={`h-full rounded-full ${contradicted ? "bg-redzone-ink" : "bg-brass"}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <div className="text-xs text-ink-muted">
                  {bits.toFixed(2)} bits{optBits !== null ? ` / max ${optBits.toFixed(2)}` : ""}
                </div>
              </div>
            </div>

            {/* Desktop 12-col row (>= sm) */}
            <div className="hidden grid-cols-12 items-center gap-2 rounded-lg border border-hairline bg-obsidian/70 px-3 py-2.5 text-sm tabular-nums sm:grid">
              <div className="col-span-2 font-semibold text-ink">#{attemptNum}</div>

              <div className="col-span-4">{pinDots}</div>

              <div className="col-span-4 space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                  <div
                    className={`h-full rounded-full ${contradicted ? "bg-redzone-ink" : "bg-brass"}`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <div className="text-xs text-ink-muted">
                  {bits.toFixed(2)} bits{optBits !== null ? ` / max ${optBits.toFixed(2)}` : ""}
                </div>
              </div>

              <div className="col-span-2 text-right text-xs font-semibold">{statusBadge}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BribeFloorSvgStrip({ events }: { events: TelemetryEvent[] }) {
  const choices = events.filter((e) => e.type === "bribe_choice");
  if (choices.length === 0) return null;

  const w = 640;
  const h = 136;
  const padX = 20;
  const gap = 10;
  const count = choices.length;
  const tileW = Math.max(44, Math.floor((w - padX * 2 - gap * (count - 1)) / count));
  const totalW = count * tileW + (count - 1) * gap;
  const startX = Math.max(padX, (w - totalW) / 2);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${w} ${h}`}
          className="h-auto w-full min-w-[460px]"
          role="img"
          aria-label="Bribe Floor 8-floor decision strip showing optimal EV, safe or team pot, and suboptimal trap plays"
        >
          {choices.map((ev, idx) => {
            const x = startX + idx * (tileW + gap);
            const roundNum = typeof ev.meta?.round === "number" ? ev.meta.round : idx + 1;
            const optimal = ev.correct === true;
            const isSafeOrPot = ev.meta?.optionId === "safe" || ev.meta?.isTeamPot === true;
            const framingTag = typeof ev.meta?.framingTag === "string" ? ev.meta.framingTag : "none";
            const evVal =
              typeof ev.meta?.expectedValue === "number"
                ? Math.round(ev.meta.expectedValue)
                : null;

            const fill = optimal
              ? "rgba(16, 185, 129, 0.2)"
              : isSafeOrPot
                ? "rgba(217, 164, 65, 0.2)"
                : "rgba(220, 38, 38, 0.2)";
            const stroke = optimal
              ? "#10b981"
              : isSafeOrPot
                ? "#d9a441"
                : "#f87171";
            const label = optimal ? "OPT" : isSafeOrPot ? "SAFE" : "TRAP";

            return (
              <g key={`${ev.ts}-${idx}`}>
                <rect
                  x={x}
                  y={28}
                  width={tileW}
                  height={72}
                  rx="8"
                  fill={fill}
                  stroke={stroke}
                  strokeWidth="1.5"
                >
                  <title>
                    Floor {roundNum}: {label}
                    {evVal !== null ? ` (EV ${evVal})` : ""}
                    {ev.meta?.isBribe === true ? " | Bribe taken" : ""}
                    {framingTag !== "none" ? ` | Frame: ${framingTag}` : ""}
                  </title>
                </rect>

                <text
                  x={x + tileW / 2}
                  y={18}
                  textAnchor="middle"
                  fill="#a1a1aa"
                  fontSize="10"
                  fontWeight="600"
                >
                  F{roundNum}
                </text>

                <text
                  x={x + tileW / 2}
                  y={58}
                  textAnchor="middle"
                  fill={stroke}
                  fontSize="11"
                  fontWeight="700"
                >
                  {label}
                </text>

                <text
                  x={x + tileW / 2}
                  y={80}
                  textAnchor="middle"
                  fill="#f4f4f5"
                  fontSize="10"
                >
                  {evVal !== null ? `EV ${evVal}` : ev.meta?.isBribe === true ? "BRIBE" : "LOCK"}
                </text>

                {framingTag !== "none" ? (
                  <text
                    x={x + tileW / 2}
                    y={118}
                    textAnchor="middle"
                    fill="#d9a441"
                    fontSize="9"
                  >
                    {framingTag.toUpperCase()}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-verified" />
          EV optimal ({choices.filter((e) => e.correct === true).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-brass" />
          Safe / pot shield ({choices.filter((e) => e.correct !== true && (e.meta?.optionId === "safe" || e.meta?.isTeamPot === true)).length})
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-redzone-ink" />
          Trap / suboptimal ({choices.filter((e) => e.correct !== true && e.meta?.optionId !== "safe" && e.meta?.isTeamPot !== true).length})
        </span>
      </div>
    </div>
  );
}

function AiTurnBars({ trial }: { trial: TrialResult }) {
  const turns = trial.telemetry.filter((e) => AI_TURN_TYPES.has(e.type));
  if (turns.length === 0) return null;

  const isNeg = turns.some((t) => t.type === "negotiation_offer");

  if (isNeg) {
    return (
      <div className="space-y-2.5">
        {turns.map((ev, idx) => {
          const pct = typeof ev.meta?.proposedPct === "number" ? ev.meta.proposedPct : 50;
          const pool = typeof ev.meta?.currentPool === "number" ? ev.meta.currentPool : null;
          return (
            <div key={`${ev.ts}-${idx}`} className="space-y-1 rounded-lg border border-hairline bg-obsidian/70 p-3">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="font-semibold text-ink">
                  Turn {typeof ev.meta?.turn === "number" ? ev.meta.turn : idx + 1} offer
                </span>
                <span className="text-brass">
                  Claimed {pct}%{pool !== null ? ` of $${pool.toLocaleString()}` : ""}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                <div className="h-full rounded-full bg-brass" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  const maxWords = Math.max(
    40,
    ...turns.map((t) => (typeof t.meta?.wordCount === "number" ? t.meta.wordCount : 0))
  );

  return (
    <div className="space-y-2.5">
      <div className="text-xs font-medium text-ink-muted">
        Turn-by-turn word count, edit revision ratio, and hesitation latency
      </div>
      {turns.map((ev, idx) => {
        const wc = typeof ev.meta?.wordCount === "number" ? ev.meta.wordCount : 0;
        const backspaces = typeof ev.meta?.backspaceCount === "number" ? ev.meta.backspaceCount : 0;
        const chars = typeof ev.meta?.charsTyped === "number" ? ev.meta.charsTyped : 0;
        const revPct = chars > 0 ? Math.min(100, Math.round((backspaces / chars) * 100)) : 0;
        const hesSec =
          typeof ev.meta?.hesitationMs === "number"
            ? (ev.meta.hesitationMs / 1000).toFixed(1)
            : null;
        const barW = Math.min(100, Math.max(wc > 0 ? 8 : 0, Math.round((wc / maxWords) * 100)));
        const pauseLabel = hesSec !== null ? `${hesSec}s pause` : "Instant";

        return (
          <div key={`${ev.ts}-${idx}`}>
            {/* Mobile compact 2-row card (< sm) */}
            <div className="space-y-2 rounded-lg border border-hairline bg-obsidian/70 px-3 py-2.5 text-xs tabular-nums sm:hidden">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">Turn {idx + 1}</span>
                <span className="text-ink-muted">{pauseLabel}</span>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-panel">
                    <div className="h-full rounded-full bg-brass" style={{ width: `${barW}%` }} />
                  </div>
                  <span className="w-12 text-right text-ink">{wc}w</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel">
                    <div
                      className={`h-full rounded-full ${revPct >= 28 ? "bg-redzone-ink" : "bg-verified"}`}
                      style={{ width: `${revPct}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-ink-muted">{revPct}% ed</span>
                </div>
              </div>
            </div>

            {/* Desktop 12-col row (>= sm) */}
            <div className="hidden grid-cols-12 items-center gap-3 rounded-lg border border-hairline bg-obsidian/70 px-3 py-2.5 text-xs tabular-nums sm:grid">
              <div className="col-span-2 font-semibold text-ink">Turn {idx + 1}</div>
              <div className="col-span-6 space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-panel">
                    <div className="h-full rounded-full bg-brass" style={{ width: `${barW}%` }} />
                  </div>
                  <span className="w-12 text-right text-ink">{wc}w</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel">
                    <div
                      className={`h-full rounded-full ${revPct >= 28 ? "bg-redzone-ink" : "bg-verified"}`}
                      style={{ width: `${revPct}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-ink-muted">{revPct}% ed</span>
                </div>
              </div>
              <div className="col-span-4 text-right text-ink-muted">{pauseLabel}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CognitiveQuadrantPlot({
  speedIndex,
  precisionIndex,
  integrityIndex,
  quadrantLabel,
  breakingPointTier,
  covertFluencyNote,
}: {
  speedIndex: number;
  precisionIndex: number;
  integrityIndex: number;
  quadrantLabel: string;
  breakingPointTier?: number | null;
  covertFluencyNote?: string;
}) {
  const w = 360;
  const h = 236;
  const padL = 42;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const clamp01 = (v: number) => Math.max(0, Math.min(100, v));
  const xFor = (v: number) => padL + (clamp01(v) / 100) * plotW;
  const yFor = (v: number) => padT + plotH - (clamp01(v) / 100) * plotH;

  // Thresholds match forensics.ts: speedIndex >= 55, precisionIndex >= 65
  const splitX = xFor(55);
  const splitY = yFor(65);
  const dotX = xFor(speedIndex);
  const dotY = yFor(precisionIndex);

  return (
    <div className="flex h-full flex-col justify-between space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold tracking-wider text-brass uppercase">
            Cognitive style quadrant
          </div>
          <h3 className="mt-0.5 font-display text-xl font-bold text-ink">
            {quadrantLabel}
          </h3>
        </div>
        {typeof breakingPointTier === "number" && breakingPointTier > 1.0 ? (
          <span className="shrink-0 rounded-md border border-brass/40 bg-brass-dim px-2.5 py-1 text-xs font-semibold text-brass tabular-nums">
            Peak tier {breakingPointTier.toFixed(2)}x
          </span>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-auto w-full rounded-xl border border-hairline bg-obsidian/80"
        role="img"
        aria-label={`Cognitive style plot placing you in ${quadrantLabel} with speed ${speedIndex} and precision ${precisionIndex}`}
      >
        {/* Top-right optimal highlight */}
        <rect
          x={splitX}
          y={padT}
          width={w - padR - splitX}
          height={splitY - padT}
          fill="rgba(16, 185, 129, 0.06)"
        />
        {/* Outer frame */}
        <rect
          x={padL}
          y={padT}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth="1"
        />

        {/* Threshold crosshairs */}
        <line
          x1={splitX}
          y1={padT}
          x2={splitX}
          y2={padT + plotH}
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <line
          x1={padL}
          y1={splitY}
          x2={w - padR}
          y2={splitY}
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Quadrant Labels */}
        <text x={padL + 8} y={padT + 15} fill="#a1a1aa" fontSize="9.5" fontWeight="600">
          Deliberate Architect
        </text>
        <text x={w - padR - 8} y={padT + 15} textAnchor="end" fill="#10b981" fontSize="9.5" fontWeight="600">
          Surgical Sprinter
        </text>
        <text x={padL + 8} y={padT + plotH - 8} fill="#a1a1aa" fontSize="9.5" fontWeight="600">
          Cautious Grinder
        </text>
        <text x={w - padR - 8} y={padT + plotH - 8} textAnchor="end" fill="#f87171" fontSize="9.5" fontWeight="600">
          High-Tempo Gambler
        </text>

        {/* Axis labels */}
        <text x={padL + plotW / 2} y={h - 10} textAnchor="middle" fill="#a1a1aa" fontSize="10" fontWeight="600">
          SPEED INDEX ({speedIndex})
        </text>
        <text
          x={14}
          y={padT + plotH / 2}
          textAnchor="middle"
          fill="#a1a1aa"
          fontSize="10"
          fontWeight="600"
          transform={`rotate(-90 14 ${padT + plotH / 2})`}
        >
          PRECISION ({precisionIndex})
        </text>

        {/* Brass beacon */}
        <circle cx={dotX} cy={dotY} r="14" fill="rgba(217, 164, 65, 0.2)" />
        <circle cx={dotX} cy={dotY} r="7" fill="#d9a441" stroke="#09090b" strokeWidth="2">
          <title>
            Speed {speedIndex}/100, Precision {precisionIndex}/100 ({quadrantLabel})
          </title>
        </circle>
      </svg>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs tabular-nums">
            <span className="font-medium text-ink">Integrity index</span>
            <span className="font-semibold text-brass">{integrityIndex}/100</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
            <div className="h-full rounded-full bg-brass" style={{ width: `${clamp01(integrityIndex)}%` }} />
          </div>
        </div>

        {covertFluencyNote ? (
          <p className="rounded-lg border border-brass/30 bg-brass-dim px-3.5 py-2.5 text-xs text-ink">
            {covertFluencyNote}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ForensicReplayTimeline({ dossier }: ForensicReplayTimelineProps) {
  const forensics = useMemo(
    () =>
      dossier.forensics ??
      buildForensicReport(
        dossier.trialResults,
        dossier.coreScores,
        dossier.crossModifiers
      ),
    [dossier.forensics, dossier.trialResults, dossier.coreScores, dossier.crossModifiers]
  );

  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    setSelectedIdx(0);
  }, [dossier.runId]);

  const trials = dossier.trialResults;
  const activeTrial = trials[selectedIdx] ?? trials[0] ?? null;

  const signature = forensics.stressSignature;
  const signatureTone =
    signature.id === "clutch_sharpen"
      ? "text-verified border-verified/35 bg-verified-dim"
      : signature.id === "steady_baseline"
        ? "text-brass border-brass/35 bg-brass-dim"
        : "text-redzone-ink border-redzone-ink/35 bg-redzone-dim";

  const hasEventViz = activeTrial
    ? (activeTrial.trialId === "redline-control" &&
        activeTrial.telemetry.some(
          (e) => e.type === "fault_action" && typeof e.ts === "number"
        )) ||
      (activeTrial.trialId === "hidden-rule" &&
        activeTrial.telemetry.some((e) => e.type === "rule_sort")) ||
      (activeTrial.trialId === "cipher-vault" &&
        activeTrial.telemetry.some((e) => e.type === "cipher_probe")) ||
      (activeTrial.trialId === "bribe-floor" &&
        activeTrial.telemetry.some((e) => e.type === "bribe_choice")) ||
      ((activeTrial.trialId === "deadlock-command" ||
        activeTrial.trialId === "elimination-table" ||
        activeTrial.trialId === "double-agent" ||
        activeTrial.trialId === "zero-sum-split" ||
        activeTrial.trialId === "impossible-constraints") &&
        activeTrial.telemetry.some((e) => AI_TURN_TYPES.has(e.type)))
    : false;

  const subMetricEntries = activeTrial
    ? Object.entries(activeTrial.subMetrics ?? {})
        .filter(([, val]) => typeof val === "number" && Number.isFinite(val))
        .slice(0, 8)
    : [];

  return (
    <div className="space-y-8">
      {/* Row 1: Stress Signature + Cognitive Style 2x2 Quadrant */}
      <section className="grid gap-5 lg:grid-cols-12">
        <article className="flex flex-col justify-between space-y-5 rounded-2xl border border-hairline bg-studio p-6 lg:col-span-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold tracking-wider text-brass uppercase">
                Stress signature
              </div>
              <span
                className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${signatureTone}`}
              >
                {formatTitleCase(signature.id)}
              </span>
            </div>

            <h2 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {signature.title}
            </h2>
            <p className="text-base font-medium text-ink">{signature.headline}</p>
            <p className="text-sm text-ink-muted">{signature.evidence}</p>
          </div>

          <div className="rounded-xl border border-hairline bg-panel p-4">
            <div className="text-xs font-semibold tracking-wider text-brass uppercase">
              Countermeasure
            </div>
            <p className="mt-1.5 text-sm text-ink">{signature.countermeasure}</p>
          </div>
        </article>

        <article className="rounded-2xl border border-hairline bg-studio p-6 lg:col-span-6">
          <CognitiveQuadrantPlot {...forensics.cognitiveStyle} />
        </article>
      </section>

      {/* Row 2: Counterfactual "What Cost You" Blunders */}
      <section className="space-y-4 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            What cost you points
          </h2>
          <p className="text-sm text-ink-muted">
            Top counterfactual turning points ranked by estimated score drag across your season.
          </p>
        </div>

        {forensics.blunders.length === 0 ? (
          <div className="flex items-start gap-3 rounded-xl border border-verified/35 bg-verified-dim p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-verified" />
            <div className="space-y-0.5">
              <div className="font-display text-base font-semibold text-ink">
                No high-cost blunders detected
              </div>
              <p className="text-sm text-ink-muted">
                Your telemetry stayed disciplined across every trial without major collapse or
                repeated constraint violations.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {forensics.blunders.map((blunder, idx) => (
              <div
                key={`${blunder.trialId}-${blunder.momentLabel}-${idx}`}
                className="flex flex-col justify-between space-y-3 rounded-xl border border-hairline bg-panel p-5"
              >
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                      {blunder.trialTitle}
                    </span>
                    <span className="font-display text-lg font-bold text-redzone-ink tabular-nums">
                      -{blunder.estimatedPointCost} pts
                    </span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-ink">
                    {blunder.momentLabel}
                  </h3>
                  <p className="text-sm text-ink-muted">{blunder.whatHappened}</p>
                </div>

                <div className="border-t border-hairline pt-2.5 text-xs font-medium text-brass">
                  Domain impact: {DOMAIN_SHORT_LABELS[blunder.domain]}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Row 3: Interactive Trial-by-Trial Telemetry Replay */}
      <section className="space-y-5 rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
            Trial-by-trial telemetry replay
          </h2>
          <p className="text-sm text-ink-muted">
            Select any trial below to inspect live timing, sequence shifts, constraint probes, or
            conversational edit friction.
          </p>
        </div>

        {trials.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No per-trial logs were saved with this run.
          </p>
        ) : (
          <>
            {/* Clickable Trial Strip */}
            <div
              className="no-print flex gap-2.5 overflow-x-auto pb-2"
              role="tablist"
              aria-label="Season trials"
            >
              {trials.map((tr, idx) => {
                const isSelected = idx === selectedIdx;
                const flagCount = tr.weaknessSignals.length;
                return (
                  <button
                    key={`${tr.trialId}-${idx}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedIdx(idx)}
                    className={`flex min-w-[152px] shrink-0 flex-col items-start rounded-xl border px-3.5 py-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass ${
                      isSelected
                        ? "border-brass bg-brass-dim"
                        : "border-hairline bg-panel hover:border-hairline-strong hover:bg-panel-hover"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="font-semibold text-ink-muted">T{idx + 1}</span>
                      <span
                        className={`font-display text-sm font-bold ${
                          tr.rawScore >= 72
                            ? "text-verified"
                            : tr.rawScore < 55
                              ? "text-redzone-ink"
                              : "text-brass"
                        }`}
                      >
                        {tr.rawScore}/100
                      </span>
                    </div>
                    <div className="mt-1 truncate w-full text-sm font-semibold text-ink">
                      {getTrialTitle(tr.trialId)}
                    </div>
                    <div className="mt-1.5 flex w-full items-center justify-between gap-2 text-xs text-ink-muted tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDurationSec(tr.startedAt, tr.completedAt)}
                      </span>
                      {flagCount > 0 ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-redzone-ink">
                          <AlertTriangle className="h-3 w-3" />
                          {flagCount}
                        </span>
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-verified" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Trial Detail Stage */}
            {activeTrial ? (
              <div className="space-y-5 rounded-xl border border-hairline bg-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-4">
                  <div>
                    <div className="text-xs font-semibold tracking-wider text-brass uppercase">
                      {DOMAIN_SHORT_LABELS[activeTrial.primaryDomain]} ·{" "}
                      {activeTrial.aiSource === "ai"
                        ? "Live AI evaluation"
                        : activeTrial.aiSource === "fallback"
                          ? "Offline fallback"
                          : "Procedural telemetry"}
                    </div>
                    <h3 className="mt-0.5 font-display text-xl font-bold text-ink">
                      {getTrialTitle(activeTrial.trialId)}
                    </h3>
                  </div>

                  <div className="text-left sm:text-right tabular-nums">
                    <div className="font-display text-3xl font-bold text-brass">
                      {activeTrial.rawScore}
                      <span className="text-base font-medium text-ink-muted">/100</span>
                    </div>
                    <div className="text-xs text-ink-muted">
                      Duration: {formatDurationSec(activeTrial.startedAt, activeTrial.completedAt)}
                    </div>
                  </div>
                </div>

                {/* Bespoke Event Visualization */}
                {hasEventViz ? (
                  <div className="rounded-xl border border-hairline bg-obsidian/50 p-4">
                    {activeTrial.trialId === "redline-control" ? (
                      <RedlineSvgTimeline
                        events={activeTrial.telemetry}
                        startedAt={activeTrial.startedAt}
                      />
                    ) : activeTrial.trialId === "hidden-rule" ? (
                      <HiddenRuleSvgRibbon events={activeTrial.telemetry} />
                    ) : activeTrial.trialId === "cipher-vault" ? (
                      <CipherVaultRows events={activeTrial.telemetry} />
                    ) : activeTrial.trialId === "bribe-floor" ? (
                      <BribeFloorSvgStrip events={activeTrial.telemetry} />
                    ) : (
                      <AiTurnBars trial={activeTrial} />
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-hairline bg-obsidian/50 p-4">
                    <div className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                      Summary telemetry snapshot
                    </div>
                    <p className="mt-1 text-sm text-ink-muted">
                      {activeTrial.telemetry.length === 0
                        ? "Raw event stream was compacted for storage efficiency. Key recorded metrics and highlights are shown below."
                        : "Event-level chart is not specialized for this drill. Recorded metrics and highlights are shown below."}
                    </p>
                  </div>
                )}

                {/* Sub-metrics Grid */}
                {subMetricEntries.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {subMetricEntries.map(([key, value]) => (
                      <div
                        key={key}
                        className="rounded-lg border border-hairline bg-obsidian/60 px-3 py-2.5 tabular-nums"
                      >
                        <div className="truncate text-xs text-ink-muted">
                          {formatSubMetricLabel(key)}
                        </div>
                        <div className="mt-0.5 font-display text-base font-bold text-ink">
                          {formatSubMetricValue(key, value)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* Highlights & Flags */}
                {activeTrial.highlights.length > 0 || activeTrial.weaknessSignals.length > 0 ? (
                  <div className="grid gap-4 border-t border-hairline pt-4 md:grid-cols-2">
                    {activeTrial.highlights.length > 0 ? (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold tracking-wider text-verified uppercase">
                          Key moments
                        </div>
                        <ul className="space-y-1.5 text-sm text-ink">
                          {activeTrial.highlights.map((h, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-verified" />
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {activeTrial.weaknessSignals.length > 0 ? (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold tracking-wider text-redzone-ink uppercase">
                          Detected flags ({activeTrial.weaknessSignals.length})
                        </div>
                        <ul className="space-y-2 text-sm">
                          {activeTrial.weaknessSignals.map((w, i) => (
                            <li
                              key={`${w.id}-${i}`}
                              className="rounded-lg border border-redzone-ink/25 bg-redzone-dim/60 px-3 py-2"
                            >
                              <div className="font-semibold text-ink">{w.title}</div>
                              <div className="mt-0.5 text-xs text-ink-muted">{w.evidence}</div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
