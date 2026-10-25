import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, memoryRegistryScope, MEMORY_ROW_SHAPE, type MemoryRowStore, type MemoryScope } from "./memory-record.js";
import { CANDIDATE_ROW_SHAPE } from "./candidate-records.js";
import type { MemoryAccess } from "./access.js";
import { assertPurgeOperation, invalidPurgeSelection, normalizePurgePage } from "./purge-selection.js";

export interface MemoryPurgeCoverageInput {
  readonly operationId: string;
  readonly knownScopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly limit?: number; readonly cursor?: string; readonly signal?: AbortSignal;
}
/** Page-local metadata conclusion, never a body-health or deletion receipt. */
export interface MemoryPurgeCoveragePage {
  readonly status: "covered" | "needs-reconcile";
  readonly issues: readonly { readonly code: string }[];
  readonly exhausted: boolean; readonly cursor?: string;
}
export function createMemoryPurgeCoverage(stores: { readonly memory?: Pick<MemoryRowStore, "scanIdentities">;
  readonly candidates?: Pick<MemoryRowStore, "scanIdentities"> }) {
  return async (request: MemoryPurgeCoverageInput, access: MemoryAccess): Promise<MemoryPurgeCoveragePage> => {
    const known = new Set<string>();
    const fixed = normalizePurgePage(request, access, ["operationId", "knownScopes", "limit", "cursor", "signal"], input => {
      assertPurgeOperation(input.operationId);
      if (!Array.isArray(input.knownScopes)) invalidPurgeSelection();
      for (const scope of input.knownScopes) {
        if (scope === null || typeof scope !== "object" || Object.keys(scope).some(key => !["scope", "owner"].includes(key))
          || !["user", "app", "project", "session", "character"].includes(scope.scope) || typeof scope.owner !== "string" || !scope.owner.trim()) invalidPurgeSelection();
        const key = `owner.${memoryRegistryScope(scope.scope, scope.owner).id}`;
        if (known.has(key)) invalidPurgeSelection(); known.add(key);
      }
      return { purpose: "owner-coverage", operationId: input.operationId, knownScopes: input.knownScopes };
    });
    const { input, limit } = fixed;
    const permission = { purpose: "owner-coverage" as const, operationId: input.operationId, knownScopes: input.knownScopes };
    let phase = "memory", cursor: string | undefined;
    if (fixed.cursor !== undefined) {
      let token: { phase: string; cursor?: string };
      try { token = JSON.parse(fixed.cursor); } catch { invalidPurgeSelection(); }
      if (token! === null || typeof token! !== "object" || Object.keys(token!).some(key => !["phase", "cursor"].includes(key))
        || !["memory", "memory-candidate"].includes(token!.phase)
        || token!.cursor !== undefined && (typeof token!.cursor !== "string" || !token!.cursor)) invalidPurgeSelection();
      phase = token!.phase; cursor = token!.cursor;
    }
    const current = await access.authorizePurgeInspection(permission);
    checkMemoryCancellation(input.signal);
    const store = phase === "memory" ? stores.memory : stores.candidates;
    if (store?.scanIdentities === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Purge coverage requires canonical metadata scanning.");
    const page = await store.scanIdentities({ limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
    current(); checkMemoryCancellation(input.signal);
    const issues: { code: string }[] = [];
    for (const row of page.records) {
      if (row.valid && row.cleared) continue;
      if (!row.valid || row.version !== 1 || row.state !== "active" || !known.has(row.scope)
        || row.shape < 1 || row.shape > (phase === "memory" ? MEMORY_ROW_SHAPE : CANDIDATE_ROW_SHAPE)) {
        issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); break;
      }
    }
    const final = await access.authorizePurgeInspection(permission); final(); checkMemoryCancellation(input.signal);
    await page.verify(); current(); final(); checkMemoryCancellation(input.signal);
    const next = page.cursor !== undefined ? { phase, cursor: page.cursor } : phase === "memory" ? { phase: "memory-candidate" } : undefined;
    return freezeMemoryValue({ status: issues.length ? "needs-reconcile" : "covered", issues, exhausted: next === undefined,
      ...(next === undefined ? {} : { cursor: fixed.continuation(stableStringify(next)) }) });
  };
}
