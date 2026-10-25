import { createPrologueError, isPrologueError, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, memoryRegistryScope, MEMORY_REGISTRY_VERSION, type MemoryEntry, type MemoryRowStore, type MemoryScope, type MemoryStoredRow, type StoredMemory } from "./memory-record.js";
import type { MemoryAccess, MemoryAccessRequest } from "./access.js";
import type { MemoryAdoptionRecord } from "./adoption.js";
import type { ScopedCandidate } from "./candidates.js";
import type { StoredCandidate } from "./candidate-records.js";
import type { MemorySourceRef } from "./candidate-sources.js";
import type { LegacyMemoryRow } from "./legacy-memory.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import { normalizeMemoryScan, scanMemoryPage, type MemoryScopeScanInput } from "./scope-scan.js";

import { assertSessionPurgeSelection, invalidPurgeSelection, normalizePurgePage, type MemorySessionPurgePreviewInput, type MemorySessionPurgeSelection } from "./purge-selection.js";

export interface MemoryScopedPurgePreviewInput extends MemoryScopeScanInput {
  /** Exact canonical binding only. Evidence links never select a target. */
  readonly sessionRef?: ExactRef<"session">;
}
export type MemoryPurgePreviewInput = MemoryScopedPurgePreviewInput | MemorySessionPurgePreviewInput;
type TargetIdentity = {
  readonly expectedVersion: number;
  readonly identity: { readonly scope: MemoryScope; readonly owner: string };
  readonly sessionRef?: MemoryEntry["meta"]["sessionRef"];
};
export type MemoryPurgePreviewItem = TargetIdentity & (
  | { readonly kind: "memory"; readonly ref: MemoryEntry["ref"];
      readonly state: Exclude<MemoryAdoptionRecord["state"], ScopedCandidate["state"]> }
  | { readonly kind: "memory-candidate"; readonly ref: ScopedCandidate["ref"]; readonly state: ScopedCandidate["state"];
      /** null means no persisted source identity, not proof that no source exists. Never resolves source bodies. */
      readonly sources: readonly MemorySourceRef[] | null }
);
export interface MemoryPurgePreviewPage {
  /** Page-local result; earlier partial pages cannot be erased by a later completed page. */
  readonly outcome: "completed" | "partial" | "cancelled";
  readonly items: readonly MemoryPurgePreviewItem[];
  readonly issues: readonly { readonly code: string }[];
  readonly cursor?: string;
  readonly exhausted: boolean;
}
export interface MemoryRecoveryInput {
  readonly ref: ExactRef<"memory"> | ExactRef<"memory-candidate">;
  readonly identity: { readonly scope: MemoryScope; readonly owner: string };
  readonly signal?: AbortSignal;
}
export type MemoryInspection =
  | { readonly state: "present"; readonly target: MemoryPurgePreviewItem }
  | { readonly state: "cleared" }
  | { readonly state: "absent" };
export type MemoryRecoveryStore = Pick<MemoryRowStore, "get" | "scanValidated"> & {
  inspectIdentity(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number):
    Promise<{ readonly at: number; readonly tombstoned: boolean } | undefined>;
};
type Result = { readonly item: MemoryPurgePreviewItem; readonly request: MemoryAccessRequest;
  readonly at: number; readonly sessionState?: "active" | "archived" | "purged"; readonly assertSession: () => void };
type Value = StoredMemory | StoredCandidate;

/** Online deletion identities; the existing owner retains the queue, authority and actual purge. */
export class MemoryPurgePreview<T extends Value> {
  constructor(private readonly store: Pick<MemoryRowStore, "scanValidated" | "scanIdentities" | "inspectIdentity" | "get"> | undefined,
    private readonly access: MemoryAccess,
    private readonly decode: (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => Promise<LegacyMemoryRow<T>>) {}

  async run(request: MemoryPurgePreviewInput, enqueue: <V>(work: () => Promise<V>) => Promise<V>): Promise<MemoryPurgePreviewPage> {
    if (request !== null && typeof request === "object" && Object.prototype.hasOwnProperty.call(request, "selection")) {
      const fixed = normalizePurgePage(request as MemorySessionPurgePreviewInput, this.access, ["kind", "selection", "limit", "cursor", "signal"], input => {
        if (!["memory", "memory-candidate"].includes(input.kind)) invalidPurgeSelection();
        assertSessionPurgeSelection(input.selection);
        return { purpose: "session-preview", kind: input.kind, selection: input.selection };
      });
      return enqueue(() => this.previewSession(fixed));
    }
    const fixed = normalizeMemoryScan(request as MemoryScopedPurgePreviewInput, this.access, "purge-preview");
    return enqueue(() => this.preview(fixed));
  }

  /** Exact reads never turn an arbitrary missing id into a purge receipt. */
  async inspectExact(request: MemoryRecoveryInput, store: MemoryRecoveryStore): Promise<MemoryInspection> {
    this.access.assertManagement();
    const held = snapshotMemoryContent(memoryDataFields(request, 3), this.access.contentLimits, { signal: true });
    if (Object.keys(held).some(key => !["ref", "identity", "signal"].includes(key))
      || held.identity === null || typeof held.identity !== "object"
      || Object.keys(held.identity).some(key => !["scope", "owner"].includes(key)))
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Recovery inspection requires an exact scope and owner.");
    const kind = held.ref?.kind;
    if (kind !== "memory" && kind !== "memory-candidate")
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Recovery inspection requires an exact memory reference.");
    const ref = validateExactRef(held.ref, kind);
    if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Recovery inspection requires the canonical reference revision.");
    const fixed = normalizeMemoryScan({ kind, ...held.identity, ...(held.signal === undefined ? {} : { signal: held.signal }) }, this.access, "purge-preview");
    const input = fixed.input, permission = { scope: input.scope, owner: input.owner, filter: {} };
    await this.access.authorizeManagement(permission); checkMemoryCancellation(input.signal);
    const scope = memoryRegistryScope(input.scope, input.owner), identity = await store.inspectIdentity(scope, ref.id, MEMORY_REGISTRY_VERSION);
    checkMemoryCancellation(input.signal);
    let result: Result | undefined;
    if (identity !== undefined && !identity.tombstoned) {
      const row = await store.get(scope, ref.id, MEMORY_REGISTRY_VERSION);
      if (row === undefined || row.at !== identity.at) throw createPrologueError("STORAGE_CONFLICT", "The inspected memory changed.");
      const decoded = await this.decode(row, input);
      if (decoded.target.ref.kind !== ref.kind || decoded.target.ref.id !== ref.id || decoded.needsReconcile
        || "state" in decoded.value && decoded.value.state === "pending" && decoded.value.decision !== undefined)
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected memory has an unresolved identity or decision.");
      result = await this.inspect(decoded, row, input);
    }
    const current = result === undefined ? undefined : await this.access.checkCurrent([result.request]);
    await this.access.authorizeManagement(permission); checkMemoryCancellation(input.signal);
    const after = await store.inspectIdentity(scope, ref.id, MEMORY_REGISTRY_VERSION);
    if (identity?.at !== after?.at || identity?.tombstoned !== after?.tombstoned)
      throw createPrologueError("STORAGE_CONFLICT", "The inspected memory changed before its result could be used.");
    if (result?.item.sessionRef !== undefined) {
      const session = await this.access.observeSession!(result.item.sessionRef);
      if (session.state !== result.sessionState) throw createPrologueError("STORAGE_CONFLICT", "The inspected memory's Session changed.");
      session.assertCurrent();
    }
    current?.(); result?.assertSession(); checkMemoryCancellation(input.signal);
    return freezeMemoryValue(result !== undefined ? { state: "present", target: result.item }
      : { state: identity === undefined ? "absent" : "cleared" });
  }

  private async inspect(decoded: LegacyMemoryRow<T>, row: MemoryStoredRow, input: { readonly signal?: AbortSignal; readonly selection?: MemorySessionPurgeSelection }): Promise<Result> {
    const target = decoded.target, request: MemoryAccessRequest = { action: "delete" as const, target,
      ...(input.selection === undefined ? {} : { purgeSelection: input.selection }) };
    if (target.sessionRef !== undefined && this.access.observeSession === undefined)
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Purge preview requires canonical Session observation for a bound target.");
    const session = target.sessionRef === undefined ? undefined : await this.access.observeSession!(target.sessionRef);
    checkMemoryCancellation(input.signal);
    await this.access.check(request);
    checkMemoryCancellation(input.signal);
    const base = { expectedVersion: target.version, identity: { scope: target.scope, owner: target.owner },
      ...(target.sessionRef === undefined ? {} : { sessionRef: target.sessionRef }) };
    const value = decoded.value;
    let item: MemoryPurgePreviewItem;
    if (target.ref.kind === "memory-candidate" && "state" in value) {
      item = { ...base, kind: "memory-candidate", ref: target.ref, state: value.state,
        sources: value.sources?.map(({ eventId, version }) => ({ eventId, version })) ?? null };
    } else if (target.ref.kind === "memory" && "tombstoned" in value) {
      item = { ...base, kind: "memory", ref: target.ref,
        state: value.tombstoned ? "tombstoned" : value.disabled ? "disabled" : value.paused ? "paused" : "active" };
    } else throw createPrologueError("MEMORY_NOT_ACCEPTED", "That purge preview has an unsupported identity.");
    return { item, request, at: row.at, ...(session?.state === undefined ? {} : { sessionState: session.state }),
      assertSession: session?.assertCurrent ?? (() => {}) };
  }

  private async previewSession(fixed: ReturnType<typeof normalizePurgePage<MemorySessionPurgePreviewInput>>): Promise<MemoryPurgePreviewPage> {
    const { input, cursor, limit } = fixed;
    const permission = { purpose: "session-preview" as const, kind: input.kind, selection: input.selection };
    const current = await this.access.authorizePurgeInspection(permission);
    checkMemoryCancellation(input.signal);
    if (this.store?.scanIdentities === undefined || this.store.inspectIdentity === undefined)
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Session purge preview requires canonical registry inspection.");
    const page = await this.store.scanIdentities({ limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
    current(); checkMemoryCancellation(input.signal);
    const results: Result[] = [], issues: { code: string }[] = [];
    for (const identity of page.records) {
      current(); checkMemoryCancellation(input.signal);
      if (identity.valid && identity.cleared) continue;
      if (!identity.valid || identity.version !== 1 || identity.state !== "active" || !identity.scope.startsWith("owner.")) {
        issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); continue;
      }
      // This is the canonical registry address, not a guessed business owner or project.
      const address = { kind: "owner" as const, id: identity.scope.slice("owner.".length) };
      const row = await this.store.get(address, identity.id, 1);
      current(); checkMemoryCancellation(input.signal);
      if (row === undefined || row.at !== identity.at) throw createPrologueError("STORAGE_CONFLICT", "A Session purge scan changed.");
      let decoded: LegacyMemoryRow<T>;
      try {
        const raw = row.value as { scope?: MemoryScope; owner?: string } | undefined;
        if (!raw || !["user", "app", "project", "session", "character"].includes(raw.scope!) || typeof raw.owner !== "string" || !raw.owner.trim()
          || `owner.${memoryRegistryScope(raw.scope!, raw.owner).id}` !== identity.scope)
          throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The canonical memory address and row identity disagree.");
        decoded = await this.decode(row, { scope: raw.scope!, owner: raw.owner });
      } catch (error) {
        if (!isPrologueError(error) || !["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD", "STORAGE_RECONCILE_REQUIRED"].includes(error.code)) throw error;
        current(); checkMemoryCancellation(input.signal);
        issues.push({ code: error.code }); continue;
      }
      current(); checkMemoryCancellation(input.signal);
      if (stableStringify(decoded.target.sessionRef) !== stableStringify(input.selection.sessionRef)) continue;
      if (decoded.needsReconcile) { issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); continue; }
      results.push(await this.inspect(decoded, row, input));
      current(); checkMemoryCancellation(input.signal);
    }
    const entries = await this.access.checkCurrent(results.map(result => result.request));
    for (const result of results) {
      const identity = await this.store.inspectIdentity(memoryRegistryScope(result.item.identity.scope, result.item.identity.owner), result.item.ref.id, 1);
      current(); checkMemoryCancellation(input.signal);
      if (identity === undefined || identity.tombstoned || identity.at !== result.at)
        throw createPrologueError("STORAGE_CONFLICT", "A Session purge target changed before delivery.");
      result.assertSession();
    }
    const final = await this.access.authorizePurgeInspection(permission);
    entries(); current(); final(); checkMemoryCancellation(input.signal);
    await page.verify();
    entries(); current(); final(); for (const result of results) result.assertSession(); checkMemoryCancellation(input.signal);
    return freezeMemoryValue({ outcome: issues.length ? "partial" : "completed", items: results.map(result => result.item), issues,
      exhausted: page.exhausted, ...(page.cursor === undefined ? {} : { cursor: fixed.continuation(page.cursor) }) });
  }

  private async preview(fixed: ReturnType<typeof normalizeMemoryScan>): Promise<MemoryPurgePreviewPage> {
    const { input, cursor, query } = fixed, permission = { scope: input.scope, owner: input.owner, filter: {} };
    await this.access.authorizeManagement(permission);
    const cancelled = (): MemoryPurgePreviewPage => freezeMemoryValue({ outcome: "cancelled", items: [], issues: [], exhausted: false,
      ...(cursor === undefined ? {} : { cursor: stableStringify({ query, cursor }) }) });
    const results: Result[] = [], issues: { code: string }[] = [];
    try {
      checkMemoryCancellation(input.signal);
      const { page, scope } = await scanMemoryPage({ scan: this.store?.scanValidated?.bind(this.store) }, fixed);
      checkMemoryCancellation(input.signal);
      for (const row of page.rows) {
        let decoded: LegacyMemoryRow<T>;
        try { decoded = await this.decode(row, input); } catch (error) {
          if (isPrologueError(error) && ["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD", "STORAGE_RECONCILE_REQUIRED"].includes(error.code)) {
            issues.push({ code: error.code }); continue;
          }
          throw error;
        }
        checkMemoryCancellation(input.signal);
        if (fixed.sessionRef !== undefined && stableStringify(decoded.target.sessionRef) !== stableStringify(fixed.sessionRef)) continue;
        if (decoded.needsReconcile || ("state" in decoded.value && decoded.value.state === "pending" && decoded.value.decision !== undefined)) {
          issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); continue;
        }
        results.push(await this.inspect(decoded, row, input));
      }
      await this.access.authorizeManagement(permission);
      const current = await this.access.checkCurrent(results.map(result => result.request));
      checkMemoryCancellation(input.signal);
      for (const result of results) {
        const row = await this.store!.get(scope, result.item.ref.id, 1);
        checkMemoryCancellation(input.signal);
        if (row === undefined || row.at !== result.at)
          throw createPrologueError("STORAGE_CONFLICT", "A purge target changed before its preview could be authorized.");
        if (result.item.sessionRef !== undefined) {
          const observed = await this.access.observeSession!(result.item.sessionRef);
          if (observed.state !== result.sessionState)
            throw createPrologueError("STORAGE_CONFLICT", "A Session changed before its purge targets could be authorized.");
          observed.assertCurrent();
        }
        result.assertSession();
      }
      await this.access.authorizeManagement(permission);
      current();
      for (const result of results) result.assertSession();
      checkMemoryCancellation(input.signal);
      return freezeMemoryValue({ outcome: issues.length ? "partial" : "completed", items: results.map(result => result.item), issues,
        exhausted: page.exhausted, ...(page.cursor === undefined ? {} : { cursor: stableStringify({ query, cursor: page.cursor }) }) });
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "CANCELLED") throw error;
      await this.access.authorizeManagement(permission);
      return cancelled();
    }
  }
}
