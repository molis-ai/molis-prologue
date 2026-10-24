import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import { encodeMemoryOwner, type MemoryRowStore, type MemoryScope } from "./memory-record.js";
import type { MemoryAccess } from "./access.js";

/** Shared bounded input for the two explicit, offline adoption operations. */
export interface MemoryAdoptionScanInput {
  readonly kind: "memory" | "memory-candidate";
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly limit?: number;
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}
const invalid = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That offline adoption request is invalid."); };
export function normalizeAdoptionScan(request: MemoryAdoptionScanInput, access: MemoryAccess, operation: "adopt" | "cleanup") {
  access.assertManagement();
  const input = snapshotMemoryContent(memoryDataFields(request, 6), access.contentLimits, { signal: true });
  if (Object.keys(input).some((key) => !["kind", "scope", "owner", "limit", "cursor", "signal"].includes(key))
    || !["memory", "memory-candidate"].includes(input.kind) || !["user", "app", "project", "session", "character"].includes(input.scope)
    || typeof input.owner !== "string" || !input.owner.trim()) invalid();
  const limit = input.limit ?? access.management.limits.maxPageItems;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > access.management.limits.maxPageItems) invalid();
  // Existing adoption cursors keep their identity; cleanup cursors cannot be replayed as adoption.
  const query = stableStringify({ kind: input.kind, scope: input.scope, owner: input.owner, binding: access.management.binding,
    ...(operation === "cleanup" ? { operation } : {}) });
  let cursor: string | undefined;
  if (input.cursor !== undefined) {
    let token: { query: string; cursor: string };
    try { token = JSON.parse(input.cursor); } catch { invalid(); }
    if (token! === null || typeof token! !== "object" || Object.keys(token!).some((key) => !["query", "cursor"].includes(key))
      || token!.query !== query || typeof token!.cursor !== "string" || !token!.cursor) invalid();
    cursor = token!.cursor;
  }
  return { input: input as MemoryAdoptionScanInput, query, cursor, limit: Math.min(1000, limit, access.management.limits.maxScanRecords) };
}

export async function scanAdoptionPage(store: { readonly scan?: MemoryRowStore["scan"] } | undefined, fixed: ReturnType<typeof normalizeAdoptionScan>) {
  if (store?.scan === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Offline adoption requires a bounded persistent registry.");
  const { input, cursor, limit } = fixed;
  const scope = { kind: "owner" as const, id: `${input.scope}-${encodeMemoryOwner(input.owner)}` };
  const page = await store.scan(scope, { limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
  if (!Number.isSafeInteger(page.scanned) || page.scanned < page.rows.length || page.scanned > limit
    || (!page.exhausted && (!page.cursor || page.cursor === cursor))) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "That adoption scan did not respect its bounded continuation.");
  }
  return { page, scope };
}
