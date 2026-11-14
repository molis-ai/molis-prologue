import { memoryDataFields, snapshotMemoryContent } from "./content.js";
import { createPrologueError, isPrologueError, stableStringify, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { MemoryMutations, type MemoryCommand } from "./memory-mutations.js";
import { assertMemoryChange, assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation, decodeMemoryRow,
  freezeMemoryValue, isUncommittedMemoryMutation, type MemoryEntry, type MemoryMeta, type MemoryScope } from "./memory-record.js";
import { MemoryRecords, type Held } from "./memory-storage.js";
import type { MemoryClassFilter } from "./policy.js";

export interface MemoryScanCost {
  readonly directoryEntries: number | "unknown";
  readonly directoryEnumerations: number | "unknown";
  readonly directoryTraversal: "full" | "bounded" | "unknown";
  readonly metadataReads: number | "unknown";
  readonly bodyReads: number;
}
export interface MemoryManagementFilter extends MemoryClassFilter {
  /** null selects entries without a namespace; omission selects all authorized namespaces. */
  readonly namespace?: string | null;
  readonly sources?: readonly string[];
  readonly states?: readonly ("active" | "paused" | "disabled")[];
  /** Compared with one Host clock snapshot at this page query's start, including its internal scans. */
  readonly expired?: boolean;
  /** Omitted means live records only. Logical tombstones never return deleted content. */
  readonly tombstone?: boolean;
}
export interface MemoryPageQuery {
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly filter?: MemoryManagementFilter;
  readonly limit?: number;
  readonly scanLimit?: number;
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}
export interface MemoryPage {
  readonly items: readonly MemoryEntry[];
  readonly cursor?: string;
  readonly exhausted: boolean;
  readonly stopped: "end" | "limit" | "scan-limit" | "unknown";
  readonly total: { readonly kind: "exact"; readonly value: number } | { readonly kind: "unknown" };
  /** Physical workload is hidden unless the App explicitly grants diagnostic permission. */
  readonly scanned: number | "unknown";
  readonly cost: Readonly<Omit<MemoryScanCost, "bodyReads"> & { bodyReads: number | "unknown" }>;
}
export type MemoryBatchMutation = Exclude<MemoryCommand, { readonly kind: "replace" | "renew" }>;
export interface MemoryBatchItem {
  readonly ref: ExactRef<"memory">;
  readonly expectedVersion: number;
  readonly operationId: string;
  readonly mutation: MemoryBatchMutation;
}
export interface MemoryPreviewInput {
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly items: readonly MemoryBatchItem[];
  readonly signal?: AbortSignal;
}
/** A serializable, bounded decision, not an authorization token. */
export interface MemoryBatchPreview {
  readonly version: 1;
  readonly binding: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly items: readonly MemoryBatchItem[];
}
export type MemoryBatchItemResult = {
  readonly ref: ExactRef<"memory">;
  readonly operationId: string;
} & (
  | { readonly status: "completed"; readonly version: number }
  | { readonly status: "already-absent" }
  | { readonly status: "conflict"; readonly code: string }
  /** This invocation did not dispatch the item; earlier attempts remain unproven. */
  | { readonly status: "not-executed"; readonly reason: "cancelled" | "stopped" }
  | { readonly status: "unknown"; readonly code: string }
);
export interface MemoryBatchResult { readonly results: readonly MemoryBatchItemResult[] }

const invalid = (message: string): never => { throw createPrologueError("MEMORY_NOT_ACCEPTED", message); };
const plain = (value: unknown, keys: readonly string[]): void => {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) invalid("That memory management request has an unsupported shape.");
};
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const owner = (scope: MemoryScope, value: string): void => {
  if (!["user", "app", "character", "session", "project"].includes(scope) || !text(value)) invalid("A memory query needs a scope and owner.");
};
const positive = (value: number | undefined, maximum: number): number => {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) invalid("A memory management limit must be a positive integer.");
  return Math.min(value ?? maximum, maximum);
};
function normalizeFilter(input: MemoryManagementFilter = {}): MemoryManagementFilter {
  plain(input, ["namespace", "scenes", "kinds", "lifecycles", "extra", "sources", "states", "expired", "tombstone"]);
  const values = (value: readonly string[]): string[] => {
    if (!Array.isArray(value) || value.some((one) => !text(one))) invalid("Memory filter values must be nonempty identifiers.");
    return [...new Set(value)].sort();
  };
  const out: Record<string, unknown> = {};
  for (const key of ["scenes", "kinds", "lifecycles", "sources", "states"] as const) {
    if (input[key] !== undefined) out[key] = values(input[key]);
  }
  if (input.states?.some((state) => !["active", "paused", "disabled"].includes(state))) invalid("That memory state filter is unsupported.");
  if (input.namespace !== undefined) {
    if (input.namespace !== null) assertMemoryMeta({ namespace: input.namespace });
    out.namespace = input.namespace;
  }
  for (const key of ["expired", "tombstone"] as const) if (input[key] !== undefined) {
    if (typeof input[key] !== "boolean") invalid("That memory state filter must be boolean.");
    out[key] = input[key];
  }
  if (input.extra !== undefined) {
    if (input.extra === null || typeof input.extra !== "object" || Array.isArray(input.extra)) invalid("Additional category filters must be an object.");
    out.extra = Object.fromEntries(Object.entries(input.extra).map(([key, value]) => {
      if (!text(key)) invalid("An additional category needs an identifier.");
      return [key, values(value)];
    }));
  }
  return out as MemoryManagementFilter;
}
function validateMutation(command: MemoryBatchMutation): void {
  if (command === null || typeof command !== "object") invalid("A memory preview needs an explicit mutation.");
  switch (command.kind) {
    case "update": plain(command, ["kind", "change"]); plain(command.change, ["text", "origin", "meta"]); assertMemoryChange(command.change); break;
    case "setMeta": plain(command, ["kind", "meta"]); assertMemoryMeta(command.meta); break;
    case "pause": case "disable": plain(command, ["kind", "reason"]); if (!text(command.reason) || command.reason.length > 200) invalid("A nonactive memory state needs a bounded reason."); break;
    case "restore":
      plain(command, ["kind", "version", "note"]);
      if (!Number.isSafeInteger(command.version) || command.version < 1
        || (command.note !== undefined && (!text(command.note) || command.note.length > 200))) {
        invalid("A memory restore needs a positive target version.");
      }
      break;
    case "resume": case "remove": case "purge": plain(command, ["kind"]); break;
    default: invalid("That memory batch mutation is unsupported.");
  }
}
const zeroCost = (): MemoryScanCost => ({ directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", metadataReads: 0, bodyReads: 0 });
function addCost(left: MemoryScanCost, right: MemoryScanCost): MemoryScanCost {
  const add = (a: number | "unknown", b: number | "unknown") => a === "unknown" || b === "unknown" ? "unknown" : a + b;
  return { directoryEntries: add(left.directoryEntries, right.directoryEntries), directoryEnumerations: add(left.directoryEnumerations, right.directoryEnumerations),
    directoryTraversal: left.directoryTraversal === "unknown" || right.directoryTraversal === "unknown" ? "unknown"
      : left.directoryTraversal === "full" || right.directoryTraversal === "full" ? "full" : "bounded",
    metadataReads: add(left.metadataReads, right.metadataReads), bodyReads: left.bodyReads + right.bodyReads };
}

/** Bounded management queries and fixed decisions; all writes remain with MemoryMutations. */
export class MemoryManagement {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess, private readonly writes: MemoryMutations) {}

  private matches(held: Held, filter: MemoryManagementFilter, now: number): boolean {
    const entry = held.entry, meta: MemoryMeta = entry.tombstoned ? held.deletedIdentity ?? {} : entry.meta;
    const oneOf = (wanted: readonly string[] | undefined, actual: readonly string[]) => wanted === undefined || wanted.some((value) => actual.includes(value));
    if (entry.tombstoned !== (filter.tombstone ?? false)) return false;
    if (filter.namespace !== undefined && (meta.namespace ?? null) !== filter.namespace) return false;
    if (!oneOf(filter.kinds, meta.kind === undefined ? [] : [meta.kind]) || !oneOf(filter.sources, meta.source === undefined ? [] : [meta.source])
      || !oneOf(filter.scenes, meta.classification?.scenes ?? []) || !oneOf(filter.lifecycles, meta.classification === undefined ? [] : [meta.classification.lifecycle])
      || !oneOf(filter.states, [entry.disabled !== undefined ? "disabled" : entry.paused !== undefined ? "paused" : "active"])) return false;
    if (filter.expired !== undefined && filter.expired !== (meta.expiresAtMs !== undefined && meta.expiresAtMs <= now)) return false;
    return Object.entries(filter.extra ?? {}).every(([key, values]) => {
      const actual = meta.classification?.extra?.[key];
      return oneOf(values, actual === undefined ? [] : typeof actual === "string" ? [actual] : actual);
    });
  }

  private async authorize(entries: readonly Held[]): Promise<void> {
    await this.access.checkMany(entries.map((held) => ({ action: "manage-read" as const, target: memoryAccessTarget(held.entry, held.deletedIdentity) })));
    // Includes tombstones, which the task-only assertCurrent deliberately rejects.
    for (const held of entries) {
      const current = this.records.held.get(held.entry.ref.id)?.entry;
      if (current === undefined || current.version !== held.entry.version || current.tombstoned !== held.entry.tombstoned) {
        throw createPrologueError("STORAGE_CONFLICT", "That memory changed while its management result was authorized.");
      }
    }
  }

  async page(input: MemoryPageQuery): Promise<MemoryPage> {
    this.access.assertManagement();
    plain(input, ["scope", "owner", "filter", "limit", "scanLimit", "cursor", "signal"]);
    const { scope, owner: ownerId, signal, cursor: suppliedCursor } = input;
    owner(scope, ownerId);
    const filter = normalizeFilter(input.filter), limits = this.access.management.limits;
    const limit = positive(input.limit, limits.maxPageItems), scanLimit = positive(input.scanLimit, limits.maxScanRecords);
    const query = stableStringify({ scope, owner: ownerId, filter });
    let cursor: string | undefined;
    if (suppliedCursor !== undefined) {
      let token: { version: number; binding: string; query: string; cursor: string };
      try { token = JSON.parse(suppliedCursor); } catch { invalid("That memory cursor is not valid JSON."); }
      plain(token!, ["version", "binding", "query", "cursor"]);
      if (token!.version !== 1 || token!.binding !== this.access.management.binding || token!.query !== query || !text(token!.cursor)) {
        invalid("That memory cursor belongs to a different query or caller version.");
      }
      cursor = token!.cursor;
    }
    const store = this.records.input.store;
    if (store?.scan === undefined || store.read === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Bounded scans and measured memory reads are not installed.");
    checkMemoryCancellation(signal);
    const queryPermission = { scope, owner: ownerId, filter };
    const initialGrant = await this.access.authorizeManagement(queryPermission);
    checkMemoryCancellation(signal);
    const filterAtMs = await this.records.clock();
    checkMemoryCancellation(signal);
    let cost = zeroCost(), scanned = 0, exhausted = false;
    const selected: Held[] = [];
    while (!exhausted && selected.length < limit && scanned < scanLimit) {
      checkMemoryCancellation(signal);
      const pageLimit = Math.min(1000, limit - selected.length, scanLimit - scanned);
      const page = await store.scan(this.records.scopeOf(scope, ownerId), {
        limit: pageLimit, ...(cursor === undefined ? {} : { cursor }),
        ...(signal === undefined ? {} : { signal }),
      });
      checkMemoryCancellation(signal);
      if (!Number.isSafeInteger(page.scanned) || page.scanned < 0 || page.scanned > pageLimit
        || page.rows.length > page.scanned || (!page.exhausted && (!text(page.cursor) || page.cursor === cursor || page.scanned === 0))) {
        throw createPrologueError("HOST_RESPONSE_INVALID", "Memory storage returned a non-progressing or unbounded page.");
      }
      scanned += page.scanned; cost = addCost(cost, page.cost); cursor = page.cursor; exhausted = page.exhausted;
      for (const row of page.rows) {
        checkMemoryCancellation(signal);
        this.records.restore(await decodeMemoryRow(row, { scope, owner: ownerId }), row.at);
        const held = this.records.held.get(row.id)!;
        if (!this.matches(held, filter, filterAtMs)) continue;
        try { await this.access.check({ action: "manage-read", target: memoryAccessTarget(held.entry, held.deletedIdentity) }); }
        catch (error) { if (isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED") continue; throw error; }
        selected.push(held);
      }
    }
    const stopped = exhausted ? "end" : selected.length >= limit ? "limit" : "scan-limit";
    const canonical: Held[] = [];
    for (const held of selected) {
      const current = await this.records.readScoped(held.entry.ref, held.entry, signal === undefined ? {} : { signal });
      if (current.cost === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Measured memory reads are not installed.");
      cost = addCost(cost, { ...zeroCost(), ...current.cost });
      if (current.held === undefined) continue;
      if (current.held.entry.version !== held.entry.version) throw createPrologueError("STORAGE_CONFLICT", "That memory changed during its management query.");
      canonical.push(current.held);
    }
    const finalGrant = await this.access.authorizeManagement(queryPermission);
    checkMemoryCancellation(signal);
    await this.authorize(canonical);
    checkMemoryCancellation(signal);
    const visibleCost = initialGrant.storageCost === "visible" && finalGrant.storageCost === "visible";
    return freezeMemoryValue({ items: canonical.map((held) => held.entry), exhausted, stopped: visibleCost || stopped === "limit" ? stopped : "unknown",
      total: suppliedCursor === undefined && exhausted ? { kind: "exact", value: canonical.length } : { kind: "unknown" },
      scanned: visibleCost ? scanned : "unknown", cost: visibleCost ? cost : { directoryEntries: "unknown", directoryEnumerations: "unknown",
        directoryTraversal: "unknown", metadataReads: "unknown", bodyReads: "unknown" },
      ...(exhausted ? {} : { cursor: stableStringify({ version: 1, binding: this.access.management.binding, query, cursor }) }) });
  }

  private items(input: MemoryPreviewInput): readonly MemoryBatchItem[] {
    owner(input.scope, input.owner);
    if (!Array.isArray(input.items) || input.items.length > this.access.management.limits.maxBatchItems) invalid("That memory batch exceeds its configured size.");
    const seen = new Set<string>();
    const items = snapshotMemoryContent(input.items, { ...this.access.contentLimits,
      maxContentChars: this.access.contentLimits.maxContentChars * this.access.management.limits.maxBatchItems,
      maxContentNodes: this.access.contentLimits.maxContentNodes * this.access.management.limits.maxBatchItems,
      maxContentDepth: this.access.contentLimits.maxContentDepth + 1 });
    for (const item of items) {
      snapshotMemoryContent(item, this.access.contentLimits);
      plain(item, ["ref", "expectedVersion", "operationId", "mutation"]);
      plain(item.ref, ["kind", "id", "revision"]);
      validateExactRef(item.ref, "memory");
      if (item.ref.revision !== 1) invalid("A memory batch needs canonical memory references.");
      if (seen.has(item.ref.id)) invalid("A memory batch needs distinct memory references.");
      seen.add(item.ref.id); assertMemoryMutation(item); validateMutation(item.mutation);
    }
    return items;
  }

  private async load(scope: MemoryScope, owner: string, ref: ExactRef<"memory">, signal?: AbortSignal): Promise<Held | undefined> {
    return (await this.records.readScoped(ref, { scope, owner }, signal === undefined ? {} : { signal })).held;
  }

  async preview(input: MemoryPreviewInput): Promise<MemoryBatchPreview> {
    this.access.assertManagement();
    input = memoryDataFields(input, this.access.contentLimits.maxContentNodes);
    snapshotMemoryContent({ scope: input.scope, owner: input.owner }, this.access.contentLimits);
    plain(input, ["scope", "owner", "items", "signal"]);
    const { scope, owner: ownerId, signal } = input;
    const items = this.items(input), selected: Held[] = [];
    for (const item of items) {
      checkMemoryCancellation(signal);
      const held = await this.load(scope, ownerId, item.ref, signal);
      if (held === undefined) throw createPrologueError("MEMORY_NOT_FOUND", "That memory is no longer available for preview.");
      await this.writes.prepareMemoryChange(item.ref, item.mutation, { expectedVersion: item.expectedVersion, operationId: item.operationId,
        ...(signal === undefined ? {} : { signal }) });
      selected.push(held);
    }
    await this.authorize(selected); checkMemoryCancellation(signal);
    return freezeMemoryValue({ version: 1, binding: this.access.management.binding, scope, owner: ownerId, items });
  }

  async mutateBatch(input: { readonly preview: MemoryBatchPreview; readonly signal?: AbortSignal }): Promise<MemoryBatchResult> {
    this.access.assertManagement();
    input = memoryDataFields(input, this.access.contentLimits.maxContentNodes);
    const fixedPreview = memoryDataFields(input.preview, this.access.contentLimits.maxContentNodes);
    snapshotMemoryContent({ version: fixedPreview.version, binding: fixedPreview.binding, scope: fixedPreview.scope, owner: fixedPreview.owner }, this.access.contentLimits);
    input = { ...input, preview: fixedPreview };
    plain(input, ["preview", "signal"]); plain(input.preview, ["version", "binding", "scope", "owner", "items"]);
    const { scope, owner: ownerId } = input.preview;
    const { signal } = input;
    const preview = input.preview;
    if (preview.version !== 1 || preview.binding !== this.access.management.binding) invalid("That memory preview belongs to a different caller version.");
    const items = this.items(preview), results: MemoryBatchItemResult[] = [];
    let stopped = false;
    for (const item of items) {
      const identity = { ref: item.ref, operationId: item.operationId };
      if (stopped || signal?.aborted) {
        results.push({ ...identity, status: "not-executed", reason: signal?.aborted ? "cancelled" : "stopped" }); continue;
      }
      const condition = { expectedVersion: item.expectedVersion, operationId: item.operationId, ...(signal === undefined ? {} : { signal }) };
      try {
        const held = await this.load(scope, ownerId, item.ref, signal);
        if (held === undefined) {
          if (item.mutation.kind === "purge") results.push({ ...identity, status: "already-absent" });
          else { results.push({ ...identity, status: "unknown", code: "MEMORY_NOT_FOUND" }); stopped = true; }
          continue;
        }
        await this.writes.prepareMemoryChange(item.ref, item.mutation, condition);
      } catch (error) {
        const code = isPrologueError(error) ? error.code : "MEMORY_NOT_ACCEPTED";
        if (isUncommittedMemoryMutation(error)) results.push({ ...identity, status: "conflict", code });
        else { results.push({ ...identity, status: "unknown", code }); stopped = true; }
        continue;
      }
      try {
        if (item.mutation.kind === "purge") results.push({ ...identity, ...await this.writes.purgeResult(item.ref, condition) });
        else results.push({ ...identity, status: "completed", version: (await this.writes.enqueue(item.ref, item.mutation, condition)).version });
      } catch (error) {
        const code = isPrologueError(error) ? error.code : "STORAGE_UNAVAILABLE";
        if (isUncommittedMemoryMutation(error)) results.push({ ...identity, status: "conflict", code });
        else { results.push({ ...identity, status: "unknown", code }); stopped = true; }
      }
    }
    return freezeMemoryValue({ results });
  }
}
