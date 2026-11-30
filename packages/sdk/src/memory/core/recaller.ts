import type { ExactRef } from "../../kernel/core/index.js";
import type { MemoryRecord } from "./memory-record.js";
import type { MemoryRecallReference, RecallQuery } from "./memory-recall.js";

/** Query-local, permission-filtered access. No physical counts or storage cursors leave this port. */
export interface MemoryRecallReader {
  next(input: { readonly limit: number }): Promise<Readonly<{ readonly entries: readonly MemoryRecord[]; readonly done: boolean }>>;
  read(reference: MemoryRecallReference): Promise<MemoryRecord | undefined>;
}

/** Supplied by the implementation; omitted values are unknown, never assumed to be zero. */
export interface MemoryRecallerUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
}

export interface MemoryRecallerResult {
  readonly hits: readonly Readonly<{ readonly ref: ExactRef<"memory">; readonly version: number; readonly score: number }>[];
  readonly usage?: MemoryRecallerUsage;
}

/** An asynchronous algorithm can query only this call's issued, currently authorized candidates. */
export interface MemoryRecaller {
  readonly algorithm: string;
  recall(input: {
    readonly query: Readonly<Pick<RecallQuery, "receiptId" | "text" | "keywords" | "filter" | "readMode">>;
    readonly reader: MemoryRecallReader;
    readonly signal: AbortSignal;
  }): Promise<MemoryRecallerResult>;
}
