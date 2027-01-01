import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { CAST_VOICE_BIBLE } from "@/lib/cast";
import {
  hasNumericScoreSpoiler,
  scrubNumericScoreText,
  stripEmDashes,
} from "@/lib/ai/antiCheese";
import {
  fallbackConfessional,
  type ConfessionalResponse,
} from "@/lib/ai/fallback";
import { generateStructuredWithFailover } from "@/lib/ai/gemini";
import { checkRateLimit, extractClientIp } from "@/lib/ai/rateLimit";
import {
  parseJsonBodyWithLimit,
  validateConfessionalBody,
} from "@/lib/ai/validation";
import type { CastMember } from "@/lib/types";

const CONFESSIONAL_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    lines: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          castId: { type: Type.STRING },
          speaker: { type: Type.STRING },
          quote: { type: Type.STRING },
          stance: { type: Type.STRING },
        },
        required: ["castId", "speaker", "quote", "stance"],
      },
    },
  },
  required: ["lines"],
};

interface RawConfessional {
  lines: ConfessionalResponse["lines"];
}

function resolveCastMember(
  cast: CastMember[],
  rawCastId: string,
  rawSpeaker: string
): CastMember | null {
  const idLower = rawCastId.toLowerCase();
  const speakerLower = rawSpeaker.toLowerCase();
  return (
    cast.find((c) => c.id.toLowerCase() === idLower) ??
    cast.find((c) => c.name.toLowerCase() === speakerLower) ??
    cast.find((c) => c.name.split(" ")[0].toLowerCase() === speakerLower) ??
    null
  );
}

function validateRawConfessional(
  raw: unknown,
  cast: CastMember[]
): RawConfessional | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.lines) || obj.lines.length === 0) return null;

  const lines: ConfessionalResponse["lines"] = [];
  const seenCastIds = new Set<string>();
  for (const item of obj.lines) {
    if (lines.length >= 2) break;
    if (typeof item !== "object" || item === null) continue;
    const line = item as Record<string, unknown>;
    const rawCastId = typeof line.castId === "string" ? line.castId.trim() : "";
    const rawSpeaker = typeof line.speaker === "string" ? line.speaker.trim() : "";
    const rawQuote = typeof line.quote === "string" ? line.quote.trim() : "";
    const stance =
      typeof line.stance === "string" && line.stance.trim()
        ? stripEmDashes(line.stance.trim()).slice(0, 32)
        : "Watchful";
    if (!rawCastId && !rawSpeaker) continue;
    const member = resolveCastMember(cast, rawCastId, rawSpeaker);
    if (!member || seenCastIds.has(member.id)) continue;

    const quote = stripEmDashes(rawQuote).slice(0, 260);
    if (!quote || hasNumericScoreSpoiler(quote)) continue;

    seenCastIds.add(member.id);
    lines.push({
      castId: member.id,
      speaker: member.name,
      quote,
      stance: stance || "Watchful",
    });
  }

  return lines.length > 0 ? { lines } : null;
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

  const validated = validateConfessionalBody(parsed.data);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: validated.status });
  }

  const body = validated.data;
  const fallbackPayload = () =>
    fallbackConfessional({
      trialId: body.trialId,
      trialTitle: body.trialTitle,
      playerHandle: body.playerHandle,
      rawScore: body.rawScore,
      highlights: body.highlights,
      weaknessNotes: body.weaknessNotes,
      cast: body.cast,
    });

  const performanceBand: "strong" | "mixed" | "shaky" =
    body.rawScore >= 76 ? "strong" : body.rawScore >= 55 ? "mixed" : "shaky";

  try {
    const safeHighlights = body.highlights
      .map((h) => scrubNumericScoreText(h))
      .filter((h) => h.length > 0 && !hasNumericScoreSpoiler(h));
    const safeWeaknessNotes = body.weaknessNotes
      .map((w) => scrubNumericScoreText(w))
      .filter((w) => w.length > 0 && !hasNumericScoreSpoiler(w));

    const castContext = body.cast
      .map((c) => {
        const bible = CAST_VOICE_BIBLE[c.id];
        const trustPosture =
          c.trust >= 65 ? "high" : c.trust <= 42 ? "low" : "measured";
        const threatPosture =
          c.threat >= 65 ? "high" : c.threat <= 42 ? "low" : "measured";
        const signatureTell =
          c.id === "kira"
            ? "Speaks in clipped, forensic tactical reads without citing numeric scores or percentages."
            : (bible?.signatureTell ?? "");
        const safeMemoryNotes = c.memoryNotes
          .map((n) => scrubNumericScoreText(n))
          .filter((n) => n.length > 0 && !hasNumericScoreSpoiler(n));
        return `- id=${c.id}, name=${c.name} (${c.roleTitle}), trustPosture=${trustPosture}, threatPosture=${threatPosture}, stance=${c.stanceLabel ?? "Watchful"}, cadence="${bible?.speechCadence ?? c.personality}", signatureTell="${signatureTell}", memoryNotes=[${safeMemoryNotes.join(" | ")}]`;
      })
      .join("\n");

    const systemInstruction = `You are the diary-room confessional producer for CRUCIBLE.
Generate exactly 2 punchy, broadcast-ready 1-2 sentence diary-room confessionals from two different castmates reacting privately to the trial the contestant just finished.
Rules:
1. Honor each castmate's speech cadence, signature tell, qualitative trust/threat posture, and memoryNotes.
2. React directly to the contestant's qualitative performance band, highlights, and any cracks or weakness notes from this trial.
3. NEVER cite numerical scores, /100 ratings, or percentages. Psychometric scores remain strictly locked until the season ends.
4. Keep stance to 1-2 words (e.g., "Warming", "Locked in", "Guarded", "Watchful").
5. Use exact castId values from the Castmates list and never pick the same castmate twice.
6. Never use em-dashes.`;

    const prompt = `Contestant: ${body.playerHandle}
Completed Trial: ${body.trialTitle} (${body.trialId})
Performance Band: ${performanceBand}
Highlights: ${safeHighlights.join(" | ") || "Completed trial"}
Weakness Notes: ${safeWeaknessNotes.join(" | ") || "None flagged"}

Castmates:
${castContext}

Return JSON matching the schema.`;

    const aiResult = await generateStructuredWithFailover<RawConfessional>({
      systemInstruction,
      prompt,
      schema: CONFESSIONAL_SCHEMA,
      validate: (raw) => validateRawConfessional(raw, body.cast),
    });

    if (aiResult) {
      return NextResponse.json({
        lines: aiResult.data.lines.slice(0, 2),
        source: "ai",
        modelUsed: aiResult.modelUsed,
      } satisfies ConfessionalResponse);
    }

    return NextResponse.json(fallbackPayload());
  } catch (error) {
    console.error("[CRUCIBLE /api/ai/confessional] Falling back after error:", error);
    return NextResponse.json(fallbackPayload());
  }
}
