import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BillSchema } from "../schemas.js";
import type { Bill, ReorderItem } from "../types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleBillsDir = path.resolve(__dirname, "../../../data/sample-bills");

/** Picks bill1, bill2, bill3, or blurry-bill from an optional filename hint (default bill1). */
export function resolveSampleBillKey(
  filenameHint?: string
): "bill1" | "bill2" | "bill3" | "blurry-bill" {
  if (filenameHint && /blurry/i.test(filenameHint)) {
    return "blurry-bill";
  }
  const match = filenameHint?.match(/bill\s*([123])|\b([123])\b/i);
  const num = match?.[1] ?? match?.[2];
  if (num === "2") return "bill2";
  if (num === "3") return "bill3";
  return "bill1";
}

/** Loads and validates a synthetic sample bill JSON for demo mode. */
export function loadSampleBill(filenameHint?: string): Bill {
  const key = resolveSampleBillKey(filenameHint);
  const raw = JSON.parse(
    readFileSync(path.join(sampleBillsDir, `${key}.json`), "utf-8")
  );
  return BillSchema.parse(raw);
}

/** Builds a deterministic polite Hinglish WhatsApp reorder draft for demo mode. */
export function buildDemoDraft(
  reorderList: ReorderItem[],
  supplierName: string
): string {
  const cleanSupplier = supplierName.trim() || "Supplier";
  if (reorderList.length === 0) {
    return `Namaste ${cleanSupplier} ji, is hafte ka bill check ho gaya hai — sab regular items stock mein hain. Agla order zaroorat par bhejenge. Dhanyawad!`;
  }

  const lines = reorderList.map(
    (entry) => `- ${entry.item}: ${entry.qty} ${entry.unit}`
  );
  return [
    `Namaste ${cleanSupplier} ji,`,
    "Agle stock ke liye yeh items reorder karne hain:",
    ...lines,
    "",
    "Please availability aur delivery time confirm kar dein. Dhanyawad!"
  ].join("\n");
}
