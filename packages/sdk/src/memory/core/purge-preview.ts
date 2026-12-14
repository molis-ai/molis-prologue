import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, memoryRegistryScope, type MemoryRecord, type MemoryRowStore, type MemoryScope, type MemoryStoredRow, type StoredMemory } from "./memory-record.js";
import type { MemoryAccess, MemoryAccessRequest, MemoryAccessTarget, MemoryGrant } from "./access.js";
import type { MemorySourceRef } from "./candidate-sources.js";
import { normalizeMemoryScan, scanMemoryPage, type MemoryScopeScanInput } from "./scope-scan.js";

import { assertSessionPurgeSelection, normalizePurgePage, type MemorySessionPurgePreviewInput, type MemorySessionPurgeSelection } from "./purge-selection.js";

export interface DecodedPurgeRow {
  readonly value: StoredMemory;
  readonly target: MemoryAccessTarget;
}

export interface MemoryScopedPurgePreviewInput extends MemoryScopeScanInput {
  /** Exact canonical binding only. Evidence links never select a target. */
  readonly sessionRef?: ExactRef<"session">;
}
export type MemoryPurgePreviewInput = MemoryScopedPurgePreviewInput | MemorySessionPurgePreviewInput;
type TargetIdentity = {
  readonly expectedVersion: number;
  readonly identity: { readonly scope: MemoryScope; readonly owner: string };
  readonly sessionRef?: MemoryRecord["meta"]["sessionRef"];
};
export type MemoryPurgePreviewItem = TargetIdentity & {
  readonly ref: MemoryRecord["ref"];
  readonly state: MemoryRecord["status"] | "tombstoned";
  /** Persisted source identities only; absence is not proof that no source exists. Never resolves source bodies. */
  readonly sources?: readonly MemorySourceRef[];
};
export interface MemoryPurgePreviewPage {
  /** Page-local result; earlier partial pages cannot be erased by a later completed page. */
  readonly outcome: "completed" | "partial" | "cancelled";
  readonly items: readonly MemoryPurgePreviewItem[];
  readonly issues: readonly { readonly code: string }[];
  readonly cursor?: string;
  readonly exhausted: boolean;
}
type Result = { readonly item: MemoryPurgePreviewItem; readonly assertSession: () => void };
/** Online deletion identities; the existing owner retains the queue, authority and actual purge. */
export class MemoryPurgePreview {
  constructor(private readonly store: Pick<MemoryRowStore, "scanValidated" | "scanIdentities" | "inspectIdentity" | "get"> | undefined,
    private readonly access: MemoryAccess,
    private readonly decode: (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => DecodedPurgeRow) {}

  async run(request: MemoryPurgePreviewInput, enqueue: <V>(work: () => Promise<V>) => Promise<V>): Promise<MemoryPurgePreviewPage> {
    if (request !== null && typeof request === "object" && Object.prototype.hasOwnProperty.call(request, "selection")) {
      const fixed = normalizePurgePage(request as MemorySessionPurgePreviewInput, this.access, ["selection", "limit", "cursor", "signal"], input => {
        assertSessionPurgeSelection(input.selection);
        return { selection: input.selection };
      });
      return enqueue(() => this.previewSession(fixed));
    }
    const fixed = normalizeMemoryScan(request as MemoryScopedPurgePreviewInput, this.access);
    return enqueue(() => this.preview(fixed));
  }

  private async inspect(decoded: DecodedPurgeRow, input: { readonly signal?: AbortSignal; readonly selection?: MemorySessionPurgeSelection }, grant: MemoryGrant): Promise<Result> {
    const target = decoded.target, request: MemoryAccessRequest = { action: "delete" as const, target,
      ...(input.selection === undefined ? {} : { purgeSelection: input.selection }) };
    if (target.sessionRef !== undefined && this.access.observeSession === undefined)
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Purge preview requires canonical Session observation for a bound target.");
    const session = target.sessionRef === undefined ? undefined : await this.access.observeSession!(target.sessionRef);
    checkMemoryCancellation(input.signal);
    await this.access.check(request, grant);
    checkMemoryCancellation(input.signal);
    const base = { expectedVersion: target.version, identity: { scope: target.scope, owner: target.owner },
      ...(target.sessionRef === undefined ? {} : { sessionRef: target.sessionRef }) };
    const value = decoded.value;
    const item: MemoryPurgePreviewItem = { ...base, ref: target.ref, state: value.tombstoned ? "tombstoned" : value.status,
      ...(value.sources === undefined ? {} : { sources: value.sources.map(({ eventId, version }) => ({ eventId, version })) }) };
    return { item, assertSession: session?.assertCurrent ?? (() => {}) };
  }

  private async previewSession(fixed: ReturnType<typeof normalizePurgePage<MemorySessionPurgePreviewInput>>): Promise<MemoryPurgePreviewPage> {
    const { input, cursor, limit } = fixed;
    // One decision for the Session deletion: it covers the originals bound to that Session, in any scope.
    const grant = await this.access.authorize({ operation: "delete", scopes: [], purgeSelection: input.selection });
    checkMemoryCancellation(input.signal);
    if (this.store?.scanIdentities === undefined || this.store.inspectIdentity === undefined)
      throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Session purge preview requires canonical registry inspection.");
    const store = this.store;
    const results: Result[] = [], issues: { code: string }[] = [];
    const page = await this.store.scanIdentities({ limit, ...(cursor === undefined ? {} : { cursor }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      inspect: async identity => {
        checkMemoryCancellation(input.signal);
        if (identity.valid && identity.cleared) return;
        if (!identity.valid || identity.state !== "active" || !identity.scope.startsWith("owner.")) {
          issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); return;
        }
        // This is the canonical registry address, not a guessed business owner or project.
        const address = { kind: "owner" as const, id: identity.scope.slice("owner.".length) };
        const row = await store.get(address, identity.id);
        checkMemoryCancellation(input.signal);
        if (row === undefined || row.at !== identity.at) throw createPrologueError("STORAGE_CONFLICT", "A Session purge scan changed.");
        let decoded: DecodedPurgeRow;
        try {
          const raw = row.value as { scope?: MemoryScope; owner?: string } | undefined;
          if (!raw || !["user", "app", "project", "session", "character"].includes(raw.scope!) || typeof raw.owner !== "string" || !raw.owner.trim()
            || `owner.${memoryRegistryScope(raw.scope!, raw.owner).id}` !== identity.scope)
            throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The canonical memory address and row identity disagree.");
          decoded = this.decode(row, { scope: raw.scope!, owner: raw.owner });
        } catch (error) {
          if (!isPrologueError(error) || !["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD", "STORAGE_RECONCILE_REQUIRED"].includes(error.code)) throw error;
          issues.push({ code: error.code }); return;
        }
        if (decoded.target.sessionRef?.id !== input.selection.sessionRef.id) return;
        results.push(await this.inspect(decoded, input, grant));
      },
    });
    grant.assertCurrent(); for (const result of results) result.assertSession(); checkMemoryCancellation(input.signal);
    return freezeMemoryValue({ outcome: issues.length ? "partial" : "completed", items: results.map(result => result.item), issues,
      exhausted: page.exhausted, ...(page.cursor === undefined ? {} : { cursor: fixed.continuation(page.cursor) }) });
  }

  private async preview(fixed: ReturnType<typeof normalizeMemoryScan>): Promise<MemoryPurgePreviewPage> {
    const { input, cursor, query } = fixed;
    // One decision for the scope; every listed original is checked locally under it.
    const grant = await this.access.authorize({ operation: "delete", scopes: [{ scope: input.scope, owner: input.owner }] });
    const results: Result[] = [], issues: { code: string }[] = [];
    try {
      checkMemoryCancellation(input.signal);
      const { page } = await scanMemoryPage({ scan: this.store?.scanValidated?.bind(this.store) }, fixed);
      checkMemoryCancellation(input.signal);
      if (page.damaged?.length) issues.push({ code: "STORAGE_RECONCILE_REQUIRED" });
      for (const row of page.rows) {
        let decoded: DecodedPurgeRow;
        try { decoded = this.decode(row, input); } catch (error) {
          if (isPrologueError(error) && ["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD", "STORAGE_RECONCILE_REQUIRED"].includes(error.code)) {
            issues.push({ code: error.code }); continue;
          }
          throw error;
        }
        checkMemoryCancellation(input.signal);
        if (fixed.sessionRef !== undefined && decoded.target.sessionRef?.id !== fixed.sessionRef.id) continue;
        results.push(await this.inspect(decoded, input, grant));
      }
      grant.assertCurrent(); for (const result of results) result.assertSession(); checkMemoryCancellation(input.signal);
      return freezeMemoryValue({ outcome: issues.length ? "partial" : "completed", items: results.map(result => result.item), issues,
        exhausted: page.exhausted, ...(page.cursor === undefined ? {} : { cursor: stableStringify({ query, cursor: page.cursor }) }) });
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "CANCELLED") throw error;
      return freezeMemoryValue({ outcome: "cancelled", items: [], issues: [], exhausted: false,
        ...(cursor === undefined ? {} : { cursor: stableStringify({ query, cursor }) }) });
    }
  }
}
