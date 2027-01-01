import type { CastMember, CoreSkillDomain, WeaknessSignal } from "../types";
import {
  fallbackCastTurn,
  fallbackConfessional,
  fallbackDebrief,
  fallbackDossierChat,
  fallbackEvaluate,
  type CastTurnResponse,
  type ConfessionalResponse,
  type DebriefResponse,
  type DossierChatResponse,
  type EvaluateResponse,
} from "./fallback";

export interface AiCallResult<T> {
  data: T;
  degraded: boolean;
  degradedReason?: "timeout" | "network" | "http_error" | "server_fallback";
}

export interface CastTurnClientRequest {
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

export interface EvaluateClientRequest {
  mode: "creativity" | "leadership" | "elimination" | "deception";
  promptTitle: string;
  promptContext: string;
  constraints?: string[];
  submission: string;
}

export interface DebriefClientRequest {
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  calibrationDeltas: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  weaknessSignals: WeaknessSignal[];
  cast: CastMember[];
  highlights: string[];
  playerReceipts?: string[];
  calibrationHonor?: {
    accuracyPercent: number;
    honorTitle: string;
    biasProfile: string;
    verdictNote?: string;
  };
}

export interface ConfessionalClientRequest {
  trialId: string;
  trialTitle: string;
  playerHandle: string;
  rawScore: number;
  highlights: string[];
  weaknessNotes?: string[];
  cast: CastMember[];
}

export interface DossierChatClientRequest {
  targetSpeaker: "analyst" | "kira" | "devon" | "amara" | "toby";
  playerQuestion: string;
  contestantHandle: string;
  archetypeTitle: string;
  coreScores: Record<CoreSkillDomain, number>;
  dominantDomain: CoreSkillDomain;
  weakestDomain: CoreSkillDomain;
  receipts?: string[];
  cast?: CastMember[];
  history?: Array<{ speaker: string; message: string }>;
}

const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);
const RETRY_DELAY_MS = 400;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function postAiWithResilience<T extends { source: "ai" | "fallback" }>(
  endpoint: string,
  payload: unknown,
  timeoutMs: number,
  buildLocalFallback: () => T
): Promise<AiCallResult<T>> {
  let lastReason: "timeout" | "network" | "http_error" = "network";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (response.ok) {
        const data = (await response.json()) as T;
        if (data && typeof data === "object" && "source" in data) {
          if (data.source === "fallback") {
            return {
              data,
              degraded: true,
              degradedReason: "server_fallback",
            };
          }
          return { data, degraded: false };
        }
        lastReason = "http_error";
        break;
      }

      lastReason = "http_error";
      if (attempt === 0 && RETRYABLE_HTTP_STATUSES.has(response.status)) {
        await delay(RETRY_DELAY_MS);
        continue;
      }
      break;
    } catch (error) {
      clearTimeout(timer);
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || /abort/i.test(error.message));

      if (isAbort) {
        lastReason = "timeout";
        break;
      }

      lastReason = "network";
      if (attempt === 0) {
        await delay(RETRY_DELAY_MS);
        continue;
      }
      break;
    }
  }

  return {
    data: buildLocalFallback(),
    degraded: true,
    degradedReason: lastReason,
  };
}

export function requestCastTurn(
  params: CastTurnClientRequest
): Promise<AiCallResult<CastTurnResponse>> {
  return postAiWithResilience<CastTurnResponse>(
    "/api/ai/cast-turn",
    params,
    13500,
    () =>
      fallbackCastTurn({
        mode: params.mode,
        playerMessage: params.playerMessage,
        cast: params.cast,
        turnNumber: params.turnNumber,
        history: params.history,
        negotiationOfferPct: params.negotiationOfferPct,
        rivalWalkawayPct: params.rivalWalkawayPct,
        scapegoatId: params.scapegoatId,
        interrogatorId: params.interrogatorId,
      })
  );
}

export function requestEvaluation(
  params: EvaluateClientRequest
): Promise<AiCallResult<EvaluateResponse>> {
  return postAiWithResilience<EvaluateResponse>(
    "/api/ai/evaluate",
    params,
    13500,
    () =>
      fallbackEvaluate({
        mode: params.mode,
        submission: params.submission,
        constraints: params.constraints,
      })
  );
}

export function requestDebrief(
  params: DebriefClientRequest
): Promise<AiCallResult<DebriefResponse>> {
  return postAiWithResilience<DebriefResponse>(
    "/api/ai/debrief",
    params,
    16000,
    () =>
      fallbackDebrief({
        cast: params.cast,
        coreScores: params.coreScores,
        dominantDomain: params.dominantDomain,
        weakestDomain: params.weakestDomain,
        archetypeTitle: params.archetypeTitle,
      })
  );
}

export function requestConfessional(
  params: ConfessionalClientRequest
): Promise<AiCallResult<ConfessionalResponse>> {
  return postAiWithResilience<ConfessionalResponse>(
    "/api/ai/confessional",
    params,
    13500,
    () =>
      fallbackConfessional({
        trialId: params.trialId,
        trialTitle: params.trialTitle,
        playerHandle: params.playerHandle,
        rawScore: params.rawScore,
        highlights: params.highlights,
        weaknessNotes: params.weaknessNotes,
        cast: params.cast,
      })
  );
}

export function requestDossierChat(
  params: DossierChatClientRequest
): Promise<AiCallResult<DossierChatResponse>> {
  return postAiWithResilience<DossierChatResponse>(
    "/api/ai/dossier-chat",
    params,
    13500,
    () =>
      fallbackDossierChat({
        targetSpeaker: params.targetSpeaker,
        playerQuestion: params.playerQuestion,
        contestantHandle: params.contestantHandle,
        archetypeTitle: params.archetypeTitle,
        coreScores: params.coreScores,
        dominantDomain: params.dominantDomain,
        weakestDomain: params.weakestDomain,
        receipts: params.receipts,
        cast: params.cast,
        history: params.history,
      })
  );
}
