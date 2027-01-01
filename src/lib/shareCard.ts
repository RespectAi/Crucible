import { compareToBenchmark, DOMAIN_BENCHMARKS } from "./benchmarks";
import { analyzeStandoutStrengths, computeCalibrationHonor } from "./scoring";
import {
  CORE_DOMAINS,
  DOMAIN_LABELS,
  DOMAIN_SHORT_LABELS,
  type CoreSkillDomain,
  type StrengthDossier,
} from "./types";

export type ShareCardFormat = "landscape" | "vertical";

const CARD_DIMENSIONS: Record<ShareCardFormat, { width: number; height: number }> = {
  landscape: { width: 2400, height: 1350 },
  vertical: { width: 1600, height: 2000 },
};

function resolveFontStack(cssVarName: string, primaryFallback: string): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return `"${primaryFallback}", system-ui, sans-serif`;
  }
  const value = window.getComputedStyle(document.documentElement).getPropertyValue(cssVarName).trim();
  if (value.length > 0) {
    return `${value}, "${primaryFallback}", system-ui, sans-serif`;
  }
  return `"${primaryFallback}", system-ui, sans-serif`;
}

function getSafeCalibrationDeltas(dossier: StrengthDossier): Record<CoreSkillDomain, number> {
  const result = {} as Record<CoreSkillDomain, number>;
  for (const dom of CORE_DOMAINS) {
    const existing = dossier.calibrationDeltas?.[dom];
    if (typeof existing === "number" && Number.isFinite(existing)) {
      result[dom] = existing;
    } else {
      const predicted = dossier.calibration?.ratings?.[dom] ?? 60;
      result[dom] = Math.round(dossier.coreScores[dom] - predicted);
    }
  }
  return result;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized || maxLines <= 0) return [];

  const words = normalized.split(" ");
  const lines: string[] = [];
  let current = "";
  let truncated = false;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;

    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (!current) {
      // Single token wider than maxWidth: fit word safely with ellipsis
      let fitted = word;
      while (fitted.length > 1 && ctx.measureText(`${fitted}...`).width > maxWidth) {
        fitted = fitted.slice(0, -1);
      }
      lines.push(fitted.length < word.length ? `${fitted}...` : fitted);
      if (lines.length === maxLines) {
        truncated = i < words.length - 1 || fitted.length < word.length;
        current = "";
        break;
      }
      continue;
    }

    lines.push(current);
    if (lines.length === maxLines) {
      truncated = true;
      current = "";
      break;
    }
    current = word;
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (truncated && lines.length > 0) {
    const lastIdx = lines.length - 1;
    let last = lines[lastIdx].replace(/\.+$/, "").trimEnd();
    if (!last.endsWith("...")) {
      while (last.length > 0 && ctx.measureText(`${last}...`).width > maxWidth) {
        const lastSpace = last.lastIndexOf(" ");
        last = lastSpace > 0 ? last.slice(0, lastSpace).trimEnd() : last.slice(0, -1);
      }
      lines[lastIdx] = last.length > 0 ? `${last}...` : "...";
    }
  }

  return lines;
}

function drawWrappedLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  startY: number,
  lineHeight: number
): number {
  lines.forEach((line, idx) => {
    ctx.fillText(line, x, startY + idx * lineHeight);
  });
  return startY + lines.length * lineHeight;
}

function drawRadarChart(
  ctx: CanvasRenderingContext2D,
  dossier: StrengthDossier,
  cx: number,
  cy: number,
  maxRadius: number,
  displayFont: string,
  sansFont: string
): void {
  const rings = [25, 50, 75, 100];
  const count = CORE_DOMAINS.length;

  const getPoint = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const radius = (Math.max(0, Math.min(100, value)) / 100) * maxRadius;
    return {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
      angle,
    };
  };

  const tracePolygon = (getter: (dom: CoreSkillDomain) => number) => {
    ctx.beginPath();
    CORE_DOMAINS.forEach((dom, idx) => {
      const pt = getPoint(idx, getter(dom));
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
  };

  // Concentric hex grid rings
  ctx.save();
  rings.forEach((ring) => {
    tracePolygon(() => ring);
    ctx.strokeStyle = ring === 100 ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.09)";
    ctx.lineWidth = ring === 100 ? 2 : 1.5;
    ctx.stroke();
  });

  // Axis spokes
  CORE_DOMAINS.forEach((_, idx) => {
    const outer = getPoint(idx, 100);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(outer.x, outer.y);
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Layer 1: Adult Norm dotted emerald polygon
  tracePolygon((dom) => DOMAIN_BENCHMARKS[dom].normMean);
  ctx.strokeStyle = "rgba(16, 185, 129, 0.6)";
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 8]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Layer 2: Pre-Game Self-Belief dashed slate polygon
  tracePolygon((dom) => dossier.calibration?.ratings?.[dom] ?? 60);
  ctx.fillStyle = "rgba(161, 161, 170, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "#a1a1aa";
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 8]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Layer 3: Demonstrated Reality filled brass polygon
  tracePolygon((dom) => dossier.coreScores[dom] ?? 50);
  ctx.fillStyle = "rgba(217, 164, 65, 0.28)";
  ctx.fill();
  ctx.strokeStyle = "#d9a441";
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Brass vertex dots
  CORE_DOMAINS.forEach((dom, idx) => {
    const pt = getPoint(idx, dossier.coreScores[dom] ?? 50);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = "#e7b95e";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#09090b";
    ctx.stroke();
  });

  // Vertex labels + actual score readout
  const labelDist = maxRadius + 38;
  CORE_DOMAINS.forEach((dom, idx) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lx = cx + labelDist * cos;
    const ly = cy + labelDist * sin;

    let align: CanvasTextAlign = "center";
    if (cos > 0.25) align = "left";
    else if (cos < -0.25) align = "right";

    let labelY = ly;
    if (sin < -0.8) labelY = ly - 16;
    else if (sin > 0.8) labelY = ly + 6;
    else labelY = ly - 4;

    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `600 24px ${sansFont}`;
    ctx.fillText(DOMAIN_SHORT_LABELS[dom], lx, labelY);

    ctx.fillStyle = "#d9a441";
    ctx.font = `700 21px ${displayFont}`;
    ctx.fillText(`${dossier.coreScores[dom] ?? 50}`, lx, labelY + 26);
  });

  ctx.restore();
}

function drawRadarLegend(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  sansFont: string,
  stacked: boolean
): void {
  const items = [
    { label: "Demonstrated reality", color: "#d9a441", style: "solid" as const },
    { label: "Pre-game self-belief", color: "#a1a1aa", style: "dashed" as const },
    { label: "Adult norm", color: "rgba(16, 185, 129, 0.85)", style: "dotted" as const },
  ];

  ctx.save();
  ctx.font = `500 20px ${sansFont}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  const drawSwatch = (x: number, sy: number, color: string, style: "solid" | "dashed" | "dotted") => {
    ctx.beginPath();
    ctx.strokeStyle = color;
    if (style === "solid") {
      ctx.fillStyle = "rgba(217, 164, 65, 0.28)";
      ctx.lineWidth = 3;
      ctx.fillRect(x, sy - 7, 32, 14);
      ctx.strokeRect(x, sy - 7, 32, 14);
    } else if (style === "dashed") {
      ctx.lineWidth = 3.5;
      ctx.setLineDash([8, 6]);
      ctx.moveTo(x, sy);
      ctx.lineTo(x + 32, sy);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.lineWidth = 3.5;
      ctx.setLineDash([3, 6]);
      ctx.moveTo(x, sy);
      ctx.lineTo(x + 32, sy);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  };

  if (stacked) {
    // 2 top items + 1 centered bottom item for narrower radar panel
    const rowGap = 36;
    const itemGap = 40;
    const w0 = 42 + ctx.measureText(items[0].label).width;
    const w1 = 42 + ctx.measureText(items[1].label).width;
    const row0W = w0 + itemGap + w1;
    const x0 = centerX - row0W / 2;

    drawSwatch(x0, y, items[0].color, items[0].style);
    ctx.fillStyle = "#a1a1aa";
    ctx.fillText(items[0].label, x0 + 42, y);

    const x1 = x0 + w0 + itemGap;
    drawSwatch(x1, y, items[1].color, items[1].style);
    ctx.fillStyle = "#a1a1aa";
    ctx.fillText(items[1].label, x1 + 42, y);

    const w2 = 42 + ctx.measureText(items[2].label).width;
    const x2 = centerX - w2 / 2;
    drawSwatch(x2, y + rowGap, items[2].color, items[2].style);
    ctx.fillStyle = "#a1a1aa";
    ctx.fillText(items[2].label, x2 + 42, y + rowGap);
  } else {
    const gap = 46;
    const widths = items.map((item) => 42 + ctx.measureText(item.label).width);
    const totalW = widths.reduce((sum, w) => sum + w, 0) + gap * (items.length - 1);
    let cursorX = centerX - totalW / 2;

    items.forEach((item, idx) => {
      drawSwatch(cursorX, y, item.color, item.style);
      ctx.fillStyle = "#a1a1aa";
      ctx.fillText(item.label, cursorX + 42, y);
      cursorX += widths[idx] + gap;
    });
  }

  ctx.restore();
}

function drawPillarGrid(
  ctx: CanvasRenderingContext2D,
  dossier: StrengthDossier,
  deltas: Record<CoreSkillDomain, number>,
  startX: number,
  startY: number,
  colWidth: number,
  colGap: number,
  rowHeight: number,
  displayFont: string,
  sansFont: string
): void {
  CORE_DOMAINS.forEach((dom, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = startX + col * (colWidth + colGap);
    const y = startY + row * rowHeight;
    const score = Math.max(0, Math.min(100, Math.round(dossier.coreScores[dom] ?? 50)));
    const delta = deltas[dom];
    const deltaStr = `${delta >= 0 ? "+" : ""}${delta}`;

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `600 22px ${sansFont}`;
    ctx.fillText(DOMAIN_SHORT_LABELS[dom], x, y);

    ctx.textAlign = "right";
    ctx.font = `700 22px ${displayFont}`;
    ctx.fillStyle = delta >= 8 ? "#10b981" : delta <= -10 ? "#f87171" : "#d9a441";
    const deltaWidth = ctx.measureText(`(${deltaStr})`).width;
    ctx.fillText(`(${deltaStr})`, x + colWidth, y);

    ctx.fillStyle = "#f4f4f5";
    ctx.fillText(`${score}`, x + colWidth - deltaWidth - 10, y);

    // Track
    const barY = y + 14;
    const barH = 14;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    drawRoundedRect(ctx, x, barY, colWidth, barH, 7);
    ctx.fill();

    // Fill
    const fillW = Math.max(10, Math.round((colWidth * score) / 100));
    ctx.fillStyle = score >= 72 ? "#d9a441" : score < 55 ? "#dc2626" : "#a1a1aa";
    drawRoundedRect(ctx, x, barY, fillW, barH, 7);
    ctx.fill();
  });
}

function drawStrengthLiabilityCards(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  totalWidth: number,
  cardHeight: number,
  gap: number,
  strengthLabel: string,
  strengthHeading: string,
  strengthNote: string,
  liabilityHeading: string,
  liabilityNote: string,
  displayFont: string,
  sansFont: string
): void {
  const cardW = (totalWidth - gap) / 2;

  const drawCard = (
    cx: number,
    accent: string,
    kicker: string,
    heading: string,
    note: string
  ) => {
    ctx.fillStyle = "#171a21";
    drawRoundedRect(ctx, cx, y, cardW, cardHeight, 16);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Left accent strip
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, cx, y + 20, 6, cardHeight - 40, 3);
    ctx.fill();

    const innerX = cx + 28;
    const innerW = cardW - 52;

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = accent;
    ctx.font = `700 17px ${sansFont}`;
    ctx.fillText(kicker, innerX, y + 44);

    ctx.fillStyle = "#f4f4f5";
    ctx.font = `700 30px ${displayFont}`;
    const headingLines = wrapText(ctx, heading, innerW, 2);
    const afterHeadingY = drawWrappedLines(ctx, headingLines, innerX, y + 84, 36);

    ctx.fillStyle = "#a1a1aa";
    ctx.font = `400 19px ${sansFont}`;
    const remainingLines = headingLines.length >= 2 ? 1 : 2;
    const noteLines = wrapText(ctx, note, innerW, remainingLines);
    drawWrappedLines(ctx, noteLines, innerX, afterHeadingY + 12, 26);
  };

  drawCard(x, "#10b981", strengthLabel, strengthHeading, strengthNote);
  drawCard(x + cardW + gap, "#f87171", "PRIMARY LIABILITY", liabilityHeading, liabilityNote);
}

function drawReceiptCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  headline: string,
  detail: string,
  metricLabel: string,
  displayFont: string,
  sansFont: string
): void {
  ctx.fillStyle = "#171a21";
  drawRoundedRect(ctx, x, y, width, height, 16);
  ctx.fill();

  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#d9a441";
  drawRoundedRect(ctx, x, y + 20, 6, height - 40, 3);
  ctx.fill();

  const innerX = x + 30;
  const innerW = width - 60;

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#d9a441";
  ctx.font = `700 17px ${sansFont}`;
  ctx.fillText("TOP BEHAVIORAL RECEIPT", innerX, y + 42);

  if (metricLabel) {
    ctx.font = `600 17px ${sansFont}`;
    const pillW = Math.min(340, ctx.measureText(metricLabel).width + 30);
    const pillX = x + width - 28 - pillW;
    ctx.fillStyle = "rgba(217, 164, 65, 0.14)";
    drawRoundedRect(ctx, pillX, y + 20, pillW, 34, 17);
    ctx.fill();
    ctx.strokeStyle = "rgba(217, 164, 65, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#e7b95e";
    const fittedMetric = wrapText(ctx, metricLabel, pillW - 22, 1)[0] ?? "";
    ctx.fillText(fittedMetric, pillX + pillW / 2, y + 37);
  }

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f4f4f5";
  ctx.font = `700 28px ${displayFont}`;
  const headlineLine = wrapText(ctx, headline, innerW, 1)[0] ?? headline;
  ctx.fillText(headlineLine, innerX, y + 86);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = `400 21px ${sansFont}`;
  const detailLines = wrapText(ctx, detail, innerW, 2);
  drawWrappedLines(ctx, detailLines, innerX, y + 124, 30);
}

function drawHonorSeal(
  ctx: CanvasRenderingContext2D,
  rightX: number,
  topY: number,
  accuracyPercent: number,
  honorTitle: string,
  displayFont: string,
  sansFont: string
): void {
  const text = `${accuracyPercent}% · ${honorTitle}`;
  const prefix = "TRIAL 0 SELF-AWARENESS";

  ctx.save();
  ctx.font = `700 22px ${displayFont}`;
  const mainW = ctx.measureText(text).width;
  ctx.font = `700 14px ${sansFont}`;
  const prefixW = ctx.measureText(prefix).width;

  const pillW = Math.max(mainW, prefixW) + 56;
  const pillH = 68;
  const pillX = rightX - pillW;

  ctx.fillStyle = "rgba(217, 164, 65, 0.14)";
  drawRoundedRect(ctx, pillX, topY, pillW, pillH, 14);
  ctx.fill();

  ctx.strokeStyle = "rgba(217, 164, 65, 0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#d9a441";
  ctx.font = `700 14px ${sansFont}`;
  ctx.fillText(prefix, rightX - 24, topY + 26);

  ctx.fillStyle = "#e7b95e";
  ctx.font = `700 22px ${displayFont}`;
  ctx.fillText(text, rightX - 24, topY + 54);
  ctx.restore();
}

export async function renderShareCardCanvas(
  dossier: StrengthDossier,
  format: ShareCardFormat
): Promise<HTMLCanvasElement> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if FontFaceSet rejects
    }
  }

  const { width, height } = CARD_DIMENSIONS[format];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context is unavailable.");
  }

  const displayFont = resolveFontStack("--font-space-grotesk", "Space Grotesk");
  const sansFont = resolveFontStack("--font-inter", "Inter");

  const honor =
    dossier.calibrationHonor ?? computeCalibrationHonor(dossier.coreScores, dossier.calibration);
  const standoutInfo = dossier.standoutStrengths
    ? {
        standoutStrengths: dossier.standoutStrengths,
        profileShape: dossier.profileShape ?? "specialist",
      }
    : analyzeStandoutStrengths(dossier.coreScores);
  const coDominant = standoutInfo.standoutStrengths.filter((s) => s.isCoDominant);
  const strengthLabel =
    coDominant.length >= 2 ? "CO-DOMINANT STRENGTHS" : "DOMINANT STRENGTH";
  const strengthHeading =
    coDominant.length >= 2
      ? coDominant.map((s) => `${s.label} (${s.score})`).join(" + ")
      : `${dossier.dominantStrength.label} (${dossier.dominantStrength.score}/100)`;
  const strengthNote = dossier.archetype.signatureEdge;

  const liabilityHeading = `${dossier.primaryLiability.label} (${dossier.primaryLiability.score}/100)`;
  const liabilityNote = dossier.archetype.coreTrap;

  const topReceipt = dossier.receipts?.[0] ?? {
    kind: "strength" as const,
    domain: dossier.dominantStrength.domain,
    headline: `Dominant edge: ${dossier.dominantStrength.label}`,
    detail: dossier.executiveSummary,
    metricLabel: `${dossier.dominantStrength.score}/100`,
  };

  const deltas = getSafeCalibrationDeltas(dossier);
  const formatLabel = dossier.seasonFormat === "pro" ? "PRO SEASON" : "STANDARD SEASON";
  const seedStamp = `SEED: ${dossier.seed}`;

  // Background matte obsidian gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#111318");
  bg.addColorStop(1, "#09090b");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient brass studio glow
  const glow = ctx.createRadialGradient(width * 0.28, 0, 20, width * 0.28, 0, width * 0.65);
  glow.addColorStop(0, "rgba(217, 164, 65, 0.14)");
  glow.addColorStop(0.5, "rgba(217, 164, 65, 0.03)");
  glow.addColorStop(1, "rgba(217, 164, 65, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height * 0.65);

  // Top brass bar
  ctx.fillStyle = "#d9a441";
  ctx.fillRect(0, 0, width, 12);

  if (format === "landscape") {
    // Inner hairline frame
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 64, 64, width - 128, height - 128, 24);
    ctx.stroke();

    const leftX = 128;
    const leftW = 1280;
    const rightEdge = 2272;

    // Masthead
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 38px ${displayFont}`;
    ctx.fillText("CRUCIBLE", leftX, 146);
    const wordmarkW = ctx.measureText("CRUCIBLE").width;

    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText("·  PERFORMANCE DOSSIER", leftX + wordmarkW + 20, 144);

    ctx.fillStyle = "#f4f4f5";
    ctx.font = `600 22px ${sansFont}`;
    ctx.fillText(`Contestant: ${dossier.contestantHandle}`, leftX, 188);

    drawHonorSeal(ctx, rightEdge, 104, honor.accuracyPercent, honor.honorTitle, displayFont, sansFont);

    // Archetype title & tagline
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `700 76px ${displayFont}`;
    let titleLines = wrapText(ctx, dossier.archetype.title, leftW, 2);
    if (titleLines.length >= 2) {
      ctx.font = `700 60px ${displayFont}`;
      titleLines = wrapText(ctx, dossier.archetype.title, leftW, 2);
      const afterTitleY = drawWrappedLines(ctx, titleLines, leftX, 274, 68);
      ctx.fillStyle = "#a1a1aa";
      ctx.font = `400 26px ${sansFont}`;
      const taglineLines = wrapText(ctx, dossier.archetype.tagline, leftW, 1);
      drawWrappedLines(ctx, taglineLines, leftX, afterTitleY + 14, 34);
    } else {
      const afterTitleY = drawWrappedLines(ctx, titleLines, leftX, 294, 86);
      ctx.fillStyle = "#a1a1aa";
      ctx.font = `400 28px ${sansFont}`;
      const taglineLines = wrapText(ctx, dossier.archetype.tagline, leftW, 2);
      drawWrappedLines(ctx, taglineLines, leftX, afterTitleY - 16, 38);
    }

    // Divider
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftX, 456);
    ctx.lineTo(leftX + leftW, 456);
    ctx.stroke();

    // Dominant vs Liability
    drawStrengthLiabilityCards(
      ctx,
      leftX,
      490,
      leftW,
      208,
      40,
      strengthLabel,
      strengthHeading,
      strengthNote,
      liabilityHeading,
      liabilityNote,
      displayFont,
      sansFont
    );

    // Top Behavioral Receipt
    drawReceiptCard(
      ctx,
      leftX,
      732,
      leftW,
      188,
      topReceipt.headline,
      topReceipt.detail,
      topReceipt.metricLabel,
      displayFont,
      sansFont
    );

    // 6 Core Pillar Bars
    drawPillarGrid(ctx, dossier, deltas, leftX, 986, 400, 40, 96, displayFont, sansFont);

    // Right Column Radar Studio Panel
    const radarPanelX = 1468;
    const radarPanelY = 222;
    const radarPanelW = rightEdge - radarPanelX;
    const radarPanelH = 924;

    ctx.fillStyle = "rgba(23, 26, 33, 0.85)";
    drawRoundedRect(ctx, radarPanelX, radarPanelY, radarPanelW, radarPanelH, 20);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 18px ${sansFont}`;
    ctx.fillText("BEHAVIORAL RADAR", radarPanelX + 34, radarPanelY + 48);

    ctx.textAlign = "right";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `500 17px ${sansFont}`;
    ctx.fillText("3-LAYER COMPARISON", radarPanelX + radarPanelW - 34, radarPanelY + 48);

    const radarCx = radarPanelX + radarPanelW / 2;
    const radarCy = radarPanelY + 448;
    drawRadarChart(ctx, dossier, radarCx, radarCy, 224, displayFont, sansFont);
    drawRadarLegend(ctx, radarCx, radarPanelY + radarPanelH - 102, sansFont, true);

    // Footer strip
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftX, 1188);
    ctx.lineTo(rightEdge, 1188);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 21px ${displayFont}`;
    ctx.fillText(seedStamp, leftX, 1234);

    const seedW = ctx.measureText(seedStamp).width;
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText(`  ·  ${formatLabel}`, leftX + seedW, 1234);

    ctx.textAlign = "right";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 18px ${sansFont}`;
    ctx.fillText("CRUCIBLE  ·  LIVE BEHAVIORAL TELEMETRY", rightEdge, 1234);
  } else {
    // Vertical 1600 x 2000 layout
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 56, 56, width - 112, height - 112, 24);
    ctx.stroke();

    const marginX = 112;
    const contentW = width - marginX * 2;
    const rightEdge = width - marginX;

    // Masthead
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 38px ${displayFont}`;
    ctx.fillText("CRUCIBLE", marginX, 146);
    const wordmarkW = ctx.measureText("CRUCIBLE").width;

    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText("·  PERFORMANCE DOSSIER", marginX + wordmarkW + 20, 144);

    drawHonorSeal(ctx, rightEdge, 102, honor.accuracyPercent, honor.honorTitle, displayFont, sansFont);

    ctx.textAlign = "left";
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `600 23px ${sansFont}`;
    ctx.fillText(`Contestant: ${dossier.contestantHandle}`, marginX, 198);

    ctx.textAlign = "right";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText(formatLabel, rightEdge, 198);

    // Archetype title & tagline
    ctx.textAlign = "left";
    ctx.fillStyle = "#f4f4f5";
    ctx.font = `700 74px ${displayFont}`;
    let titleLines = wrapText(ctx, dossier.archetype.title, contentW, 2);
    if (titleLines.length >= 2) {
      ctx.font = `700 58px ${displayFont}`;
      titleLines = wrapText(ctx, dossier.archetype.title, contentW, 2);
      const afterTitleY = drawWrappedLines(ctx, titleLines, marginX, 276, 66);
      ctx.fillStyle = "#a1a1aa";
      ctx.font = `400 26px ${sansFont}`;
      const taglineLines = wrapText(ctx, dossier.archetype.tagline, contentW, 1);
      drawWrappedLines(ctx, taglineLines, marginX, afterTitleY + 14, 34);
    } else {
      const afterTitleY = drawWrappedLines(ctx, titleLines, marginX, 294, 82);
      ctx.fillStyle = "#a1a1aa";
      ctx.font = `400 28px ${sansFont}`;
      const taglineLines = wrapText(ctx, dossier.archetype.tagline, contentW, 2);
      drawWrappedLines(ctx, taglineLines, marginX, afterTitleY - 12, 38);
    }

    // Radar Studio Panel
    const radarPanelY = 472;
    const radarPanelH = 626;
    ctx.fillStyle = "rgba(23, 26, 33, 0.85)";
    drawRoundedRect(ctx, marginX, radarPanelY, contentW, radarPanelH, 20);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 18px ${sansFont}`;
    ctx.fillText("BEHAVIORAL RADAR", marginX + 34, radarPanelY + 46);

    ctx.textAlign = "right";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `500 17px ${sansFont}`;
    ctx.fillText("REALITY VS SELF-BELIEF VS NORM", rightEdge - 34, radarPanelY + 46);

    const radarCx = width / 2;
    const radarCy = 760;
    drawRadarChart(ctx, dossier, radarCx, radarCy, 168, displayFont, sansFont);
    drawRadarLegend(ctx, radarCx, radarPanelY + radarPanelH - 36, sansFont, false);

    // Dominant vs Liability
    drawStrengthLiabilityCards(
      ctx,
      marginX,
      1132,
      contentW,
      208,
      36,
      strengthLabel,
      strengthHeading,
      strengthNote,
      liabilityHeading,
      liabilityNote,
      displayFont,
      sansFont
    );

    // Top Behavioral Receipt
    drawReceiptCard(
      ctx,
      marginX,
      1374,
      contentW,
      184,
      topReceipt.headline,
      topReceipt.detail,
      topReceipt.metricLabel,
      displayFont,
      sansFont
    );

    // 6 Core Pillar Score Bars (3x2 grid)
    drawPillarGrid(ctx, dossier, deltas, marginX, 1626, 432, 40, 96, displayFont, sansFont);

    // Footer strip
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(marginX, 1824);
    ctx.lineTo(rightEdge, 1824);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#d9a441";
    ctx.font = `700 22px ${displayFont}`;
    ctx.fillText(seedStamp, marginX, 1876);

    const seedW = ctx.measureText(seedStamp).width;
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText(`  ·  ${formatLabel}`, marginX + seedW, 1876);

    ctx.textAlign = "right";
    ctx.fillStyle = "#a1a1aa";
    ctx.font = `600 18px ${sansFont}`;
    ctx.fillText("CRUCIBLE  ·  LIVE BEHAVIORAL TELEMETRY", rightEdge, 1876);
  }

  return canvas;
}

export function sanitizeFilenameSegment(handle: string): string {
  const cleaned = handle
    .trim()
    .toLowerCase()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "contestant";
}

export function formatExecutiveBriefText(dossier: StrengthDossier): string {
  const honor =
    dossier.calibrationHonor ?? computeCalibrationHonor(dossier.coreScores, dossier.calibration);
  const deltas = getSafeCalibrationDeltas(dossier);
  const formatLabel = dossier.seasonFormat === "pro" ? "PRO SEASON" : "STANDARD SEASON";
  const topReceipt = dossier.receipts?.[0];

  const standoutInfo = dossier.standoutStrengths
    ? {
        standoutStrengths: dossier.standoutStrengths,
        profileShape: dossier.profileShape ?? "specialist",
      }
    : analyzeStandoutStrengths(dossier.coreScores);
  const coDominant = standoutInfo.standoutStrengths.filter((s) => s.isCoDominant);
  const strengthText =
    coDominant.length >= 2
      ? coDominant.map((s) => `${s.label} (${s.score}/100)`).join(" + ")
      : `${dossier.dominantStrength.label} (${dossier.dominantStrength.score}/100)`;

  const pillarLines = CORE_DOMAINS.map((dom) => {
    const score = dossier.coreScores[dom] ?? 50;
    const delta = deltas[dom];
    const deltaStr = `${delta >= 0 ? "+" : ""}${delta}`;
    const bench = compareToBenchmark(dom, score);
    return `- ${DOMAIN_LABELS[dom]}: ${score}/100 (self-gap ${deltaStr}, ${bench.percentile}th pct)`;
  });

  const lines = [
    `CRUCIBLE EXECUTIVE BRIEF | ${dossier.contestantHandle}`,
    `Archetype: ${dossier.archetype.title}`,
    `"${dossier.archetype.tagline}"`,
    `Format: ${formatLabel} | SEED: ${dossier.seed}`,
    `Trial 0 Self-Awareness: ${honor.accuracyPercent}% · ${honor.honorTitle}`,
    "",
    `${coDominant.length >= 2 ? "Co-Dominant Strengths" : "Dominant Strength"}: ${strengthText}`,
    `Primary Liability: ${dossier.primaryLiability.label} (${dossier.primaryLiability.score}/100)`,
    "",
    "Core Pillars (Demonstrated | Self-Belief Delta | Adult Percentile):",
    ...pillarLines,
  ];

  if (topReceipt) {
    lines.push(
      "",
      `Top Behavioral Receipt: ${topReceipt.headline} (${topReceipt.metricLabel})`,
      topReceipt.detail
    );
  }

  return lines.join("\n");
}
