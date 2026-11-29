import { createPrologueError, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, memoryRegistryScope, type MemoryPurgeOptions, type MemoryRowStore, type MemoryScope } from "./memory-record.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import type { MemoryAccess, MemoryAccessRequest, MemoryCallerContext } from "./access.js";

export interface MemorySessionPurgeSelection {
  readonly kind: "session";
  readonly sessionRef: ExactRef<"session">;
  /** Parent App deletion decision, retained across all pages and retries. */
  readonly operationId: string;
}
export type MemoryPurgeInspection =
  | { readonly purpose: "session-preview"; readonly kind: "memory" | "memory-candidate"; readonly selection: MemorySessionPurgeSelection }
  | { readonly purpose: "session-purge"; readonly selection: MemorySessionPurgeSelection;
      readonly ref: ExactRef<"memory"> | ExactRef<"memory-candidate">;
      readonly identity: { readonly scope: MemoryScope; readonly owner: string };
      readonly expectedVersion: number; readonly operationId: string };
export type MemoryPurgeInspectionAuthorizationRequest = MemoryPurgeInspection & {
  readonly appId: string; readonly context: MemoryCallerContext;
};
export interface MemorySessionPurgePreviewInput {
  readonly kind: "memory" | "memory-candidate";
  readonly selection: MemorySessionPurgeSelection;
  readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal;
}
export const invalidPurgeSelection = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That purge selection is invalid."); };
function assertPurgeOperation(value: string): void {
  if (typeof value !== "string" || !value.trim()) invalidPurgeSelection();
}
export function assertSessionPurgeSelection(selection: MemorySessionPurgeSelection): void {
  if (selection === null || typeof selection !== "object" || Array.isArray(selection)
    || Object.keys(selection).some(key => !["kind", "sessionRef", "operationId"].includes(key)) || selection.kind !== "session") invalidPurgeSelection();
  assertPurgeOperation(selection.operationId);
  const ref = validateExactRef(selection.sessionRef, "session");
  if (ref.revision !== 1 || Object.keys(selection.sessionRef).some(key => !["kind", "id", "revision"].includes(key))) invalidPurgeSelection();
}
export function normalizePurgePage<T extends { readonly cursor?: string; readonly limit?: number; readonly signal?: AbortSignal }>(
  request: T, access: MemoryAccess, fields: readonly string[], identity: (input: T) => unknown) {
  access.assertManagement();
  const input = snapshotMemoryContent(memoryDataFields(request, fields.length), access.contentLimits, { signal: true }) as T;
  if (Object.keys(input).some(key => !fields.includes(key))) invalidPurgeSelection();
  const query = stableStringify({ selection: identity(input), binding: access.management.binding });
  const limit = input.limit ?? access.management.limits.maxPageItems;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > access.management.limits.maxPageItems) invalidPurgeSelection();
  let cursor: string | undefined;
  if (input.cursor !== undefined) {
    let token: { query: string; cursor: string };
    try { token = JSON.parse(input.cursor); } catch { invalidPurgeSelection(); }
    if (token! === null || typeof token! !== "object" || Object.keys(token!).some(key => !["query", "cursor"].includes(key))
      || token!.query !== query || typeof token!.cursor !== "string" || !token!.cursor) invalidPurgeSelection();
    cursor = token!.cursor;
  }
  return { input, query, cursor, limit: Math.min(1000, limit, access.management.limits.maxScanRecords),
    continuation: (next: string) => stableStringify({ query, cursor: next }) };
}

/** Only delete requests for the already selected canonical binding may carry the grant. */
export function sessionPurgeAccess(access: MemoryAccess, selection: MemorySessionPurgeSelection, current: () => void): MemoryAccess {
  const selected = (request: MemoryAccessRequest): MemoryAccessRequest => {
    if (request.action !== "delete" || stableStringify(request.target.sessionRef) !== stableStringify(selection.sessionRef)
      || request.before !== undefined && stableStringify(request.before.sessionRef) !== stableStringify(selection.sessionRef))
      throw createPrologueError("MEMORY_SCOPE_DENIED", "That original is outside the fixed Session deletion.");
    return { ...request, purgeSelection: selection };
  };
  // The selection grant's synchronous current check rides on every delete fence: a revoke stops the commit.
  return { ...access,
    async check(request) { current(); const value = await access.check(selected(request)); current(); return value; },
    async checkCurrent(requests, options) {
      const entries = await access.checkCurrent(requests.map(selected), options);
      const check = () => { entries(); current(); }; check(); return check;
    },
  };
}

/**
 * One purge-inspection authorization for a selected Session deletion. Only a retained cleared identity at
 * exactly the caller's scope/owner proves already-absent; nothing at that identity is a not-found error.
 */
export async function prepareSessionPurge(access: MemoryAccess, store: Pick<MemoryRowStore, "inspectIdentity"> | undefined,
  ref: ExactRef<"memory"> | ExactRef<"memory-candidate">, options: MemoryPurgeOptions) {
  if (options.selection === undefined) return { access, absent: false, assertCurrent: () => {} };
  assertSessionPurgeSelection(options.selection);
  if (options.identity === undefined) invalidPurgeSelection();
  checkMemoryCancellation(options.signal);
  const current = await access.authorizePurgeInspection(freezeMemoryValue({ purpose: "session-purge" as const, selection: options.selection, ref,
    identity: options.identity!, expectedVersion: options.expectedVersion, operationId: options.operationId }));
  if (store?.inspectIdentity === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Session purge requires canonical identity inspection.");
  const identity = await store.inspectIdentity(memoryRegistryScope(options.identity!.scope, options.identity!.owner), ref.id, 1);
  current(); checkMemoryCancellation(options.signal);
  if (identity === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "No original exists at that identity.");
  const assertCurrent = () => { current(); checkMemoryCancellation(options.signal); };
  return { access: sessionPurgeAccess(access, options.selection, assertCurrent), absent: identity.tombstoned, assertCurrent };
}
