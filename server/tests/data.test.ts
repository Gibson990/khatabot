import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BillSchema } from "../src/schemas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../data");

function loadJson(relativePath: string): unknown {
  const fullPath = path.join(dataDir, relativePath);
  return JSON.parse(readFileSync(fullPath, "utf-8"));
}

describe("synthetic bill data", () => {
  it("validates history.json against BillSchema and dataset rules", () => {
    const raw = loadJson("history.json");
    const bills = z.array(BillSchema).length(7).parse(raw);

    for (const bill of bills) {
      expect(bill.supplier).toBe("Sharma Wholesale");
    }

    const distinctItems = new Set(bills.flatMap((b) => b.items.map((i) => i.name)));
    expect(distinctItems.size).toBe(25);

    const sugarCount = bills.filter((b) => b.items.some((i) => i.name === "Sugar")).length;
    expect(sugarCount).toBe(6);

    const oilPrices = bills.map(
      (b) => b.items.find((i) => i.name === "Mustard Oil")?.unit_price
    );
    expect(oilPrices.every((p) => typeof p === "number")).toBe(true);
    const prevAvg =
      oilPrices.slice(0, 6).reduce((sum, p) => sum + (p ?? 0), 0) / 6;
    const latest = oilPrices[6]!;
    const pctChange = ((latest - prevAvg) / prevAvg) * 100;
    expect(pctChange).toBeGreaterThan(7);
    expect(pctChange).toBeLessThan(9);
  });

  it("validates sample bills against BillSchema", () => {
    const bill1 = BillSchema.parse(loadJson("sample-bills/bill1.json"));
    const bill2 = BillSchema.parse(loadJson("sample-bills/bill2.json"));
    const bill3 = BillSchema.parse(loadJson("sample-bills/bill3.json"));

    expect(bill1.items.some((i) => i.name === "Sugar")).toBe(false);
    expect(bill1.items.find((i) => i.name === "Mustard Oil")?.unit_price).toBeGreaterThan(151);

    expect(bill2.items.find((i) => i.name === "Sugar")?.qty).toBeLessThan(5);
    expect(bill3.items.length).toBeGreaterThanOrEqual(10);
  });
});
