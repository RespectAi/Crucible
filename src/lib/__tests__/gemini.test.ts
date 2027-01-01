import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Type } from "@google/genai";

const generateContentMock = vi.fn();

vi.mock("@google/genai", async () => {
  const actual = await vi.importActual<typeof import("@google/genai")>(
    "@google/genai"
  );
  class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
    };
  }
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import {
  generateStructuredWithFailover,
  resetGeminiCircuitBreakers,
} from "../ai/gemini";

describe("Gemini SDK contract & circuit breaker hardening", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalPrimary = process.env.GEMINI_MODEL;
  const originalFallback = process.env.GEMINI_FALLBACK_MODEL;

  beforeEach(() => {
    resetGeminiCircuitBreakers();
    generateContentMock.mockReset();
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "primary-test-model";
    process.env.GEMINI_FALLBACK_MODEL = "secondary-test-model";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalPrimary === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalPrimary;
    if (originalFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
    else process.env.GEMINI_FALLBACK_MODEL = originalFallback;
  });

  it("passes config.responseSchema (not responseJsonSchema) for @google/genai Type schemas", async () => {
    generateContentMock.mockResolvedValueOnce({ text: '{"ok":true}' });

    const schema = {
      type: Type.OBJECT,
      properties: { ok: { type: Type.BOOLEAN } },
      required: ["ok"],
    };

    const result = await generateStructuredWithFailover<{ ok: boolean }>({
      systemInstruction: "Test system instruction",
      prompt: "Test prompt",
      schema,
    });

    expect(result).toEqual({
      data: { ok: true },
      source: "ai",
      modelUsed: "primary-test-model",
    });
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArg = generateContentMock.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(callArg.config.responseSchema).toBe(schema);
    expect(callArg.config.responseJsonSchema).toBeUndefined();
  });

  it("opens the circuit breaker on primary after 3 consecutive HTTP 500 errors and routes call 4 straight to secondary", async () => {
    generateContentMock.mockImplementation(
      async (params: { model: string }) => {
        if (params.model === "primary-test-model") {
          throw Object.assign(new Error("INTERNAL server error"), {
            status: 500,
          });
        }
        return { text: '{"ok":true}' };
      }
    );

    const schema = {
      type: Type.OBJECT,
      properties: { ok: { type: Type.BOOLEAN } },
      required: ["ok"],
    };

    for (let i = 0; i < 3; i += 1) {
      const res = await generateStructuredWithFailover<{ ok: boolean }>({
        systemInstruction: "sys",
        prompt: "p",
        schema,
      });
      expect(res?.modelUsed).toBe("secondary-test-model");
    }

    const callsBeforeFourth = generateContentMock.mock.calls.length;
    const fourthRes = await generateStructuredWithFailover<{ ok: boolean }>({
      systemInstruction: "sys",
      prompt: "p",
      schema,
    });
    expect(fourthRes?.modelUsed).toBe("secondary-test-model");
    const callsOnFourth = generateContentMock.mock.calls.slice(callsBeforeFourth);
    expect(callsOnFourth).toHaveLength(1);
    expect((callsOnFourth[0][0] as { model: string }).model).toBe(
      "secondary-test-model"
    );
  });

  it("opens the circuit breaker on primary after 3 consecutive HTTP 404 errors and skips it on call 4", async () => {
    generateContentMock.mockImplementation(
      async (params: { model: string }) => {
        if (params.model === "primary-test-model") {
          throw new Error("404 NOT_FOUND: model retired");
        }
        return { text: '{"ok":true}' };
      }
    );

    const schema = {
      type: Type.OBJECT,
      properties: { ok: { type: Type.BOOLEAN } },
      required: ["ok"],
    };

    for (let i = 0; i < 3; i += 1) {
      const res = await generateStructuredWithFailover<{ ok: boolean }>({
        systemInstruction: "sys",
        prompt: "p",
        schema,
      });
      expect(res?.modelUsed).toBe("secondary-test-model");
    }

    const callsBeforeFourth = generateContentMock.mock.calls.length;
    const fourthRes = await generateStructuredWithFailover<{ ok: boolean }>({
      systemInstruction: "sys",
      prompt: "p",
      schema,
    });
    expect(fourthRes?.modelUsed).toBe("secondary-test-model");
    const callsOnFourth = generateContentMock.mock.calls.slice(callsBeforeFourth);
    expect(callsOnFourth).toHaveLength(1);
    expect((callsOnFourth[0][0] as { model: string }).model).toBe(
      "secondary-test-model"
    );
  });
});
