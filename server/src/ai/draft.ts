import type { ReorderItem } from "../types.js";
import {
  createGenAiClient,
  getGeminiModel,
  isDemoMode,
  withTimeout,
  type GenAiClient
} from "./client.js";
import { buildDemoDraft } from "./demo.js";
import { AiError, classifyAiError } from "./errors.js";

export interface DraftReorderOptions {
  timeoutMs?: number;
  client?: GenAiClient;
  forceDemo?: boolean;
}

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Generates a short polite Hinglish WhatsApp reorder message listing items
 * and quantities (never inventing prices), using a template in demo mode.
 */
export async function draftReorder(
  reorderList: ReorderItem[],
  supplierName: string,
  options: DraftReorderOptions = {}
): Promise<string> {
  if (
    options.forceDemo ||
    (!options.client && isDemoMode()) ||
    reorderList.length === 0
  ) {
    return buildDemoDraft(reorderList, supplierName);
  }

  const client = options.client ?? createGenAiClient();
  const model = getGeminiModel();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const itemsText = reorderList
    .map((entry) => `- ${entry.item}: ${entry.qty} ${entry.unit}`)
    .join("\n");

  const prompt = [
    `Write a short, polite Hinglish WhatsApp reorder message to supplier "${supplierName}".`,
    "List ONLY these items and quantities:",
    itemsText,
    "Rules: Do NOT mention or invent any prices or totals. Keep it concise and ready to copy-paste on WhatsApp."
  ].join("\n");

  try {
    const response = await withTimeout(
      client.generateContent({
        model,
        contents: [{ text: prompt }],
        config: {
          temperature: 0.3
        }
      }),
      timeoutMs
    );

    const text = response.text?.trim();
    if (!text) {
      throw new AiError(
        "INVALID_OUTPUT",
        "Model returned an empty reorder message",
        422
      );
    }
    return text;
  } catch (err) {
    throw classifyAiError(err);
  }
}
