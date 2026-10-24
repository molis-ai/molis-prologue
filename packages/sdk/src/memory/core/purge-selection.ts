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
      readonly expectedVersion: number; readonly operationId: string }
  | { readonly purpose: "owner-coverage"; readonly operationId: string;
      readonly knownScopes: readonly { readonly scope: MemoryScope; readonly owner: string }[] };
export type MemoryPurgeInspectionAuthorizationRequest = MemoryPurgeInspection & {
  readonly appId: string; readonly context: MemoryCallerContext;
};
export interface MemorySessionPurgePreviewInput {
  readonly kind: "memory" | "memory-candidate";
  readonly selection: MemorySessionPurgeSelection;
  readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal;
}
export const invalidPurgeSelection = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That purge selection is invalid."); };
export function assertPurgeOperation(value: string): void {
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
export function sessionPurgeAccess(access: MemoryAccess, selection: MemorySessionPurgeSelection,
  refresh?: () => Promise<() => void>): MemoryAccess {
  const selected = (request: MemoryAccessRequest): MemoryAccessRequest => {
    if (request.action !== "delete" || stableStringify(request.target.sessionRef) !== stableStringify(selection.sessionRef)
      || request.before !== undefined && stableStringify(request.before.sessionRef) !== stableStringify(selection.sessionRef))
      throw createPrologueError("MEMORY_SCOPE_DENIED", "That original is outside the fixed Session deletion.");
    return { ...request, purgeSelection: selection };
  };
  return { ...access,
    async check(request) { const current = await refresh?.(); const value = await access.check(selected(request)); current?.(); return value; },
    async checkCurrent(requests, options) {
      const current = await refresh?.(), entries = await access.checkCurrent(requests.map(selected), options);
      const check = () => { entries(); current?.(); }; check(); return check;
    },
  };
}

/** Cleared is accepted only with the App's same-operation durable full-tuple proof. */
export async function prepareSessionPurge(access: MemoryAccess, store: Pick<MemoryRowStore, "inspectIdentity"> | undefined,
  ref: ExactRef<"memory"> | ExactRef<"memory-candidate">, options: MemoryPurgeOptions) {
  if (options.selection === undefined) return { access, cleared: false, assertCurrent: () => {} };
  assertSessionPurgeSelection(options.selection);
  if (options.identity === undefined) invalidPurgeSelection();
  const request = freezeMemoryValue({ purpose: "session-purge" as const, selection: options.selection, ref,
    identity: options.identity!, expectedVersion: options.expectedVersion, operationId: options.operationId });
  const refresh = async () => {
    checkMemoryCancellation(options.signal);
    const current = await access.authorizePurgeInspection(request);
    return () => { current(); checkMemoryCancellation(options.signal); };
  };
  const current = await refresh();
  if (store?.inspectIdentity === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Session purge requires canonical identity inspection.");
  const identity = await store.inspectIdentity(memoryRegistryScope(options.identity!.scope, options.identity!.owner), ref.id, 1);
  current();
  if (identity === undefined) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Absence does not prove the original Session deletion.");
  const final = await refresh(); final();
  return { access: sessionPurgeAccess(access, options.selection, refresh), cleared: identity.tombstoned, assertCurrent: final };
}
