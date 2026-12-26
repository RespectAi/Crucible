import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { generateStructuredWithFailover } from "@/lib/ai/gemini";
import { fallbackDebrief, type DebriefResponse } from "@/lib/ai/fallback";
import type { CastMember, CoreSkillDomain, WeaknessSignal } from "@/lib/types";

interface DebriefRequestBody {
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  calibrationDeltas: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  weaknessSignals: WeaknessSignal[];
  cast: CastMember[];
  highlights: string[];
}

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

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as DebriefRequestBody;
    if (!body?.coreScores || !Array.isArray(body.cast)) {
      return NextResponse.json({ error: "Invalid debrief payload" }, { status: 400 });
    }

    const systemInstruction = `You are the lead behavioral analyst and showrunner for CRUCIBLE.
Write a crisp, forensic post-season debrief that covers BOTH the contestant's real strengths AND their concrete weaknesses/areas to improve.
Rules:
1. executiveSummary: 2-3 punchy sentences summarizing their standout strengths (explicitly mention ALL pillars scoring 78+ or tied at the top, never fixate on just one domain if they excelled in several!), primary liability, and biggest gap between self-belief and live reality.
2. aiCoachingNote: 2 specific, practical real-life coaching sentences on how to close their weakest area before competing or facing real pressure.
3. castDebrief: exactly 4 in-character 1-2 sentence quotes (one per castmate in the input). Each castmate MUST spotlight a DIFFERENT strong domain they noticed (when multiple strengths exist) plus where they saw the player crack.
4. Never use em-dashes.`;

    const prompt = `Contestant: ${body.contestantHandle}
Archetype: ${body.archetypeTitle}
Core Scores: ${JSON.stringify(body.coreScores)}
Calibration Deltas (actual minus self-estimate): ${JSON.stringify(body.calibrationDeltas)}
Dominant Domain: ${body.dominantDomain}
Weakest Domain: ${body.weakestDomain}
Detected Weakness Signals: ${body.weaknessSignals.map((w) => `${w.title}: ${w.evidence}`).join(" | ") || "None flagged"}
Key Run Highlights: ${body.highlights.join(" | ")}
Castmates: ${body.cast.map((c) => `${c.id} (${c.name}, ${c.roleTitle}, trust=${c.trust}, threat=${c.threat}, notes=${c.memoryNotes.join("; ")})`).join("\n")}

Return JSON matching the schema.`;

    const aiResult = await generateStructuredWithFailover<{
      executiveSummary: string;
      aiCoachingNote: string;
      castDebrief: DebriefResponse["castDebrief"];
    }>({
      systemInstruction,
      prompt,
      schema: DEBRIEF_SCHEMA,
      timeoutMs: 11000,
    });

    if (aiResult) {
      return NextResponse.json({
        ...aiResult.data,
        source: "ai",
        modelUsed: aiResult.modelUsed,
      } satisfies DebriefResponse);
    }

    return NextResponse.json(
      fallbackDebrief({
        cast: body.cast,
        coreScores: body.coreScores,
        dominantDomain: body.dominantDomain,
        weakestDomain: body.weakestDomain,
        archetypeTitle: body.archetypeTitle,
      })
    );
  } catch (error) {
    console.error("[CRUCIBLE /api/ai/debrief] Error:", error);
    return NextResponse.json({ error: "Debrief synthesis failed" }, { status: 500 });
  }
}
