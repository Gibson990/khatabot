import { normalizeName } from "../logic/normalize.js";
import type { MatchConfidence } from "../types.js";
import type { CatalogEntry } from "./types.js";

const GENERIC_TOKENS = new Set([
  "oil",
  "powder",
  "dal",
  "rice",
  "biscuits",
  "biscuit",
  "soap",
  "bar",
  "refined",
  "whole",
  "wheat",
  "iodized",
  "bath",
  "instant",
  "pack",
  "kg",
  "l",
  "g"
]);

const CATEGORY_KEYWORDS: Record<string, string> = {
  oils: "oils",
  oil: "oils",
  "cooking oil": "oils",
  pulses: "pulses",
  dal: "pulses",
  grains: "grains",
  spices: "spices",
  masala: "spices",
  snacks: "snacks",
  biscuits: "snacks",
  dairy: "dairy",
  beverages: "beverages",
  staples: "staples",
  household: "household",
  "personal care": "personal_care"
};

export interface CatalogMatchOutcome {
  confidence: MatchConfidence | "none";
  entries: CatalogEntry[];
}

function tokenize(text: string): string[] {
  return normalizeName(text)
    .split(" ")
    .filter((token) => token.length > 0 && !/^\d+$/.test(token));
}

function distinguishingTokens(tokens: string[]): string[] {
  return tokens.filter((t) => !GENERIC_TOKENS.has(t));
}

/**
 * Matches a queried product name/category against catalog entries and returns
 * explicit match confidence ("exact" | "fuzzy" | "category" | "none").
 * Never invents a match when distinguishing product tokens conflict or are absent.
 */
export function matchCatalogEntries(
  queryItem: string,
  catalog: CatalogEntry[],
  queryCategory?: string
): CatalogMatchOutcome {
  const normQuery = normalizeName(queryItem);
  if (!normQuery && !queryCategory) {
    return { confidence: "none", entries: [] };
  }

  // 1. Exact canonical name match
  const exactMatches = catalog.filter(
    (entry) => normalizeName(entry.name) === normQuery
  );
  if (exactMatches.length > 0) {
    return { confidence: "exact", entries: exactMatches };
  }

  // 2. Fuzzy token match (requires shared distinguishing token and no conflicting distinguishing tokens)
  const queryTokens = tokenize(queryItem);
  const queryCore = distinguishingTokens(queryTokens);

  if (queryCore.length > 0) {
    const fuzzyMatches = catalog.filter((entry) => {
      const entryTokens = tokenize(entry.name);
      const entryCore = distinguishingTokens(entryTokens);
      if (entryCore.length === 0) return false;

      const sharedCore = queryCore.filter((t) => entryCore.includes(t));
      if (sharedCore.length === 0) return false;

      // Ensure no conflicting distinguishing tokens when both sides have multiple descriptors
      // (e.g. "Kachi Ghani Mustard Oil" matches "Mustard Oil", whereas "Sunflower Oil" does not).
      const queryExtra = queryCore.filter((t) => !entryCore.includes(t));
      const entryExtra = entryCore.filter((t) => !queryCore.includes(t));
      if (queryExtra.length > 0 && entryExtra.length > 0) {
        return false;
      }

      return true;
    });

    if (fuzzyMatches.length > 0) {
      return { confidence: "fuzzy", entries: fuzzyMatches };
    }
  }

  // 3. Category-only match (only when explicit category is given or query is a pure category term)
  const resolvedCategory =
    queryCategory?.trim().toLowerCase() || CATEGORY_KEYWORDS[normQuery];
  if (resolvedCategory) {
    const catMatches = catalog.filter(
      (entry) => entry.category.toLowerCase() === resolvedCategory
    );
    if (catMatches.length > 0) {
      return { confidence: "category", entries: catMatches };
    }
  }

  return { confidence: "none", entries: [] };
}
