import { Type } from "@google/genai";
import { BillSchema } from "../schemas.js";
import type { Bill } from "../types.js";
import {
  createGenAiClient,
  getGeminiModel,
  isDemoMode,
  withTimeout,
  type GenAiClient
} from "./client.js";
import { loadSampleBill } from "./demo.js";
import { AiError, classifyAiError } from "./errors.js";

export interface ExtractBillOptions {
  filenameHint?: string;
  timeoutMs?: number;
  client?: GenAiClient;
  forceSample?: boolean;
}

const DEFAULT_TIMEOUT_MS = 25_000;

const BILL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    is_bill: {
      type: Type.BOOLEAN,
      description:
        "true if the image is a readable supplier bill or invoice, false otherwise"
    },
    supplier: { type: Type.STRING },
    date: { type: Type.STRING, description: "Bill date in YYYY-MM-DD format" },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          qty: { type: Type.NUMBER },
          unit: { type: Type.STRING },
          unit_price: { type: Type.NUMBER },
          unreadable: {
            type: Type.BOOLEAN,
            description:
              "true when the row's quantity or unit_price is blurry, smudged, or illegible"
          }
        },
        required: ["name", "qty", "unit", "unit_price", "unreadable"]
      }
    }
  },
  required: ["is_bill", "supplier", "date", "items"]
};

const EXTRACTION_PROMPT = [
  "Extract the line items from this Indian kirana supplier bill photo.",
  "Hindi or Hinglish item names are allowed.",
  "First set is_bill=true if the image is a supplier bill/invoice, or is_bill=false with items=[] if it is NOT a bill (for example scenery, a photo of an object, blank page, or completely illegible).",
  "For each bill row: if the quantity or price is blurry, smudged, or unreadable, set unreadable=true, qty=0, and unit_price=0 — NEVER guess or invent numbers.",
  "Return ONLY valid JSON matching the schema with supplier, date (YYYY-MM-DD), and items."
].join(" ");

function stripCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function parseBillResponse(rawText: string | undefined): Bill {
  if (!rawText) {
    throw new AiError(
      "INVALID_OUTPUT",
      "Model returned an empty response while reading the bill",
      422
    );
  }
  const cleaned = stripCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AiError(
      "INVALID_OUTPUT",
      "Model returned invalid JSON while reading the bill",
      422
    );
  }
  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (
      obj.is_bill === false ||
      (Array.isArray(obj.items) && obj.items.length === 0)
    ) {
      throw new AiError(
        "NOT_A_BILL",
        "This does not look like a readable supplier bill. Please upload a clear bill photo or try a sample bill.",
        422
      );
    }
    if (typeof obj.supplier !== "string" || !obj.supplier.trim()) {
      obj.supplier = "Sharma Wholesale";
    } else {
      obj.supplier = obj.supplier.trim();
    }
    if (typeof obj.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(obj.date)) {
      obj.date = new Date().toISOString().slice(0, 10);
    }
    if (Array.isArray(obj.items)) {
      obj.items = obj.items.map((rawItem) => {
        if (typeof rawItem !== "object" || rawItem === null) return rawItem;
        const row = { ...(rawItem as Record<string, unknown>) };
        if (row.unreadable === true) {
          row.qty = typeof row.qty === "number" && Number.isFinite(row.qty) ? row.qty : 0;
          row.unit_price =
            typeof row.unit_price === "number" && Number.isFinite(row.unit_price)
              ? row.unit_price
              : 0;
          if (typeof row.unit !== "string" || !row.unit.trim()) {
            row.unit = "unit";
          }
        }
        return row;
      });
    }
  }
  const validated = BillSchema.safeParse(parsed);
  if (!validated.success) {
    throw new AiError(
      "INVALID_OUTPUT",
      "Model output did not match expected bill format",
      422
    );
  }
  const { items, supplier, date } = validated.data;
  return { supplier, date, items };
}

/**
 * Extracts structured bill items from a supplier bill image using Gemini,
 * or returns a synthetic sample bill in demo mode. Retries once on invalid JSON/schema.
 */
export async function extractBill(
  imageBuffer: Buffer,
  mimeType: string,
  options: ExtractBillOptions = {}
): Promise<Bill> {
  if (options.forceSample || (!options.client && isDemoMode())) {
    return loadSampleBill(options.filenameHint);
  }

  const client = options.client ?? createGenAiClient();
  const model = getGeminiModel();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const base64Image = imageBuffer.toString("base64");

  let lastInvalidError: AiError | undefined;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await withTimeout(
        client.generateContent({
          model,
          contents: [
            {
              inlineData: {
                mimeType,
                data: base64Image
              }
            },
            { text: EXTRACTION_PROMPT }
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: BILL_RESPONSE_SCHEMA,
            temperature: 0.1
          }
        }),
        timeoutMs
      );

      return parseBillResponse(response.text);
    } catch (err) {
      if (err instanceof AiError && err.code === "INVALID_OUTPUT") {
        lastInvalidError = err;
        continue;
      }
      throw classifyAiError(err);
    }
  }

  throw (
    lastInvalidError ??
    new AiError(
      "INVALID_OUTPUT",
      "Model failed to extract a valid bill after retry",
      422
    )
  );
}
