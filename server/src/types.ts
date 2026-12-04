export interface Item {
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
  unreadable?: boolean;
}

export interface Bill {
  supplier: string;
  date: string;
  items: Item[];
}

export type FlagType = "price_hike" | "missing_usual" | "low_stock";

export interface Flag {
  type: FlagType;
  item: string;
  detail: string;
}

export interface ReorderItem {
  item: string;
  qty: number;
  unit: string;
}

export type MatchConfidence = "exact" | "fuzzy" | "category";

export interface CatalogAlternative {
  name: string;
  brand: string;
  category: string;
  unit: string;
  price: number;
  supplier: string;
  imageUrl: string;
  link: string;
  source: string;
  confidence: MatchConfidence;
  savingsPerUnit?: number;
}

export interface AlternativeLookup {
  item: string;
  billedPrice: number;
  matched: boolean;
  confidence: MatchConfidence | "none";
  alternatives: CatalogAlternative[];
  notice?: string;
  oftenNotFound?: boolean;
}

export interface UnmatchedItemHint {
  item: string;
  count: number;
  repeated: boolean;
}

export interface BillSummary {
  totalItems: number;
  attentionCount: number;
  normalCount: number;
}
