import type { CatalogAlternative, MatchConfidence } from "../types.js";

export interface CatalogEntry {
  id: string;
  name: string;
  brand: string;
  category: string;
  unit: string;
  price: number;
  supplier: string;
  imageUrl: string;
  link: string;
}

export interface CatalogSearchQuery {
  item: string;
  category?: string;
  unit?: string;
  maxPrice?: number;
}

export interface CatalogSearchResult {
  sourceId: string;
  label: string;
  matched: boolean;
  confidence: MatchConfidence | "none";
  matches: CatalogAlternative[];
}

export interface CatalogSourceLog {
  sourceId: string;
  queryItem: string;
  confidence: MatchConfidence | "none";
  returnedCount: number;
  timestamp: string;
}

/**
 * Read-only plug-in contract for supplier catalog lookups.
 * Implementations MUST only expose search() — no mutations, checkout, or messaging.
 */
export interface CatalogSource {
  readonly id: string;
  readonly label: string;
  search(query: CatalogSearchQuery): Promise<CatalogSearchResult>;
}
