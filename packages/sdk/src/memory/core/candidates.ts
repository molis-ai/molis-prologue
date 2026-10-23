import { checkEncodedMemoryContent, snapshotMemoryContent } from "./content.js";
import { createPrologueError, stableStringify, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import {
  assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  type MemoryApproval, type MemoryChange, type MemoryEntry, type MemoryMeta,
  type MemoryMutationOptions, type MemoryScope, type MemoryStoreOwner, type MemoryStoredRow,
} from "./memory.js";
import { assertMemoryChange, encodeMemoryOwner, freezeMemoryValue, isUncommittedMemoryMutation } from "./memory-record.js";

import { CLOSED_MEMORY_ACCESS, memoryAccessTarget, type MemoryAccess, type MemoryAccessRequest } from "./access.js";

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
    readonly beforeCommit?: () => Promise<void>;
  }): Promise<{ readonly at: number }>;
  get(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<MemoryStoredRow | undefined>;
  list(scope: { readonly kind: "owner"; readonly id: string }): Promise<readonly MemoryStoredRow[]>;
  purge(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number,
    options: { readonly expectedAt: number; readonly retainIdentity: true; readonly signal?: AbortSignal; readonly beforeCommit?: () => Promise<void> }): Promise<void>;
}

export interface CandidateBox {
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  propose(input: { readonly scope: MemoryScope; readonly owner: string; readonly text: string; readonly origin: string;
    readonly tags?: readonly string[]; readonly meta?: MemoryMeta }): Promise<ScopedCandidate>;
  get(ref: ExactRef<"memory-candidate">): Promise<ScopedCandidate | undefined>;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): Promise<readonly ScopedCandidate[]>;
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
const candidateIdentity = (meta: MemoryMeta): string => stableStringify({ namespace: meta.namespace, kind: meta.kind,
  classification: meta.classification, sessionRef: meta.sessionRef });
const same = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

function view(row: StoredCandidate): ScopedCandidate {
  return freezeMemoryValue({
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
  by: MemoryApproval, options: MemoryMutationOptions): MemoryChange & { readonly meta: MemoryMeta } {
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

export interface CandidateBoxOwner { bind(access?: MemoryAccess): CandidateBox }

interface CandidateBoxInput {
  readonly memory: MemoryStoreOwner;
  readonly newId: () => string;
  readonly now?: () => Promise<number>;
  readonly store?: CandidateRowStore;
}

class CandidateRecords {
  constructor(readonly input: CandidateBoxInput) {}
  readonly held = new Map<string, StoredCandidate>();
  readonly versions = new Map<string, number>();
  private writes = Promise.resolve();
  enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = this.writes.then(work, work);
    this.writes = run.then(() => undefined, () => undefined);
    return run;
  };
  clock = async (): Promise<number> => this.input.now === undefined ? 0 : await this.input.now();
  scopeOf = (scope: MemoryScope, owner: string) => ({ kind: "owner" as const, id: `${scope}-${encodeMemoryOwner(owner)}` });
  save = async (row: StoredCandidate, guard: () => Promise<void>, signal?: AbortSignal, expectedAt = this.versions.get(row.id) ?? 0): Promise<void> => {
    if (this.input.store !== undefined) {
      const previous = this.held.get(row.id);
      const receipt = await this.input.store.put({ scope: this.scopeOf(row.scope, row.owner), id: row.id, version: ROW_VERSION,
        shape: SHAPE, value: row, expectedAt, beforeCommit: guard, ...(signal === undefined ? {} : { signal }) });
      const current = this.held.get(row.id);
      if ((this.versions.get(row.id) ?? 0) > receipt.at || (current !== undefined && current.version > row.version)
        || (previous !== undefined && current === undefined)) {
        throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before its write receipt arrived.");
      }
      this.versions.set(row.id, receipt.at);
    }
    else { await guard(); checkMemoryCancellation(signal); }
    this.held.set(row.id, row);
  };
  reread = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate | undefined> => {
    let row = this.held.get(ref.id);
    if (row !== undefined && this.input.store !== undefined) {
      const current = await this.input.store.get(this.scopeOf(row.scope, row.owner), row.id, ROW_VERSION);
      const known = this.held.get(ref.id);
      if (known === undefined) return undefined; // A concurrent purge in this owner wins over a late read.
      if (current === undefined) {
        if (known !== row) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its persisted value was being read.");
        this.held.delete(ref.id); this.versions.delete(ref.id); row = undefined;
      } else {
        const decoded = decodeCandidateRow(current, { ...row, id: ref.id });
        if ((this.versions.get(ref.id) ?? 0) > current.at || known.version > decoded.version) {
          throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its persisted value was being read.");
        }
        row = decoded; this.held.set(row.id, row); this.versions.set(row.id, current.at);
      }
    }
    return row;
  };
  load = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate> => {
    const row = await this.reread(ref);
    if (row === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
    return row;
  };
  assertCurrent = (rows: readonly StoredCandidate[]): void => {
    for (const row of rows) {
      if (this.held.get(row.id)?.version !== row.version) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate changed before use.");
      }
    }
  };
  reserve = async (row: StoredCandidate, decision: unknown, options: MemoryMutationOptions, guard: () => Promise<void>): Promise<StoredCandidate> => {
    const canonical = assertCandidateDecision(row, decision, options);
    await guard();
    if (row.decision !== undefined) return row;
    checkMemoryCancellation(options.signal);
    const reserved = { ...row, decision: { input: canonical, operationId: options.operationId, expectedVersion: options.expectedVersion } };
    await this.save(reserved, guard, options.signal);
    return reserved;
  };
  finish = async (row: StoredCandidate, entry: MemoryEntry, state: "accepted" | "promoted", guard: () => Promise<void>): Promise<MemoryEntry> => {
    await guard();
    if (row.state !== "pending") {
      if (row.entryId !== entry.ref.id || row.entryVersion !== entry.version) {
        throw createPrologueError("STORAGE_CONFLICT", "That memory was changed after the candidate was settled.");
      }
      return entry;
    }
    await this.save({ ...row, version: row.version + 1, state, settledAtMs: await this.clock(), entryId: entry.ref.id, entryVersion: entry.version }, guard);
    return entry;
  };
}

class CandidateView implements CandidateBox {
  private readonly memory: ReturnType<MemoryStoreOwner["bind"]>;
  constructor(private readonly records: CandidateRecords, private readonly access: MemoryAccess) { this.memory = records.input.memory.bind(access); }
  private checkSettlementContent(row: StoredCandidate): void {
    const { decision, ...content } = row;
    snapshotMemoryContent(content, this.access.contentLimits);
    if (decision !== undefined) {
      const { input, ...identity } = decision;
      snapshotMemoryContent(identity, this.access.contentLimits);
      checkEncodedMemoryContent(input, this.access.contentLimits);
    }
  }
  guardFor = (row: StoredCandidate, action: MemoryAccessRequest["action"], meta = row.meta): (() => Promise<void>) => {
    const target = memoryAccessTarget({ ...view(row), meta });
    const before = memoryAccessTarget(view(row));
    return async () => { await this.access.check({ action, target, before }); };
  };
  decisionGuards = (row: StoredCandidate, action: "accept" | "promote", meta: MemoryMeta) => {
    const target = memoryAccessTarget({ ...view(row), meta }), before = memoryAccessTarget(view(row));
    const beforeNewCommit = async (): Promise<void> => {
      if (row.meta.expiresAtMs !== undefined && row.meta.expiresAtMs <= await this.records.clock()) {
        throw createPrologueError("MEMORY_CANDIDATE_EXPIRED", "That memory candidate expired before its decision was committed.");
      }
    };
    const reconcile = async (): Promise<void> => { await this.access.checkCommitted({ action, target, before }); };
    const reserve = row.decision !== undefined ? reconcile : async (): Promise<void> => {
      await reconcile();
      await beforeNewCommit();
    };
    return { reserve, reconcile, beforeNewCommit };
  };
  settle = async (row: StoredCandidate, text: string, approvedBy: MemoryApproval,
    options: MemoryMutationOptions, change: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry> => {
    const state = approvedBy.by === "person" ? "accepted" : "promoted";
    const { approvedBy: _ignored, ...meta } = change.meta ?? row.meta;
    const action = approvedBy.by === "person" ? "accept" : "promote";
    const guards = this.decisionGuards(row, action, { ...meta, approvedBy });
    if (row.decision !== undefined) assertCandidateDecision(row, { state, text,
      origin: change.origin?.trim() ? change.origin : row.origin, meta: { ...meta, approvedBy } }, options);
    await guards.reconcile();
    this.checkSettlementContent(row);
    const content = snapshotMemoryContent({ text, origin: change.origin?.trim() ? change.origin : row.origin, meta: { ...meta, approvedBy } }, this.access.contentLimits);
    assertMemoryMeta(content.meta);
    const write = { idempotencyKey: `candidate.${row.id}`, scope: row.scope, owner: row.owner,
      text: content.text, origin: content.origin, tags: row.tags, meta: content.meta,
      ...(options.signal === undefined ? {} : { signal: options.signal }) };
    snapshotMemoryContent(write, this.access.contentLimits, { signal: true });
    if (row.decision === undefined) {
      await guards.beforeNewCommit();
      await this.records.input.memory.checkWrite(write, this.access, action);
    }
    row = await this.records.reserve(row, { state, ...content }, options, guards.reserve);
    // An existing reservation still reconciles through the one formal writer.
    const entry = await this.records.input.memory.bind(this.access, action, { beforeNewCommit: guards.beforeNewCommit }).write(write);
    if (entry.version !== 1 && row.state === "pending") {
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed before its candidate could be settled.");
    }
    return this.records.finish(row, entry, state, guards.reconcile);
  };
  close = (ref: ExactRef<"memory-candidate">, state: "discarded" | "expired", options: MemoryMutationOptions): Promise<ScopedCandidate> => {
    this.access.assertManagement();
    ref = snapshotMemoryContent(ref, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    return this.records.enqueue(async () => {
      let row = await this.records.load(ref);
      const guard = this.guardFor(row, "delete");
      row = await this.records.reserve(row, { state }, options, guard);
      if (row.state === state) return view(row);
      checkMemoryCancellation(options.signal);
      const next = { ...row, state, version: row.version + 1, settledAtMs: await this.records.clock() };
      checkMemoryCancellation(options.signal);
      await this.records.save(next, guard, options.signal);
      return view(next);
    });
  };


    async hydrate(...args: Parameters<CandidateBox["hydrate"]>): Promise<void> {
      const [scopes] = args;
      this.access.assertAvailable();
      return this.records.enqueue(async () => {
        if (this.records.input.store === undefined) return;
        const rows: { row: StoredCandidate; at: number }[] = [];
        for (const one of scopes) for (const stored of await this.records.input.store.list(this.records.scopeOf(one.scope, one.owner))) rows.push({ row: decodeCandidateRow(stored, one), at: stored.at });
        for (const one of scopes) for (const [id, row] of this.records.held) if (row.scope === one.scope && row.owner === one.owner) { this.records.held.delete(id); this.records.versions.delete(id); }
        for (const one of rows) { this.records.held.set(one.row.id, one.row); this.records.versions.set(one.row.id, one.at); }
      });
    }
    async propose(...args: Parameters<CandidateBox["propose"]>): Promise<ScopedCandidate> {
      let [request] = args;
      this.access.assertAvailable();
      request = snapshotMemoryContent(request, this.access.contentLimits);
      request = { ...request, meta: this.access.prepareNew(request.meta ?? {}) };
      request = snapshotMemoryContent(request, this.access.contentLimits);
      return this.records.enqueue(async () => {
        if (!request.text.trim() || !request.origin.trim()) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs text and origin.");
        const { approvedBy: _ignored, ...meta } = request.meta ?? {};
        assertMemoryMeta(meta);
        const existing = [...this.records.held.values()].find((row) => row.scope === request.scope && row.owner === request.owner && row.state !== "expired" && same(row.text) === same(request.text) && candidateIdentity(row.meta) === candidateIdentity(meta));
        if (existing !== undefined) { const current = await this.records.load(mintRef("memory-candidate", existing.id)); await this.guardFor(current, "propose")(); return view(current); }
        const row: StoredCandidate = { id: this.records.input.newId(), version: 1, scope: request.scope, owner: request.owner, text: request.text,
          origin: request.origin, tags: [...(request.tags ?? [])], meta, state: "pending", createdAtMs: await this.records.clock() };
        const guard = this.guardFor(row, "propose");
        await guard();
        await this.records.save(row, guard);
        return view(row);
      });
    }
    async get(...args: Parameters<CandidateBox["get"]>): Promise<ScopedCandidate | undefined> {
      const [ref] = args;
      this.access.assertManagement();
      const row = await this.records.reread(ref);
      if (row === undefined) return undefined;
      await this.guardFor(row, "manage-read")();
      const current = await this.records.reread(ref);
      if (current === undefined) return undefined;
      if (current.version !== row.version) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its read was authorized.");
      await this.guardFor(current, "manage-read")();
      this.records.assertCurrent([current]);
      return view(current);
    }
    async list(...args: Parameters<CandidateBox["list"]>): Promise<readonly ScopedCandidate[]> {
      const [query] = args;
      this.access.assertManagement();
      await this.hydrate([query]);
      const rows: ScopedCandidate[] = [];
      for (const row of this.records.held.values()) if (row.scope === query.scope && row.owner === query.owner) {
        try { const current = await this.get(mintRef("memory-candidate", row.id)); if (current !== undefined) rows.push(current); }
        catch (error) { if (!(error instanceof Error && "code" in error && error.code === "MEMORY_SCOPE_DENIED")) throw error; }
      }
      await this.access.checkMany(rows.map((row) => ({ action: "manage-read", target: memoryAccessTarget(row) })));
      this.records.assertCurrent(rows.map((row) => ({ ...row, id: row.ref.id })));
      return Object.freeze(rows);
    }
    async accept(...args: Parameters<CandidateBox["accept"]>): Promise<MemoryEntry> {
      let [ref, options, change = {}] = args;
      this.access.assertManagement();
      ref = snapshotMemoryContent(ref, this.access.contentLimits);
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryMutation(options);
      options = { ...options }; change = snapshotMemoryContent(change, this.access.contentLimits);
      return this.records.enqueue(async () => { const row = await this.records.load(ref); return this.settle(row, change.text?.trim() || row.text, { by: "person" }, options, change); });
    }
    async promote(...args: Parameters<CandidateBox["promote"]>): Promise<MemoryEntry> {
      let [ref, by, options, change = {}] = args;
      this.access.assertManagement();
      ref = snapshotMemoryContent(ref, this.access.contentLimits);
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryMutation(options);
      options = { ...options }; by = snapshotMemoryContent(by, this.access.contentLimits); change = snapshotMemoryContent(change, this.access.contentLimits);
      return this.records.enqueue(async () => {
        const row = await this.records.load(ref);
        const approvedBy = { by: "policy" as const, policy: by.policy, version: by.version };
        assertMemoryMeta({ approvedBy });
        return this.settle(row, row.text, approvedBy, options, change);
      });
    }
    async settleInto(...args: Parameters<CandidateBox["settleInto"]>): Promise<MemoryEntry> {
      let [ref, target, by, options] = args;
      this.access.assertManagement();
      ref = snapshotMemoryContent(ref, this.access.contentLimits);
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryMutation(options);
      target = snapshotMemoryContent(target, this.access.contentLimits);
      assertMemoryMutation({ ...options, expectedVersion: target.expectedVersion });
      assertMemoryChange(target.change);
      ref = validateExactRef(ref, "memory-candidate");
      const targetRef = validateExactRef(target.ref, "memory");
      if (targetRef.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory mutation needs its canonical reference.");
      options = { ...options }; by = snapshotMemoryContent(by, this.access.contentLimits); target = { ...target, ref: targetRef, change: JSON.parse(stableStringify(target.change)) as MemoryChange };
      return this.records.enqueue(async () => {
        let row = await this.records.load(ref);
        assertMemoryMeta({ approvedBy: by });
        await this.memory.hydrate([{ scope: row.scope, owner: row.owner }]);
        const entry = await this.memory.get(target.ref);
        if (entry === undefined ? row.decision === undefined : entry.scope !== row.scope || entry.owner !== row.owner) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate settles into a live memory of its own scope and owner.");
        }
        // 尚未占用的决定先检查目标，避免明知过期的修改把候选留在不可改的决定中。
        // 已占用的原操作仍交给 this.records.reserve 和正式写门验证：它可能已提交，只差补交关联。
        if (row.decision === undefined && entry?.version !== target.expectedVersion) {
          throw createPrologueError("STORAGE_CONFLICT", "That target memory changed since it was observed.");
        }
        const change = settlementChange(row, target.change, entry, by, options);
        const state = by.by === "person" ? "accepted" : "promoted";
        const action = by.by === "person" ? "accept" : "promote";
        const guards = this.decisionGuards(row, action, change.meta);
        if (row.decision !== undefined) assertCandidateDecision(row,
          { state, entryId: target.ref.id, expectedVersion: target.expectedVersion, change }, options);
        await guards.reconcile();
        this.checkSettlementContent(row);
        snapshotMemoryContent({ text: row.text, origin: row.origin, tags: row.tags, meta: row.meta, change, by }, this.access.contentLimits);
        if (row.decision === undefined) {
          await guards.beforeNewCommit();
          await this.records.input.memory.checkUpdate(target.ref, change,
            { ...options, expectedVersion: target.expectedVersion }, this.access, action);
        }
        row = await this.records.reserve(row, { state, entryId: target.ref.id, expectedVersion: target.expectedVersion, change }, options, guards.reserve);
        const reservedAt = this.records.versions.get(row.id) ?? 0;
        let updated: MemoryEntry;
        try {
          updated = await this.records.input.memory.bind(this.access, action, { beforeNewCommit: guards.beforeNewCommit })
            .update(target.ref, change, { ...options, expectedVersion: target.expectedVersion });
        } catch (error) {
          if (row.state === "pending" && isUncommittedMemoryMutation(error)) {
            const { decision: _ignored, ...pending } = row;
            try {
              await this.records.save({ ...pending, version: row.version + 1 }, guards.reserve, undefined, reservedAt);
            } catch {
              // 释放只准 CAS 原占用；别的进程已完成/释放时重读，不用新 at 覆盖。
              await this.records.load(ref);
            }
          }
          throw error;
        }
        return this.records.finish(row, updated, state, guards.reconcile);
      });
    }
    async discard(...args: Parameters<CandidateBox["discard"]>): Promise<ScopedCandidate> {
      const [ref, options] = args; return this.close(ref, "discarded", options); }
    async expire(...args: Parameters<CandidateBox["expire"]>): Promise<ScopedCandidate> {
      const [ref, options] = args; return this.close(ref, "expired", options); }
    async purge(...args: Parameters<CandidateBox["purge"]>): Promise<void> {
      let [ref, options] = args;
      this.access.assertManagement();
      ref = snapshotMemoryContent(ref, this.access.contentLimits);
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryMutation(options); options = { ...options };
      return this.records.enqueue(async () => {
        this.access.assertManagement();
        assertMemoryMutation(options);
        if (!this.records.held.has(ref.id)) return;
        const row = await this.records.load(ref);
        if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before purge.");
        if (row.state === "pending" && row.decision !== undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That pending decision must be settled before purge.");
        const guard = this.guardFor(row, "delete");
        await guard();
        checkMemoryCancellation(options.signal);
        if (this.records.input.store !== undefined) await this.records.input.store.purge(this.records.scopeOf(row.scope, row.owner), row.id, ROW_VERSION,
          { expectedAt: this.records.versions.get(row.id)!, retainIdentity: true, beforeCommit: guard, ...(options.signal === undefined ? {} : { signal: options.signal }) });
        this.records.held.delete(ref.id); this.records.versions.delete(ref.id);
      });
    }

}

export function createCandidateBoxOwner(input: CandidateBoxInput): CandidateBoxOwner {
  const records = new CandidateRecords(input);
  return { bind: (access = CLOSED_MEMORY_ACCESS) => new CandidateView(records, access) };
}
