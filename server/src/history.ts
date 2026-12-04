import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { BillSchema } from "./schemas.js";
import type { Bill } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultHistoryPath = path.resolve(__dirname, "../../data/history.json");

/** Loads and validates synthetic historical bills from disk. */
export function loadHistory(filePath = defaultHistoryPath): Bill[] {
  const raw = JSON.parse(readFileSync(filePath, "utf-8"));
  return z.array(BillSchema).parse(raw);
}
