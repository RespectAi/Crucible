"use client";

import { Download } from "lucide-react";
import { analyzeStandoutStrengths, computeCalibrationHonor } from "@/lib/scoring";
import { CORE_DOMAINS, DOMAIN_SHORT_LABELS, type StrengthDossier } from "@/lib/types";

interface ArchetypeCardProps {
  dossier: StrengthDossier;
}

export function ArchetypeCard({ dossier }: ArchetypeCardProps) {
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

  function downloadShareCard() {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background obsidian gradient
    const bg = ctx.createLinearGradient(0, 0, 1200, 675);
    bg.addColorStop(0, "#111318");
    bg.addColorStop(1, "#09090b");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1200, 675);

    // Subtle top brass glow bar
    ctx.fillStyle = "#d9a441";
    ctx.fillRect(0, 0, 1200, 6);

    // Outer frame
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, 1128, 603);

    // Wordmark & Handle
    const honor =
      dossier.calibrationHonor ??
      computeCalibrationHonor(dossier.coreScores, dossier.calibration);

    ctx.fillStyle = "#d9a441";
    ctx.font = "700 26px sans-serif";
    ctx.fillText("CRUCIBLE", 76, 98);

    ctx.fillStyle = "#a1a1aa";
    ctx.font = "500 20px sans-serif";
    ctx.fillText(
      `Contestant: ${dossier.contestantHandle}   |   Self-Awareness: ${honor.accuracyPercent}% (${honor.honorTitle})`,
      76,
      134
    );

    // Archetype title
    ctx.fillStyle = "#f4f4f5";
    ctx.font = "700 54px sans-serif";
    ctx.fillText(dossier.archetype.title, 76, 224);

    ctx.fillStyle = "#a1a1aa";
    ctx.font = "400 24px sans-serif";
    ctx.fillText(dossier.archetype.tagline.slice(0, 74), 76, 268);

    // Dominant Strength vs Primary Liability
    ctx.fillStyle = "#171a21";
    ctx.fillRect(76, 310, 500, 118);
    ctx.fillRect(604, 310, 520, 118);

    ctx.fillStyle = "#10b981";
    ctx.font = "600 18px sans-serif";
    ctx.fillText(
      coDominant.length >= 2 ? "CO-DOMINANT STRENGTHS" : "DOMINANT STRENGTH",
      104,
      348
    );
    ctx.fillStyle = "#f4f4f5";
    ctx.font = "700 26px sans-serif";
    ctx.fillText(primaryStrengthHeading.slice(0, 34), 104, 394);

    ctx.fillStyle = "#f87171";
    ctx.font = "600 18px sans-serif";
    ctx.fillText("PRIMARY LIABILITY", 632, 348);
    ctx.fillStyle = "#f4f4f5";
    ctx.font = "700 30px sans-serif";
    ctx.fillText(
      `${dossier.primaryLiability.label} (${dossier.primaryLiability.score}/100)`,
      632,
      394
    );

    // 6 Core Pillar Bars
    CORE_DOMAINS.forEach((dom, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = 76 + col * 360;
      const y = 478 + row * 70;
      const score = dossier.coreScores[dom];
      const delta = dossier.calibrationDeltas[dom];

      ctx.fillStyle = "#f4f4f5";
      ctx.font = "600 18px sans-serif";
      ctx.fillText(DOMAIN_SHORT_LABELS[dom], x, y);

      ctx.fillStyle = "#d9a441";
      ctx.font = "600 18px sans-serif";
      ctx.fillText(`${score} (${delta >= 0 ? "+" : ""}${delta})`, x + 220, y);

      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(x, y + 12, 315, 10);

      ctx.fillStyle = score >= 72 ? "#d9a441" : score < 55 ? "#dc2626" : "#a1a1aa";
      ctx.fillRect(x, y + 12, Math.round((315 * score) / 100), 10);
    });

    const link = document.createElement("a");
    link.download = `crucible-dossier-${dossier.contestantHandle.toLowerCase().replace(/\s+/g, "-")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  return (
    <div className="rounded-2xl border border-hairline bg-studio p-6 sm:p-8">
      <div className="flex flex-col justify-between gap-6 border-b border-hairline pb-6 md:flex-row md:items-start">
        <div className="max-w-2xl space-y-2">
          <div className="text-sm font-medium text-brass">
            Performance dossier for {dossier.contestantHandle}
          </div>
          <h1 className="font-display text-4xl font-bold tracking-tight text-ink sm:text-5xl">
            {dossier.archetype.title}
          </h1>
          <p className="text-base text-ink-muted">{dossier.archetype.tagline}</p>
        </div>

        <button
          type="button"
          onClick={downloadShareCard}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-brass px-5 py-3 text-sm font-semibold text-obsidian transition-colors duration-150 hover:bg-brass-bright"
        >
          <Download className="h-4 w-4" />
          Download share card
        </button>
      </div>

      <p className="mt-6 max-w-3xl text-base text-ink">{dossier.executiveSummary}</p>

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
  );
}
