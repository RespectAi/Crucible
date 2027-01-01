import { GoogleGenAI, type Schema } from "@google/genai";

export interface StructuredAiResult<T> {
  data: T;
  source: "ai";
  modelUsed: string;
}

const DEFAULT_PRIMARY_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-3-flash-preview";
const DEFAULT_TIMEOUT_MS = 5200;
const CIRCUIT_BREAKER_THRESHOLD = 3;
const CIRCUIT_BREAKER_OPEN_MS = 60_000;

let cachedKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;

interface ModelCircuitState {
  consecutiveTransientErrors: number;
  openUntil: number;
}

const modelCircuits = new Map<string, ModelCircuitState>();

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (cachedClient && cachedKey === apiKey) {
    return cachedClient;
  }
  cachedKey = apiKey;
  cachedClient = new GoogleGenAI({ apiKey });
  return cachedClient;
}

function stripCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function extractHttpStatus(error: unknown): number | null {
  if (typeof error === "object" && error !== null) {
    const errObj = error as {
      status?: unknown;
      statusCode?: unknown;
      code?: unknown;
      message?: unknown;
    };

    for (const candidate of [errObj.status, errObj.statusCode, errObj.code]) {
      if (typeof candidate === "number" && Number.isFinite(candidate)) {
        return candidate;
      }
    }

    if (typeof errObj.message === "string") {
      const msg = errObj.message;
      if (/API_KEY_INVALID|INVALID_ARGUMENT/i.test(msg)) return 400;
      if (/UNAUTHENTICATED/i.test(msg)) return 401;
      if (/PERMISSION_DENIED/i.test(msg)) return 403;
      if (/NOT_FOUND/i.test(msg)) return 404;
      if (/RESOURCE_EXHAUSTED|RATE_LIMIT/i.test(msg)) return 429;
      if (/INTERNAL/i.test(msg)) return 500;
      if (/UNAVAILABLE|OVERLOADED/i.test(msg)) return 503;
      if (/DEADLINE_EXCEEDED/i.test(msg)) return 504;

      const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
      if (statusMatch) {
        return Number(statusMatch[1]);
      }
    }
  }
  return null;
}

function isCircuitOpen(model: string): boolean {
  const state = modelCircuits.get(model);
  if (!state) return false;
  if (state.openUntil > Date.now()) {
    return true;
  }
  if (state.openUntil > 0 && state.openUntil <= Date.now()) {
    modelCircuits.delete(model);
  }
  return false;
}

function recordTransientError(model: string): void {
  const current = modelCircuits.get(model) ?? {
    consecutiveTransientErrors: 0,
    openUntil: 0,
  };
  const nextCount = current.consecutiveTransientErrors + 1;
  modelCircuits.set(model, {
    consecutiveTransientErrors: nextCount,
    openUntil:
      nextCount >= CIRCUIT_BREAKER_THRESHOLD
        ? Date.now() + CIRCUIT_BREAKER_OPEN_MS
        : 0,
  });
}

function recordModelSuccess(model: string): void {
  modelCircuits.delete(model);
}

export function resetGeminiCircuitBreakers(): void {
  modelCircuits.clear();
}

async function callSingleModel<T>(
  ai: GoogleGenAI,
  model: string,
  systemInstruction: string,
  prompt: string,
  schema: Schema,
  timeoutMs: number,
  validate?: (raw: unknown) => T | null
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Note: Omit deprecated sampling parameters (temperature/top_p/top_k) for Gemini 3.5+ compatibility
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: schema,
        abortSignal: controller.signal,
      },
    });

    const text = response.text;
    if (!text || !text.trim()) {
      throw new Error(`Empty response from ${model}`);
    }

    const cleaned = stripCodeFences(text);
    const parsed: unknown = JSON.parse(cleaned);

    if (validate) {
      const validated = validate(parsed);
      if (validated === null) {
        throw new Error(`Validation rejected malformed payload from ${model}`);
      }
      return validated;
    }

    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateStructuredWithFailover<T>(params: {
  systemInstruction: string;
  prompt: string;
  schema: Schema;
  timeoutMs?: number;
  validate?: (raw: unknown) => T | null;
}): Promise<StructuredAiResult<T> | null> {
  const ai = getClient();
  if (!ai) return null;

  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const secondary =
    process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
  const models = primary === secondary ? [primary] : [primary, secondary];
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  for (const model of models) {
    if (isCircuitOpen(model)) {
      console.warn(
        `[CRUCIBLE AI] Skipping model ${model} while circuit breaker is open.`
      );
      continue;
    }

    try {
      const data = await callSingleModel<T>(
        ai,
        model,
        params.systemInstruction,
        params.prompt,
        params.schema,
        timeoutMs,
        params.validate
      );
      recordModelSuccess(model);
      return { data, source: "ai", modelUsed: model };
    } catch (error) {
      const status = extractHttpStatus(error);
      if (status === 400 || status === 401 || status === 403) {
        console.warn(
          `[CRUCIBLE AI] Non-retryable HTTP ${status} from ${model}, aborting failover.`
        );
        return null;
      }

      const isTimeout =
        error instanceof Error &&
        (error.name === "AbortError" || /abort|timeout|timed out/i.test(error.message));

      if (status === 404 || status === 429 || (status !== null && status >= 500) || isTimeout) {
        recordTransientError(model);
      }

      console.warn(
        `[CRUCIBLE AI] Model ${model} failed, trying fallback:`,
        error
      );
    }
  }

  return null;
}
