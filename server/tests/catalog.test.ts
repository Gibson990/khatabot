import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CatalogGateway,
  LocalCatalogSource,
  UnmatchedTracker,
  type CatalogSource
} from "../src/catalog/index.js";

const tempDirs: string[] = [];

function createTempUnmatchedPath(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "khatabot-unmatched-"));
  tempDirs.push(dir);
  return path.join(dir, "unmatched.json");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("LocalCatalogSource and matching", () => {
  it("finds cheaper exact and fuzzy matches below maxPrice and labels synthetic data", async () => {
    const source = new LocalCatalogSource();

    const exact = await source.search({ item: "Mustard Oil", maxPrice: 163 });
    expect(exact.matched).toBe(true);
    expect(exact.confidence).toBe("exact");
    expect(exact.label).toBe("Test catalog, synthetic data");
    expect(exact.matches.length).toBeGreaterThanOrEqual(2);
    expect(exact.matches.every((m) => m.price < 163)).toBe(true);
    expect(exact.matches[0]?.savingsPerUnit).toBeGreaterThan(0);

    const fuzzy = await source.search({ item: "Kachi Ghani Mustard", maxPrice: 160 });
    expect(fuzzy.matched).toBe(true);
    expect(fuzzy.confidence).toBe("fuzzy");
    expect(fuzzy.matches.every((m) => m.name.toLowerCase().includes("mustard"))).toBe(true);

    const category = await source.search({ item: "cooking oil", maxPrice: 150 });
    expect(category.matched).toBe(true);
    expect(category.confidence).toBe("category");
  });

  it("never invents matches for unknown or conflicting items", async () => {
    const source = new LocalCatalogSource();

    const unknown = await source.search({ item: "Dragon Fruit", maxPrice: 200 });
    expect(unknown.matched).toBe(false);
    expect(unknown.confidence).toBe("none");
    expect(unknown.matches).toEqual([]);

    const conflict = await source.search({ item: "Coconut Oil", maxPrice: 200 });
    expect(conflict.matched).toBe(false);
    expect(conflict.confidence).toBe("none");
  });

  it("enforces unit equality and converts ml/L and g/kg properly instead of comparing raw prices", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "khatabot-unit-catalog-"));
    tempDirs.push(dir);
    const catalogFile = path.join(dir, "catalog.json");
    writeFileSync(
      catalogFile,
      JSON.stringify([
        {
          id: "u-ml",
          name: "Mustard Oil",
          brand: "Mini Pack",
          category: "oils",
          unit: "ml",
          price: 0.14,
          supplier: "Mini Depot",
          imageUrl: "/catalog/mustard-oil.svg",
          link: "#u-ml"
        },
        {
          id: "u-pack",
          name: "Sugar",
          brand: "Boxed",
          category: "staples",
          unit: "pack",
          price: 20,
          supplier: "Pack Depot",
          imageUrl: "/catalog/sugar.svg",
          link: "#u-pack"
        },
        {
          id: "u-g",
          name: "Sugar",
          brand: "Gram Bulk",
          category: "staples",
          unit: "g",
          price: 0.039,
          supplier: "Gram Depot",
          imageUrl: "/catalog/sugar.svg",
          link: "#u-g"
        }
      ]),
      "utf-8"
    );

    const source = new LocalCatalogSource(catalogFile);

    // ml -> L conversion: 0.14/ml = 140/L vs billed 163/L -> saves Rs 23 per L
    const oilRes = await source.search({
      item: "Mustard Oil",
      unit: "L",
      maxPrice: 163
    });
    expect(oilRes.matched).toBe(true);
    expect(oilRes.matches).toHaveLength(1);
    expect(oilRes.matches[0]?.price).toBe(140);
    expect(oilRes.matches[0]?.unit).toBe("l");
    expect(oilRes.matches[0]?.savingsPerUnit).toBe(23);

    // Incompatible unit ("pack" vs "kg") excluded; "g" converts (0.039/g = 39/kg vs 42/kg)
    const sugarRes = await source.search({
      item: "Sugar",
      unit: "kg",
      maxPrice: 42
    });
    expect(sugarRes.matches).toHaveLength(1);
    expect(sugarRes.matches[0]?.supplier).toBe("Gram Depot");
    expect(sugarRes.matches[0]?.price).toBe(39);
    expect(sugarRes.matches[0]?.savingsPerUnit).toBe(3);

    // Query in incompatible unit ("piece") yields no comparable savings
    const pieceRes = await source.search({
      item: "Sugar",
      unit: "piece",
      maxPrice: 42
    });
    expect(pieceRes.matched).toBe(true);
    expect(pieceRes.matches).toEqual([]);
  });
});

describe("CatalogGateway gates and UnmatchedTracker", () => {
  it("enforces allowedSources allowlist, per-bill cap, daily cap, and logs source results", async () => {
    const local = new LocalCatalogSource();
    const blockedSource: CatalogSource = {
      id: "untrusted-external",
      label: "Blocked Source",
      search: vi.fn().mockResolvedValue({
        sourceId: "untrusted-external",
        label: "Blocked Source",
        matched: true,
        confidence: "exact",
        matches: []
      })
    };

    const gateway = new CatalogGateway({
      sources: [local, blockedSource],
      allowedSources: ["local-test-catalog"],
      perBillCap: 2,
      dailyCap: 3
    });

    const budget = gateway.createBillBudget();
    const first = await gateway.search({ item: "Mustard Oil", maxPrice: 163 }, budget);
    expect(first.matched).toBe(true);
    expect(first.sourceLogs).toHaveLength(1);
    expect(first.sourceLogs[0]?.sourceId).toBe("local-test-catalog");
    expect(blockedSource.search).not.toHaveBeenCalled();

    const second = await gateway.search({ item: "Sugar", maxPrice: 50 }, budget);
    expect(second.matched).toBe(true);

    const thirdPerBill = await gateway.search({ item: "Toor Dal", maxPrice: 150 }, budget);
    expect(thirdPerBill.capReached).toBe(true);

    // Daily cap (3) allows 1 more fresh search, then blocks the 4th
    const fourth = await gateway.search({ item: "Sugar", maxPrice: 50 });
    expect(fourth.matched).toBe(true);
    const fifthDaily = await gateway.search({ item: "Sugar", maxPrice: 50 });
    expect(fifthDaily.capReached).toBe(true);
  });

  it("tracks unmatched items once per bill and marks repeated misses in unmatched.json", () => {
    const filePath = createTempUnmatchedPath();
    const tracker = new UnmatchedTracker(filePath);

    const bill1Hints = tracker.recordUnmatchedForBill([
      "Dragon Fruit",
      "dragon fruit",
      "Avocado"
    ]);
    expect(bill1Hints).toEqual([
      { item: "Dragon Fruit", count: 1, repeated: false },
      { item: "Avocado", count: 1, repeated: false }
    ]);

    const bill2Hints = tracker.recordUnmatchedForBill(["Dragon Fruit"]);
    expect(bill2Hints).toEqual([
      { item: "Dragon Fruit", count: 2, repeated: true }
    ]);

    const saved = JSON.parse(readFileSync(filePath, "utf-8")) as Record<
      string,
      { count: number }
    >;
    expect(saved["dragon fruit"]?.count).toBe(2);
    expect(saved["avocado"]?.count).toBe(1);
  });
});
