import { createPrologueError, stableStringify, mintRef, type ExactRef } from "../../kernel/core/index.js";
import {
  assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  type MemoryApproval, type MemoryChange, type MemoryEntry, type MemoryMeta,
  type MemoryMutationOptions, type MemoryScope, type MemoryStore, type MemoryStoredRow,
} from "./memory.js";
import { assertMemoryChange, encodeMemoryOwner, isUncommittedMemoryMutation } from "./memory-record.js";

/** 候选持久化；决定占用、正式写门、补交关联只有这一条链。 */
export interface ScopedCandidate {
  readonly ref: ExactRef<"memory-candidate">;
  readonly version: number;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly meta: MemoryMeta;
  readonly state: "pending" | "accepted" | "promoted" | "discarded" | "expired";
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  readonly entry?: ExactRef<"memory">;
}

export interface StoredCandidate {
  readonly id: string;
  readonly version: number;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly meta: MemoryMeta;
  readonly state: ScopedCandidate["state"];
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  readonly entryId?: string;
  readonly entryVersion?: number;
  /** 同一次决定的原始条件；占用不会改变公开版本。 */
  readonly decision?: { readonly input: string; readonly operationId: string; readonly expectedVersion: number };
}

export interface CandidateRowStore {
  put(input: {
    readonly scope: { readonly kind: "owner"; readonly id: string };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredCandidate;
    readonly expectedAt: number;
    readonly signal?: AbortSignal;
  }): Promise<{ readonly at: number }>;
  get(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<MemoryStoredRow | undefined>;
  list(scope: { readonly kind: "owner"; readonly id: string }): Promise<readonly MemoryStoredRow[]>;
  purge(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number,
    options: { readonly expectedAt: number; readonly retainIdentity: true; readonly signal?: AbortSignal }): Promise<void>;
}

export interface CandidateBox {
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  propose(input: { readonly scope: MemoryScope; readonly owner: string; readonly text: string; readonly origin: string;
    readonly tags?: readonly string[]; readonly meta?: MemoryMeta }): Promise<ScopedCandidate>;
  get(ref: ExactRef<"memory-candidate">): ScopedCandidate | undefined;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): readonly ScopedCandidate[];
  accept(ref: ExactRef<"memory-candidate">, options: MemoryMutationOptions,
    change?: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry>;
  promote(ref: ExactRef<"memory-candidate">, by: { readonly policy: string; readonly version: number }, options: MemoryMutationOptions,
    change?: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry>;
  /** 正文与批准一次修改；不再要求 App 预先写正文。 */
  settleInto(ref: ExactRef<"memory-candidate">,
    target: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number; readonly change: MemoryChange },
    by: MemoryApproval, options: MemoryMutationOptions): Promise<MemoryEntry>;
  discard(ref: ExactRef<"memory-candidate">, options: MemoryMutationOptions): Promise<ScopedCandidate>;
  expire(ref: ExactRef<"memory-candidate">, options: MemoryMutationOptions): Promise<ScopedCandidate>;
  purge(ref: ExactRef<"memory-candidate">, options: MemoryMutationOptions): Promise<void>;
}

const SHAPE = 2;
const ROW_VERSION = 1;
const same = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

function view(row: StoredCandidate): ScopedCandidate {
  return Object.freeze({
    ref: mintRef("memory-candidate", row.id), version: row.version, scope: row.scope, owner: row.owner,
    text: row.text, origin: row.origin, tags: Object.freeze([...row.tags]), meta: Object.freeze({ ...row.meta }),
    state: row.state, createdAtMs: row.createdAtMs,
    ...(row.settledAtMs === undefined ? {} : { settledAtMs: row.settledAtMs }),
    ...(row.entryId === undefined ? {} : { entry: mintRef("memory", row.entryId) }),
  });
}

function decodeCandidateRow(stored: MemoryStoredRow, expected: { readonly scope: MemoryScope; readonly owner: string; readonly id?: string }): StoredCandidate {
  if (!Number.isSafeInteger(stored.shape) || stored.shape < 1 || stored.shape > SHAPE) {
    throw createPrologueError("REGISTRY_SHAPE_AHEAD", "That candidate shape is not supported by this writer.");
  }
  const raw = stored.value as StoredCandidate | null;
  const version = stored.shape === 1 && raw?.version === undefined ? 1 : raw?.version;
  if (!Number.isSafeInteger(stored.at) || stored.at < 1 || raw === null || typeof raw !== "object"
    || typeof raw.id !== "string" || raw.id !== stored.id || raw.scope !== expected.scope || raw.owner !== expected.owner
    || (expected.id !== undefined && raw.id !== expected.id) || typeof raw.text !== "string" || typeof raw.origin !== "string"
    || !Array.isArray(raw.tags) || raw.tags.some((tag) => typeof tag !== "string") || !Number.isSafeInteger(version) || version! < 1
    || !["pending", "accepted", "promoted", "discarded", "expired"].includes(raw.state)
    || !Number.isFinite(raw.createdAtMs) || (raw.settledAtMs !== undefined && !Number.isFinite(raw.settledAtMs))
    || (raw.entryId !== undefined && typeof raw.entryId !== "string")
    || (raw.entryVersion !== undefined && (!Number.isSafeInteger(raw.entryVersion) || raw.entryVersion < 1))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That stored candidate does not match its identity or shape.");
  }
  assertMemoryMeta(raw.meta);
  if (raw.decision !== undefined && (typeof raw.decision?.input !== "string" || typeof raw.decision.operationId !== "string"
    || !raw.decision.operationId.trim() || !Number.isSafeInteger(raw.decision.expectedVersion) || raw.decision.expectedVersion < 1)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be resumed by this writer.");
  }
  return { ...raw, version: version! };
}

function assertCandidateDecision(row: StoredCandidate, decision: unknown, options: MemoryMutationOptions): string {
  assertMemoryMutation(options);
  const canonical = stableStringify(decision);
  if (row.decision !== undefined) {
    if (row.decision.operationId !== options.operationId || row.decision.expectedVersion !== options.expectedVersion
      || row.decision.input !== canonical) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate has already started a different decision.");
    }
  } else {
    if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed since it was observed.");
    if (row.state !== "pending") throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is no longer pending.");
  }
  return canonical;
}

function settlementChange(row: StoredCandidate, requested: MemoryChange, entry: MemoryEntry | undefined,
  by: MemoryApproval, options: MemoryMutationOptions): MemoryChange {
  let frozenMeta: MemoryMeta | undefined;
  if (requested.meta === undefined && row.decision?.operationId === options.operationId
    && row.decision.expectedVersion === options.expectedVersion) {
    // 缺省 meta 是首次决定时继承的值；重试不能从后来被编辑的目标重新取值。
    let decision: { readonly change?: MemoryChange };
    try {
      const parsed: unknown = JSON.parse(row.decision.input);
      if (parsed === null || typeof parsed !== "object") throw new Error();
      decision = parsed;
    } catch {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be resumed by this writer.");
    }
    if (decision.change !== undefined) {
      if (decision.change === null || typeof decision.change !== "object") {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be resumed by this writer.");
      }
      assertMemoryChange(decision.change);
      frozenMeta = decision.change.meta;
    }
  }
  const change = { ...requested, meta: { ...(requested.meta ?? frozenMeta ?? entry?.meta), approvedBy: by } };
  assertMemoryChange(change, entry?.meta);
  return change;
}

export function createCandidateBox(input: {
  readonly memory: MemoryStore;
  readonly newId: () => string;
  readonly now?: () => Promise<number>;
  readonly store?: CandidateRowStore;
}): CandidateBox {
  const held = new Map<string, StoredCandidate>();
  const versions = new Map<string, number>();
  let writes = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = writes.then(work, work);
    writes = run.then(() => undefined, () => undefined);
    return run;
  };
  const clock = async (): Promise<number> => input.now === undefined ? 0 : await input.now();
  const scopeOf = (scope: MemoryScope, owner: string) => ({ kind: "owner" as const, id: `${scope}-${encodeMemoryOwner(owner)}` });
  const save = async (row: StoredCandidate, signal?: AbortSignal, expectedAt = versions.get(row.id) ?? 0): Promise<void> => {
    if (input.store !== undefined) {
      const receipt = await input.store.put({ scope: scopeOf(row.scope, row.owner), id: row.id, version: ROW_VERSION,
        shape: SHAPE, value: row, expectedAt, ...(signal === undefined ? {} : { signal }) });
      versions.set(row.id, receipt.at);
    }
    held.set(row.id, row);
  };
  const load = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate> => {
    let row = held.get(ref.id);
    if (row !== undefined && input.store !== undefined) {
      const current = await input.store.get(scopeOf(row.scope, row.owner), row.id, ROW_VERSION);
      if (current === undefined) { held.delete(ref.id); versions.delete(ref.id); row = undefined; }
      else { row = decodeCandidateRow(current, { ...row, id: ref.id }); held.set(row.id, row); versions.set(row.id, current.at); }
    }
    if (row === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
    return row;
  };
  const reserve = async (row: StoredCandidate, decision: unknown, options: MemoryMutationOptions): Promise<StoredCandidate> => {
    const canonical = assertCandidateDecision(row, decision, options);
    if (row.decision !== undefined) return row;
    checkMemoryCancellation(options.signal);
    const reserved = { ...row, decision: { input: canonical, operationId: options.operationId, expectedVersion: options.expectedVersion } };
    await save(reserved, options.signal);
    return reserved;
  };
  const finish = async (row: StoredCandidate, entry: MemoryEntry, state: "accepted" | "promoted"): Promise<MemoryEntry> => {
    if (row.state !== "pending") {
      if (row.entryId !== entry.ref.id || row.entryVersion !== entry.version) {
        throw createPrologueError("STORAGE_CONFLICT", "That memory was changed after the candidate was settled.");
      }
      return entry;
    }
    await save({ ...row, version: row.version + 1, state, settledAtMs: await clock(), entryId: entry.ref.id, entryVersion: entry.version });
    return entry;
  };
  const settle = async (row: StoredCandidate, text: string, approvedBy: MemoryApproval,
    options: MemoryMutationOptions, change: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry> => {
    const state = approvedBy.by === "person" ? "accepted" : "promoted";
    const { approvedBy: _ignored, ...meta } = change.meta ?? row.meta;
    const content = JSON.parse(stableStringify({ text, origin: change.origin?.trim() ? change.origin : row.origin, meta: { ...meta, approvedBy } })) as MemoryChange & { origin: string; meta: MemoryMeta };
    assertMemoryMeta(content.meta);
    row = await reserve(row, { state, ...content }, options);
    // 正式记忆已提交时，即使取消也要补交关联；write 的幂等重读先于取消判断。
    const entry = await input.memory.write({ idempotencyKey: `candidate.${row.id}`, scope: row.scope, owner: row.owner,
      text: content.text, origin: content.origin, tags: row.tags, meta: content.meta,
      ...(options.signal === undefined ? {} : { signal: options.signal }) });
    if (entry.version !== 1 && row.state === "pending") {
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed before its candidate could be settled.");
    }
    return finish(row, entry, state);
  };
  const close = async (ref: ExactRef<"memory-candidate">, state: "discarded" | "expired", options: MemoryMutationOptions): Promise<ScopedCandidate> => {
    let row = await load(ref);
    row = await reserve(row, { state }, options);
    if (row.state === state) return view(row);
    checkMemoryCancellation(options.signal);
    const next = { ...row, state, version: row.version + 1, settledAtMs: await clock() };
    checkMemoryCancellation(options.signal);
    await save(next, options.signal);
    return view(next);
  };

  return {
    async hydrate(scopes): Promise<void> {
      return enqueue(async () => {
        if (input.store === undefined) return;
        const rows: { row: StoredCandidate; at: number }[] = [];
        for (const one of scopes) for (const stored of await input.store.list(scopeOf(one.scope, one.owner))) rows.push({ row: decodeCandidateRow(stored, one), at: stored.at });
        for (const one of scopes) for (const [id, row] of held) if (row.scope === one.scope && row.owner === one.owner) { held.delete(id); versions.delete(id); }
        for (const one of rows) { held.set(one.row.id, one.row); versions.set(one.row.id, one.at); }
      });
    },
    async propose(request): Promise<ScopedCandidate> {
      request = JSON.parse(stableStringify(request)) as typeof request;
      return enqueue(async () => {
        if (!request.text.trim() || !request.origin.trim()) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs text and origin.");
        const { approvedBy: _ignored, ...meta } = request.meta ?? {};
        assertMemoryMeta(meta);
        const existing = [...held.values()].find((row) => row.scope === request.scope && row.owner === request.owner && row.state !== "expired" && same(row.text) === same(request.text));
        if (existing !== undefined) return view(existing);
        const row: StoredCandidate = { id: input.newId(), version: 1, scope: request.scope, owner: request.owner, text: request.text,
          origin: request.origin, tags: [...(request.tags ?? [])], meta, state: "pending", createdAtMs: await clock() };
        await save(row);
        return view(row);
      });
    },
    get(ref): ScopedCandidate | undefined { const row = held.get(ref.id); return row === undefined ? undefined : view(row); },
    list(query): readonly ScopedCandidate[] { return Object.freeze([...held.values()].filter((row) => row.scope === query.scope && row.owner === query.owner).map(view)); },
    async accept(ref, options, change = {}): Promise<MemoryEntry> {
      assertMemoryMutation(options);
      options = { ...options }; change = JSON.parse(stableStringify(change)) as typeof change;
      return enqueue(async () => { const row = await load(ref); return settle(row, change.text?.trim() || row.text, { by: "person" }, options, change); });
    },
    async promote(ref, by, options, change = {}): Promise<MemoryEntry> {
      assertMemoryMutation(options);
      options = { ...options }; by = { ...by }; change = JSON.parse(stableStringify(change)) as typeof change;
      return enqueue(async () => {
        const row = await load(ref);
        const approvedBy = { by: "policy" as const, policy: by.policy, version: by.version };
        assertMemoryMeta({ approvedBy });
        return settle(row, row.text, approvedBy, options, change);
      });
    },
    async settleInto(ref, target, by, options): Promise<MemoryEntry> {
      assertMemoryMutation(options);
      assertMemoryMutation({ ...options, expectedVersion: target.expectedVersion });
      assertMemoryChange(target.change);
      options = { ...options }; by = { ...by }; target = { ...target, change: JSON.parse(stableStringify(target.change)) as MemoryChange };
      return enqueue(async () => {
        let row = await load(ref);
        assertMemoryMeta({ approvedBy: by });
        await input.memory.hydrate([{ scope: row.scope, owner: row.owner }]);
        const entry = input.memory.get(target.ref);
        if (entry === undefined ? row.decision === undefined : entry.scope !== row.scope || entry.owner !== row.owner) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate settles into a live memory of its own scope and owner.");
        }
        // 尚未占用的决定先检查目标，避免明知过期的修改把候选留在不可改的决定中。
        // 已占用的原操作仍交给 reserve 和正式写门验证：它可能已提交，只差补交关联。
        if (row.decision === undefined && entry?.version !== target.expectedVersion) {
          throw createPrologueError("STORAGE_CONFLICT", "That target memory changed since it was observed.");
        }
        const change = settlementChange(row, target.change, entry, by, options);
        const state = by.by === "person" ? "accepted" : "promoted";
        row = await reserve(row, { state, entryId: target.ref.id, expectedVersion: target.expectedVersion, change }, options);
        const reservedAt = versions.get(row.id) ?? 0;
        let updated: MemoryEntry;
        try {
          updated = await input.memory.update(target.ref, change, { ...options, expectedVersion: target.expectedVersion });
        } catch (error) {
          if (row.state === "pending" && isUncommittedMemoryMutation(error)) {
            const { decision: _ignored, ...pending } = row;
            try {
              await save({ ...pending, version: row.version + 1 }, undefined, reservedAt);
            } catch {
              // 释放只准 CAS 原占用；别的进程已完成/释放时重读，不用新 at 覆盖。
              await load(ref);
            }
          }
          throw error;
        }
        return finish(row, updated, state);
      });
    },
    async discard(ref, options): Promise<ScopedCandidate> { assertMemoryMutation(options); options = { ...options }; return enqueue(() => close(ref, "discarded", options)); },
    async expire(ref, options): Promise<ScopedCandidate> { assertMemoryMutation(options); options = { ...options }; return enqueue(() => close(ref, "expired", options)); },
    async purge(ref, options): Promise<void> {
      assertMemoryMutation(options); options = { ...options };
      return enqueue(async () => {
        assertMemoryMutation(options);
        if (!held.has(ref.id)) return;
        const row = await load(ref);
        if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before purge.");
        if (row.state === "pending" && row.decision !== undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That pending decision must be settled before purge.");
        checkMemoryCancellation(options.signal);
        if (input.store !== undefined) await input.store.purge(scopeOf(row.scope, row.owner), row.id, ROW_VERSION,
          { expectedAt: versions.get(row.id)!, retainIdentity: true, ...(options.signal === undefined ? {} : { signal: options.signal }) });
        held.delete(ref.id); versions.delete(ref.id);
      });
    },
  };
}
