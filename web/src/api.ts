import type { BotMessage } from "../../server/src/messages";
import type {
  AlternativeLookup,
  Bill,
  BillSummary,
  Flag,
  ReorderItem,
  UnmatchedItemHint
} from "../../server/src/types";

export type SampleKey = "bill1" | "bill2" | "bill3" | "blurry-bill";

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

export interface HealthStatus {
  ok: boolean;
  demoMode?: boolean;
}

export interface AnalyzeResponse {
  flags: Flag[];
  reorder: ReorderItem[];
  alternatives?: AlternativeLookup[];
  unmatched?: UnmatchedItemHint[];
  summary?: BillSummary;
  botMessages?: BotMessage[];
}

export interface DraftResponse {
  message: string;
  botMessages?: BotMessage[];
}

export interface ExtractResponse {
  bill: Bill;
  demoNotice?: string;
}

const TINY_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0,
  0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120,
  156, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0, 24, 221, 141, 176, 0, 0, 0, 0, 73,
  69, 78, 68, 174, 66, 96, 130
]);

export async function fetchSampleBillFile(
  sampleKey: SampleKey
): Promise<{ file: File; previewUrl: string }> {
  const previewUrl = `/samples/${sampleKey}.png`;
  try {
    const res = await fetch(previewUrl);
    if (res.ok) {
      const blob = await res.blob();
      return {
        file: new File([blob], `${sampleKey}.png`, { type: "image/png" }),
        previewUrl
      };
    }
  } catch {
    // Fallback to tiny valid PNG bytes if offline fetch of static asset fails
  }
  const blob = new Blob([TINY_PNG_BYTES], { type: "image/png" });
  return {
    file: new File([blob], `${sampleKey}.png`, { type: "image/png" }),
    previewUrl
  };
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new ApiClientError(
      "Server returned an unreadable response.",
      "BAD_RESPONSE",
      res.status
    );
  }

  if (!res.ok) {
    const errObj = (data ?? {}) as { error?: string; code?: string };
    throw new ApiClientError(
      errObj.error ?? "Request failed",
      errObj.code ?? "REQUEST_FAILED",
      res.status
    );
  }

  return data as T;
}

async function safeFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch {
    throw new ApiClientError(
      "KhataBot server looks offline. Make sure the backend is running and retry.",
      "OFFLINE",
      0
    );
  }
}

export async function checkHealth(): Promise<HealthStatus> {
  const res = await safeFetch("/api/health");
  return parseJsonOrThrow<HealthStatus>(res);
}

export async function extractBillImage(
  file: File,
  sampleHint?: string
): Promise<ExtractResponse> {
  const form = new FormData();
  form.append("image", file);
  if (sampleHint) {
    form.append("sample", sampleHint);
  }
  const res = await safeFetch("/api/extract", {
    method: "POST",
    body: form
  });
  const data = await parseJsonOrThrow<Bill & { demoNotice?: string }>(res);
  const { demoNotice, ...bill } = data;
  return { bill, demoNotice };
}

export async function analyzeBill(bill: Bill): Promise<AnalyzeResponse> {
  const res = await safeFetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bill)
  });
  return parseJsonOrThrow<AnalyzeResponse>(res);
}

export async function draftReorderMessage(
  reorder: ReorderItem[],
  supplier: string,
  canned = false
): Promise<string> {
  const res = await safeFetch("/api/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reorder, supplier, ...(canned ? { canned: true } : {}) })
  });
  const data = await parseJsonOrThrow<{ message: string }>(res);
  return data.message;
}
