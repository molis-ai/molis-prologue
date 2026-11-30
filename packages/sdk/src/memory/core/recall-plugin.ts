import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { snapshotMemoryContent, type MemoryContentLimits } from "./content.js";
import { freezeMemoryValue, type MemoryRecord } from "./memory-record.js";
import type { MemoryRecaller, MemoryRecallerResult, MemoryRecallerUsage } from "./recaller.js";
import type { RecallHit, RecallQuery } from "./memory-recall.js";
import type { RecallCandidate, RecallReader } from "./recall-candidates.js";

const invalid = (message: string): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", message); };
export function freezeMemoryRecaller(input: MemoryRecaller | undefined): MemoryRecaller | undefined {
  if (input === undefined) return undefined;
  if (typeof input.algorithm !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(input.algorithm)
    || ["keyword", "vector", "reference"].includes(input.algorithm) || typeof input.recall !== "function") {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "A memory recaller needs its own bounded algorithm name and implementation.");
  }
  return Object.freeze({ algorithm: input.algorithm, recall: input.recall.bind(input) });
}

function validateUsage(usage: MemoryRecallerUsage | undefined): MemoryRecallerUsage | undefined {
  if (usage === undefined) return undefined;
  if (usage === null || typeof usage !== "object" || Array.isArray(usage)
    || Object.keys(usage).some(key => !["inputTokens", "outputTokens", "cachedInputTokens"].includes(key))
    || Object.values(usage).some(value => !Number.isSafeInteger(value) || value < 0)
    || (usage.cachedInputTokens !== undefined && usage.inputTokens !== undefined && usage.cachedInputTokens > usage.inputTokens)) invalid("The recaller reported invalid usage.");
  return usage;
}

/** One invocation owns the revocable reader and its issued references; storage stays in RecallReader. */
export async function runMemoryRecaller(input: {
  readonly recaller: MemoryRecaller;
  readonly query: RecallQuery;
  readonly reader: RecallReader;
  readonly maxItems: number;
  readonly contentLimits: MemoryContentLimits;
}): Promise<{ readonly hits: readonly RecallHit[]; readonly native: readonly RecallCandidate[]; readonly failure?: { readonly error: unknown; readonly outcome: "unavailable" | "failed" } }> {
  const { recaller, query, reader } = input;
  const issued = new Map<string, MemoryRecord>(), native = new Map<string, RecallCandidate>();
  let open = true, pending = 0, invalidRead = false, queue = Promise.resolve();
  let invalidError: unknown;
  const inputValue = <T>(read: () => T): T => {
    try { return read(); } catch (error) { invalidRead = true; invalidError = error; throw error; }
  };
  const assertOpen = () => { if (!open) invalid("That memory candidate reader has closed."); reader.window.assertOpen(); };
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    try { assertOpen(); } catch (error) { return Promise.reject(error); }
    pending++;
    const result = queue.then(async () => { assertOpen(); const value = await work(); assertOpen(); return value; })
      .catch(error => { invalidRead = true; invalidError = error; throw error; }).finally(() => { pending--; });
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  const partition = (candidates: readonly RecallCandidate[]) => candidates.filter(candidate => {
    if (candidate.policy.read.algorithm === recaller.algorithm) return true;
    native.set(candidate.entry.ref.id, candidate); return false;
  });
  const expose = async (candidates: readonly RecallCandidate[]) => {
    const entries = await reader.expose(candidates);
    assertOpen();
    for (const entry of entries) issued.set(entry.ref.id, entry);
    return freezeMemoryValue(entries);
  };
  const port = Object.freeze({
    next: (request: { readonly limit: number }) => {
      const limit = inputValue(() => request?.limit);
      return enqueue(async () => {
        if (!Number.isSafeInteger(limit) || limit < 1) invalid("A candidate page needs a positive integer limit.");
        const candidates: RecallCandidate[] = [];
        while (candidates.length < limit && !reader.done) {
          assertOpen(); candidates.push(...partition(await reader.next(limit - candidates.length)));
        }
        return Object.freeze({ entries: await expose(candidates), done: reader.done });
      });
    },
    read: (reference: Parameters<RecallReader["readReference"]>[0]) => {
      const fixed = inputValue(() => snapshotMemoryContent(reference, input.contentLimits, { scanSecrets: false }));
      return enqueue(async () => {
        const candidate = await reader.readReference(fixed);
        const selected = partition(candidate === undefined ? [] : [candidate]);
        if (selected.length > 0 && fixed.version !== undefined && selected[0]!.entry.version !== fixed.version) {
          throw createPrologueError("STORAGE_CONFLICT", "That referenced memory has changed.");
        }
        return (await expose(selected))[0];
      });
    },
  });
  const { receiptId, text, keywords, filter } = query;
  const request = freezeMemoryValue({ receiptId, readMode: query.readMode ?? "task",
    ...(text === undefined ? {} : { text }), ...(keywords === undefined ? {} : { keywords }), ...(filter === undefined ? {} : { filter }) });
  reader.cost = { ...reader.cost, recallerCalls: reader.cost.recallerCalls + 1 };
  try {
    // Only the callback boundary can classify a strategy failure. Window/reader errors escape.
    const settled = await reader.window.run(async () => {
      try { return { value: await recaller.recall({ query: request, reader: port, signal: reader.window.signal }) }; }
      catch (error) { return { error }; }
    });
    if (pending > 0) invalid("A recaller returned while candidate reads were still pending.");
    open = false;
    if (reader.failed) throw reader.failure;
    if (invalidRead) throw invalidError;
    if ("error" in settled) {
      reader.cost = { ...reader.cost, complete: false };
      if (isPrologueError(settled.error) && settled.error.code !== "RUNTIME_MODULE_UNAVAILABLE") throw settled.error;
      return { hits: [], native: [...native.values()], failure: { error: settled.error,
        outcome: isPrologueError(settled.error) ? "unavailable" : "failed" } };
    }
    const result = snapshotMemoryContent(settled.value, input.contentLimits, { scanSecrets: false }) as MemoryRecallerResult;
    if (result === null || typeof result !== "object" || Array.isArray(result)
      || Object.keys(result).some(key => !["hits", "usage"].includes(key)) || !Array.isArray(result.hits)
      || result.hits.length > input.maxItems) invalid("The memory recaller returned an invalid or oversized result.");
    const usage = validateUsage(result.usage);
    if (usage !== undefined) reader.cost = { ...reader.cost, recallerUsage: usage };
    const hits: RecallHit[] = [], seen = new Set<string>();
    for (const one of result.hits) {
      if (one === null || typeof one !== "object" || Object.keys(one).some(key => !["ref", "version", "score"].includes(key))
        || one.ref?.kind !== "memory" || one.ref.revision !== 1 || !Number.isFinite(one.score)) invalid("The memory recaller returned an invalid hit.");
      const entry = issued.get(one.ref.id);
      if (entry === undefined || entry.version !== one.version) return invalid("The memory recaller returned an unissued reference or version.");
      if (!seen.has(entry.ref.id)) { seen.add(entry.ref.id); hits.push({ entry, score: one.score, by: "custom", algorithm: recaller.algorithm }); }
    }
    return { hits: Object.freeze(hits), native: Object.freeze([...native.values()]) };
  } catch (error) {
    reader.cost = { ...reader.cost, complete: false };
    throw error;
  } finally { open = false; }
}
