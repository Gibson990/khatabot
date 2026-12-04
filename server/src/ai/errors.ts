export type AiErrorCode =
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "INVALID_OUTPUT"
  | "NOT_A_BILL"
  | "AI_ERROR";

/** Typed error surfaced by the AI extraction and drafting layer. */
export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly statusCode: number;

  constructor(code: AiErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = "AiError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/** Maps unknown SDK/network errors into safe, user-facing AiError values without leaking secrets. */
export function classifyAiError(err: unknown): AiError {
  if (err instanceof AiError) {
    return err;
  }

  const record =
    typeof err === "object" && err !== null
      ? (err as Record<string, unknown>)
      : undefined;
  const status = typeof record?.status === "number" ? record.status : undefined;
  const code = record?.code;
  const rawMessage =
    err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = rawMessage.toLowerCase();

  if (
    status === 429 ||
    code === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota")
  ) {
    return new AiError(
      "RATE_LIMITED",
      "Live reading is busy, try the demo bill",
      429
    );
  }

  if (
    (err instanceof Error && err.name === "AbortError") ||
    code === "ETIMEDOUT" ||
    lower.includes("timeout") ||
    lower.includes("timed out")
  ) {
    return new AiError(
      "TIMEOUT",
      "Live reading timed out, please retry or try the demo bill",
      504
    );
  }

  if (
    status === 503 ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand")
  ) {
    return new AiError(
      "AI_ERROR",
      "Live AI service is temporarily busy (503), please retry or try the demo bill",
      503
    );
  }

  return new AiError(
    "AI_ERROR",
    "Could not reach live AI reader right now, please retry or try the demo bill",
    502
  );
}
