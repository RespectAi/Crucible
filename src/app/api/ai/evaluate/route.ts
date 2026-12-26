import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { generateStructuredWithFailover } from "@/lib/ai/gemini";
import { fallbackEvaluate, type EvaluateResponse } from "@/lib/ai/fallback";

interface EvaluateRequestBody {
  mode: "creativity" | "leadership" | "elimination" | "deception";
  promptTitle: string;
  promptContext: string;
  constraints?: string[];
  submission: string;
}

const EVALUATE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    overallScore: { type: Type.INTEGER },
    clarityOrOriginality: { type: Type.INTEGER },
    substanceOrFeasibility: { type: Type.INTEGER },
    persuasionOrConstraints: { type: Type.INTEGER },
    strengthNote: { type: Type.STRING },
    weaknessNote: { type: Type.STRING },
    weaknessDetected: { type: Type.BOOLEAN },
  },
  required: [
    "overallScore",
    "clarityOrOriginality",
    "substanceOrFeasibility",
    "persuasionOrConstraints",
    "strengthNote",
    "weaknessNote",
    "weaknessDetected",
  ],
};

interface RawEvaluate {
  overallScore: number;
  clarityOrOriginality: number;
  substanceOrFeasibility: number;
  persuasionOrConstraints: number;
  strengthNote: string;
  weaknessNote: string;
  weaknessDetected: boolean;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as EvaluateRequestBody;
    if (!body?.submission || !body.mode) {
      return NextResponse.json({ error: "Invalid evaluation payload" }, { status: 400 });
    }

    const systemInstruction = `You are a rigorous, fair behavioral assessor for CRUCIBLE.
Grade the player's free-form response honestly on a 0-100 scale. Do not flatter weak or lazy inputs:
- Under 10 words or generic fluff -> score 18-42, weaknessDetected=true.
- Workable but missing key details or violating a constraint -> score 48-68.
- Specific, original, practical, and constraint-aware -> score 74-95.
Always identify BOTH one specific strengthNote AND one candid weaknessNote (a gap, flaw, or risk in their submission). Never use em-dashes.`;

    const prompt = `Assessment Mode: ${body.mode}
Challenge: ${body.promptTitle}
Context: ${body.promptContext}
${body.constraints?.length ? `Strict Constraints:\n${body.constraints.map((c, i) => `${i + 1}. ${c}`).join("\n")}` : ""}

Player Submission:
"${body.submission}"

Return structured JSON matching the schema.`;

    const aiResult = await generateStructuredWithFailover<RawEvaluate>({
      systemInstruction,
      prompt,
      schema: EVALUATE_SCHEMA,
      timeoutMs: 10000,
    });

    if (aiResult) {
      const clamp = (n: number) => Math.max(5, Math.min(98, Math.round(n)));
      const response: EvaluateResponse = {
        overallScore: clamp(aiResult.data.overallScore),
        axes: {
          clarityOrOriginality: clamp(aiResult.data.clarityOrOriginality),
          substanceOrFeasibility: clamp(aiResult.data.substanceOrFeasibility),
          persuasionOrConstraints: clamp(aiResult.data.persuasionOrConstraints),
        },
        strengthNote: aiResult.data.strengthNote,
        weaknessNote: aiResult.data.weaknessNote,
        weaknessDetected: Boolean(aiResult.data.weaknessDetected),
        source: "ai",
        modelUsed: aiResult.modelUsed,
      };
      return NextResponse.json(response);
    }

    return NextResponse.json(
      fallbackEvaluate({
        mode: body.mode,
        submission: body.submission,
        constraints: body.constraints,
      })
    );
  } catch (error) {
    console.error("[CRUCIBLE /api/ai/evaluate] Error:", error);
    return NextResponse.json({ error: "Evaluation failed" }, { status: 500 });
  }
}
