import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { checkMemoryCancellation, freezeMemoryValue, type MemoryRowStore, type MemoryScope, type MemoryStoredRow } from "./memory-record.js";
import type { MemoryAccess, MemoryAccessRequest } from "./access.js";
import type { MemoryAdoptionRecord } from "./adoption.js";
import type { LegacyMemoryRow } from "./legacy-memory.js";
import { normalizeAdoptionScan, scanAdoptionPage, type MemoryAdoptionScanInput } from "./adoption-scan.js";

export type MemoryAdoptionCleanupInput = MemoryAdoptionScanInput;
export interface MemoryAdoptionCleanupItem {
  readonly ref: MemoryAdoptionRecord["ref"];
  readonly expectedVersion: number;
  readonly identity: { readonly scope: MemoryScope; readonly owner: string };
  readonly sessionRef: ExactRef<"session">;
  readonly state: MemoryAdoptionRecord["state"];
  readonly reason: "session-missing" | "session-purged";
}
export interface MemoryAdoptionCleanupPage {
  readonly outcome: "completed" | "partial" | "cancelled";
  readonly items: readonly MemoryAdoptionCleanupItem[];
  readonly issues: readonly { readonly code: string }[];
  readonly cursor?: string;
  readonly exhausted: boolean;
}
type CleanupResult = { readonly item: MemoryAdoptionCleanupItem; readonly request: MemoryAccessRequest;
  readonly at: number; readonly assertSession: () => void };
const conflict = (): never => { throw createPrologueError("STORAGE_CONFLICT", "A cleanup target changed before its preview could be authorized."); };

/** Read-only maintenance using the adoption decoder and the existing owner's lane. */
export class MemoryAdoptionCleanup<T extends object> {
  constructor(private readonly store: { readonly scan?: MemoryRowStore["scan"]; readonly get: MemoryRowStore["get"] } | undefined, private readonly access: MemoryAccess,
    private readonly decode: (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => Promise<LegacyMemoryRow<T>>) {}

  async run(request: MemoryAdoptionCleanupInput, enqueue: <V>(work: () => Promise<V>) => Promise<V>): Promise<MemoryAdoptionCleanupPage> {
    const fixed = normalizeAdoptionScan(request, this.access, "cleanup");
    return enqueue(() => this.preview(fixed));
  }

  private async inspect(decoded: LegacyMemoryRow<T>, row: MemoryStoredRow, input: MemoryAdoptionCleanupInput): Promise<CleanupResult | undefined> {
    const target = decoded.target, request = { action: "delete" as const, target };
    await this.access.check(request);
    checkMemoryCancellation(input.signal);
    if (target.sessionRef === undefined) return undefined;
    const session = await this.access.observeSession!(target.sessionRef);
    if (session.state === "active" || session.state === "archived") return undefined;
    return { item: { ref: target.ref, expectedVersion: target.version, identity: { scope: target.scope, owner: target.owner },
      sessionRef: target.sessionRef, state: decoded.record.state, reason: session.state === "purged" ? "session-purged" : "session-missing" },
      request, at: row.at, assertSession: session.assertCurrent };
  }

  private async preview(fixed: ReturnType<typeof normalizeAdoptionScan>): Promise<MemoryAdoptionCleanupPage> {
    const { input, cursor, query } = fixed, permission = { scope: input.scope, owner: input.owner, filter: {} };
    await this.access.authorizeManagement(permission);
    if (this.access.observeSession === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Cleanup preview requires canonical Session observation.");
    const cancelled = (): MemoryAdoptionCleanupPage => freezeMemoryValue({ outcome: "cancelled", items: [], issues: [], exhausted: false,
      ...(cursor === undefined ? {} : { cursor: stableStringify({ query, cursor }) }) });
    const results: CleanupResult[] = [], issues: { code: string }[] = [];
    try {
      checkMemoryCancellation(input.signal);
      const { page, scope } = await scanAdoptionPage(this.store, fixed);
      for (const row of page.rows) {
        checkMemoryCancellation(input.signal);
        let decoded: LegacyMemoryRow<T>;
        try { decoded = await this.decode(row, input); } catch (error) {
          if (isPrologueError(error) && ["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD", "STORAGE_RECONCILE_REQUIRED"].includes(error.code)) {
            issues.push({ code: error.code }); continue;
          }
          throw error;
        }
        if (decoded.needsReconcile || (decoded.record.state === "pending" && "decision" in decoded.value && decoded.value.decision !== undefined)) {
          issues.push({ code: "STORAGE_RECONCILE_REQUIRED" }); continue;
        }
        const result = await this.inspect(decoded, row, input);
        if (result !== undefined) results.push(result);
      }
      await this.access.authorizeManagement(permission);
      const assertCurrent = await this.access.checkCurrent(results.map(result => result.request));
      for (const result of results) {
        const current = await this.store!.get(scope, result.item.ref.id, 1);
        if (current === undefined || current.at !== result.at) conflict();
        const session = await this.access.observeSession!(result.item.sessionRef);
        if (session.state !== (result.item.reason === "session-purged" ? "purged" : undefined)) conflict();
        // Keep the original proof: an intervening transition must not be hidden by a fresh observation.
        result.assertSession(); session.assertCurrent();
      }
      await this.access.authorizeManagement(permission);
      assertCurrent();
      for (const result of results) result.assertSession();
      checkMemoryCancellation(input.signal);
      return freezeMemoryValue({ outcome: issues.length > 0 ? "partial" : "completed", items: results.map(result => result.item), issues,
        exhausted: page.exhausted, ...(page.cursor === undefined ? {} : { cursor: stableStringify({ query, cursor: page.cursor }) }) });
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "CANCELLED") throw error;
      await this.access.authorizeManagement(permission);
      return cancelled();
    }
  }
}
