import { NextResponse } from "next/server";
import { Type, type Schema } from "@google/genai";
import { generateStructuredWithFailover } from "@/lib/ai/gemini";
import { fallbackCastTurn, type CastTurnResponse } from "@/lib/ai/fallback";
import type { CastMember } from "@/lib/types";

interface CastTurnRequestBody {
  mode: "deadlock" | "elimination" | "negotiation" | "double-agent";
  scenarioTitle: string;
  scenarioContext: string;
  playerHandle: string;
  playerMessage: string;
  turnNumber: number;
  cast: CastMember[];
  history: Array<{ speaker: string; message: string }>;
  negotiationOfferPct?: number;
  rivalWalkawayPct?: number;
  currentPool?: number;
  scapegoatId?: string;
  interrogatorId?: string;
}

const CAST_TURN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    replies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          castId: { type: Type.STRING },
          speaker: { type: Type.STRING },
          message: { type: Type.STRING },
          tone: {
            type: Type.STRING,
            enum: ["convinced", "skeptical", "defensive", "calculating"],
          },
        },
        required: ["castId", "speaker", "message", "tone"],
      },
    },
    trustDeltaList: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          castId: { type: Type.STRING },
          delta: { type: Type.INTEGER },
        },
        required: ["castId", "delta"],
      },
    },
    threatDeltaList: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          castId: { type: Type.STRING },
          delta: { type: Type.INTEGER },
        },
        required: ["castId", "delta"],
      },
    },
    rubricSnapshot: {
      type: Type.OBJECT,
      properties: {
        clarity: { type: Type.INTEGER },
        persuasion: { type: Type.INTEGER },
        specificity: { type: Type.INTEGER },
        note: { type: Type.STRING },
      },
      required: ["clarity", "persuasion", "specificity", "note"],
    },
    negotiationAccepted: { type: Type.BOOLEAN },
    negotiationWalkedAway: { type: Type.BOOLEAN },
    counterOfferPlayerPct: { type: Type.INTEGER },
    suspicionDelta: { type: Type.INTEGER },
    scapegoatDelta: { type: Type.INTEGER },
  },
  required: [
    "replies",
    "trustDeltaList",
    "threatDeltaList",
    "rubricSnapshot",
  ],
};

interface RawAiCastTurn {
  replies: CastTurnResponse["replies"];
  trustDeltaList: Array<{ castId: string; delta: number }>;
  threatDeltaList: Array<{ castId: string; delta: number }>;
  rubricSnapshot: CastTurnResponse["rubricSnapshot"];
  negotiationAccepted?: boolean;
  negotiationWalkedAway?: boolean;
  counterOfferPlayerPct?: number;
  suspicionDelta?: number;
  scapegoatDelta?: number;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CastTurnRequestBody;
    if (!body?.playerMessage || !Array.isArray(body.cast) || body.cast.length === 0) {
      return NextResponse.json({ error: "Invalid cast turn payload" }, { status: 400 });
    }

    const castContext = body.cast
      .map(
        (c) =>
          `- id=${c.id}, name=${c.name} (${c.roleTitle}), specialty=${c.specialty}, personality="${c.personality}", trust=${c.trust}, threat=${c.threat}, targetingPlayer=${c.targetingPlayer}, hiddenAgenda="${c.hiddenAgenda}", memoryNotes=[${c.memoryNotes.join(" | ")}]`
      )
      .join("\n");

    const historyText = (body.history ?? [])
      .slice(-8)
      .map((h) => `${h.speaker}: ${h.message}`)
      .join("\n");

    const systemInstruction = `You are the live cast simulation director for CRUCIBLE, a high-stakes behavioral competition show (Survivor meets Beast Games meets The Devil's Plan).
Rules:
1. Stay sharp, natural, and concise (1-2 crisp sentences per castmate reply). Never use em-dashes.
2. Castmates MUST react to the substance of the player's actual message and their real memoryNotes from earlier rounds. Push back hard if the player gives vague, generic, or manipulative fluff.
3. In "elimination" mode, return 2-3 castmate replies rotating across all 4 castmates (Kira, Devon, Amara, Toby) over the turns so everyone speaks. The castmate with targetingPlayer=true must subtly deflect or press the player on real past moves without explicitly confessing "I am the saboteur."
4. In "deadlock" mode, return 2 castmate replies reacting to the player's delegation clarity and acknowledging their own specialty hint naturally.
5. In "negotiation" mode, only the single rival castmate replies. Hidden walkaway floor for the rival is ${body.rivalWalkawayPct ?? 42}% of the pool (meaning rival rejects if player demands more than ${100 - (body.rivalWalkawayPct ?? 42)}% unless turn <= 3 where they counter). On turn 4, either accept if rival share >= floor or walk away if below floor.
6. In "double-agent" mode (The Traitors style), the player IS the secret saboteur trying to stay under the radar and subtly steer suspicion onto castId=${body.scapegoatId ?? "unknown"}. Castmates do NOT know the player is guilty, they are investigating Faithfuls. Return 2-3 castmate replies rotating across all 4 castmates. Set suspicionDelta (-15 to +18: negative when calm/emotionally resonant/plausible, positive when overly defensive, contradictory, or aggressively accusing without finesse) and scapegoatDelta (-8 to +22: positive when subtle emotional framing makes Faithfuls doubt the scapegoat).
7. Score rubricSnapshot (0-100 each) honestly: low scores (<45) for weak/vague/empty answers, high scores (>75) only for sharp, concrete, persuasive leadership, manipulation, or negotiation.`;

    const prompt = `Mode: ${body.mode}
Scenario: ${body.scenarioTitle}
Context: ${body.scenarioContext}
Turn: ${body.turnNumber}
Player Handle: ${body.playerHandle}
${body.mode === "negotiation" ? `Current Pool: $${body.currentPool ?? 100000}, Player Proposed Split: Player ${body.negotiationOfferPct ?? 50}% / Rival ${100 - (body.negotiationOfferPct ?? 50)}%` : ""}

Cast State:
${castContext}

Recent Transcript:
${historyText || "(Opening turn)"}

Player's New Message:
"${body.playerMessage}"

Return valid JSON matching the schema.`;

    const aiResult = await generateStructuredWithFailover<RawAiCastTurn>({
      systemInstruction,
      prompt,
      schema: CAST_TURN_SCHEMA,
      timeoutMs: 10000,
    });

    if (aiResult) {
      const trustDeltas: Record<string, number> = {};
      const threatDeltas: Record<string, number> = {};
      for (const item of aiResult.data.trustDeltaList ?? []) {
        trustDeltas[item.castId] = Math.max(-15, Math.min(15, item.delta));
      }
      for (const item of aiResult.data.threatDeltaList ?? []) {
        threatDeltas[item.castId] = Math.max(-15, Math.min(15, item.delta));
      }

      const response: CastTurnResponse = {
        replies: (aiResult.data.replies ?? []).slice(0, 3),
        trustDeltas,
        threatDeltas,
        rubricSnapshot: {
          clarity: Math.max(5, Math.min(99, aiResult.data.rubricSnapshot.clarity)),
          persuasion: Math.max(5, Math.min(99, aiResult.data.rubricSnapshot.persuasion)),
          specificity: Math.max(5, Math.min(99, aiResult.data.rubricSnapshot.specificity)),
          note: aiResult.data.rubricSnapshot.note,
        },
        negotiationStatus:
          body.mode === "negotiation"
            ? {
                accepted: Boolean(aiResult.data.negotiationAccepted),
                walkedAway: Boolean(aiResult.data.negotiationWalkedAway),
                counterOfferPlayerPct: aiResult.data.counterOfferPlayerPct,
              }
            : undefined,
        doubleAgentStatus:
          body.mode === "double-agent"
            ? {
                suspicionDelta: Math.max(-15, Math.min(18, aiResult.data.suspicionDelta ?? 0)),
                scapegoatDelta: Math.max(-8, Math.min(22, aiResult.data.scapegoatDelta ?? 0)),
              }
            : undefined,
        source: "ai",
        modelUsed: aiResult.modelUsed,
      };
      return NextResponse.json(response);
    }

    return NextResponse.json(
      fallbackCastTurn({
        mode: body.mode,
        playerMessage: body.playerMessage,
        cast: body.cast,
        turnNumber: body.turnNumber,
        history: body.history,
        negotiationOfferPct: body.negotiationOfferPct,
        rivalWalkawayPct: body.rivalWalkawayPct,
        scapegoatId: body.scapegoatId,
        interrogatorId: body.interrogatorId,
      })
    );
  } catch (error) {
    console.error("[CRUCIBLE /api/ai/cast-turn] Error:", error);
    return NextResponse.json({ error: "Failed to process cast turn" }, { status: 500 });
  }
}
