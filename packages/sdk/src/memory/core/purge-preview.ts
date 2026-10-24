import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, type MemoryEntry, type MemoryRowStore, type MemoryScope, type MemoryStoredRow, type StoredMemory } from "./memory-record.js";
import type { MemoryAccess, MemoryAccessRequest } from "./access.js";
import type { MemoryAdoptionRecord } from "./adoption.js";
import type { ScopedCandidate } from "./candidates.js";
import type { StoredCandidate } from "./candidate-records.js";
import type { MemorySourceRef } from "./candidate-sources.js";
import type { LegacyMemoryRow } from "./legacy-memory.js";
import { normalizeMemoryScan, scanMemoryPage, type MemoryScopeScanInput } from "./scope-scan.js";

export interface MemoryPurgePreviewInput extends MemoryScopeScanInput {
  /** Exact canonical binding only. Evidence links never select a target. */
  readonly sessionRef?: ExactRef<"session">;
}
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
type Result = { readonly item: MemoryPurgePreviewItem; readonly request: MemoryAccessRequest;
  readonly at: number; readonly sessionState?: "active" | "archived" | "purged"; readonly assertSession: () => void };
type Value = StoredMemory | StoredCandidate;

/** Online deletion identities; the existing owner retains the queue, authority and actual purge. */
export class MemoryPurgePreview<T extends Value> {
  constructor(private readonly store: { readonly scanValidated?: MemoryRowStore["scanValidated"]; readonly get: MemoryRowStore["get"] } | undefined,
    private readonly access: MemoryAccess,
    private readonly decode: (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => Promise<LegacyMemoryRow<T>>) {}

  async run(request: MemoryPurgePreviewInput, enqueue: <V>(work: () => Promise<V>) => Promise<V>): Promise<MemoryPurgePreviewPage> {
    const fixed = normalizeMemoryScan(request, this.access, "purge-preview");
    return enqueue(() => this.preview(fixed));
  }

  private async inspect(decoded: LegacyMemoryRow<T>, row: MemoryStoredRow, input: MemoryPurgePreviewInput): Promise<Result> {
    const target = decoded.target, request = { action: "delete" as const, target };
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
