import { createPrologueError, isPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { RegistryStore } from "../../runtime/core/index.js";
import { encodeMemoryOwner, freezeMemoryValue, type MemoryScope } from "./memory-record.js";
import { snapshotMemoryContent } from "./content.js";
import type { MemoryAccess, MemoryAccessRequest } from "./access.js";
import { legacyCandidateRow, legacyMemoryRow } from "./legacy-memory.js";

export interface MemoryAdoptionVerificationInput {
  readonly scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[];
  readonly limit?: number;
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}

/** A page's conclusion only. The App must retain every previous non-complete outcome. */
export interface MemoryAdoptionVerification {
  readonly outcome: "complete" | "incomplete" | "needs-reconcile" | "cancelled";
  readonly exhausted: boolean;
  readonly cursor?: string;
}

type Kind = "memory" | "memory-candidate";
type Store = Pick<RegistryStore<unknown>, "get"> & Partial<Pick<RegistryStore<unknown>, "scanIdentities">>;
const invalid = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That adoption verification request is invalid."); };

function normalize(request: MemoryAdoptionVerificationInput, access: MemoryAccess) {
  access.assertManagement();
  const input = snapshotMemoryContent(request, access.contentLimits, { signal: true });
  if (Object.keys(input).some((key) => !["scopes", "limit", "cursor", "signal"].includes(key)) || !Array.isArray(input.scopes)) invalid();
  const scopes = new Map<string, { scope: MemoryScope; owner: string }>();
  for (const scope of input.scopes) {
    if (scope === null || typeof scope !== "object" || Object.keys(scope).some((key) => !["scope", "owner"].includes(key))
      || !["user", "app", "project", "session", "character"].includes(scope.scope) || typeof scope.owner !== "string" || !scope.owner.trim()) invalid();
    const key = `owner.${scope.scope}-${encodeMemoryOwner(scope.owner)}`;
    if (scopes.has(key)) invalid();
    scopes.set(key, scope);
  }
  const limit = input.limit ?? access.management.limits.maxPageItems;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > access.management.limits.maxPageItems) invalid();
  const query = stableStringify({ scopes: input.scopes, binding: access.management.binding });
  let phase: Kind = "memory", cursor: string | undefined;
  if (input.cursor !== undefined) {
    let token: { query: string; phase: Kind; cursor?: string };
    try { token = JSON.parse(input.cursor); } catch { invalid(); }
    if (token! === null || typeof token! !== "object" || Object.keys(token!).some((key) => !["query", "phase", "cursor"].includes(key))
      || token!.query !== query || !["memory", "memory-candidate"].includes(token!.phase)
      || (token!.cursor !== undefined && (typeof token!.cursor !== "string" || !token!.cursor))) invalid();
    phase = token!.phase; cursor = token!.cursor;
  }
  return { input, scopes, query, phase, cursor, limit: Math.min(1000, limit, access.management.limits.maxScanRecords) };
}

/** Read-only maintenance through the two existing registries; no independent memory state. */
export function createMemoryAdoptionVerifier(stores: { readonly memory?: Store; readonly candidates?: Store; readonly appId: string }) {
  return async (request: MemoryAdoptionVerificationInput, access: MemoryAccess): Promise<MemoryAdoptionVerification> => {
    const { input, scopes, query, phase, cursor, limit } = normalize(request, access);
    const authorize = async () => {
      await access.authorizeAdoption({ scopes: input.scopes });
      for (const scope of input.scopes) await access.authorizeManagement({ ...scope, filter: {} });
    };
    await authorize();
    const store = phase === "memory" ? stores.memory : stores.candidates;
    if (store?.scanIdentities === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Adoption coverage requires metadata-only registry scanning.");
    const currentCursor = stableStringify({ query, phase, ...(cursor === undefined ? {} : { cursor }) });
    if (input.signal?.aborted) return { outcome: "cancelled", exhausted: false, cursor: currentCursor };
    let page: Awaited<ReturnType<NonNullable<Store["scanIdentities"]>>>;
    try {
      page = await store.scanIdentities({ limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "CANCELLED") throw error;
      await authorize(); return { outcome: "cancelled", exhausted: false, cursor: currentCursor };
    }
    const checked: { scope: { kind: "owner"; id: string }; id: string; at: number; request: MemoryAccessRequest }[] = [];
    let outcome: MemoryAdoptionVerification["outcome"] = "complete";
    for (const identity of page.records) {
      if (input.signal?.aborted) { outcome = "cancelled"; break; }
      if (identity.valid && identity.cleared) continue;
      const scope = identity.valid ? scopes.get(identity.scope) : undefined;
      if (!identity.valid || scope === undefined || identity.version !== 1 || identity.state !== "active") { outcome = "needs-reconcile"; continue; }
      // Unknown owners are rejected above without opening their secure body, including retired rows.
      const registryScope = { kind: "owner" as const, id: `${scope.scope}-${encodeMemoryOwner(scope.owner)}` };
      const row = await store.get(registryScope, identity.id, 1);
      if (row === undefined || row.at !== identity.at) { outcome = "needs-reconcile"; continue; }
      try {
        const decoded = phase === "memory" ? await legacyMemoryRow(row, scope) : await legacyCandidateRow(row, { ...scope, appId: stores.appId });
        const accessRequest: MemoryAccessRequest = { action: "manage-read", target: decoded.target };
        await access.check(accessRequest);
        checked.push({ scope: registryScope, id: identity.id, at: row.at, request: accessRequest });
        if (decoded.needsReconcile) outcome = "needs-reconcile";
        else if (decoded.toShape !== row.shape && outcome === "complete") outcome = "incomplete";
      } catch (error) {
        if (!isPrologueError(error) || !["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD"].includes(error.code)) throw error;
        outcome = "needs-reconcile";
      }
    }
    if (input.signal?.aborted) outcome = "cancelled";
    if (outcome !== "cancelled") for (const check of checked) {
      const row = await store.get(check.scope, check.id, 1);
      if (row?.at !== check.at) outcome = "needs-reconcile";
    }
    await authorize();
    await access.checkMany(checked.map((check) => check.request));
    if (input.signal?.aborted) outcome = "cancelled";
    const continuation = outcome === "cancelled" ? currentCursor : page.cursor !== undefined
      ? stableStringify({ query, phase, cursor: page.cursor }) : phase === "memory" ? stableStringify({ query, phase: "memory-candidate" }) : undefined;
    return freezeMemoryValue({ outcome, exhausted: continuation === undefined, ...(continuation === undefined ? {} : { cursor: continuation }) });
  };
}
