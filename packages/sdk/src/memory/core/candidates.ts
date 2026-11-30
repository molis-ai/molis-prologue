import { createPrologueError, stableStringify, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryAccessRequest, type MemoryAccessTarget, type MemoryCallerContext, type MemoryGrant } from "./access.js";
import { checkEncodedMemoryContent, snapshotMemoryContent } from "./content.js";
import {
  assertCandidateIntent, assertMemoryChange, assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation, freezeMemoryValue,
  type MemoryApproval, type MemoryChange, type MemoryDeletedIdentity, type MemoryMeta, type MemoryMutationOptions, type MemoryRecord, type MemoryScope,
  type StoredMemory,
} from "./memory-record.js";
import { MemoryMutations, assertCandidateContent, type MemoryDecisionHooks } from "./memory-mutations.js";
import { isFormal } from "./memory-read.js";
import type { Held, MemoryRecords } from "./memory-storage.js";
import { CandidateSources, assertMemorySourceRefs, candidateCreationId, type MemorySourceRef, type MemorySourceSnapshot } from "./candidate-sources.js";
import { CandidateFormation } from "./candidate-formation.js";
import type { MemoryFormationInput, MemoryFormationResult } from "./formation.js";

/**
 * Candidate verbs over the one record store. A candidate is a `MemoryRecord` with status `candidate`: `propose` creates
 * it (the only write a model or extractor can cause), `accept` / `promote` turn it `active` in one CAS on the same record,
 * and `settleInto` applies it to its fixed replacement target. Deletion uses the ordinary `memory.remove` / `memory.purge`.
 */
export interface CandidateBox {
  form(input: MemoryFormationInput): Promise<MemoryFormationResult>;
  propose(input: { readonly scope: MemoryScope; readonly owner: string; readonly text: string; readonly origin: string;
    readonly tags?: readonly string[]; readonly meta?: MemoryMeta; readonly sources?: readonly MemorySourceRef[];
    readonly replacement?: NonNullable<MemoryRecord["replacement"]>; readonly suggestedBasis?: NonNullable<MemoryRecord["suggestedBasis"]> }, options: MemoryMutationOptions): Promise<MemoryRecord>;
  /** A pending candidate; an approved or removed record is not one any more. */
  get(ref: ExactRef<"memory">): Promise<MemoryRecord | undefined>;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): Promise<readonly MemoryRecord[]>;
  /** A person approves: the same record becomes active, optionally with edited text, origin or metadata. */
  accept(ref: ExactRef<"memory">, options: MemoryMutationOptions,
    change?: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryRecord>;
  /** The App's registered policy approves: it decides first, then the same record becomes active. */
  promote(ref: ExactRef<"memory">, by: { readonly policy: string; readonly version: number }, options: MemoryMutationOptions,
    change?: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryRecord>;
  /** Apply a candidate to an existing live record of its scope (its fixed replacement, when it has one); the candidate is consumed. */
  settleInto(ref: ExactRef<"memory">,
    target: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number; readonly change: MemoryChange },
    by: MemoryApproval, options: MemoryMutationOptions): Promise<MemoryRecord>;
}

/** Stable identity of one policy promotion; candidate.version is the version the decision observed. */
export interface MemoryPromotionIdentity {
  readonly appId: string;
  readonly operationId: string;
  readonly candidate: { readonly ref: ExactRef<"memory">; readonly version: number };
  readonly policy: string;
  readonly version: number;
}
export interface MemoryPromotionRequest extends MemoryPromotionIdentity {
  readonly context: MemoryCallerContext;
  readonly proposed: MemoryRecord;
  /** Current originals when the candidate carries source identities; empty otherwise. */
  readonly sources: readonly MemorySourceSnapshot[];
  /** `create`: the candidate itself becomes active; `replace`: it settles into the named live record. */
  readonly desired: { readonly kind: "create" | "replace"; readonly change: MemoryChange;
    readonly target?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number } };
  readonly signal?: AbortSignal;
}
/** After-the-fact notice of a committed policy promotion; it cannot change or undo that commit. */
export interface MemoryPromoted extends MemoryPromotionIdentity {
  readonly entry: { readonly ref: ExactRef<"memory">; readonly version: number };
}
/**
 * App-owned automatic approval. The SDK never approves on its own: only `decide` returning `"promote"` lets a
 * candidate become active, and whether an inferred or source-less candidate qualifies is the App's judgement.
 */
export interface MemoryPromotionPolicy {
  readonly policy: string;
  readonly version: number;
  decide(request: MemoryPromotionRequest): "promote" | "hold" | Promise<"promote" | "hold">;
  /** Optional observation hook; its failure is ignored and never rolls back the commit. */
  onPromoted?(event: MemoryPromoted): void | Promise<void>;
}

/** Freeze the methods and declared identity together; capability is never a caller flag. */
export function freezeMemoryPromotion(input: MemoryPromotionPolicy | undefined): MemoryPromotionPolicy | undefined {
  if (input === undefined) return undefined;
  if (input === null || typeof input !== "object" || typeof input.policy !== "string" || !input.policy.trim()
    || input.policy.length > 200 || !Number.isSafeInteger(input.version) || input.version < 1 || typeof input.decide !== "function"
    || (input.onPromoted !== undefined && typeof input.onPromoted !== "function")) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Memory promotion needs a named policy with a decide callback.");
  }
  const onPromoted = input.onPromoted?.bind(input);
  return Object.freeze({ policy: input.policy, version: input.version, decide: input.decide.bind(input),
    ...(onPromoted === undefined ? {} : { onPromoted }) });
}

/** Abort closes this invocation; a late policy reply cannot proceed to a commit. */
async function promotionWait<T>(work: () => T | Promise<T>, signal?: AbortSignal): Promise<T> {
  checkMemoryCancellation(signal);
  const invoke = async () => {
    try { return await work(); }
    catch {
      checkMemoryCancellation(signal);
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "The App promotion callback did not complete.");
    }
  };
  if (signal === undefined) return invoke();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(createPrologueError("CANCELLED", "That promotion was cancelled before its commit."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try { const result = await Promise.race([invoke(), cancelled]); checkMemoryCancellation(signal); return result; }
  finally { signal.removeEventListener("abort", abort); }
}

function canonicalRef(ref: ExactRef<"memory">): ExactRef<"memory"> {
  const exact = validateExactRef(ref, "memory");
  if (exact.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs its canonical reference.");
  return exact;
}

/** The propose request for one candidate; a replacement also names the exact live record it would change. */
export async function proposalRequest(records: MemoryRecords, target: MemoryAccessTarget,
  replacement?: MemoryRecord["replacement"]): Promise<MemoryAccessRequest> {
  if (replacement === undefined) return { action: "propose", target };
  const { held } = await records.readScoped(replacement.ref, target);
  if (held === undefined || !isFormal(held.entry) || held.entry.version !== replacement.expectedVersion) {
    throw createPrologueError("STORAGE_CONFLICT", "That replacement memory changed before its candidate was authorized.");
  }
  const before = memoryAccessTarget(held.entry);
  return { action: "propose", target: { ...target, ...(before.key === undefined ? {} : { key: before.key }) }, before };
}

type Proposal = Parameters<CandidateBox["propose"]>[0];
export interface ProposalResult { readonly candidate: MemoryRecord; readonly outcome: "created" | "replayed" }

class CandidateView implements CandidateBox {
  private readonly sources: CandidateSources;
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {
    this.sources = new CandidateSources(records.input.appId ?? "", access, records.input.sources);
  }

  form(input: MemoryFormationInput): Promise<MemoryFormationResult> {
    return new CandidateFormation(this.records, this.access, this.sources, {
      propose: (proposal, options) => this.proposeResult(proposal, options),
      request: (target, replacement) => proposalRequest(this.records, target, replacement),
    }).form(input);
  }

  async propose(request: Proposal, options: MemoryMutationOptions): Promise<MemoryRecord> {
    return (await this.proposeResult(request, options)).candidate;
  }

  /** One conditional creation per operation: the candidate's address derives from it, and a retry replays the record. */
  async proposeResult(request: Proposal, options: MemoryMutationOptions): Promise<ProposalResult> {
    this.access.assertAvailable();
    request = snapshotMemoryContent(request, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    if (options?.expectedVersion !== 0) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Creating a candidate requires expectedVersion zero.");
    // Creation uses the same command identity, with the unobserved version zero.
    assertMemoryMutation({ ...options, expectedVersion: 1 });
    const { approvedBy: _ignored, ...meta } = this.access.prepareNew(request.meta ?? {});
    assertMemoryMeta(meta);
    request = snapshotMemoryContent({ ...request, meta }, this.access.contentLimits);
    if (Object.keys(request).some((key) => !["scope", "owner", "text", "origin", "tags", "meta", "sources", "replacement", "suggestedBasis"].includes(key))
      || !["user", "app", "character", "session", "project"].includes(request.scope)
      || typeof request.owner !== "string" || !request.owner.trim()
      || typeof request.text !== "string" || !request.text.trim() || typeof request.origin !== "string" || !request.origin.trim()
      || (request.tags !== undefined && (!Array.isArray(request.tags) || request.tags.some((tag) => typeof tag !== "string")))) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs its scope, owner, text, origin and string tags.");
    }
    if (request.sources !== undefined) assertMemorySourceRefs(request.sources);
    assertCandidateIntent(request);
    const input = stableStringify({ ...request, tags: request.tags ?? [] });
    checkEncodedMemoryContent(input, this.access.contentLimits);
    const fixed = request, { signal, operationId } = options;
    return this.records.enqueueWrite(async () => {
      checkMemoryCancellation(signal);
      const ref = mintRef("memory", await candidateCreationId({ appId: this.records.input.appId ?? "", scope: fixed.scope, owner: fixed.owner, operationId }));
      const identity = { scope: fixed.scope, owner: fixed.owner };
      checkMemoryCancellation(signal);
      const existing = (await this.records.readScoped(ref, identity, signal === undefined ? {} : { signal })).held;
      if (existing !== undefined) return { candidate: await this.replay(existing, input, signal), outcome: "replayed" };
      const at = await this.records.clock();
      let record: MemoryRecord = freezeMemoryValue({ ref, scope: fixed.scope, owner: fixed.owner, text: fixed.text, origin: fixed.origin,
        tags: [...(fixed.tags ?? [])], version: 1, status: "candidate" as const, tombstoned: false, meta, createdAtMs: at, updatedAtMs: at,
        ...(fixed.replacement === undefined ? {} : { replacement: fixed.replacement }),
        ...(fixed.suggestedBasis === undefined ? {} : { suggestedBasis: fixed.suggestedBasis }) });
      // The proposal's one App decision; the source resolution and the commit fence reuse it.
      const grant = await this.access.authorize({ operation: "propose", scopes: [identity],
        refs: [ref, ...(fixed.replacement === undefined ? [] : [fixed.replacement.ref])] });
      await this.access.check(await proposalRequest(this.records, memoryAccessTarget(record), fixed.replacement), grant);
      if (fixed.sources !== undefined) {
        record = freezeMemoryValue({ ...record, sources: await this.sources.resolve(memoryAccessTarget(record), fixed.sources, signal) });
      }
      const created = record;
      const guard = async (): Promise<() => void> => {
        const proposal = await proposalRequest(this.records, memoryAccessTarget(created), created.replacement);
        await this.sources.check(proposal.target, created.sources, signal);
        const current = await this.access.checkCurrent([proposal], { grant });
        checkMemoryCancellation(signal);
        return () => {
          current();
          if (proposal.before !== undefined) this.records.assertCurrent([{ id: proposal.before.ref.id, version: proposal.before.version }]);
          checkMemoryCancellation(signal);
        };
      };
      (await guard())();
      let storageAt: number | undefined;
      try {
        storageAt = await this.records.save(created, { expectedAt: 0, creationInput: input, beforeCommit: guard, ...(signal === undefined ? {} : { signal }) });
      } catch (error) {
        // A lost receipt or a same-operation competitor is resolved by the persisted fact,
        // never by retrying the write with a new id or a newer expectedAt.
        let committed: Held | undefined;
        try { committed = (await this.records.readScoped(ref, identity)).held; } catch { throw error; }
        if (committed !== undefined) return { candidate: await this.replay(committed, input, signal), outcome: "replayed" };
        throw error;
      }
      this.records.assertRestorable({ id: ref.id, version: 1 }, storageAt ?? 0);
      this.records.creations.set(ref.id, input);
      this.records.held.set(ref.id, { entry: created, ...(storageAt === undefined ? {} : { at: storageAt }) });
      return { candidate: created, outcome: "created" };
    });
  }

  /** Permission precedes comparison, so another caller cannot probe the original command. */
  private async replay(held: Held, input: string, signal?: AbortSignal): Promise<MemoryRecord> {
    const record = held.entry;
    const grant = await this.access.authorize({ operation: "propose", scopes: [{ scope: record.scope, owner: record.owner }], refs: [record.ref] });
    if (record.tombstoned) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That proposal was removed and cannot be replayed.");
    // A replay still answers only while its sources are current (withdrawn, forgotten or no Port: refused).
    await this.sources.check(memoryAccessTarget(record), record.sources, signal);
    (await this.access.checkCurrent([{ action: "propose", target: memoryAccessTarget(record) }], { grant }))();
    checkMemoryCancellation(signal);
    if (this.records.creations.get(record.ref.id) !== input) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That proposal operation was already used with different content.");
    }
    this.records.assertCurrent([{ id: record.ref.id, version: record.version }]);
    return record;
  }

  async get(ref: ExactRef<"memory">): Promise<MemoryRecord | undefined> {
    this.access.assertManagement();
    ref = canonicalRef(snapshotMemoryContent(ref, this.access.contentLimits));
    const found = await this.records.reread(ref);
    if (found === undefined || found.entry.tombstoned || found.entry.status !== "candidate") return undefined;
    await this.access.check({ action: "manage-read", target: memoryAccessTarget(found.entry) });
    // Fence on the canonical cache (no second storage read): a candidate changed or removed meanwhile is not returned.
    const current = this.records.held.get(ref.id)?.entry;
    if (current === undefined || current.tombstoned || current.status !== "candidate") return undefined;
    if (current.version !== found.entry.version) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed while its read was authorized.");
    return current;
  }

  async list(query: { readonly scope: MemoryScope; readonly owner: string }): Promise<readonly MemoryRecord[]> {
    this.access.assertManagement();
    // One App decision for the scope, one storage read; SDK rules drop a refused candidate alone.
    const grant = await this.access.authorize({ operation: "manage-read", scopes: [{ scope: query.scope, owner: query.owner }] });
    await this.records.hydrate([query]);
    const rows = this.records.recordsFor(query.scope, query.owner).filter((record) => record.status === "candidate");
    const allowed = await this.access.checkEach(rows.map((record) => ({ action: "manage-read" as const, target: memoryAccessTarget(record) })), grant);
    return Object.freeze(rows.filter((_, at) => allowed[at] !== undefined));
  }

  async accept(ref: ExactRef<"memory">, options: MemoryMutationOptions,
    change: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta } = {}): Promise<MemoryRecord> {
    this.access.assertManagement();
    return this.approve(ref, { by: "person" }, options, change);
  }

  async promote(ref: ExactRef<"memory">, by: { readonly policy: string; readonly version: number }, options: MemoryMutationOptions,
    change: { readonly origin?: string; readonly meta?: MemoryMeta } = {}): Promise<MemoryRecord> {
    this.access.assertManagement();
    by = snapshotMemoryContent(by, this.access.contentLimits);
    const { origin, meta } = snapshotMemoryContent(change, this.access.contentLimits);
    return this.approve(ref, { by: "policy", policy: by.policy, version: by.version }, options,
      { ...(origin === undefined ? {} : { origin }), ...(meta === undefined ? {} : { meta }) });
  }

  /** Candidate → active: one CAS on the same record, under one App decision, after the policy (if any) said promote. */
  private async approve(ref: ExactRef<"memory">, by: MemoryApproval, options: MemoryMutationOptions,
    change: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryRecord> {
    ref = canonicalRef(snapshotMemoryContent(ref, this.access.contentLimits));
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    change = snapshotMemoryContent(change, this.access.contentLimits);
    assertMemoryMeta({ approvedBy: by });
    return this.records.enqueueWrite(async () => {
      if (this.records.held.get(ref.id) === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
      let decided = false;
      const hooks: MemoryDecisionHooks = {
        check: async (_grant, { before }) => { await this.sources.check(memoryAccessTarget(before), before.sources, options.signal); },
        ...(by.by === "policy" ? { approve: async ({ before, next }) => {
          await this.decide(before, by, options, { kind: "create", change: { text: next.text, origin: next.origin, meta: next.meta } });
          decided = true;
        } } : {}),
      };
      const record = await new MemoryMutations(this.records, this.access, "save", hooks)
        .mutate(ref, { kind: "approve", approvedBy: by, change }, options);
      if (decided && by.by === "policy") this.notify(by, options, ref, record);
      return record;
    });
  }

  async settleInto(ref: ExactRef<"memory">,
    target: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number; readonly change: MemoryChange },
    by: MemoryApproval, options: MemoryMutationOptions): Promise<MemoryRecord> {
    this.access.assertManagement();
    ref = canonicalRef(snapshotMemoryContent(ref, this.access.contentLimits));
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    target = snapshotMemoryContent(target, this.access.contentLimits);
    assertMemoryMutation({ ...options, expectedVersion: target.expectedVersion });
    assertMemoryChange(target.change);
    const targetRef = canonicalRef(target.ref);
    by = snapshotMemoryContent(by, this.access.contentLimits);
    assertMemoryMeta({ approvedBy: by });
    const requested = JSON.parse(stableStringify(target.change)) as MemoryChange, expectedVersion = target.expectedVersion;
    const action = by.by === "person" ? "accept" as const : "promote" as const;
    const input = stableStringify({ target: { ref: targetRef, expectedVersion }, change: requested, by });
    return this.records.enqueueWrite(async () => {
      const found = await this.records.reread(ref);
      if (found === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
      const candidate = found.entry;
      // The operation's one App decision covers the candidate and the record it settles into.
      const grant = await this.access.authorize({ operation: action, scopes: [{ scope: candidate.scope, owner: candidate.owner }], refs: [targetRef, ref] });
      const last = found.lastOperation;
      const settled = candidate.tombstoned && last?.kind === "settle" && last.id === options.operationId;
      if (settled) {
        if (last.input !== input || last.expectedVersion !== options.expectedVersion) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID was already used with different memory input.");
        }
      } else {
        if (candidate.tombstoned || candidate.status !== "candidate") throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is no longer pending.");
        if (candidate.replacement !== undefined
          && stableStringify(candidate.replacement) !== stableStringify({ ref: targetRef, expectedVersion })) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate cannot change its fixed replacement target or version.");
        }
        if (candidate.version !== options.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "That candidate changed since it was observed.");
        assertCandidateContent(candidate, this.access.contentLimits);
      }
      const known = this.records.held.get(targetRef.id)?.entry;
      const live = known !== undefined && (known.scope !== candidate.scope || known.owner !== candidate.owner) ? undefined
        : (await this.records.readScoped(targetRef, candidate, options.signal === undefined ? {} : { signal: options.signal })).held;
      if (live === undefined || !isFormal(live.entry)) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate settles into a live memory of its own scope and owner.");
      }
      const change = { ...requested, meta: { ...(requested.meta ?? live.entry.meta), approvedBy: by } };
      assertMemoryChange(change, live.entry.meta);
      snapshotMemoryContent({ change, by }, this.access.contentLimits);
      const own: MemoryAccessRequest = { action, before: memoryAccessTarget(candidate),
        target: memoryAccessTarget({ ...candidate, meta: { ...candidate.meta, approvedBy: by } }) };
      let decided = false;
      const hooks: MemoryDecisionHooks = { grant,
        ...(settled ? {} : { check: async () => {
          await this.sources.check(own.before!, candidate.sources, options.signal);
          return this.access.checkCurrent([own], { grant, ...(candidate.meta.expiresAtMs === undefined ? {} : { candidateExpiry: candidate.meta.expiresAtMs }) });
        } }),
        ...(by.by === "policy" ? { approve: async () => {
          await this.decide(candidate, by, options, { kind: "replace", change, target: { ref: targetRef, expectedVersion } });
          decided = true;
        } } : {}),
      };
      const updated = await new MemoryMutations(this.records, this.access, action, hooks)
        .mutate(targetRef, { kind: "update", change }, { ...options, expectedVersion });
      if (!settled) await this.consume(found, grant, options, input);
      if (decided && by.by === "policy") this.notify(by, options, ref, updated);
      return updated;
    });
  }

  /** The settled candidate is consumed in its own CAS under the same decision: no body stays, its identity does. */
  private async consume(found: Held, grant: MemoryGrant, options: MemoryMutationOptions, input: string): Promise<void> {
    const candidate = found.entry, signal = options.signal;
    const { sources: _sources, replacement: _replacement, suggestedBasis: _basis, disabled: _disabled, supersedes: _supersedes, ...rest } = candidate;
    const next: MemoryRecord = freezeMemoryValue({ ...rest, version: candidate.version + 1, updatedAtMs: await this.records.clock(),
      tombstoned: true, text: "", origin: "", tags: [], meta: {} });
    const deletedIdentity = Object.fromEntries(Object.entries(candidate.meta)
      .filter(([key]) => ["namespace", "kind", "classification", "sessionRef"].includes(key))) as MemoryDeletedIdentity;
    const lastOperation: NonNullable<StoredMemory["lastOperation"]> = { id: options.operationId, expectedVersion: options.expectedVersion, kind: "settle", input };
    const fence = async (): Promise<() => void> => () => { grant.assertCurrent(); checkMemoryCancellation(signal); };
    let storageAt: number | undefined;
    try {
      storageAt = await this.records.save(next, { expectedAt: found.at ?? 0, lastOperation, deletedIdentity, beforeCommit: fence,
        ...(signal === undefined ? {} : { signal }) });
    } catch (error) {
      // A lost receipt is resolved by the persisted fact, never by writing again.
      const current = await this.records.reread(candidate.ref);
      if (current?.entry.tombstoned === true && current.lastOperation?.kind === "settle" && current.lastOperation.id === options.operationId) return;
      throw error;
    }
    this.records.assertRestorable({ id: candidate.ref.id, version: next.version }, storageAt ?? 0);
    this.records.held.set(candidate.ref.id, { entry: next, deletedIdentity, lastOperation, ...(storageAt === undefined ? {} : { at: storageAt }) });
    this.records.creations.delete(candidate.ref.id);
  }

  /** The App policy decides once before a new commit; a committed replay never asks it again. */
  private async decide(candidate: MemoryRecord, by: Extract<MemoryApproval, { by: "policy" }>, options: MemoryMutationOptions,
    desired: MemoryPromotionRequest["desired"]): Promise<void> {
    const policy = this.records.input.promotion;
    if (policy === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", "Memory promotion needs an App promotion policy.");
    if (policy.policy !== by.policy || policy.version !== by.version) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A promotion needs the registered policy and version.");
    }
    const materials = candidate.sources === undefined ? [] : await this.sources.materials(memoryAccessTarget(candidate),
      candidate.sources.map(({ eventId, version }) => ({ eventId, version })), options.signal);
    if (candidate.sources !== undefined && stableStringify(materials.map(({ text: _text, ...identity }) => identity)) !== stableStringify(candidate.sources)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That promotion source identity changed.");
    }
    const request = { ...this.fixed({ ...this.identity(by, options, candidate.ref), context: this.access.context!, proposed: candidate,
      sources: materials, desired }), ...(options.signal === undefined ? {} : { signal: options.signal }) };
    const answer = await promotionWait(() => policy.decide(request), options.signal);
    if (answer === "hold") throw createPrologueError("MEMORY_PROMOTION_HELD", "The App policy kept that candidate pending.");
    if (answer !== "promote") throw createPrologueError("MEMORY_NOT_ACCEPTED", "The App policy returned an invalid promotion decision.");
  }

  /** Fire-and-forget observation after the commit; a failing hook never changes the committed result. */
  private notify(by: Extract<MemoryApproval, { by: "policy" }>, options: MemoryMutationOptions, ref: ExactRef<"memory">, entry: MemoryRecord): void {
    const hook = this.records.input.promotion?.onPromoted;
    if (hook === undefined) return;
    try { void Promise.resolve(hook(this.fixed({ ...this.identity(by, options, ref), entry: { ref: entry.ref, version: entry.version } }))).catch(() => undefined); }
    catch { /* observation only */ }
  }

  private identity(by: Extract<MemoryApproval, { by: "policy" }>, options: MemoryMutationOptions, ref: ExactRef<"memory">): MemoryPromotionIdentity {
    return { appId: this.records.input.appId ?? "", operationId: options.operationId,
      candidate: { ref, version: options.expectedVersion }, policy: by.policy, version: by.version };
  }

  private fixed<T>(value: T): T { return freezeMemoryValue(snapshotMemoryContent(value, this.access.contentLimits)); }
}

export function bindCandidates(records: MemoryRecords, access: MemoryAccess): CandidateBox {
  return new CandidateView(records, access);
}
