export type { SourceCitation } from "../../kernel/core/index.js";
export {
  mountedSourceHits,
  bindMountedCitations,
  createSourceOwner,
  createSourceRegistry,
  DEFAULT_SOURCE_LIMITS,
  DEFAULT_SOURCE_INGEST_PARALLEL,
  type Chunk,
  type IndexBuild,
  type SearchHit,
  type SearchResult,
  type Source,
  type SourceInput,
  type SourceKind,
  type SourceLimits,
  type SourceRegistry,
} from "./source.js";
export {
  chunkText,
  DEFAULT_INGEST_LIMITS,
  ingest,
  ingestWebPage,
  type IngestItem,
  type IngestLimits,
  type IngestProgress,
  type IngestReceipt,
} from "./ingest.js";
export {
  DEFAULT_EXTRACT_LIMITS,
  extractFromSource,
  extractWindows,
  type Extraction,
  type ExtractLimits,
  type Extractor,
} from "./extract.js";
export {
  assertWebSearchLimit,
  assertWebSearchRequest,
  createWebSearchAdapterRegistry,
  type SelectWebSearchAdapter,
  type WebSearchAdapter,
  type WebSearchBody,
  type WebSearchHit,
  type WebSearchOutcome,
  type WebSearchRequest,
  type WebSearchSpend,
} from "./search.js";
export * from "./search-surface.js";
export { ingestDirectory } from "./directory.js";
