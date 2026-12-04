# Scaling Cheaper Options (`CatalogSource` Architecture)

KhataBot separates bill comparison from alternative sourcing using a single read-only plug-in contract: `CatalogSource`.

## 1. Plugging in Multiple Supplier Sources

Today, KhataBot ships with one local synthetic source (`LocalCatalogSource` over `server/src/data/catalog.json`, labeled **Test catalog, synthetic data**). Each new supplier channel implements the same read-only interface:

```ts
interface CatalogSource {
  readonly id: string;
  readonly label: string;
  search(query: CatalogSearchQuery): Promise<CatalogSearchResult>;
}
```

Future `CatalogSource` adapters can plug into `CatalogGateway` without changing comparison or UI logic:
- **Distributor price lists / CSV / WhatsApp broadcasts:** Parsed daily into a normalized local index.
- **B2B wholesale apps & official partner APIs:** Read-only HTTP adapters queried through `CatalogGateway`.
- **Direct wholesaler portals:** Opt-in catalog feeds where permitted by partner terms.

## 2. Product Matching Across Sources

Every match reports an explicit confidence level (`exact`, `fuzzy`, `category`, or `none`) and never invents a match when distinguishing tokens disagree:
1. **Exact canonical name:** Normalized via `normalizeName()` (case, spelling variants like `aata`/`atta`, units like `5kg`/`5 kg`).
2. **Fuzzy token match:** Matches shared product descriptors while rejecting conflicting varieties (e.g., `Mustard Oil` never matches `Sunflower Oil`).
3. **Category-only match:** Only used when an explicit category or pure category term is queried.
4. **Future scaling:** Add pack-size unit conversion (`1 L` vs `500 ml`), brand matching, and embedding similarity for noisy regional spellings once real supplier catalogs are connected.

## 3. Handling Misses and Repeated Misses

- **Single miss:** Returns `"No match found, you can search it yourself or add the supplier"` without blocking the rest of the bill check or reorder draft.
- **Repeated misses:** Unmatched items are logged once per bill in a local, git-ignored `unmatched.json` file. When an item is unmatched across multiple bills, KhataBot shows `"Often not found: <item>"` so the shopkeeper knows to add that item or supplier to the catalog.

## 4. Safety Gates for Scale

`CatalogGateway` enforces five gates in code (`server/src/catalog/gates.ts`):
1. **Allowed sources list only:** Only source IDs listed in `ALLOWED_CATALOG_SOURCES` (default `local-test-catalog`) are queried.
2. **Read-only search:** `CatalogSource` only exposes `search()` — no write, cart, or checkout methods exist.
3. **Human approval gate:** Tapping **Use this supplier** only updates the editable Hinglish reorder draft; nothing is ordered or sent without explicit shopkeeper approval.
4. **Per-bill and daily call caps:** `CATALOG_PER_BILL_CAP` and `CATALOG_DAILY_CAP` prevent one large bill or busy client from exhausting external quotas.
5. **Source logging:** Every query records `{ sourceId, queryItem, confidence, returnedCount, timestamp }` for debugging and auditability.

## 5. What Is NOT Built Yet

- No real wholesaler, B2B app, or e-commerce integrations are connected.
- No live web scraping, automated checkout, payment, or real WhatsApp sending exists.
- Pack-size normalization across different weights (e.g., comparing `500 g` against `1 kg`) and semantic embedding search are not built yet.
