import { checkEncodedMemoryContent, snapshotMemoryContent } from "./content.js";
import { createPrologueError,isPrologueError,mintRef,stableStringify,validateExactRef,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,type MemoryAccess,type MemoryAccessRequest,type MemoryGrant } from "./access.js";
import {
appendMemoryRevision,assertMemoryCommand,assertMemoryMeta,assertMemoryMutation,checkMemoryCancellation,freezeMemoryValue,
historyFromHeld,isUncommittedMemoryMutation,memoryMutationConflict,refuseMemoryDispatch,
type MemoryCommand,
type MemoryDeletedIdentity,
type MemoryMetaCheckLimits,
type MemoryRecord,type MemoryInput,type MemoryMeta,type MemoryMutationOptions,type MemoryPurgeOptions
} from "./memory-record.js";
import { MemoryRecords,type Held } from "./memory-storage.js";
import { assertMemoryWriteMode, businessMemoryId } from "./business-key.js";
import type { MemoryAppendInput, MemoryKeyCreateInput, MemoryKeyReplaceInput, MemoryRecordCondition, StoredMemory } from "./memory-record.js";

import { purgeMemory } from "./memory-purge.js";

export type { MemoryCommand } from "./memory-record.js";

function fixedMemoryRef(ref: ExactRef<"memory">): ExactRef<"memory"> {
  const exact = validateExactRef(ref, "memory");
  if (exact.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory mutation needs its canonical reference.");
  return exact;
}

function applyRestoredRevision(found: Held, next: MemoryRecord, version: number, metaLimits?: MemoryMetaCheckLimits): MemoryRecord {
  const history = historyFromHeld(found, metaLimits);
  if (version > found.entry.version) {
    throw createPrologueError("MEMORY_NOT_FOUND", "That memory revision does not exist.");
  }
  if (version <= history.prunedThroughVersion) {
    throw createPrologueError("MEMORY_REVISION_PRUNED", "That memory revision was pruned beyond the retention window.");
  }
  const targetRevision = history.revisions.find((rev) => rev.version === version);
  if (targetRevision === undefined) {
    throw createPrologueError("MEMORY_REVISION_PRUNED", "That memory revision was pruned beyond the retention window.");
  }
  // An approved record never goes back to the unapproved text of the candidate it came from (floor #5).
  if (targetRevision.status === "candidate") {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That revision is an unapproved candidate and cannot be restored.");
  }
  if (targetRevision.meta.namespace !== found.entry.meta.namespace) {
    throw createPrologueError("MEMORY_SCOPE_DENIED", "A memory mutation cannot change its namespace.");
  }
  const restoredMeta: MemoryMeta = targetRevision.meta.classification === undefined && found.entry.meta.classification !== undefined
    ? {
        ...targetRevision.meta,
        ...(targetRevision.meta.kind === undefined && found.entry.meta.kind !== undefined ? { kind: found.entry.meta.kind } : {}),
        classification: found.entry.meta.classification,
        ...(targetRevision.meta.sessionRef === undefined && found.entry.meta.sessionRef !== undefined ? { sessionRef: found.entry.meta.sessionRef } : {}),
      }
    : { ...targetRevision.meta };
  const { supersedes: _supersedes, ...baseNext } = next;
  return {
    ...baseNext,
    text: targetRevision.text,
    origin: targetRevision.origin,
    tags: [...targetRevision.tags],
    meta: Object.freeze(restoredMeta),
    ...(targetRevision.supersedes === undefined ? {} : { supersedes: targetRevision.supersedes }),
  };
}

export type ImportIntendedState =
  | { readonly status: "active" }
  | { readonly status: "disabled"; readonly reason?: string };

/**
 * What a candidate decision adds to the one mutation of its record: the candidate's own fence (sources, its identity
 * and its own expiry) and, for a policy, the App's decision. It never adds a second write or a second App question.
 */
export interface MemoryDecisionHooks {
  /** A merge changes two records. Its target cannot acknowledge another proposal with the same text. */
  readonly mergeSource?: { readonly ref: ExactRef<"memory">; readonly expectedVersion: number };
  readonly candidateOnly?: true;
  /** The operation's one App decision when the caller already holds it (a settlement covers two records). */
  readonly grant?: MemoryGrant;
  /** Runs inside every commit fence before the record's own check; may return an extra synchronous fence. */
  readonly check?: (grant: MemoryGrant, transition: MemoryTransition) => Promise<void | (() => void)>;
  /** Runs once before a new commit, never on a replay: the App promotion policy decides here. */
  readonly approve?: (transition: MemoryTransition) => Promise<void>;
}
export interface MemoryTransition { readonly before: MemoryRecord; readonly next: MemoryRecord }
/** A second record committed in the same atomic Host batch as the mutation, CAS on its own observed storage version. */
export interface MemoryCompanionWrite { readonly entry: MemoryRecord; readonly condition: MemoryRecordCondition }

/** A candidate's stored content must pass the write gate before any decision copies it into a new version. */
export function assertCandidateContent(candidate: MemoryRecord, limits: MemoryAccess["contentLimits"]): void {
  const { text, origin, tags, meta, sources, replacement, suggestedBasis } = candidate;
  snapshotMemoryContent(Object.fromEntries(Object.entries({ text, origin, tags, meta, sources, replacement, suggestedBasis })
    .filter(([, value]) => value !== undefined)), limits);
}

/** Conditional mutations share the record owner queue and commit guard. */
const IMPORT_INTENDED_STATES = new WeakMap<AbortSignal, ImportIntendedState>();

export function attachImportIntendedState(signal: AbortSignal, state: ImportIntendedState): void {
  IMPORT_INTENDED_STATES.set(signal, state);
}

async function resolveKeyCreationResult(
  records: MemoryRecords,
  access: MemoryAccess,
  action: "save" | "accept" | "promote",
  id: string,
  request: MemoryInput,
  operation: NonNullable<StoredMemory["lastOperation"]>,
  expectedCreationInput?: string,
): Promise<MemoryRecord | undefined> {
  if (request.mode !== "reject") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Only keyed creation has a creation operation.");
  const found = await records.readIdentity(id, { ...request, namespace: request.meta?.namespace });
  if (found === undefined) return undefined;
  await access.check({ action: "manage-read", target: memoryAccessTarget(found.entry, found.deletedIdentity), onBehalfOfWrite: true });
  if (!found.entry.tombstoned && stableStringify(found.entry.key) !== stableStringify(request.key)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That row belongs to a different business identity.");
  }
  const last = found.lastOperation;
  if (!found.entry.tombstoned) {
    const savedCreation = records.creations.get(id);
    if (savedCreation !== undefined) {
      let parsed: { operationId?: unknown } | undefined;
      try { parsed = JSON.parse(savedCreation) as { operationId?: unknown }; } catch { parsed = undefined; }
      if (parsed?.operationId === operation.id) {
        if (expectedCreationInput === undefined || savedCreation !== expectedCreationInput) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID already belongs to different input.");
        }
        await access.check({ action, target: memoryAccessTarget(found.entry), writeMode: "reject" });
        return found.entry;
      }
    } else if (last?.id === operation.id) {
      if (expectedCreationInput !== undefined || stableStringify(last) !== stableStringify(operation)) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID already belongs to different input.");
      }
      await access.check({ action, target: memoryAccessTarget(found.entry), writeMode: "reject" });
      return found.entry;
    }
  }
  throw memoryMutationConflict(found.entry, last, { operationId: operation.id, expectedVersion: 0 });
}

export class MemoryMutations {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess, private readonly action: "save" | "accept" | "promote",
    private readonly hooks?: MemoryDecisionHooks) {}
  private checkCommitted = async (request: MemoryAccessRequest, kind?: MemoryCommand["kind"], grant?: MemoryGrant): Promise<void> => {
    const editing = request.action === "save" && (kind === "setMeta" || kind === "update" || kind === "restore");
    if (editing || request.action === "accept" || request.action === "promote") await this.access.checkCommitted(request, grant);
    else await this.access.check(request, grant);
  };
  private metaLimits = (): MemoryMetaCheckLimits => ({
    contentLimits: this.access.contentLimits,
    ...(this.access.maxEvidenceText === undefined ? {} : { maxEvidenceText: this.access.maxEvidenceText }),
  });
  prepareMemoryChange = async (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions, preloaded?: Held) => {
    this.access.assertAvailable();
    command = snapshotMemoryContent(command, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    if (command.kind === "renew" || command.kind === "restore" || command.kind === "approve") this.access.assertManagement();
    assertMemoryCommand(command, this.action === "save", this.metaLimits());
    const selection = command.kind === "purge" ? (options as MemoryPurgeOptions).selection : undefined;
    const normalized = stableStringify({ ...command, ...(selection === undefined ? {} : { selection }),
      ...(this.hooks?.mergeSource ? { candidate: this.hooks.mergeSource } : {}) });
    command = JSON.parse(stableStringify(command)) as MemoryCommand;
    const meta = command.kind === "update" || command.kind === "replace" ? command.change.meta : command.kind === "setMeta" ? command.meta
      : command.kind === "approve" ? command.change.meta : undefined;
    const matches = (found: Held): boolean => {
      const last = found.lastOperation;
      if (last?.id !== options.operationId) return false;
      if (last.expectedVersion !== options.expectedVersion || last.kind !== command.kind || last.input !== normalized) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID was already used with different memory input.");
      }
      return true;
    };
    // Reuse a freshly loaded Held when the in-process owner cache still points to that exact snapshot (Host CAS still guards cross-process races).
    const action = command.kind === "remove" || command.kind === "purge" ? "delete"
      : command.kind === "approve" ? command.approvedBy.by === "person" ? "accept" : "promote" : this.action;
    // Purge selects and authorizes its own fixed deletion identity, including already-absent records.
    const address = command.kind === "purge" ? undefined : options.identity;
    // A retry may already be committed. Determine that before applying cancellation to new work.
    const located = this.hooks?.grant ?? (address && await this.access.authorize({ operation: action, scopes: [address], refs: [ref] }));
    const found = preloaded !== undefined && this.records.held.get(ref.id) === preloaded
      ? (this.records.input.store?.assertReadable?.(), preloaded)
      : address ? (await this.records.readScoped(ref, address)).held
        : await this.records.reread(ref);
    located?.assertCurrent();
    if (found === undefined) throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
    if (this.hooks?.candidateOnly && found.entry.status !== "candidate")
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Only a pending candidate can be rejected.");
    const grant = located ?? await this.access.authorize({
      operation: action, scopes: [{ scope: found.entry.scope, owner: found.entry.owner }], refs: [ref],
    });
    const deactivating = command.kind === "disable";
    const before = memoryAccessTarget(found.entry, found.deletedIdentity);
    const writeMode = command.kind === "approve" ? "append" as const
      : found.entry.key !== undefined && ["update", "replace", "setMeta", "renew", "restore"].includes(command.kind) ? "replace" as const : undefined;
    if (matches(found)) {
      // A replayed disable asks the Authority what its first call asked: the committed entry as target, and as before that
      // entry at the version the command expected with the status its operation recorded. Disable changes nothing else the
      // Authority sees. A replayed approval is a committed decision: it is confirmed, never decided again.
      const earlier = deactivating ? found.lastOperation?.before : undefined;
      const replayed = earlier === undefined ? {} : { before: { ...before, version: options.expectedVersion, ...earlier } };
      const request: MemoryAccessRequest = { action, target: before, ...replayed, ...(writeMode === undefined ? {} : { writeMode }) };
      if (deactivating) await this.access.checkDeactivation(request, grant); else await this.checkCommitted(request, command.kind, grant);
      if (this.action === "save" && (command.kind === "setMeta" || command.kind === "update" || command.kind === "restore"))
        this.records.assertCurrent([{ id: ref.id, version: found.entry.version }]);
      return { replayed: found.entry } as const;
    }
    await this.access.check({ action: action === "delete" ? "delete" : "manage-read", target: before, onBehalfOfWrite: true }, grant);
    // Floor #5: a candidate leaves its status only by an approval (a person or an App policy) or by deletion. No edit,
    // resume or disable can turn it active; an approval applies to nothing else.
    if (command.kind === "approve") {
      if (found.entry.tombstoned || found.entry.status !== "candidate") throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate is no longer pending.");
      if (found.entry.replacement !== undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate must settle into its fixed replacement target.");
      // The approved version keeps the candidate as its prior revision: that content passes the same write gate.
      assertCandidateContent(found.entry, this.access.contentLimits);
    } else if (found.entry.status === "candidate" && command.kind !== "remove" && command.kind !== "purge") {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate changes only by accept, promote or deletion.");
    }
    if (found.entry.version !== options.expectedVersion) {
      throw memoryMutationConflict(found.entry, found.lastOperation, options);
    }
    if (found.entry.tombstoned && command.kind !== "purge") {
      throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry was removed.");
    }
    if (meta !== undefined && meta.namespace !== found.entry.meta.namespace) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "A memory mutation cannot change its namespace.");
    }
    checkMemoryCancellation(options.signal);
    const at = await this.records.clock();
    let next: MemoryRecord = { ...found.entry, version: found.entry.version + 1, updatedAtMs: at };
    if (command.kind === "update" || command.kind === "replace") next = { ...next, text: command.change.text,
      ...(command.change.origin === undefined ? {} : { origin: command.change.origin }),
      ...(command.kind === "replace" ? { tags: [...command.tags] } : {}),
      ...(meta === undefined ? {} : { meta: Object.freeze({ ...meta }) }) };
    else if (command.kind === "setMeta") next = { ...next, meta: Object.freeze({ ...command.meta }) };
    else if (command.kind === "renew") next = { ...next, meta: Object.freeze({ ...next.meta, expiresAtMs: command.expiresAtMs }) };
    else if (command.kind === "restore") next = applyRestoredRevision(found, next, command.version, this.metaLimits());
    else if (command.kind === "disable") next = { ...next, status: "disabled",
      disabled: command.reason?.trim() ? { reason: command.reason.trim(), atMs: at } : { atMs: at } };
    else if (command.kind === "resume") { const { disabled: _disabled, ...rest } = next; next = { ...rest, status: "active" }; }
    else if (command.kind === "approve") {
      const { approvedBy: _ignored, ...approvedMeta } = command.change.meta ?? found.entry.meta;
      next = { ...next, status: "active", text: command.change.text?.trim() ? command.change.text : found.entry.text,
        origin: command.change.origin?.trim() ? command.change.origin : found.entry.origin,
        meta: Object.freeze({ ...approvedMeta, approvedBy: command.approvedBy }) };
    } else {
      const { disabled: _disabled, supersedes: _supersedes, sources: _sources, replacement: _replacement, suggestedBasis: _basis, ...rest } = next;
      next = { ...rest, tombstoned: true, text: "", origin: "", tags: [], meta: {} };
    }
    if (writeMode === "replace" && command.kind !== "renew") next = { ...next, supersedes: { ref: found.entry.ref, version: found.entry.version } };
    if (action !== "delete") {
      snapshotMemoryContent(next, this.access.contentLimits);
      const creationInput = this.records.creations.get(ref.id);
      if (creationInput !== undefined) checkEncodedMemoryContent(creationInput, this.access.contentLimits);
    }
    const note = command.kind === "restore" ? command.note ?? options.note : action === "delete" ? undefined : options.note;
    const deletedIdentity = next.tombstoned ? found.deletedIdentity ?? Object.fromEntries(Object.entries(found.entry.meta).filter(([key]) => ["namespace", "kind", "classification", "sessionRef"].includes(key))) as MemoryDeletedIdentity : undefined;
    const authorization: MemoryAccessRequest = { action, target: memoryAccessTarget(next, deletedIdentity), before, ...(writeMode === undefined ? {} : { writeMode }) };
    const check = this.hooks?.check, transition = { before: found.entry, next };
    const guard = async (): Promise<() => void> => {
      const extra = await check?.(grant, transition);
      // A candidate's own expiry is reported as such; a refused caller learns nothing about it first.
      const own = await this.access.checkCurrent([authorization], { deactivating, renewing: command.kind === "renew", grant,
        ...(command.kind === "approve" && found.entry.meta.expiresAtMs !== undefined ? { candidateExpiry: found.entry.meta.expiresAtMs } : {}) });
      return () => {
        try {
          extra?.();
          own();
          checkMemoryCancellation(options.signal);
        } catch (error) { refuseMemoryDispatch(error); }
      };
    };
    await guard();
    await this.hooks?.approve?.(transition);
    const lastOperation: NonNullable<StoredMemory["lastOperation"]> = { id: options.operationId, expectedVersion: options.expectedVersion, kind: command.kind, input: normalized,
      ...(deactivating ? { before: { status: found.entry.status } } : {}) };
    checkMemoryCancellation(options.signal);
    return { found, next, matches, guard, grant, lastOperation, deletedIdentity, action, authorization, note } as const;
  };

  /**
   * One CAS write of this record. A `companion` record (a settled candidate's tombstone) joins the same all-or-nothing
   * Host commit with its own CAS, behind the same single fence: either both land or neither does.
   */
  mutate = async (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions,
    companion?: MemoryCompanionWrite, preloaded?: Held): Promise<MemoryRecord> => {
    const prepared = await this.prepareMemoryChange(ref, command, options, preloaded);
    if ("replayed" in prepared) return prepared.replayed;
    const { found, matches, guard, lastOperation, deletedIdentity, note } = prepared;
    let next = prepared.next;
    const historyUpdate = next.tombstoned ? undefined : appendMemoryRevision(found, this.access.management.limits.maxRevisionsPerEntry);
    let storageAt: number | undefined, companionAt: number | undefined;
    const condition: MemoryRecordCondition = { expectedAt: found.at ?? 0, lastOperation, beforeCommit: guard,
      ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
      ...(historyUpdate?.revisions === undefined ? {} : { revisions: historyUpdate.revisions }),
      ...(historyUpdate?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: historyUpdate.prunedThroughVersion }),
      ...(note === undefined ? {} : { note }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(next.tombstoned || this.records.creations.get(ref.id) === undefined ? {} : { creationInput: this.records.creations.get(ref.id)! }) };
    try {
      if (companion === undefined) storageAt = await this.records.save(next, condition);
      else [storageAt, companionAt] = await this.records.saveAll([{ entry: next, condition },
        { entry: companion.entry, condition: companion.condition }], guard, options.signal);
    } catch (error) {
      if (isUncommittedMemoryMutation(error)) throw error;
      // 回执丢失或同操作并发：只重读确认，不重发目标写入。
      const current = await this.records.reread(ref);
      // An atomic companion committed with it: refresh its cached row from storage too.
      if (current !== undefined && matches(current)) {
        if (companion !== undefined) await this.records.reread(companion.entry.ref);
        if (prepared.action === "accept" || prepared.action === "promote" || command.kind === "setMeta" || command.kind === "update" || command.kind === "restore") await this.checkCommitted({ action: prepared.action,
          target: memoryAccessTarget(current.entry, current.deletedIdentity),
          ...(current.entry.key === undefined ? {} : { writeMode: "replace" as const }) }, command.kind, prepared.grant);
        else await guard();
        if (this.action === "save" && (command.kind === "setMeta" || command.kind === "update" || command.kind === "restore"))
          this.records.assertCurrent([{ id: ref.id, version: current.entry.version }]);
        return current.entry;
      }
      if (current !== undefined) {
        const conflict = memoryMutationConflict(current.entry, current.lastOperation, options);
        if (isUncommittedMemoryMutation(conflict)) throw conflict;
      }
      throw error;
    }
    this.records.assertRestorable({ id: ref.id, version: next.version }, storageAt ?? 0);
    if (!this.records.held.has(ref.id)) throw createPrologueError("STORAGE_CONFLICT", "That memory was removed before its write receipt arrived.");
    next = freezeMemoryValue(next);
    this.records.held.set(ref.id, {
      entry: next,
      ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
      ...(storageAt === undefined ? {} : { at: storageAt }),
      lastOperation,
      ...(historyUpdate?.revisions === undefined ? {} : { revisions: historyUpdate.revisions }),
      ...(historyUpdate?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: historyUpdate.prunedThroughVersion }),
      ...(note === undefined ? {} : { note }),
    });
    if (next.tombstoned) this.records.creations.delete(ref.id);
    if (companion !== undefined) {
      this.records.assertRestorable({ id: companion.entry.ref.id, version: companion.entry.version }, companionAt ?? 0);
      const { condition: written } = companion;
      this.records.held.set(companion.entry.ref.id, { entry: freezeMemoryValue(companion.entry),
        ...(written.deletedIdentity === undefined ? {} : { deletedIdentity: written.deletedIdentity }),
        ...(companionAt === undefined ? {} : { at: companionAt }),
        ...(written.lastOperation === undefined ? {} : { lastOperation: written.lastOperation }) });
      if (companion.entry.tombstoned) this.records.creations.delete(companion.entry.ref.id);
    }
    return next;
  };

  enqueue = (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions, preloaded?: Held): Promise<MemoryRecord> => {
    command = snapshotMemoryContent(command, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    ref = fixedMemoryRef(snapshotMemoryContent(ref, this.access.contentLimits));
    assertMemoryMutation(options);
    const meta = command.kind === "update" || command.kind === "replace" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    if (meta !== undefined) assertMemoryMeta(meta, this.metaLimits());
    const fixed = JSON.parse(stableStringify(command)) as MemoryCommand;
    const condition = { ...options };
    return this.records.enqueueWrite(() => this.mutate(ref, fixed, condition, undefined, preloaded));
  };

  normalizeCreation(request: MemoryInput): MemoryInput {
    this.access.assertAvailable();
    request = snapshotMemoryContent(request, this.access.contentLimits, { signal: true });
    assertMemoryWriteMode(request);
    const meta = this.access.prepareNew(request.meta ?? {});
    assertMemoryMeta(meta, this.metaLimits());
    const { signal, ...content } = request;
    return { ...snapshotMemoryContent({ ...content, meta }, this.access.contentLimits),
      ...(signal === undefined ? {} : { signal }) };
  }

  prepareCreation = async (request: MemoryAppendInput | MemoryKeyCreateInput) => {
        if (request.text.trim().length < 1) {
          throw createPrologueError("MEMORY_NOT_FOUND", "A memory entry needs text.");
        }
        if (request.origin.trim().length < 1) {
          // 出处缺了，召回之后就说不出这句话从哪来——那样的东西不该进上下文。
          throw createPrologueError(
            "MEMORY_NOT_FOUND",
            "A memory entry needs an origin; recalled text must be able to say where it came from.",
          );
        }
        if (request.meta !== undefined) assertMemoryMeta(request.meta, this.metaLimits());
        const key = request.idempotencyKey;
        if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory creation key must be nonempty text.");
        }
        const id = request.mode === "reject" ? await businessMemoryId({ ...request, namespace: request.meta?.namespace })
          : key === undefined ? this.records.input.newId() : await this.records.appendCreationId(request.scope, request.owner, key);
        const importState = request.signal === undefined ? undefined : IMPORT_INTENDED_STATES.get(request.signal);
        const lastOperation: StoredMemory["lastOperation"] = request.mode === "reject"
          ? { id: request.operationId, expectedVersion: 0, kind: "create", input: stableStringify({ ...request, signal: undefined }) } : undefined;
        const creationInput = request.mode === "reject"
          ? (importState === undefined ? undefined : stableStringify({ ...request, signal: undefined, importState }))
          : key === undefined ? undefined : stableStringify({ scope: request.scope, owner: request.owner, ...(id.startsWith("once1.") ? { idempotencyKey: key } : {}), text: request.text, origin: request.origin, tags: request.tags ?? [], meta: request.meta ?? {}, ...(importState === undefined ? {} : { importState }) });
        if (creationInput !== undefined) checkEncodedMemoryContent(creationInput, this.access.contentLimits);
        if (key !== undefined && creationInput !== undefined) {
          const existing = await this.records.existingCreation(id, request, creationInput);
          if (existing !== undefined) { const guard = async (): Promise<void> => this.checkCommitted({ action: this.action, writeMode: "append", target: memoryAccessTarget(existing) }); await guard(); return { entry: existing, existing: true, id, creationInput, lastOperation, guard }; }
        }
        checkMemoryCancellation(request.signal);
        const at = await this.records.clock();
        checkMemoryCancellation(request.signal);
        const entry: MemoryRecord = freezeMemoryValue({
          ref: mintRef("memory", id),
          scope: request.scope,
          owner: request.owner,
          ...(request.key === undefined ? {} : { key: request.key }),
          text: request.text,
          origin: request.origin,
          tags: [...(request.tags ?? [])],
          version: 1,
          status: "active",
          tombstoned: false,
          meta: Object.freeze({ ...(request.meta ?? {}) }),
          createdAtMs: at,
          updatedAtMs: at,
        });
        // The creation's one App decision; the commit fence reuses it.
        const grant = await this.access.authorize({ operation: this.action, scopes: [{ scope: request.scope, owner: request.owner }], refs: [entry.ref] });
        const guard = () => this.access.checkCurrent([{ action: this.action, target: memoryAccessTarget(entry), writeMode: request.mode ?? "append" }], { grant });
        await guard();
        if (lastOperation !== undefined) {
          const existing = await resolveKeyCreationResult(this.records, this.access, this.action, id, request, lastOperation, creationInput);
          if (existing !== undefined) return { entry: existing, existing: true, id, creationInput, lastOperation, guard };
        }
    return { entry, existing: false, id, creationInput, lastOperation, guard };
  };

  private async prepareReplacement(request: MemoryKeyReplaceInput): Promise<MemoryCommand & { readonly kind: "replace" }> {
    const id = await businessMemoryId({ ...request, namespace: request.meta.namespace });
    if (id !== request.ref.id) throw createPrologueError("MEMORY_SCOPE_DENIED", "A replacement cannot change its business identity.");
    await this.records.readIdentity(id, { ...request, namespace: request.meta.namespace });
    return { kind: "replace", change: { text: request.text, origin: request.origin, meta: request.meta }, tags: [...request.tags] };
  }

  async write(request: MemoryInput): Promise<MemoryRecord> {
    request = this.normalizeCreation(request);
    const signal = request.signal;
    return this.records.enqueueWrite(async () => {
      if (request.mode === "replace") return this.mutate(request.ref, await this.prepareReplacement(request), request);
      const { entry, existing, id, creationInput, lastOperation, guard } = await this.prepareCreation(request);
      if (existing) return entry;
        // **先落盘，再进表。** 反过来一次写不下去会留下「内存里有、盘上没有」。
        let storageAt: number | undefined;
        try {
          storageAt = await this.records.save(entry, { expectedAt: 0, beforeCommit: guard, ...(creationInput === undefined ? {} : { creationInput }),
            ...(lastOperation === undefined ? {} : { lastOperation }),
            ...(signal === undefined ? {} : { signal }) });
        } catch (error) {
          if (lastOperation !== undefined) {
            const recovered = await resolveKeyCreationResult(this.records, this.access, this.action, id, request, lastOperation, creationInput);
            if (recovered !== undefined) return recovered;
            throw error;
          }
          if (creationInput === undefined || !isPrologueError(error) || error.code !== "STORAGE_CONFLICT") throw error;
          const winner = await this.records.existingCreation(id, request, creationInput);
          if (winner === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory creation key was removed or cannot be recovered.");
          await this.checkCommitted({ action: this.action, target: memoryAccessTarget(winner), writeMode: "append" });
          return winner;
        }
        this.records.assertRestorable({ id, version: entry.version }, storageAt ?? 0);
        if (creationInput !== undefined) this.records.creations.set(id, creationInput);
        this.records.held.set(entry.ref.id, { entry, ...(storageAt === undefined ? {} : { at: storageAt }), ...(lastOperation === undefined ? {} : { lastOperation }) });
        return entry;
    });
  }
    async purge(ref: ExactRef<"memory">, options: MemoryPurgeOptions): Promise<void> {
      await this.purgeResult(ref, options);
    }

    purgeResult(ref: ExactRef<"memory">, options: MemoryPurgeOptions) {
      return purgeMemory(this.records, this.access, (access, selected, condition) =>
        new MemoryMutations(this.records, access, this.action).mutate(
          selected,
          { kind: "purge" },
          condition,
          undefined,
          this.records.held.get(selected.id),
        ), ref, options);
    }
}
