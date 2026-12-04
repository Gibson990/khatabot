import { GoogleGenAI } from "@google/genai";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface GenAiGenerateParams {
  model: string;
  contents: unknown;
  config?: Record<string, unknown>;
}

export interface GenAiClient {
  generateContent(params: GenAiGenerateParams): Promise<{ text?: string }>;
}

/** Returns true unless DEMO_MODE is explicitly "0" and a GEMINI_API_KEY is present. */
export function isDemoMode(): boolean {
  const flag = process.env.DEMO_MODE?.trim();
  const key = process.env.GEMINI_API_KEY?.trim();
  return flag !== "0" || !key;
}

/** Returns the configured Gemini model ID, defaulting to Gemini 3.5 Flash-Lite. */
export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

/** Creates a thin wrapper around the official Google Gen AI SDK client. */
export function createGenAiClient(apiKey?: string): GenAiClient {
  const resolvedKey = apiKey ?? process.env.GEMINI_API_KEY?.trim();
  if (!resolvedKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }
  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  return {
    async generateContent(params) {
      const response = await ai.models.generateContent(params as never);
      return { text: response.text };
    }
  };
}

/** Runs a promise with a strict timeout guard, clearing the timer when settled. */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Request timed out after ${timeoutMs}ms`);
          err.name = "AbortError";
          reject(err);
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
