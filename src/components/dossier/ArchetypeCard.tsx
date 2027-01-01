"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Link2, Share2 } from "lucide-react";
import { ShareDossierModal } from "@/components/dossier/ShareDossierModal";
import { buildGauntletDuelUrl } from "@/lib/challenge";
import { analyzeStandoutStrengths, computeCalibrationHonor } from "@/lib/scoring";
import { DOMAIN_SHORT_LABELS, type StrengthDossier } from "@/lib/types";

interface ArchetypeCardProps {
  dossier: StrengthDossier;
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection copy
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export function ArchetypeCard({ dossier }: ArchetypeCardProps) {
  const [shareOpen, setShareOpen] = useState(false);
  const [duelCopied, setDuelCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const standoutInfo = dossier.standoutStrengths
    ? {
        standoutStrengths: dossier.standoutStrengths,
        profileShape: dossier.profileShape ?? "specialist",
      }
    : analyzeStandoutStrengths(dossier.coreScores);

  const coDominant = standoutInfo.standoutStrengths.filter((s) => s.isCoDominant);
  const supportingElite = standoutInfo.standoutStrengths.filter((s) => !s.isCoDominant);
  const primaryStrengthHeading =
    coDominant.length >= 2
      ? coDominant.map((s) => `${s.label} (${s.score})`).join(" + ")
      : `${dossier.dominantStrength.label} (${dossier.dominantStrength.score}/100)`;

  const honor =
    dossier.calibrationHonor ??
    computeCalibrationHonor(dossier.coreScores, dossier.calibration);

  const handleCopyDuel = useCallback(async () => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://crucible.local";
    const duelUrl = buildGauntletDuelUrl({
      origin,
      seed: dossier.seed,
      format: dossier.seasonFormat ?? "standard",
      handle: dossier.contestantHandle,
      coreScores: dossier.coreScores,
    });
    const ok = await copyText(duelUrl);
    if (!ok) return;
    setDuelCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setDuelCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  }, [dossier]);

  return (
    <>
      <div className="rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
        <div className="flex flex-col justify-between gap-6 border-b border-hairline pb-6 lg:flex-row lg:items-start">
          <div className="max-w-2xl space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-brass">
              <span>Performance dossier for {dossier.contestantHandle}</span>
              <span className="text-hairline-strong">·</span>
              <span className="text-ink-muted tabular-nums">Seed {dossier.seed}</span>
            </div>
            <h1 className="font-display text-4xl font-bold tracking-tight text-ink sm:text-5xl">
              {dossier.archetype.title}
            </h1>
            <p className="text-base text-ink-muted">{dossier.archetype.tagline}</p>
          </div>

          <div className="no-print flex shrink-0 flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCopyDuel}
              className="inline-flex items-center gap-2 rounded-xl border border-hairline-strong bg-panel px-4 py-3 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-panel-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              {duelCopied ? (
                <>
                  <Check className="h-4 w-4 text-verified" />
                  <span className="text-verified">Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4 text-ink-muted" />
                  <span>Copy duel link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-brass px-5 py-3 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              <Share2 className="h-4 w-4" />
              <span>Share / Export Dossier</span>
            </button>
          </div>
        </div>

        {/* Executive Summary + Integrated Trial 0 Self-Awareness Seal */}
        <div className="mt-6 grid gap-6 lg:grid-cols-12 lg:items-center">
          <p className="text-base leading-relaxed text-ink lg:col-span-7">
            {dossier.executiveSummary}
          </p>

          <div className="rounded-xl border border-brass/40 bg-brass-dim/60 p-4 lg:col-span-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold tracking-wider text-brass uppercase">
                  Hidden Trial 0 seal
                </div>
                <div className="font-display text-lg font-bold text-ink">
                  {honor.honorTitle}
                </div>
                <div className="text-xs text-ink-muted">
                  {honor.selfInsightLabel ?? honor.biasProfile} · Top-2 Hits: {honor.topTwoHits}/2
                </div>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="font-display text-3xl font-bold text-brass">
                  {honor.accuracyPercent}%
                </div>
                <div className="text-[11px] font-medium text-ink-muted">accuracy</div>
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-brass/25 pt-2 text-xs text-ink-muted tabular-nums">
              <span>
                Bet: {honor.predictedTopTwo.map((d) => DOMAIN_SHORT_LABELS[d]).join(", ")}
              </span>
              <span>
                Actual: {honor.actualTopTwo.map((d) => DOMAIN_SHORT_LABELS[d]).join(", ")}
              </span>
            </div>
          </div>
        </div>

        {/* Dominant / Multi-Pillar Strengths vs Primary Liability */}
        <div className="mt-6 grid gap-4 border-y border-hairline py-6 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="text-sm font-semibold text-verified">
              {coDominant.length >= 2
                ? `Co-dominant strengths (${standoutInfo.standoutStrengths.length} standout pillars)`
                : standoutInfo.standoutStrengths.length >= 3
                  ? `Dominant strength (${standoutInfo.standoutStrengths.length} elite pillars)`
                  : "Dominant strength"}
            </div>
            <div className="font-display text-2xl font-bold text-ink tabular-nums">
              {primaryStrengthHeading}
            </div>
            {supportingElite.length > 0 ? (
              <p className="text-sm text-ink">
                Also excelled in:{" "}
                {supportingElite.map((s) => `${s.label} (${s.score})`).join(", ")}.
              </p>
            ) : null}
            <p className="text-sm text-ink-muted">{dossier.archetype.signatureEdge}</p>
          </div>

          <div className="space-y-1.5 sm:border-l sm:border-hairline sm:pl-6">
            <div className="text-sm font-semibold text-redzone-ink">Primary liability</div>
            <div className="font-display text-2xl font-bold text-ink tabular-nums">
              {dossier.primaryLiability.label} ({dossier.primaryLiability.score}/100)
            </div>
            <p className="text-sm text-ink-muted">{dossier.archetype.coreTrap}</p>
          </div>
        </div>

        {/* Cross-cutting Behavioral Modifiers */}
        <div className="mt-6 grid gap-5 sm:grid-cols-3">
          {[
            {
              label: "Integrity vs ruthlessness",
              value: dossier.crossModifiers.integrityVsRuthlessness,
              lowLabel: "Ruthless",
              highLabel: "High integrity",
            },
            {
              label: "Speed vs precision",
              value: dossier.crossModifiers.speedVsPrecision,
              lowLabel: "Impulsive",
              highLabel: "Deliberate",
            },
            {
              label: "Stress resilience",
              value: dossier.crossModifiers.stressResilience,
              lowLabel: "Volatile",
              highLabel: "Unshakable",
            },
          ].map((mod) => (
            <div key={mod.label} className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium text-ink">{mod.label}</span>
                <span className="font-semibold text-brass tabular-nums">{mod.value}/100</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                <div
                  className="h-full rounded-full bg-brass"
                  style={{ width: `${mod.value}%` }}
                />
              </div>
              <div className="flex justify-between text-sm text-ink-muted">
                <span>{mod.lowLabel}</span>
                <span>{mod.highLabel}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <ShareDossierModal
        dossier={dossier}
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
      />
    </>
  );
}
