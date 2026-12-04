import type { Bill, Flag, ReorderItem } from "../types.js";
import { aggregateBillItems, sortBillsByDate } from "./compare.js";
import { normalizeName } from "./normalize.js";

const RECENT_WINDOW = 4;

/**
 * Builds a reorder list for items flagged as missing_usual or low_stock
 * using the average quantity from recent history bills.
 */
export function buildReorder(
  _bill: Bill,
  history: Bill[],
  flags: Flag[]
): ReorderItem[] {
  if (history.length === 0 || flags.length === 0) {
    return [];
  }

  const sortedHistory = sortBillsByDate(history);
  const historyByItem = new Map<string, { qty: number; unit: string; name: string }[]>();

  for (const pastBill of sortedHistory) {
    for (const item of aggregateBillItems(pastBill.items)) {
      if (item.qty <= 0) continue;
      const list = historyByItem.get(item.key) ?? [];
      list.push({ qty: item.qty, unit: item.unit, name: item.name });
      historyByItem.set(item.key, list);
    }
  }

  const reorder: ReorderItem[] = [];
  const seenKeys = new Set<string>();

  for (const flag of flags) {
    if (flag.type !== "missing_usual" && flag.type !== "low_stock") {
      continue;
    }

    const key = normalizeName(flag.item);
    if (!key || seenKeys.has(key)) continue;

    const entries = (historyByItem.get(key) ?? []).slice(-RECENT_WINDOW);
    if (entries.length === 0) continue;

    const avgQty =
      entries.reduce((sum, entry) => sum + entry.qty, 0) / entries.length;
    const roundedQty =
      avgQty < 1 ? Number(avgQty.toFixed(1)) : Math.max(1, Math.round(avgQty));

    seenKeys.add(key);
    reorder.push({
      item: flag.item,
      qty: roundedQty,
      unit: entries[entries.length - 1]!.unit
    });
  }

  return reorder;
}
