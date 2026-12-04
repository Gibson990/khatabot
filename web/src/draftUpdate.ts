import type { CatalogAlternative, ReorderItem } from "../../server/src/types";

export interface SelectedAlternative {
  billedItem: string;
  qty: number;
  unit: string;
  alternative: CatalogAlternative;
}

/**
 * Updates the Hinglish reorder draft text when the shopkeeper picks a cheaper
 * supplier option for a price-hiked item, without sending anything automatically.
 */
export function buildDraftWithAlternatives(
  baseDraft: string,
  baseReorder: ReorderItem[],
  selections: SelectedAlternative[]
): string {
  if (selections.length === 0) {
    return baseDraft;
  }

  const bySupplier = new Map<string, SelectedAlternative[]>();
  for (const sel of selections) {
    const list = bySupplier.get(sel.alternative.supplier) ?? [];
    list.push(sel);
    bySupplier.set(sel.alternative.supplier, list);
  }

  const supplierBlocks = Array.from(bySupplier.entries()).map(
    ([supplier, items]) => {
      const lines = items.map(
        (s) =>
          `- ${s.alternative.name} (${s.alternative.brand}): ${s.qty} ${s.unit} @ Rs ${s.alternative.price}/${s.alternative.unit}`
      );
      return [
        `Namaste ${supplier} ji,`,
        "Cheaper rate ke liye yeh items order karne hain:",
        ...lines,
        "",
        "Please availability confirm kar dein. Dhanyawad!"
      ].join("\n");
    }
  );

  if (baseReorder.length === 0) {
    return supplierBlocks.join("\n\n");
  }

  return [
    baseDraft.trim(),
    "",
    "--- Alternative supplier option ---",
    ...supplierBlocks
  ].join("\n");
}
