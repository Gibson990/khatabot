export { CatalogGateway, type CatalogGatewayOptions, type GatewaySearchOutput } from "./gates.js";
export { LocalCatalogSource } from "./localSource.js";
export { matchCatalogEntries, type CatalogMatchOutcome } from "./match.js";
export type {
  CatalogEntry,
  CatalogSearchQuery,
  CatalogSearchResult,
  CatalogSource,
  CatalogSourceLog
} from "./types.js";
export { UnmatchedTracker, type UnmatchedRecord } from "./unmatched.js";
