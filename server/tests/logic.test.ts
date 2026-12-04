import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildReorder,
  compareToHistory,
  normalizeName,
  summarizeBillAttention
} from "../src/logic/index.js";
import type { Bill } from "../src/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../data");

function loadBill(rel: string): Bill {
  return JSON.parse(readFileSync(path.join(dataDir, rel), "utf-8")) as Bill;
}

function loadHistory(): Bill[] {
  return JSON.parse(readFileSync(path.join(dataDir, "history.json"), "utf-8")) as Bill[];
}

function makeBill(date: string, items: Bill["items"]): Bill {
  return { supplier: "Sharma Wholesale", date, items };
}

describe("normalizeName", () => {
  it("unifies case, whitespace, spelling variants, and unit variants", () => {
    expect(normalizeName("  Aata  ")).toBe("atta");
    expect(normalizeName("Atta")).toBe("atta");
    expect(normalizeName("Atta (Whole Wheat)")).toBe("atta");

    expect(normalizeName("Atta 5kg")).toBe("atta 5 kg");
    expect(normalizeName("atta   5 kg")).toBe("atta 5 kg");
    expect(normalizeName("Sugar 500gm")).toBe("sugar 500 g");
    expect(normalizeName("Sugar 500 g")).toBe("sugar 500 g");
    expect(normalizeName("Mustard Oil 1ltr")).toBe("mustard oil 1 l");
    expect(normalizeName("Mustard Oil 1 L")).toBe("mustard oil 1 l");

    expect(normalizeName("Toor Daal")).toBe("toor dal");
    expect(normalizeName("Tur Dal")).toBe("toor dal");
    expect(normalizeName("Parle-G Biscuits")).toBe("parle g biscuits");
  });
});

describe("compareToHistory", () => {
  it("flags price_hike when unit_price is at least 5% above avg of last 3 bills", () => {
    const history = [
      makeBill("2026-11-01", [{ name: "Mustard Oil", qty: 10, unit: "L", unit_price: 100 }]),
      makeBill("2026-11-08", [{ name: "Mustard Oil", qty: 10, unit: "L", unit_price: 100 }]),
      makeBill("2026-11-15", [{ name: "Mustard Oil", qty: 10, unit: "L", unit_price: 100 }]),
      makeBill("2026-11-22", [{ name: "Mustard Oil", qty: 10, unit: "L", unit_price: 100 }])
    ];

    const hikeBill = makeBill("2026-11-29", [
      { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 105 }
    ]);
    const flags = compareToHistory(hikeBill, history);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.type).toBe("price_hike");
    expect(flags[0]?.detail).toContain("₹105");

    const okBill = makeBill("2026-11-29", [
      { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 104 }
    ]);
    expect(compareToHistory(okBill, history)).toEqual([]);
  });

  it("flags missing_usual when item appeared in >=3 of last 4 bills", () => {
    const history = [
      makeBill("2026-11-01", [
        { name: "Sugar", qty: 25, unit: "kg", unit_price: 42 },
        { name: "Ghee", qty: 5, unit: "L", unit_price: 540 }
      ]),
      makeBill("2026-11-08", [
        { name: "Sugar", qty: 25, unit: "kg", unit_price: 42 },
        { name: "Ghee", qty: 5, unit: "L", unit_price: 540 }
      ]),
      makeBill("2026-11-15", [
        { name: "Sugar", qty: 25, unit: "kg", unit_price: 42 }
      ]),
      makeBill("2026-11-22", [
        { name: "Atta", qty: 40, unit: "kg", unit_price: 36 }
      ])
    ];

    const current = makeBill("2026-11-29", [
      { name: "Atta", qty: 40, unit: "kg", unit_price: 36 }
    ]);

    const flags = compareToHistory(current, history);
    expect(flags.map((f) => `${f.type}:${f.item}`)).toEqual([
      "missing_usual:Sugar"
    ]);
  });

  it("flags low_stock when bill qty is well below usual qty", () => {
    const history = [
      makeBill("2026-11-08", [{ name: "Sugar", qty: 25, unit: "kg", unit_price: 42 }]),
      makeBill("2026-11-15", [{ name: "Sugar", qty: 30, unit: "kg", unit_price: 42 }]),
      makeBill("2026-11-22", [{ name: "Sugar", qty: 25, unit: "kg", unit_price: 42 }])
    ];

    const lowBill = makeBill("2026-11-29", [
      { name: "Sugar", qty: 5, unit: "kg", unit_price: 42 }
    ]);
    const flags = compareToHistory(lowBill, history);
    expect(flags).toHaveLength(1);
    expect(flags[0]?.type).toBe("low_stock");
    expect(flags[0]?.detail).toContain("5 kg");
    expect(flags[0]?.detail).toContain("₹");
  });

  it("handles edge cases: empty history, new item, unit/spelling variants, zero qty, duplicate items", () => {
    const sampleBill = makeBill("2026-12-01", [
      { name: "Aata", qty: 20, unit: "kgs", unit_price: 36 }
    ]);
    expect(compareToHistory(sampleBill, [])).toEqual([]);

    const history = [
      makeBill("2026-11-08", [{ name: "Atta (Whole Wheat)", qty: 40, unit: "kg", unit_price: 36 }]),
      makeBill("2026-11-15", [{ name: "Atta (Whole Wheat)", qty: 40, unit: "kg", unit_price: 36 }]),
      makeBill("2026-11-22", [{ name: "Atta (Whole Wheat)", qty: 40, unit: "kg", unit_price: 36 }])
    ];

    // Duplicate lines for Aata summing to 40 kg at 36/kg + a brand new item + a zero-qty item
    const edgeBill = makeBill("2026-11-29", [
      { name: "Aata", qty: 20, unit: "kgs", unit_price: 36 },
      { name: "Atta", qty: 20, unit: "kg", unit_price: 36 },
      { name: "Cashews", qty: 2, unit: "kg", unit_price: 780 }
    ]);
    expect(compareToHistory(edgeBill, history)).toEqual([]);

    // Zero qty for Atta triggers low_stock without NaN/price_hike
    const zeroQtyBill = makeBill("2026-11-29", [
      { name: "Aata", qty: 0, unit: "kg", unit_price: 50 }
    ]);
    const zeroFlags = compareToHistory(zeroQtyBill, history);
    expect(zeroFlags).toHaveLength(1);
    expect(zeroFlags[0]?.type).toBe("low_stock");
  });

  it("matches expected flags on synthetic history and sample bills", () => {
    const history = loadHistory();
    const bill1 = loadBill("sample-bills/bill1.json");
    const bill2 = loadBill("sample-bills/bill2.json");
    const bill3 = loadBill("sample-bills/bill3.json");

    const flags1 = compareToHistory(bill1, history);
    expect(flags1.some((f) => f.type === "price_hike" && f.item === "Mustard Oil")).toBe(true);
    expect(flags1.some((f) => f.type === "missing_usual" && f.item === "Sugar")).toBe(true);

    const flags2 = compareToHistory(bill2, history);
    expect(flags2.some((f) => f.type === "low_stock" && f.item === "Sugar")).toBe(true);
    expect(flags2.some((f) => f.type === "missing_usual" && f.item.includes("Atta"))).toBe(true);

    const flags3 = compareToHistory(bill3, history);
    expect(flags3.some((f) => f.type === "price_hike")).toBe(false);
    expect(flags3.some((f) => f.type === "missing_usual")).toBe(false);
  });
});

describe("buildReorder", () => {
  it("builds reorder items from missing_usual and low_stock using recent average qty", () => {
    const history = [
      makeBill("2026-11-08", [
        { name: "Sugar", qty: 20, unit: "kg", unit_price: 42 },
        { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 140 },
        { name: "Toor Dal", qty: 10, unit: "kg", unit_price: 130 }
      ]),
      makeBill("2026-11-15", [
        { name: "Sugar", qty: 30, unit: "kg", unit_price: 42 },
        { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 140 },
        { name: "Toor Dal", qty: 20, unit: "kg", unit_price: 130 }
      ]),
      makeBill("2026-11-22", [
        { name: "Sugar", qty: 25, unit: "kg", unit_price: 42 },
        { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 140 },
        { name: "Toor Dal", qty: 15, unit: "kg", unit_price: 130 }
      ])
    ];

    const current = makeBill("2026-11-29", [
      { name: "Mustard Oil", qty: 10, unit: "L", unit_price: 160 },
      { name: "Toor Dal", qty: 2, unit: "kg", unit_price: 130 }
    ]);

    const flags = compareToHistory(current, history);
    const reorder = buildReorder(current, history, flags);

    expect(reorder).toEqual([
      { item: "Toor Dal", qty: 15, unit: "kg" },
      { item: "Sugar", qty: 25, unit: "kg" }
    ]);
  });

  it("returns empty array when history or flags are empty", () => {
    const bill = makeBill("2026-11-29", [
      { name: "Sugar", qty: 10, unit: "kg", unit_price: 42 }
    ]);
    expect(buildReorder(bill, [], [])).toEqual([]);
    expect(
      buildReorder(bill, [bill], [
        { type: "price_hike", item: "Sugar", detail: "up 10%" }
      ])
    ).toEqual([]);
  });
});

describe("summarizeBillAttention", () => {
  it("counts items needing attention vs normal items for 10+ item bills", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({
      name: `Item ${i + 1}`,
      qty: 10,
      unit: "kg",
      unit_price: 50,
      ...(i === 2 ? { unreadable: true } : {})
    }));
    const bill = makeBill("2026-12-04", items);
    const flags = [
      { type: "price_hike" as const, item: "Item 1", detail: "up" },
      { type: "low_stock" as const, item: "Item 2", detail: "low" }
    ];

    expect(summarizeBillAttention(bill, flags)).toEqual({
      totalItems: 20,
      attentionCount: 3,
      normalCount: 17
    });
  });
});
