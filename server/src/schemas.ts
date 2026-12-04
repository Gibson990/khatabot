import { z } from "zod";
import type { Bill, Flag, Item, ReorderItem } from "./types.js";

export const ItemSchema: z.ZodType<Item> = z.object({
  name: z.string().min(1),
  qty: z.number().nonnegative(),
  unit: z.string().min(1),
  unit_price: z.number().nonnegative(),
  unreadable: z.boolean().optional()
});

export const BillSchema: z.ZodType<Bill> = z.object({
  supplier: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  items: z.array(ItemSchema).min(1)
});

export const FlagSchema: z.ZodType<Flag> = z.object({
  type: z.enum(["price_hike", "missing_usual", "low_stock"]),
  item: z.string().min(1),
  detail: z.string().min(1)
});

export const ReorderItemSchema: z.ZodType<ReorderItem> = z.object({
  item: z.string().min(1),
  qty: z.number().positive(),
  unit: z.string().min(1)
});
