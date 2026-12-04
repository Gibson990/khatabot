import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeName } from "../logic/normalize.js";
import type { UnmatchedItemHint } from "../types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultUnmatchedPath = path.resolve(__dirname, "../../../unmatched.json");

export interface UnmatchedRecord {
  item: string;
  count: number;
  lastSeen: string;
}

type UnmatchedStore = Record<string, UnmatchedRecord>;

/**
 * Tracks unmatched catalog items across bills in a local git-ignored unmatched.json
 * so repeated misses surface "Often not found: <item>" hints.
 */
export class UnmatchedTracker {
  private readonly filePath: string;

  constructor(filePath = defaultUnmatchedPath) {
    this.filePath = filePath;
  }

  private readStore(): UnmatchedStore {
    if (!existsSync(this.filePath)) {
      return {};
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf-8"));
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as UnmatchedStore)
        : {};
    } catch {
      return {};
    }
  }

  private writeStore(store: UnmatchedStore): void {
    writeFileSync(this.filePath, JSON.stringify(store, null, 2), "utf-8");
  }

  /** Records each unique unmatched item from a single bill once and returns hints. */
  recordUnmatchedForBill(items: string[]): UnmatchedItemHint[] {
    const unique = new Map<string, string>();
    for (const item of items) {
      const key = normalizeName(item);
      if (key && !unique.has(key)) {
        unique.set(key, item.trim());
      }
    }

    if (unique.size === 0) {
      return [];
    }

    const store = this.readStore();
    const now = new Date().toISOString();
    const hints: UnmatchedItemHint[] = [];

    for (const [key, displayName] of unique.entries()) {
      const prev = store[key];
      const nextCount = (prev?.count ?? 0) + 1;
      store[key] = {
        item: prev?.item ?? displayName,
        count: nextCount,
        lastSeen: now
      };
      hints.push({
        item: store[key]!.item,
        count: nextCount,
        repeated: nextCount >= 2
      });
    }

    this.writeStore(store);
    return hints;
  }

  /** Returns the stored miss count for an item without mutating unmatched.json. */
  getMissCount(item: string): number {
    const key = normalizeName(item);
    if (!key) return 0;
    return this.readStore()[key]?.count ?? 0;
  }
}
