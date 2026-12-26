import { GoogleGenAI, type Schema } from "@google/genai";

export interface StructuredAiResult<T> {
  data: T;
  source: "ai";
  modelUsed: string;
}

const DEFAULT_PRIMARY_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_FALLBACK_MODEL = "gemini-3-flash-preview";

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

async function callSingleModel<T>(
  ai: GoogleGenAI,
  model: string,
  systemInstruction: string,
  prompt: string,
  schema: Schema,
  timeoutMs: number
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
        responseJsonSchema: schema,
        abortSignal: controller.signal,
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error(`Empty response from ${model}`);
    }
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateStructuredWithFailover<T>(params: {
  systemInstruction: string;
  prompt: string;
  schema: Schema;
  timeoutMs?: number;
}): Promise<StructuredAiResult<T> | null> {
  const ai = getClient();
  if (!ai) return null;

  const primary = process.env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const secondary = process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
  const models = primary === secondary ? [primary] : [primary, secondary];
  const timeoutMs = params.timeoutMs ?? 10000;

  for (const model of models) {
    try {
      const data = await callSingleModel<T>(
        ai,
        model,
        params.systemInstruction,
        params.prompt,
        params.schema,
        timeoutMs
      );
      return { data, source: "ai", modelUsed: model };
    } catch (error) {
      console.warn(`[CRUCIBLE AI] Model ${model} failed, trying fallback:`, error);
    }
  }

  return null;
}
