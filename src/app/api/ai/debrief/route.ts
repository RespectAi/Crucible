import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { CAST_VOICE_BIBLE } from "@/lib/cast";
import { stripEmDashes } from "@/lib/ai/antiCheese";
import { fallbackDebrief, type DebriefResponse } from "@/lib/ai/fallback";
import { generateStructuredWithFailover } from "@/lib/ai/gemini";
import { checkRateLimit, extractClientIp } from "@/lib/ai/rateLimit";
import {
  parseJsonBodyWithLimit,
  validateDebriefBody,
} from "@/lib/ai/validation";
import type { CastDebriefQuote } from "@/lib/types";

const DEBRIEF_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    executiveSummary: { type: Type.STRING },
    aiCoachingNote: { type: Type.STRING },
    castDebrief: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          castId: { type: Type.STRING },
          name: { type: Type.STRING },
          roleTitle: { type: Type.STRING },
          quote: { type: Type.STRING },
          verdict: { type: Type.STRING, enum: ["ally", "rival", "wary"] },
        },
        required: ["castId", "name", "roleTitle", "quote", "verdict"],
      },
    },
  },
  required: ["executiveSummary", "aiCoachingNote", "castDebrief"],
};

interface RawDebrief {
  executiveSummary: string;
  aiCoachingNote: string;
  castDebrief: CastDebriefQuote[];
}

const VALID_VERDICTS = new Set<CastDebriefQuote["verdict"]>([
  "ally",
  "rival",
  "wary",
]);

function validateRawDebrief(raw: unknown): RawDebrief | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const executiveSummary =
    typeof obj.executiveSummary === "string" ? obj.executiveSummary.trim() : "";
  const aiCoachingNote =
    typeof obj.aiCoachingNote === "string" ? obj.aiCoachingNote.trim() : "";

  if (!executiveSummary || !aiCoachingNote) return null;
  if (!Array.isArray(obj.castDebrief) || obj.castDebrief.length === 0) return null;

  const castDebrief: CastDebriefQuote[] = [];
  for (const item of obj.castDebrief.slice(0, 4)) {
    if (typeof item !== "object" || item === null) continue;
    const c = item as Record<string, unknown>;
    const castId = typeof c.castId === "string" ? c.castId.trim() : "";
    const name = typeof c.name === "string" ? c.name.trim() : "";
    const roleTitle = typeof c.roleTitle === "string" ? c.roleTitle.trim() : "Competitor";
    const quote = typeof c.quote === "string" ? c.quote.trim() : "";
    const verdict =
      typeof c.verdict === "string" &&
      VALID_VERDICTS.has(c.verdict as CastDebriefQuote["verdict"])
        ? (c.verdict as CastDebriefQuote["verdict"])
        : "wary";
    if (castId && name && quote) {
      castDebrief.push({ castId, name, roleTitle, quote, verdict });
    }
  }

  if (castDebrief.length === 0) return null;

  return {
    executiveSummary,
    aiCoachingNote,
    castDebrief,
  };
}

export async function POST(request: Request) {
  const rate = checkRateLimit(extractClientIp(request));
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const parsed = await parseJsonBodyWithLimit(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }

  const validated = validateDebriefBody(parsed.data);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: validated.status });
  }

  const body = validated.data;
  const fallbackPayload = () =>
    fallbackDebrief({
      cast: body.cast,
      coreScores: body.coreScores,
      dominantDomain: body.dominantDomain,
      weakestDomain: body.weakestDomain,
      archetypeTitle: body.archetypeTitle,
    });

  try {
    const castVoiceContext = body.cast
      .map((c) => {
        const bible = CAST_VOICE_BIBLE[c.id];
        return `${c.id} (${c.name}, ${c.roleTitle}, trust=${c.trust}, threat=${c.threat}, cadence="${bible?.speechCadence ?? c.personality}", signatureTell="${bible?.signatureTell ?? ""}", notes=${c.memoryNotes.join("; ") || "None"})`;
      })
      .join("\n");

    const systemInstruction = `You are the lead behavioral analyst and showrunner for CRUCIBLE.
Write a crisp, forensic post-season debrief that covers BOTH the contestant's real strengths AND their concrete weaknesses/areas to improve.
Rules:
1. executiveSummary: 2-3 punchy sentences summarizing their standout strengths (explicitly mention ALL pillars scoring 78+ or tied at the top, never fixate on just one domain if they excelled in several!), primary liability, and biggest gap between self-belief and live reality.
2. aiCoachingNote: 2 specific, practical real-life coaching sentences on how to close their weakest area before competing or facing real pressure.
3. castDebrief: one in-character 1-2 sentence quote per castmate in the input (up to 4). Strictly honor each castmate's speech cadence and signature tell from the voice bible. Each castmate MUST spotlight a DIFFERENT strong domain they noticed (when multiple strengths exist) plus where they saw the player crack.
4. Never use em-dashes.`;

    const prompt = `Contestant: ${body.contestantHandle}
Archetype: ${body.archetypeTitle}
Core Scores: ${JSON.stringify(body.coreScores)}
Calibration Deltas (actual minus self-estimate): ${JSON.stringify(body.calibrationDeltas)}
${body.calibrationHonor ? `Calibration Honor: ${body.calibrationHonor.honorTitle} (${body.calibrationHonor.accuracyPercent}% accuracy, profile=${body.calibrationHonor.biasProfile})` : ""}
Dominant Domain: ${body.dominantDomain}
Weakest Domain: ${body.weakestDomain}
Detected Weakness Signals: ${body.weaknessSignals.map((w) => `${w.title}: ${w.evidence}`).join(" | ") || "None flagged"}
Key Run Highlights: ${body.highlights.join(" | ") || "None logged"}
${body.playerReceipts?.length ? `Behavioral Receipts: ${body.playerReceipts.join(" | ")}` : ""}

Castmates & Voice Bible:
${castVoiceContext}

Return JSON matching the schema.`;

    const aiResult = await generateStructuredWithFailover<RawDebrief>({
      systemInstruction,
      prompt,
      schema: DEBRIEF_SCHEMA,
      timeoutMs: 6500,
      validate: validateRawDebrief,
    });

    if (aiResult) {
      const normalizedCastDebrief = aiResult.data.castDebrief.map((entry) => {
        const idLower = entry.castId.toLowerCase();
        const nameLower = entry.name.toLowerCase();
        const matched =
          body.cast.find((c) => c.id.toLowerCase() === idLower) ??
          body.cast.find((c) => c.name.toLowerCase() === nameLower) ??
          body.cast.find(
            (c) => c.name.split(" ")[0].toLowerCase() === nameLower
          );
        return {
          ...entry,
          castId: matched?.id ?? entry.castId,
          name: matched?.name ?? entry.name,
          roleTitle: matched?.roleTitle ?? entry.roleTitle,
          quote: stripEmDashes(entry.quote),
        };
      });

      return NextResponse.json({
        executiveSummary: stripEmDashes(aiResult.data.executiveSummary),
        aiCoachingNote: stripEmDashes(aiResult.data.aiCoachingNote),
        castDebrief: normalizedCastDebrief,
        source: "ai",
        modelUsed: aiResult.modelUsed,
      } satisfies DebriefResponse);
    }

    return NextResponse.json(fallbackPayload());
  } catch (error) {
    console.error("[CRUCIBLE /api/ai/debrief] Falling back after error:", error);
    return NextResponse.json(fallbackPayload());
  }
}
