import type { CatalogAlternative, MatchConfidence } from "../types.js";
import type {
  CatalogSearchQuery,
  CatalogSource,
  CatalogSourceLog
} from "./types.js";

/**
 * AGENT GATES FOR SCALE (enforced by CatalogGateway):
 * 1. Allowed sources list only (configurable via ALLOWED_CATALOG_SOURCES env var).
 *    Unregistered or disallowed sources are never queried.
 * 2. Read-only search only: CatalogSource exposes only search(); no mutations,
 *    automated purchases, or supplier messages exist.
 * 3. Human approval gate: UI actions ("Use this supplier") only update the local
 *    editable reorder draft; nothing is ordered or sent without shopkeeper approval.
 * 4. Per-bill and daily call caps: bounded by CATALOG_PER_BILL_CAP (default 10)
 *    and CATALOG_DAILY_CAP (default 500) so fan-out across sources cannot spike.
 * 5. Structured source logging: every lookup logs sourceId, queryItem, confidence,
 *    returnedCount, and timestamp for auditability.
 */

export interface CatalogGatewayOptions {
  sources: CatalogSource[];
  allowedSources?: string[];
  perBillCap?: number;
  dailyCap?: number;
}

export interface GatewaySearchOutput {
  matched: boolean;
  confidence: MatchConfidence | "none";
  alternatives: CatalogAlternative[];
  sourceLogs: CatalogSourceLog[];
  capReached?: boolean;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Coordinates read-only CatalogSource queries behind allowlist, cap, and logging gates. */
export class CatalogGateway {
  private readonly sources: CatalogSource[];
  private readonly perBillCap: number;
  private readonly dailyCap: number;
  private readonly allowedSetOverride?: Set<string>;
  private dailyCounter = { date: todayKey(), count: 0 };

  constructor(options: CatalogGatewayOptions) {
    this.sources = options.sources;
    this.perBillCap =
      options.perBillCap ??
      parsePositiveInt(process.env.CATALOG_PER_BILL_CAP, 10);
    this.dailyCap =
      options.dailyCap ?? parsePositiveInt(process.env.CATALOG_DAILY_CAP, 500);
    if (options.allowedSources) {
      this.allowedSetOverride = new Set(options.allowedSources);
    }
  }

  private getAllowedSet(): Set<string> {
    if (this.allowedSetOverride) return this.allowedSetOverride;
    const raw = process.env.ALLOWED_CATALOG_SOURCES?.trim();
    if (!raw) return new Set(["local-test-catalog"]);
    return new Set(
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    );
  }

  /** Creates a per-bill lookup counter so a single bill analysis stays within CATALOG_PER_BILL_CAP. */
  createBillBudget(): { remaining: number } {
    return { remaining: this.perBillCap };
  }

  /** Executes a read-only search across allowed catalog sources subject to caps and logging. */
  async search(
    query: CatalogSearchQuery,
    billBudget?: { remaining: number }
  ): Promise<GatewaySearchOutput> {
    const today = todayKey();
    if (this.dailyCounter.date !== today) {
      this.dailyCounter = { date: today, count: 0 };
    }

    if (this.dailyCounter.count >= this.dailyCap) {
      return {
        matched: false,
        confidence: "none",
        alternatives: [],
        sourceLogs: [],
        capReached: true
      };
    }

    if (billBudget && billBudget.remaining <= 0) {
      return {
        matched: false,
        confidence: "none",
        alternatives: [],
        sourceLogs: [],
        capReached: true
      };
    }

    const allowed = this.getAllowedSet();
    const activeSources = this.sources.filter((s) => allowed.has(s.id));

    const allAlternatives: CatalogAlternative[] = [];
    const logs: CatalogSourceLog[] = [];
    let bestConfidence: MatchConfidence | "none" = "none";
    let anyMatched = false;

    const rank: Record<MatchConfidence | "none", number> = {
      exact: 3,
      fuzzy: 2,
      category: 1,
      none: 0
    };

    for (const source of activeSources) {
      if (this.dailyCounter.count >= this.dailyCap) break;
      if (billBudget && billBudget.remaining <= 0) break;

      this.dailyCounter.count += 1;
      if (billBudget) billBudget.remaining -= 1;

      const result = await source.search(query);
      if (result.matched) {
        anyMatched = true;
        if (rank[result.confidence] > rank[bestConfidence]) {
          bestConfidence = result.confidence;
        }
      }
      allAlternatives.push(...result.matches);

      logs.push({
        sourceId: source.id,
        queryItem: query.item,
        confidence: result.confidence,
        returnedCount: result.matches.length,
        timestamp: new Date().toISOString()
      });
    }

    allAlternatives.sort((a, b) => a.price - b.price);

    return {
      matched: anyMatched,
      confidence: bestConfidence,
      alternatives: allAlternatives.slice(0, 3),
      sourceLogs: logs
    };
  }
}
