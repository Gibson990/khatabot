import type { Bill, BillSummary, Flag } from "../types.js";
import { aggregateBillItems } from "./compare.js";
import { normalizeName } from "./normalize.js";

/**
 * Summarizes how many items need shopkeeper attention (flagged price hikes,
 * low stock, unreadable rows, or missing usual items) vs normal billed items.
 */
export function summarizeBillAttention(bill: Bill, flags: Flag[]): BillSummary {
  const billItems = aggregateBillItems(bill.items);
  const flaggedOnBillKeys = new Set<string>();

  for (const item of billItems) {
    if (item.unreadable) {
      flaggedOnBillKeys.add(item.key);
    }
  }

  let missingCount = 0;
  for (const flag of flags) {
    if (flag.type === "missing_usual") {
      missingCount += 1;
    } else {
      const key = normalizeName(flag.item);
      if (key) flaggedOnBillKeys.add(key);
    }
  }

  return {
    totalItems: billItems.length,
    attentionCount: flaggedOnBillKeys.size + missingCount,
    normalCount: Math.max(0, billItems.length - flaggedOnBillKeys.size)
  };
}
