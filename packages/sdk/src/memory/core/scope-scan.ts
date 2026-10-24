import { createPrologueError, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import { encodeMemoryOwner, type MemoryRowStore, type MemoryScope } from "./memory-record.js";
import type { MemoryAccess } from "./access.js";

/** Bounded scope scanning; callers own their distinct online or offline authorization. */
export interface MemoryScopeScanInput {
  readonly kind: "memory" | "memory-candidate";
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly limit?: number;
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}
const invalid = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory scope scan request is invalid."); };
export function normalizeMemoryScan(request: MemoryScopeScanInput, access: MemoryAccess, operation: "adopt" | "cleanup" | "purge-preview") {
  access.assertManagement();
  const online = operation === "purge-preview";
  const input = snapshotMemoryContent(memoryDataFields(request, online ? 7 : 6), access.contentLimits, { signal: true });
  if (Object.keys(input).some((key) => !["kind", "scope", "owner", "limit", "cursor", "signal", ...(online ? ["sessionRef"] : [])].includes(key))
    || !["memory", "memory-candidate"].includes(input.kind) || !["user", "app", "project", "session", "character"].includes(input.scope)
    || typeof input.owner !== "string" || !input.owner.trim()) invalid();
  const selected = (input as MemoryScopeScanInput & { sessionRef?: ExactRef<"session"> }).sessionRef;
  const sessionRef = selected === undefined ? undefined : validateExactRef(selected, "session");
  if (selected !== undefined && Object.keys(selected).some(key => !["kind", "id", "revision"].includes(key))) invalid();
  const limit = input.limit ?? access.management.limits.maxPageItems;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > access.management.limits.maxPageItems) invalid();
  // Existing adoption cursors keep their identity; cleanup cursors cannot be replayed as adoption.
  const query = stableStringify({ kind: input.kind, scope: input.scope, owner: input.owner, binding: access.management.binding,
    ...(operation === "adopt" ? {} : { operation, ...(online ? { version: 2, ...(sessionRef === undefined ? {} : { sessionRef }) } : {}) }) });
  let cursor: string | undefined;
  if (input.cursor !== undefined) {
    let token: { query: string; cursor: string };
    try { token = JSON.parse(input.cursor); } catch { invalid(); }
    if (token! === null || typeof token! !== "object" || Object.keys(token!).some((key) => !["query", "cursor"].includes(key))
      || token!.query !== query || typeof token!.cursor !== "string" || !token!.cursor) invalid();
    cursor = token!.cursor;
  }
  return { input: input as MemoryScopeScanInput, query, cursor, ...(sessionRef === undefined ? {} : { sessionRef }),
    limit: Math.min(1000, limit, access.management.limits.maxScanRecords) };
}

export async function scanMemoryPage(store: { readonly scan?: MemoryRowStore["scan"] } | undefined, fixed: ReturnType<typeof normalizeMemoryScan>) {
  if (store?.scan === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory scope scanning requires a bounded persistent registry.");
  const { input, cursor, limit } = fixed;
  const scope = { kind: "owner" as const, id: `${input.scope}-${encodeMemoryOwner(input.owner)}` };
  const page = await store.scan(scope, { limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
  if (!Number.isSafeInteger(page.scanned) || page.scanned < page.rows.length || page.scanned > limit
    || (!page.exhausted && (!page.cursor || page.cursor === cursor))) {
    throw createPrologueError("HOST_RESPONSE_INVALID", "That memory scan did not respect its bounded continuation.");
  }
  return { page, scope };
}
