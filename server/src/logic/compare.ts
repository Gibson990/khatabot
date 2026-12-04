import type { Bill, Flag, Item } from "../types.js";
import { normalizeName, normalizeUnit } from "./normalize.js";

export interface AggregatedItem {
  key: string;
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
  unreadable?: boolean;
}

const PRICE_HIKE_THRESHOLD = 1.05;
const LOW_STOCK_RATIO = 0.8;
const USUAL_MIN_COUNT = 3;
const USUAL_WINDOW = 4;
const PRICE_WINDOW = 3;

/** Merges duplicate line items inside a single bill by canonical item key. */
export function aggregateBillItems(items: Item[]): AggregatedItem[] {
  const grouped = new Map<
    string,
    {
      name: string;
      qty: number;
      unit: string;
      weightedTotal: number;
      fallbackPriceSum: number;
      lineCount: number;
      unreadable: boolean;
    }
  >();

  for (const item of items) {
    const key = normalizeName(item.name);
    if (!key) continue;

    const safeQty = Math.max(0, item.qty);
    const safePrice = Math.max(0, item.unit_price);
    const existing = grouped.get(key);

    if (!existing) {
      grouped.set(key, {
        name: item.name.trim(),
        qty: safeQty,
        unit: normalizeUnit(item.unit),
        weightedTotal: safeQty * safePrice,
        fallbackPriceSum: safePrice,
        lineCount: 1,
        unreadable: Boolean(item.unreadable)
      });
    } else {
      existing.qty += safeQty;
      existing.weightedTotal += safeQty * safePrice;
      existing.fallbackPriceSum += safePrice;
      existing.lineCount += 1;
      existing.unreadable = existing.unreadable || Boolean(item.unreadable);
    }
  }

  return Array.from(grouped.entries()).map(([key, entry]) => ({
    key,
    name: entry.name,
    qty: entry.qty,
    unit: entry.unit,
    unit_price:
      entry.qty > 0
        ? entry.weightedTotal / entry.qty
        : entry.fallbackPriceSum / entry.lineCount,
    ...(entry.unreadable ? { unreadable: true } : {})
  }));
}

/** Sorts history bills chronologically (oldest to newest) without mutating input. */
export function sortBillsByDate(history: Bill[]): Bill[] {
  return [...history].sort((a, b) => a.date.localeCompare(b.date));
}

function roundNum(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toFixed(1));
}

/**
 * Compares a current bill against historical bills and returns flags for
 * price hikes (>=5% over last 3 bills), missing usual items (>=3 of last 4),
 * and low stock quantities (below 80% of recent usual qty).
 */
export function compareToHistory(bill: Bill, history: Bill[]): Flag[] {
  if (history.length === 0) {
    return [];
  }

  const sortedHistory = sortBillsByDate(history);
  const aggregatedHistory = sortedHistory.map((h) => aggregateBillItems(h.items));
  const currentItems = aggregateBillItems(bill.items);
  const currentMap = new Map(currentItems.map((item) => [item.key, item]));

  const historyByItem = new Map<string, AggregatedItem[]>();
  for (const billItems of aggregatedHistory) {
    for (const item of billItems) {
      const list = historyByItem.get(item.key) ?? [];
      list.push(item);
      historyByItem.set(item.key, list);
    }
  }

  const flags: Flag[] = [];

  for (const current of currentItems) {
    if (current.unreadable) continue;
    const past = historyByItem.get(current.key);
    if (!past || past.length === 0) continue;

    // 1. Price hike vs average of last 3 history occurrences (skip zero-qty lines)
    if (current.qty > 0) {
      const lastPriceEntries = past.filter((p) => p.qty > 0).slice(-PRICE_WINDOW);
      if (lastPriceEntries.length > 0) {
        const avgPrice =
          lastPriceEntries.reduce((sum, p) => sum + p.unit_price, 0) /
          lastPriceEntries.length;

        if (avgPrice > 0 && current.unit_price >= avgPrice * PRICE_HIKE_THRESHOLD) {
          const pct = ((current.unit_price - avgPrice) / avgPrice) * 100;
          flags.push({
            type: "price_hike",
            item: current.name,
            detail: `₹${roundNum(current.unit_price)}/${current.unit} vs recent avg ₹${roundNum(avgPrice)}/${current.unit} (+${pct.toFixed(1)}%)`
          });
        }
      }
    }

    // 2. Low stock: usual qty per bill exceeds what this bill brings
    const recentQtyEntries = past.filter((p) => p.qty > 0).slice(-USUAL_WINDOW);
    if (recentQtyEntries.length > 0) {
      const usualQty =
        recentQtyEntries.reduce((sum, p) => sum + p.qty, 0) /
        recentQtyEntries.length;

      if (usualQty > 0 && current.qty < usualQty * LOW_STOCK_RATIO) {
        const shortfall = Math.max(0, usualQty - current.qty);
        const lastPrice = recentQtyEntries[recentQtyEntries.length - 1]!.unit_price;
        const estInr = Math.round(shortfall * lastPrice);
        const inrNote = estInr > 0 ? `, ~₹${estInr} at last rate` : "";
        flags.push({
          type: "low_stock",
          item: current.name,
          detail: `Brought ${roundNum(current.qty)} ${current.unit} vs usual ${roundNum(usualQty)} ${current.unit} (short ~${roundNum(shortfall)} ${current.unit}${inrNote})`
        });
      }
    }
  }

  // 3. Missing usual: appeared in at least 3 of the last 4 history bills
  const lastFourBills = aggregatedHistory.slice(-USUAL_WINDOW);
  const recentAppearance = new Map<
    string,
    { count: number; latest: AggregatedItem }
  >();

  for (const billItems of lastFourBills) {
    for (const item of billItems) {
      if (item.qty <= 0) continue;
      const entry = recentAppearance.get(item.key);
      if (!entry) {
        recentAppearance.set(item.key, { count: 1, latest: item });
      } else {
        entry.count += 1;
        entry.latest = item;
      }
    }
  }

  for (const [key, entry] of recentAppearance.entries()) {
    if (entry.count >= USUAL_MIN_COUNT && !currentMap.has(key)) {
      const past = historyByItem.get(key) ?? [entry.latest];
      const recentQtyEntries = past.filter((p) => p.qty > 0).slice(-USUAL_WINDOW);
      const usualQty =
        recentQtyEntries.reduce((sum, p) => sum + p.qty, 0) /
        recentQtyEntries.length;
      const estInr = Math.round(usualQty * entry.latest.unit_price);
      const inrNote = estInr > 0 ? ` (~₹${estInr} usual order)` : "";

      flags.push({
        type: "missing_usual",
        item: entry.latest.name,
        detail: `Ordered in ${entry.count} of last ${lastFourBills.length} bills (usual ~${roundNum(usualQty)} ${entry.latest.unit})${inrNote}`
      });
    }
  }

  return flags;
}
