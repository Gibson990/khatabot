const UNIT_ALIASES: Record<string, string> = {
  kg: "kg",
  kgs: "kg",
  kilogram: "kg",
  kilograms: "kg",
  g: "g",
  gm: "g",
  gms: "g",
  gram: "g",
  grams: "g",
  l: "l",
  ltr: "l",
  ltrs: "l",
  litre: "l",
  litres: "l",
  liter: "l",
  liters: "l",
  ml: "ml",
  pc: "piece",
  pcs: "piece",
  piece: "piece",
  pieces: "piece",
  pkt: "pack",
  pkts: "pack",
  pack: "pack",
  packs: "pack",
  packet: "pack",
  packets: "pack",
  box: "box",
  boxes: "box"
};

const WORD_ALIASES: Record<string, string> = {
  aata: "atta",
  daal: "dal",
  tur: "toor",
  arhar: "toor",
  iodised: "iodized",
  chili: "chilli",
  suji: "sooji",
  rava: "sooji",
  jira: "jeera",
  cumin: "jeera",
  haldi: "turmeric",
  namak: "salt",
  cheeni: "sugar",
  chini: "sugar",
  parleg: "parle g"
};

/** Normalizes a unit string into a canonical unit token. */
export function normalizeUnit(unit: string): string {
  const cleaned = unit.trim().toLowerCase().replace(/[^a-z]/g, "");
  return UNIT_ALIASES[cleaned] ?? unit.trim().toLowerCase();
}

/**
 * Normalizes an item name into a canonical key by unifying case, whitespace,
 * spelling variants, and attached or abbreviated units (e.g. "5kg" -> "5 kg").
 */
export function normalizeName(name: string): string {
  let text = name
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[-_.,/]+/g, " ");

  text = text.replace(
    /(\d+(?:\.\d+)?)\s*(kgs?|kilograms?|gms?|grams?|g|ltrs?|litres?|liters?|l|ml|pcs?|pieces?|pkts?|packets?|packs?|box(?:es)?)\b/g,
    (_match, num: string, unit: string) => `${num} ${normalizeUnit(unit)}`
  );

  const tokens = text
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => WORD_ALIASES[token] ?? token);

  return tokens.join(" ").replace(/\s+/g, " ").trim();
}
