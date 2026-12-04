export {
  DEFAULT_GEMINI_MODEL,
  createGenAiClient,
  getGeminiModel,
  isDemoMode,
  type GenAiClient
} from "./client.js";
export { buildDemoDraft, loadSampleBill, resolveSampleBillKey } from "./demo.js";
export { draftReorder, type DraftReorderOptions } from "./draft.js";
export { AiError, classifyAiError, type AiErrorCode } from "./errors.js";
export { extractBill, type ExtractBillOptions } from "./extract.js";
