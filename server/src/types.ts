export interface Item {
  name: string;
  qty: number;
  unit: string;
  unit_price: number;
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
