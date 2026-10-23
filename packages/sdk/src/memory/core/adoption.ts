import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { assertMemoryMeta, checkMemoryCancellation, encodeMemoryOwner, freezeMemoryValue,
  type MemoryMeta, type MemoryScope, type MemoryStoredRow, type MemoryRowStore } from "./memory-record.js";
import type { MemoryClassification } from "./policy.js";
import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import type { MemoryAccess, MemoryAccessRequest } from "./access.js";
import type { LegacyMemoryRow } from "./legacy-memory.js";

/** App classification receives no stored body, evidence or previous operation input. */
export interface MemoryAdoptionRecord {
  readonly ref: ExactRef<"memory"> | ExactRef<"memory-candidate">;
  readonly version: number;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly meta: Omit<MemoryMeta, "evidence" | "appliesWhen">;
  readonly state: "active" | "paused" | "disabled" | "tombstoned" | "pending" | "accepted" | "promoted" | "discarded" | "expired" | "cancelled";
}

/** Explicit offline conversion only; callers stop all writers and reopen afterward. */
export interface MemoryAdoptionInput {
  readonly kind: "memory" | "memory-candidate";
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly limit?: number;
  readonly cursor?: string;
  readonly classify: (record: MemoryAdoptionRecord) => MemoryClassification | undefined;
  readonly signal?: AbortSignal;
}

export interface MemoryAdoptionItem {
  readonly ref: MemoryAdoptionRecord["ref"];
  readonly version: number;
  readonly fromShape: number;
  readonly toShape: number;
  readonly outcome: "adopted" | "current" | "needs-reconcile" | "conflict" | "unknown";
  readonly code?: string;
}

export interface MemoryAdoptionPage {
  readonly outcome: "completed" | "partial" | "cancelled";
  readonly items: readonly MemoryAdoptionItem[];
  /** A bad row may have no trustworthy public identity. Codes never contain its raw fields. */
  readonly issues: readonly { readonly code: string }[];
  readonly cursor?: string;
  /** Exhaustion is scoped to this pass, not a cross-process snapshot or migration lock. */
  readonly exhausted: boolean;
}

interface AdoptionStore<T> {
  readonly scan?: MemoryRowStore["scan"];
  get: MemoryRowStore["get"];
  put(input: { scope: { kind: "owner"; id: string }; id: string; version: number; shape: number; value: T;
    expectedAt: number; signal?: AbortSignal; beforeCommit?: () => Promise<void | (() => void)> }): Promise<{ readonly at: number }>;
}
const invalid = (): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That offline adoption request is invalid."); };

/** A bounded, explicit format conversion through the existing domain store and CAS. No migration state is retained. */
export class MemoryAdoption<T extends { id: string; version: number; meta?: MemoryMeta }> {
  constructor(private readonly store: AdoptionStore<T> | undefined, private readonly access: MemoryAccess,
    private readonly decode: (row: MemoryStoredRow, scope: { scope: MemoryScope; owner: string }) => Promise<LegacyMemoryRow<T>>) {}

  private normalize(request: MemoryAdoptionInput) {
    this.access.assertManagement();
    const fields = memoryDataFields(request, 7);
    if (typeof fields.classify !== "function") invalid();
    const { classify, ...data } = fields;
    const input = snapshotMemoryContent(data, this.access.contentLimits, { signal: true });
    if (Object.keys(input).some((key) => !["kind", "scope", "owner", "limit", "cursor", "signal"].includes(key))
      || !["memory", "memory-candidate"].includes(input.kind) || !["user", "app", "project", "session", "character"].includes(input.scope)
      || typeof input.owner !== "string" || !input.owner.trim()) invalid();
    const limit = input.limit ?? this.access.management.limits.maxPageItems;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > this.access.management.limits.maxPageItems) invalid();
    const query = stableStringify({ kind: input.kind, scope: input.scope, owner: input.owner, binding: this.access.management.binding });
    let cursor: string | undefined;
    if (input.cursor !== undefined) {
      let token: { query: string; cursor: string };
      try { token = JSON.parse(input.cursor); } catch { invalid(); }
      if (token! === null || typeof token! !== "object" || Object.keys(token!).some((key) => !["query", "cursor"].includes(key))
        || token!.query !== query || typeof token!.cursor !== "string" || !token!.cursor) invalid();
      cursor = token!.cursor;
    }
    return { input, classify, query, cursor, limit: Math.min(1000, limit, this.access.management.limits.maxScanRecords) };
  }

  private async convert(stored: MemoryStoredRow, input: MemoryAdoptionInput): Promise<{ item: MemoryAdoptionItem; request: MemoryAccessRequest; at: number }> {
    const decoded = await this.decode(stored, input);
    const before = decoded.target;
    await this.access.check({ action: "manage-read", target: before });
    checkMemoryCancellation(input.signal);
    let value = decoded.value;
    if (decoded.toShape !== stored.shape && !decoded.needsReconcile && decoded.record.state !== "tombstoned" && value.meta?.classification === undefined) {
      let classification: MemoryClassification | undefined;
      try { classification = input.classify(freezeMemoryValue(decoded.record)); }
      catch { throw createPrologueError("MEMORY_META_INVALID", "The App could not classify that legacy memory."); }
      if (classification !== undefined) {
        const fixed = snapshotMemoryContent(classification, this.access.contentLimits);
        const meta = this.access.prepareAdoption({ ...value.meta, classification: fixed });
        assertMemoryMeta(meta); value = { ...value, meta };
      }
    }
    const after = decoded.record.state === "tombstoned" || value.meta?.classification === undefined ? before : { ...before, classification: value.meta.classification };
    const request: MemoryAccessRequest = { action: "manage-read", target: after, before };
    const guard = async () => {
      await this.access.authorizeManagement({ scope: input.scope, owner: input.owner, filter: {} });
      return this.access.checkCurrent([request]);
    };
    await guard(); checkMemoryCancellation(input.signal);
    const base = { ref: decoded.record.ref, version: decoded.record.version, fromShape: stored.shape, toShape: decoded.toShape };
    if (decoded.needsReconcile || decoded.toShape === stored.shape) return {
      item: { ...base, outcome: decoded.needsReconcile ? "needs-reconcile" : "current" }, request, at: stored.at,
    };
    const scope = { kind: "owner" as const, id: `${input.scope}-${encodeMemoryOwner(input.owner)}` };
    try {
      const receipt = await this.store!.put({ scope, id: value.id, version: 1, shape: decoded.toShape, value,
        expectedAt: stored.at, beforeCommit: guard, ...(input.signal === undefined ? {} : { signal: input.signal }) });
      return { item: { ...base, outcome: "adopted" }, request, at: receipt.at };
    } catch (error) {
      if (isPrologueError(error) && ["MEMORY_SCOPE_DENIED", "RUNTIME_MODULE_UNAVAILABLE"].includes(error.code)) throw error;
      if (!input.signal?.aborted) {
        try {
          const current = await this.store!.get(scope, value.id, 1);
          if (current?.shape === decoded.toShape && stableStringify(current.value) === stableStringify(value)) {
            return { item: { ...base, outcome: "adopted" }, request, at: current.at };
          }
        } catch { /* A failed read cannot turn an uncertain dispatch into a successful adoption. */ }
      }
      const conflict = isPrologueError(error) && error.code === "STORAGE_CONFLICT";
      return { item: { ...base, outcome: conflict ? "conflict" : "unknown", ...(isPrologueError(error) ? { code: error.code } : {}) }, request, at: stored.at };
    }
  }

  async run(request: MemoryAdoptionInput, enqueue: <V>(work: () => Promise<V>) => Promise<V>): Promise<MemoryAdoptionPage> {
    const fixed = this.normalize(request);
    return enqueue(() => this.convertPage(fixed));
  }

  private async convertPage({ input, classify, query, cursor, limit }: ReturnType<MemoryAdoption<T>["normalize"]>): Promise<MemoryAdoptionPage> {
    if (this.store?.scan === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Offline adoption requires a bounded persistent registry.");
    const permission = { scope: input.scope, owner: input.owner, filter: {} };
    await this.access.authorizeManagement(permission);
    const cancelledPage = (): MemoryAdoptionPage => freezeMemoryValue({ outcome: "cancelled", items: [], issues: [], exhausted: false,
      ...(cursor === undefined ? {} : { cursor: stableStringify({ query, cursor }) }) });
    if (input.signal?.aborted) return cancelledPage();
    const scope = { kind: "owner" as const, id: `${input.scope}-${encodeMemoryOwner(input.owner)}` };
    let page: Awaited<ReturnType<NonNullable<MemoryRowStore["scan"]>>>;
    try {
      page = await this.store.scan(scope, { limit, ...(cursor === undefined ? {} : { cursor }), ...(input.signal === undefined ? {} : { signal: input.signal }) });
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "CANCELLED") throw error;
      await this.access.authorizeManagement(permission); return cancelledPage();
    }
    if (!Number.isSafeInteger(page.scanned) || page.scanned < page.rows.length || page.scanned > limit
      || (!page.exhausted && (!page.cursor || page.cursor === cursor))) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "That adoption scan did not respect its bounded continuation.");
    }
    const results: Awaited<ReturnType<MemoryAdoption<T>["convert"]>>[] = [];
    const issues: { code: string }[] = [];
    let cancelled = false, stopped = false;
    for (const row of page.rows) {
      if (input.signal?.aborted) { cancelled = true; break; }
      try {
        const result = await this.convert(row, { ...input, classify }); results.push(result);
        if (["conflict", "unknown"].includes(result.item.outcome)) { stopped = true; break; }
      } catch (error) {
        if (isPrologueError(error) && error.code === "CANCELLED") { cancelled = true; break; }
        if (isPrologueError(error) && ["MEMORY_NOT_ACCEPTED", "MEMORY_META_INVALID", "REGISTRY_SHAPE_AHEAD"].includes(error.code)) {
          issues.push({ code: error.code }); continue;
        }
        throw error;
      }
    }
    cancelled ||= input.signal?.aborted === true;
    if (!cancelled) for (const result of results) {
      if (result.item.outcome === "conflict" || result.item.outcome === "unknown") continue;
      const current = await this.store.get(scope, result.item.ref.id, 1);
      if (current === undefined || current.at !== result.at) throw createPrologueError("STORAGE_CONFLICT", "An adopted record changed before its receipt could be authorized.");
    }
    await this.access.authorizeManagement(permission);
    await this.access.checkMany(results.map((result) => result.request));
    cancelled ||= input.signal?.aborted === true;
    // A partial page is resumed from its beginning; converted rows are immutable current results on retry.
    const continuation = cancelled || stopped ? cursor : page.cursor;
    return freezeMemoryValue({ outcome: cancelled ? "cancelled" : stopped || issues.length > 0 || results.some((row) => row.item.outcome === "needs-reconcile") ? "partial" : "completed",
      items: results.map((result) => result.item), issues, exhausted: !cancelled && !stopped && page.exhausted,
      ...(continuation === undefined ? {} : { cursor: stableStringify({ query, cursor: continuation }) }) });
  }
}
