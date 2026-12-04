import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { normalizeUnit } from "../logic/normalize.js";
import type { CatalogAlternative } from "../types.js";
import { matchCatalogEntries } from "./match.js";
import type {
  CatalogEntry,
  CatalogSearchQuery,
  CatalogSearchResult,
  CatalogSource
} from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localDataPath = path.resolve(__dirname, "../data/catalog.json");
const defaultCatalogPath = existsSync(localDataPath)
  ? localDataPath
  : path.resolve(__dirname, "../../src/data/catalog.json");

const CatalogEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  brand: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  price: z.number().positive(),
  supplier: z.string().min(1),
  imageUrl: z.string().min(1),
  link: z.string().min(1)
});

const MAX_RESULTS = 3;

/**
 * Converts an entry's unit price into the target billed unit when units are
 * identical or cleanly convertible (ml <-> l, g <-> kg). Returns null for
 * incompatible units so raw prices are never compared across mismatched units.
 */
export function convertPriceToUnit(
  price: number,
  fromUnit: string,
  targetUnit: string
): number | null {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(targetUnit);
  if (!from || !to) return null;
  if (from === to) return price;
  if (from === "ml" && to === "l") return Number((price * 1000).toFixed(2));
  if (from === "l" && to === "ml") return Number((price / 1000).toFixed(4));
  if (from === "g" && to === "kg") return Number((price * 1000).toFixed(2));
  if (from === "kg" && to === "g") return Number((price / 1000).toFixed(4));
  return null;
}

/**
 * Local read-only CatalogSource backed by the synthetic grocery catalog.json.
 * All entries are invented test data ("Test catalog, synthetic data").
 */
export class LocalCatalogSource implements CatalogSource {
  readonly id = "local-test-catalog";
  readonly label = "Test catalog, synthetic data";
  private readonly entries: CatalogEntry[];

  constructor(catalogPath = defaultCatalogPath) {
    const raw = JSON.parse(readFileSync(catalogPath, "utf-8"));
    this.entries = z.array(CatalogEntrySchema).parse(raw);
  }

  async search(query: CatalogSearchQuery): Promise<CatalogSearchResult> {
    const { confidence, entries } = matchCatalogEntries(
      query.item,
      this.entries,
      query.category
    );

    if (confidence === "none" || entries.length === 0) {
      return {
        sourceId: this.id,
        label: this.label,
        matched: false,
        confidence: "none",
        matches: []
      };
    }

    const targetUnit = query.unit?.trim();
    const maxPrice = query.maxPrice;
    const hasMaxPrice = typeof maxPrice === "number" && Number.isFinite(maxPrice);

    const compatible: Array<{ entry: CatalogEntry; comparablePrice: number }> = [];
    for (const entry of entries) {
      if (targetUnit) {
        const converted = convertPriceToUnit(entry.price, entry.unit, targetUnit);
        if (converted === null) continue;
        if (!hasMaxPrice || converted < maxPrice) {
          compatible.push({ entry, comparablePrice: converted });
        }
      } else {
        if (!hasMaxPrice || entry.price < maxPrice) {
          compatible.push({ entry, comparablePrice: entry.price });
        }
      }
    }

    const sorted = compatible
      .sort((a, b) => a.comparablePrice - b.comparablePrice)
      .slice(0, MAX_RESULTS);

    const matches: CatalogAlternative[] = sorted.map(({ entry, comparablePrice }) => {
      const displayUnit =
        targetUnit && normalizeUnit(entry.unit) !== normalizeUnit(targetUnit)
          ? normalizeUnit(targetUnit)
          : entry.unit;
      const displayPrice =
        targetUnit && normalizeUnit(entry.unit) !== normalizeUnit(targetUnit)
          ? comparablePrice
          : entry.price;

      return {
        name: entry.name,
        brand: entry.brand,
        category: entry.category,
        unit: displayUnit,
        price: displayPrice,
        supplier: entry.supplier,
        imageUrl: entry.imageUrl,
        link: entry.link,
        source: this.label,
        confidence,
        ...(hasMaxPrice
          ? { savingsPerUnit: Number((maxPrice - comparablePrice).toFixed(2)) }
          : {})
      };
    });

    return {
      sourceId: this.id,
      label: this.label,
      matched: true,
      confidence,
      matches
    };
  }
}
