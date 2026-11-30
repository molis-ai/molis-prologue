import { prepareSessionPurge } from "./purge-selection.js";
import { MemoryPurgePreview, type MemoryPurgePreviewInput, type MemoryPurgePreviewPage } from "./purge-preview.js";
import { checkEncodedMemoryContent, snapshotMemoryContent } from "./content.js";
import { createPrologueError, stableStringify, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import {
  assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation,
  type MemoryApproval, type MemoryChange, type MemoryEntry, type MemoryMeta,
  type MemoryMutationOptions, type MemoryPurgeOptions, type MemoryScope, type MemoryStoreOwner,
} from "./memory.js";
import { assertMemoryChange, assertMemoryPurge, isBadMemoryRow, isUncommittedMemoryMutation } from "./memory-record.js";

import { CandidateRecords, candidateView as view, assertCandidateDecision, decodeCandidateRow, type CandidateBoxInput, type StoredCandidate } from "./candidate-records.js";
import { CandidatePromotion } from "./promotion.js";
import { CandidateFormation } from "./candidate-formation.js";
import type { MemoryFormationInput, MemoryFormationResult } from "./formation.js";
import { CandidateProposals } from "./candidate-proposals.js";
import { CandidateSources, type MemorySourceIdentity, type MemorySourceRef } from "./candidate-sources.js";
export type { StoredCandidate, CandidateRowStore } from "./candidate-records.js";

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
  readonly sources?: readonly MemorySourceIdentity[];
  /** Immutable replacement intent; acceptance must use settleInto with this exact target. */
  readonly replacement?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number };
  /** Extractor advice is not approval; whether an inferred candidate may be promoted is the App policy decision. */
  readonly suggestedBasis?: "explicit" | "inferred";
}

export interface CandidateBox {
  form(input: MemoryFormationInput): Promise<MemoryFormationResult>;
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  propose(input: { readonly scope: MemoryScope; readonly owner: string; readonly text: string; readonly origin: string;
    readonly tags?: readonly string[]; readonly meta?: MemoryMeta; readonly sources?: readonly MemorySourceRef[];
    readonly replacement?: NonNullable<ScopedCandidate["replacement"]>; readonly suggestedBasis?: NonNullable<ScopedCandidate["suggestedBasis"]> }, options: MemoryMutationOptions): Promise<ScopedCandidate>;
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
  purge(ref: ExactRef<"memory-candidate">, options: MemoryPurgeOptions): Promise<void>;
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

export interface CandidateBoxOwner {
  bind(access?: MemoryAccess): CandidateBox;
  previewPurge(input: MemoryPurgePreviewInput, access: MemoryAccess): Promise<MemoryPurgePreviewPage>;
}

/** A closing decision wins over an unfinished accept/promote reserved by any Runtime: seal its formal target first. */
async function sealReservedDecision(records: CandidateRecords, access: MemoryAccess, row: StoredCandidate,
  options: { readonly operationId: string; readonly signal?: AbortSignal }, guard: () => Promise<void | (() => void)>): Promise<void> {
  if (row.state !== "pending" || row.decision === undefined) return;
  let decision: { entryId?: unknown; expectedVersion?: unknown; meta?: MemoryMeta; change?: MemoryChange };
  try { decision = JSON.parse(row.decision.input) as typeof decision; }
  catch { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be read."); }
  const update = typeof decision.entryId === "string" && Number.isSafeInteger(decision.expectedVersion);
  await records.input.memory.sealDecision(access, { scope: row.scope, owner: row.owner, candidateId: row.id,
    shortId: row.creation !== undefined, meta: (update ? decision.change?.meta : decision.meta) ?? row.meta,
    target: update ? { kind: "update", entryId: decision.entryId as string, expectedVersion: decision.expectedVersion as number } : { kind: "create" },
    operationId: options.operationId, guard, ...(options.signal === undefined ? {} : { signal: options.signal }) });
}

/** Return an uncommitted reservation to plain pending, CASed on its original storage version only. */
async function releaseReservation(records: CandidateRecords, row: StoredCandidate, guard: () => Promise<void | (() => void)>, reservedAt: number): Promise<void> {
  const { decision: _released, ...pending } = row;
  try { await records.save({ ...pending, version: row.version + 1 }, guard, undefined, reservedAt); }
  // 释放只准 CAS 原占用；别的进程已完成/释放时重读，不用新 at 覆盖。
  catch { await records.load(mintRef("memory-candidate", row.id)); }
}

/**
 * The formal writer calls this only right before a NEW commit (never on an idempotent replay). A resumed policy
 * promotion re-runs the registered App policy there, so a crash plus a policy change cannot commit a stale approval.
 */
function commitGuard(beforeNewCommit: (formal?: MemoryAccessRequest) => Promise<() => void>, resumedPromotion: CandidatePromotion | undefined) {
  // A policy that now holds or refuses fails before any dispatch: the caller releases the reservation.
  let declined = false;
  const guard = resumedPromotion === undefined ? beforeNewCommit : async (formal?: MemoryAccessRequest): Promise<() => void> => {
    try { await resumedPromotion.approve(); } catch (error) { declined = true; throw error; }
    return beforeNewCommit(formal);
  };
  return { guard, declined: () => declined };
}

class CandidateView implements CandidateBox {
  private readonly memory: ReturnType<MemoryStoreOwner["bind"]>;
  private readonly sources: CandidateSources;
  constructor(private readonly records: CandidateRecords, private readonly access: MemoryAccess) {
    this.memory = records.input.memory.bind(access);
    this.sources = new CandidateSources(records.input.appId, access, records.input.sources);
  }
  private checkSettlementContent(row: StoredCandidate): void {
    const { decision, creation, ...content } = row;
    snapshotMemoryContent(content, this.access.contentLimits);
    if (creation !== undefined) checkEncodedMemoryContent(creation.input, this.access.contentLimits);
    if (decision !== undefined) {
      const { input, ...identity } = decision;
      snapshotMemoryContent(identity, this.access.contentLimits);
      checkEncodedMemoryContent(input, this.access.contentLimits);
    }
  }
  guardFor = (row: StoredCandidate, action: MemoryAccessRequest["action"], meta = row.meta, signal?: AbortSignal): (() => Promise<() => void>) => {
    const target = memoryAccessTarget({ ...view(row), meta });
    const before = memoryAccessTarget(view(row));
    return async () => {
      if (action === "propose") {
        await this.access.check({ action, target, before });
        await this.sources.check(target, row.sources, signal);
      }
      return this.access.checkCurrent([{ action, target, before }]);
    };
  };
  decisionGuards = (row: StoredCandidate, action: "accept" | "promote", meta: MemoryMeta, signal?: AbortSignal) => {
    const target = memoryAccessTarget({ ...view(row), meta }), before = memoryAccessTarget(view(row));
    const beforeNewCommit = async (formal?: MemoryAccessRequest): Promise<() => void> => {
      await this.sources.check(target, row.sources, signal);
      if (formal !== undefined) return this.access.checkCandidateCommit(formal, { action, target, before }, row.meta.expiresAtMs);
      if (row.meta.expiresAtMs !== undefined && row.meta.expiresAtMs <= await this.records.clock()) {
        throw createPrologueError("MEMORY_CANDIDATE_EXPIRED", "That memory candidate expired before its decision was committed.");
      }
      return this.access.checkCurrent([{ action, target, before }]);
    };
    const reconcile = () => this.access.checkCurrent([{ action, target, before }], { committed: true });
    const reserve = row.decision !== undefined ? reconcile : async (): Promise<() => void> => {
      await reconcile();
      return beforeNewCommit();
    };
    return { reserve, reconcile, beforeNewCommit };
  };
  promotionFor(row: StoredCandidate, by: MemoryApproval, options: MemoryMutationOptions,
    desired: import("./promotion.js").MemoryPromotionRequest["desired"], guards: ReturnType<CandidateView["decisionGuards"]>): CandidatePromotion | undefined {
    if (by.by !== "policy") return undefined;
    return new CandidatePromotion({ appId: this.records.input.appId, ...(this.records.input.promotion === undefined ? {} : { policy: this.records.input.promotion }),
      access: this.access, sources: this.sources, row, by, options, desired,
      guard: async () => { await guards.reconcile(); return guards.beforeNewCommit(); } });
  }
  async finishPromotion(promotion: CandidatePromotion | undefined, row: StoredCandidate, entry: MemoryEntry,
    state: "accepted" | "promoted", reconcile: () => Promise<void | (() => void)>): Promise<MemoryEntry> {
    const finished = await this.records.finish(row, entry, state, reconcile);
    promotion?.notify(finished);
    return finished;
  }
  settle = async (row: StoredCandidate, text: string, approvedBy: MemoryApproval,
    options: MemoryMutationOptions, change: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry> => {
    const state = approvedBy.by === "person" ? "accepted" : "promoted";
    const { approvedBy: _ignored, ...meta } = change.meta ?? row.meta;
    const action = approvedBy.by === "person" ? "accept" : "promote";
    const guards = this.decisionGuards(row, action, { ...meta, approvedBy }, options.signal);
    if (row.decision !== undefined) assertCandidateDecision(row, { state, text,
      origin: change.origin?.trim() ? change.origin : row.origin, meta: { ...meta, approvedBy } }, options);
    await guards.reconcile();
    if (row.replacement !== undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate must settle into its fixed replacement target.");
    this.checkSettlementContent(row);
    const content = snapshotMemoryContent({ text, origin: change.origin?.trim() ? change.origin : row.origin, meta: { ...meta, approvedBy } }, this.access.contentLimits);
    assertMemoryMeta(content.meta);
    const write = { idempotencyKey: `candidate.${row.id}`, scope: row.scope, owner: row.owner,
      text: content.text, origin: content.origin, tags: row.tags, meta: content.meta,
      ...(options.signal === undefined ? {} : { signal: options.signal }) };
    const creationId = row.creation === undefined ? undefined : `candidate.${row.id}`;
    snapshotMemoryContent(write, this.access.contentLimits, { signal: true });
    const promotion = this.promotionFor(row, approvedBy, options, { kind: "create", change: content }, guards);
    if (row.decision === undefined) {
      await guards.beforeNewCommit();
      await this.records.input.memory.checkWrite(write, this.access, action, creationId);
      await promotion?.approve();
    }
    const resumed = row.decision !== undefined && row.state === "pending";
    row = await this.records.reserve(row, { state, ...content }, options, guards.reserve);
    const fence = commitGuard(guards.beforeNewCommit, resumed ? promotion : undefined), reservedAt = this.records.at(row);
    // An existing reservation still reconciles through the one formal writer.
    let entry: MemoryEntry;
    try {
      entry = await this.records.input.memory.bind(this.access, action, { beforeNewCommit: fence.guard,
        ...(creationId === undefined ? {} : { creationId }) }).write(write);
    } catch (error) {
      if (fence.declined()) await releaseReservation(this.records, row, guards.reserve, reservedAt);
      throw error;
    }
    if (entry.version !== 1 && row.state === "pending") {
      throw createPrologueError("STORAGE_CONFLICT", "That memory changed before its candidate could be settled.");
    }
    return this.finishPromotion(promotion, row, entry, state, guards.reconcile);
  };
  close = (ref: ExactRef<"memory-candidate">, state: "discarded" | "expired", options: MemoryMutationOptions): Promise<ScopedCandidate> => {
    this.access.assertManagement();
    ref = snapshotMemoryContent(ref, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    return this.records.enqueue(async () => {
      const row = await this.records.load(ref);
      const guard = this.guardFor(row, "delete");
      await guard();
      // Closing is idempotent by state; a pending, even half-decided, candidate closes directly. Its formal target is
      // sealed first, so a late commit cannot land; a formal entry already committed stays for the App to decide.
      if (row.state === state) return view(row);
      if (row.state !== "pending") throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is no longer pending.");
      if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed since it was observed.");
      checkMemoryCancellation(options.signal);
      await sealReservedDecision(this.records, this.access, row, options, guard);
      checkMemoryCancellation(options.signal);
      const { decision: _closed, ...body } = row;
      const next = { ...body, state, version: row.version + 1, settledAtMs: await this.records.clock() };
      checkMemoryCancellation(options.signal);
      await this.records.save(next, guard, options.signal, this.records.at(row));
      return view(next);
    });
  };


    async hydrate(...args: Parameters<CandidateBox["hydrate"]>): Promise<void> {
      const [scopes] = args;
      this.access.assertAvailable();
      return this.records.enqueue(async () => {
        if (this.records.input.store === undefined) return;
        const rows: { row: StoredCandidate; at: number }[] = [];
        for (const one of scopes) for (const stored of await this.records.input.store.list(this.records.scopeOf(one.scope, one.owner))) {
          // One unreadable row is skipped; it never fails the rest of the scope.
          try { rows.push({ row: decodeCandidateRow(stored, { ...one, appId: this.records.input.appId }), at: stored.at }); }
          catch (error) { if (!isBadMemoryRow(error)) throw error; }
        }
        for (const one of scopes) for (const [id, row] of this.records.held) if (row.scope === one.scope && row.owner === one.owner) { this.records.held.delete(id); this.records.versions.delete(id); }
        for (const one of rows) this.records.remember(one.row, one.at);
      });
    }
    form(input: MemoryFormationInput): Promise<MemoryFormationResult> {
      return new CandidateFormation(this.records, this.access, this.sources).form(input);
    }
    propose(...args: Parameters<CandidateBox["propose"]>): Promise<ScopedCandidate> {
      return new CandidateProposals(this.records, this.access, this.sources).propose(...args);
    }
    async get(...args: Parameters<CandidateBox["get"]>): Promise<ScopedCandidate | undefined> {
      const [ref] = args;
      this.access.assertManagement();
      const row = await this.records.reread(ref);
      if (row === undefined) return undefined;
      await this.access.check({ action: "manage-read", target: memoryAccessTarget(view(row)) });
      // Fence on the canonical cache (no second storage read): a candidate changed or purged meanwhile is not returned.
      const current = this.records.held.get(ref.id);
      if (current === undefined) return undefined;
      if (current.version !== row.version) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its read was authorized.");
      return view(row);
    }
    async list(...args: Parameters<CandidateBox["list"]>): Promise<readonly ScopedCandidate[]> {
      const [query] = args;
      this.access.assertManagement();
      // One App decision for the scope, one storage read; SDK rules drop a refused candidate alone.
      const grant = await this.access.authorize({ operation: "manage-read", scopes: [{ scope: query.scope, owner: query.owner }] });
      await this.hydrate([query]);
      // A stored row that cannot form a view is skipped alone; a named get still reports it.
      const rows = [...this.records.held.values()].filter((row) => row.scope === query.scope && row.owner === query.owner)
        .flatMap((row) => { try { return [view(row)]; } catch { return []; } });
      const allowed = await this.access.checkEach(rows.map((row) => ({ action: "manage-read" as const, target: memoryAccessTarget(row) })), grant);
      return Object.freeze(rows.filter((_, at) => allowed[at] !== undefined));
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
        if (row.replacement !== undefined) {
          await this.access.checkCommitted({ action: by.by === "person" ? "accept" : "promote",
            target: memoryAccessTarget({ ...view(row), meta: { ...row.meta, approvedBy: by } }), before: memoryAccessTarget(view(row)) });
          if (stableStringify(row.replacement) !== stableStringify({ ref: target.ref, expectedVersion: target.expectedVersion })) {
            throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate cannot change its fixed replacement target or version.");
          }
        }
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
        const guards = this.decisionGuards(row, action, change.meta, options.signal);
        if (row.decision !== undefined) assertCandidateDecision(row,
          { state, entryId: target.ref.id, expectedVersion: target.expectedVersion, change }, options);
        await guards.reconcile();
        this.checkSettlementContent(row);
        snapshotMemoryContent({ text: row.text, origin: row.origin, tags: row.tags, meta: row.meta, change, by }, this.access.contentLimits);
        const promotion = this.promotionFor(row, by, options, { kind: "replace", change, target: { ref: target.ref, expectedVersion: target.expectedVersion } }, guards);
        if (row.decision === undefined) {
          await guards.beforeNewCommit();
          await this.records.input.memory.checkUpdate(target.ref, change,
            { ...options, expectedVersion: target.expectedVersion }, this.access, action);
          await promotion?.approve();
        }
        const resumed = row.decision !== undefined && row.state === "pending";
        row = await this.records.reserve(row, { state, entryId: target.ref.id, expectedVersion: target.expectedVersion, change }, options, guards.reserve);
        const reservedAt = this.records.at(row);
        let updated: MemoryEntry;
        const fence = commitGuard(guards.beforeNewCommit, resumed ? promotion : undefined);
        try {
          updated = await this.records.input.memory.bind(this.access, action, { beforeNewCommit: fence.guard })
            .update(target.ref, change, { ...options, expectedVersion: target.expectedVersion });
        } catch (error) {
          if (row.state === "pending" && (isUncommittedMemoryMutation(error) || fence.declined())) await releaseReservation(this.records, row, guards.reserve, reservedAt);
          throw error;
        }
        return this.finishPromotion(promotion, row, updated, state, guards.reconcile);
      });
    }
    async discard(...args: Parameters<CandidateBox["discard"]>): Promise<ScopedCandidate> {
      const [ref, options] = args; return this.close(ref, "discarded", options); }
    async expire(...args: Parameters<CandidateBox["expire"]>): Promise<ScopedCandidate> {
      const [ref, options] = args; return this.close(ref, "expired", options); }
    async purge(...args: Parameters<CandidateBox["purge"]>): Promise<void> {
      let [ref, options] = args;
      this.access.assertManagement();
      ref = validateExactRef(snapshotMemoryContent(ref, this.access.contentLimits), "memory-candidate");
      if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate purge needs its canonical reference.");
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryPurge(options); options = { ...options };
      return this.records.enqueue(async () => {
        this.access.assertManagement();
        assertMemoryPurge(options);
        const selected = await prepareSessionPurge(this.access, this.records.input.store, ref, options);
        if (selected.absent) return;
        const row = await this.records.readForDeletion(ref, options.identity, options.signal);
        selected.assertCurrent();
        if (row === undefined) {
          // A caller-named identity must hold the original; only an unnamed, already-gone candidate is idempotent.
          if (options.identity !== undefined) {
            const cleared = await this.records.input.store?.inspectIdentity?.(this.records.scopeOf(options.identity.scope, options.identity.owner), ref.id, 1);
            if (cleared?.tombstoned !== true) throw createPrologueError("STORAGE_NOT_FOUND", "No original exists at that identity.");
          }
          return;
        }
        if (row.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before purge.");
        const at = this.records.at(row), guard = options.selection === undefined ? this.guardFor(row, "delete")
          : () => selected.access.checkCurrent([{ action: "delete", target: memoryAccessTarget(view(row)), before: memoryAccessTarget(view(row)) }]);
        const current = await guard();
        checkMemoryCancellation(options.signal);
        await sealReservedDecision(this.records, selected.access, row, options, guard);
        if (this.records.input.store !== undefined) await this.records.input.store.purge(this.records.scopeOf(row.scope, row.owner), row.id, 1,
          { expectedAt: at, retainIdentity: true, beforeCommit: guard, ...(options.signal === undefined ? {} : { signal: options.signal }) });
        else {
          current();
          checkMemoryCancellation(options.signal);
        }
        this.records.held.delete(ref.id); this.records.versions.delete(ref.id);
        selected.assertCurrent();
      });
    }

}

export function createCandidateBoxOwner(input: CandidateBoxInput): CandidateBoxOwner {
  const records = new CandidateRecords(input);
  return {
    bind: (access = CLOSED_MEMORY_ACCESS) => new CandidateView(records, access),
    previewPurge: (request, access) => new MemoryPurgePreview(input.store, access, (row, scope) => {
      const value = decodeCandidateRow(row, { ...scope, appId: input.appId });
      return { value, target: memoryAccessTarget(view(value)) };
    }).run(request, records.enqueue),
  };
}
