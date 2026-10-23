import { checkEncodedMemoryContent, snapshotMemoryContent } from "./content.js";
import { createPrologueError,isPrologueError,mintRef,stableStringify,validateExactRef,type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget,type MemoryAccess,type MemoryAccessRequest } from "./access.js";
import {
assertMemoryChange,assertMemoryMeta,assertMemoryMutation,checkMemoryCancellation,freezeMemoryValue,
isUncommittedMemoryMutation,memoryMutationConflict,
type MemoryChange,
type MemoryDeletedIdentity,
type MemoryEntry,type MemoryInput,type MemoryMeta,type MemoryMutationOptions
} from "./memory-record.js";
import { MemoryRecords,type Held } from "./memory-storage.js";
import { assertMemoryWriteMode, businessMemoryId } from "./business-key.js";
import type { MemoryAppendInput, MemoryKeyCreateInput, MemoryKeyReplaceInput, StoredMemory } from "./memory-record.js";

export type MemoryCommand =
    | { readonly kind: "update"; readonly change: MemoryChange }
    | { readonly kind: "replace"; readonly change: MemoryChange; readonly tags: readonly string[] }
    | { readonly kind: "setMeta"; readonly meta: MemoryMeta }
    | { readonly kind: "renew"; readonly expiresAtMs: number }
    | { readonly kind: "pause" | "disable"; readonly reason: string }
    | { readonly kind: "resume" | "remove" | "purge" };

function fixedMemoryRef(ref: ExactRef<"memory">): ExactRef<"memory"> {
  const exact = validateExactRef(ref, "memory");
  if (exact.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory mutation needs its canonical reference.");
  return exact;
}

/** Conditional mutations share the record owner queue and commit guard. */
export class MemoryMutations {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess, private readonly action: "save" | "accept" | "promote",
    private readonly candidate?: { readonly beforeNewCommit: (request: MemoryAccessRequest, transition: { readonly before?: MemoryEntry; readonly after: MemoryEntry }) => Promise<void | (() => void)>; readonly creationId?: string }) {}
  private checkCommitted = async (request: MemoryAccessRequest): Promise<void> => {
    if (this.candidate !== undefined && (this.action === "accept" || this.action === "promote")) await this.access.checkCommitted(request);
    else await this.access.check(request);
  };
  private beforeCommit = (guard: () => Promise<void | (() => void)>, request: MemoryAccessRequest, transition: { readonly before?: MemoryEntry; readonly after: MemoryEntry }): (() => Promise<void | (() => void)>) => async () => {
    if (this.candidate !== undefined) return this.candidate.beforeNewCommit(request, transition);
    return guard();
  };
  prepareMemoryChange = async (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions) => {
    this.access.assertAvailable();
    command = snapshotMemoryContent(command, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    assertMemoryMutation(options);
    if (command.kind === "renew") {
      this.access.assertManagement();
      if (this.action !== "save" || this.candidate !== undefined || !Number.isSafeInteger(command.expiresAtMs) || command.expiresAtMs < 0) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "Renewal needs an explicit absolute expiry and a management save.");
      }
    }
    if (command.kind === "update" || command.kind === "replace") assertMemoryChange(command.change);
    if ((command.kind === "pause" || command.kind === "disable") && (typeof command.reason !== "string" || !command.reason.trim() || command.reason.length > 200)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A nonactive memory state needs a reason of at most 200 characters.");
    }
    const suppliedMeta = command.kind === "update" || command.kind === "replace" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    if (suppliedMeta !== undefined) assertMemoryMeta(suppliedMeta);
    const normalized = stableStringify(command);
    command = JSON.parse(normalized) as MemoryCommand;
    const meta = command.kind === "update" || command.kind === "replace" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    const matches = (found: Held): boolean => {
      const last = found.lastOperation;
      if (last?.id !== options.operationId) return false;
      if (last.expectedVersion !== options.expectedVersion || last.kind !== command.kind || last.input !== normalized) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID was already used with different memory input.");
      }
      return true;
    };
    const found = await this.records.reread(ref);
    if (found === undefined) throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry is not available.");
    const action = command.kind === "remove" || command.kind === "purge" ? "delete" : this.action;
    const deactivating = command.kind === "pause" || command.kind === "disable";
    const before = memoryAccessTarget(found.entry, found.deletedIdentity);
    const writeMode = found.entry.key !== undefined && ["update", "replace", "setMeta", "renew"].includes(command.kind) ? "replace" as const : undefined;
    if (matches(found)) {
      const request: MemoryAccessRequest = { action, target: before, ...(writeMode === undefined ? {} : { writeMode }) };
      if (deactivating) await this.access.checkDeactivation(request); else await this.checkCommitted(request);
      return { replayed: found.entry } as const;
    }
    await this.access.check({ action: action === "delete" ? "delete" : "manage-read", target: before });
    if (found.entry.version !== options.expectedVersion) {
      throw memoryMutationConflict(found.entry, found.lastOperation, options);
    }
    if (found.entry.tombstoned && command.kind !== "purge") {
      throw createPrologueError("MEMORY_NOT_FOUND", "That memory entry was removed.");
    }
    if (command.kind === "pause" && found.entry.disabled !== undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A disabled memory must be explicitly resumed before it can be paused.");
    }
    if (meta !== undefined && meta.namespace !== found.entry.meta.namespace) {
      throw createPrologueError("MEMORY_SCOPE_DENIED", "A memory mutation cannot change its namespace.");
    }
    checkMemoryCancellation(options.signal);
    const at = await this.records.clock();
    let next: MemoryEntry = { ...found.entry, version: found.entry.version + 1, updatedAtMs: at };
    if (command.kind === "update" || command.kind === "replace") next = { ...next, text: command.change.text,
      ...(command.change.origin === undefined ? {} : { origin: command.change.origin }),
      ...(command.kind === "replace" ? { tags: [...command.tags] } : {}),
      ...(meta === undefined ? {} : { meta: Object.freeze({ ...meta }) }) };
    else if (command.kind === "setMeta") next = { ...next, meta: Object.freeze({ ...command.meta }) };
    else if (command.kind === "renew") next = { ...next, meta: Object.freeze({ ...next.meta, expiresAtMs: command.expiresAtMs }) };
    else if (command.kind === "pause") next = { ...next, paused: { reason: command.reason, atMs: at } };
    else if (command.kind === "disable") { const { paused: _paused, ...rest } = next; next = { ...rest, disabled: { reason: command.reason, atMs: at } }; }
    else if (command.kind === "resume") { const { paused: _paused, disabled: _disabled, ...rest } = next; next = rest; }
    else {
      const { paused: _paused, disabled: _disabled, supersedes: _supersedes, ...rest } = next;
      next = { ...rest, tombstoned: true, text: "", origin: "", tags: [], meta: {} };
    }
    if (writeMode === "replace" && command.kind !== "renew") next = { ...next, supersedes: { ref: found.entry.ref, version: found.entry.version } };
    if (action !== "delete") {
      snapshotMemoryContent(next, this.access.contentLimits);
      const creationInput = this.records.creations.get(ref.id);
      if (creationInput !== undefined) checkEncodedMemoryContent(creationInput, this.access.contentLimits);
    }
    const deletedIdentity = next.tombstoned ? found.deletedIdentity ?? Object.fromEntries(Object.entries(found.entry.meta).filter(([key]) => ["namespace", "kind", "classification", "sessionRef"].includes(key))) as MemoryDeletedIdentity : undefined;
    const authorization: MemoryAccessRequest = { action, target: memoryAccessTarget(next, deletedIdentity), before, ...(writeMode === undefined ? {} : { writeMode }) };
    const guard = () => this.access.checkCurrent([authorization], { deactivating, renewing: command.kind === "renew" });
    await guard();
    const lastOperation = { id: options.operationId, expectedVersion: options.expectedVersion, kind: command.kind, input: normalized };
    checkMemoryCancellation(options.signal);
    return { found, next, matches, guard, lastOperation, deletedIdentity, action, authorization } as const;
  };

  mutate = async (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions): Promise<MemoryEntry> => {
    const prepared = await this.prepareMemoryChange(ref, command, options);
    if ("replayed" in prepared) return prepared.replayed;
    const { found, matches, guard, lastOperation, deletedIdentity } = prepared;
    let next = prepared.next;
    let storageAt: number | undefined;
    try {
      storageAt = await this.records.save(next, { expectedAt: found.at ?? 0, lastOperation, beforeCommit: this.beforeCommit(guard, prepared.authorization, { before: found.entry, after: next }),
        ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
        ...(next.tombstoned || this.records.creations.get(ref.id) === undefined ? {} : { creationInput: this.records.creations.get(ref.id)! }) });
    } catch (error) {
      // 回执丢失或同操作并发：只重读确认，不重发目标写入。
      const current = await this.records.reread(ref);
      if (current !== undefined && matches(current)) {
        if (this.candidate !== undefined) await this.checkCommitted({ action: prepared.action,
          target: memoryAccessTarget(current.entry, current.deletedIdentity),
          ...(current.entry.key === undefined ? {} : { writeMode: "replace" as const }) });
        else await guard();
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
    this.records.held.set(ref.id, { entry: next, ...(deletedIdentity === undefined ? {} : { deletedIdentity }), ...(storageAt === undefined ? {} : { at: storageAt }), lastOperation });
    if (next.tombstoned) this.records.creations.delete(ref.id);
    return next;
  };

  enqueue = (ref: ExactRef<"memory">, command: MemoryCommand, options: MemoryMutationOptions): Promise<MemoryEntry> => {
    command = snapshotMemoryContent(command, this.access.contentLimits);
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    ref = fixedMemoryRef(snapshotMemoryContent(ref, this.access.contentLimits));
    assertMemoryMutation(options);
    const meta = command.kind === "update" || command.kind === "replace" ? command.change.meta : command.kind === "setMeta" ? command.meta : undefined;
    if (meta !== undefined) assertMemoryMeta(meta);
    const fixed = JSON.parse(stableStringify(command)) as MemoryCommand;
    const condition = { ...options };
    return this.records.enqueueCreation(() => this.mutate(ref, fixed, condition));
  };

  normalizeCreation(request: MemoryInput): MemoryInput {
    this.access.assertAvailable();
    request = snapshotMemoryContent(request, this.access.contentLimits, { signal: true });
    assertMemoryWriteMode(request);
    const meta = this.access.prepareNew(request.meta ?? {});
    assertMemoryMeta(meta);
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
        if (request.meta !== undefined) assertMemoryMeta(request.meta);
        const key = request.idempotencyKey;
        if (key !== undefined && (typeof key !== "string" || key.length === 0)) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory creation key must be nonempty text.");
        }
        const id = request.mode === "reject" ? await businessMemoryId({ ...request, namespace: request.meta?.namespace })
          : key === undefined ? this.records.input.newId() : await this.records.appendCreationId(request.scope, request.owner, key, this.candidate?.creationId);
        const lastOperation: StoredMemory["lastOperation"] = request.mode === "reject"
          ? { id: request.operationId, expectedVersion: 0, kind: "create", input: stableStringify({ ...request, signal: undefined }) } : undefined;
        const creationInput = key === undefined ? undefined : stableStringify({ scope: request.scope, owner: request.owner, ...(id.startsWith("once1.") ? { idempotencyKey: key } : {}), text: request.text, origin: request.origin, tags: request.tags ?? [], meta: request.meta ?? {} });
        if (creationInput !== undefined) {
          const existing = await this.records.existingCreation(id, request, creationInput);
          if (existing !== undefined) { const guard = async (): Promise<void> => this.checkCommitted({ action: this.action, writeMode: "append", target: memoryAccessTarget(existing) }); await guard(); return { entry: existing, existing: true, id, creationInput, lastOperation, guard }; }
        }
        checkMemoryCancellation(request.signal);
        const at = await this.records.clock();
        checkMemoryCancellation(request.signal);
        const entry: MemoryEntry = freezeMemoryValue({
          ref: mintRef("memory", id),
          scope: request.scope,
          owner: request.owner,
          ...(request.key === undefined ? {} : { key: request.key }),
          text: request.text,
          origin: request.origin,
          tags: [...(request.tags ?? [])],
          version: 1,
          tombstoned: false,
          meta: Object.freeze({ ...(request.meta ?? {}) }),
          createdAtMs: at,
          updatedAtMs: at,
        });
        const guard = () => this.access.checkCurrent([{ action: this.action, target: memoryAccessTarget(entry), writeMode: request.mode ?? "append" }]);
        await guard();
        if (lastOperation !== undefined) {
          const existing = await this.keyCreationResult(id, request, lastOperation);
          if (existing !== undefined) return { entry: existing, existing: true, id, creationInput, lastOperation, guard };
        }
    return { entry, existing: false, id, creationInput, lastOperation, guard };
  };

  private async keyCreationResult(id: string, request: MemoryInput, operation: NonNullable<StoredMemory["lastOperation"]>): Promise<MemoryEntry | undefined> {
    if (request.mode !== "reject") throw createPrologueError("MEMORY_NOT_ACCEPTED", "Only keyed creation has a creation operation.");
    const found = await this.records.readIdentity(id, { ...request, namespace: request.meta?.namespace });
    if (found === undefined) return undefined;
    await this.access.check({ action: "manage-read", target: memoryAccessTarget(found.entry, found.deletedIdentity) });
    if (stableStringify(found.entry.key) !== stableStringify(request.key)) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That row belongs to a different business identity.");
    }
    const last = found.lastOperation;
    if (found.entry.tombstoned || last?.id !== operation.id) throw memoryMutationConflict(found.entry, last, { operationId: operation.id, expectedVersion: 0 });
    if (stableStringify(last) !== stableStringify(operation)) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That operation ID already belongs to different input.");
    await this.access.check({ action: this.action, target: memoryAccessTarget(found.entry), writeMode: "reject" });
    return found.entry;
  }

  private async prepareReplacement(request: MemoryKeyReplaceInput): Promise<MemoryCommand & { readonly kind: "replace" }> {
    const id = await businessMemoryId({ ...request, namespace: request.meta.namespace });
    if (id !== request.ref.id) throw createPrologueError("MEMORY_SCOPE_DENIED", "A replacement cannot change its business identity.");
    await this.records.readIdentity(id, { ...request, namespace: request.meta.namespace });
    return { kind: "replace", change: { text: request.text, origin: request.origin, meta: request.meta }, tags: [...request.tags] };
  }

  async checkWrite(request: MemoryInput): Promise<void> {
    request = this.normalizeCreation(request);
    await this.records.enqueueCreation(async () => {
      if (request.mode === "replace") await this.prepareMemoryChange(request.ref, await this.prepareReplacement(request), request);
      else await this.prepareCreation(request);
    });
  }

  async checkUpdate(ref: ExactRef<"memory">, change: MemoryChange, options: MemoryMutationOptions): Promise<void> {
    ref = fixedMemoryRef(snapshotMemoryContent(ref, this.access.contentLimits));
    const fixed = snapshotMemoryContent(change, this.access.contentLimits);
    const condition = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
    await this.records.enqueueCreation(async () => { await this.prepareMemoryChange(ref, { kind: "update", change: fixed }, condition); });
  }

  async write(request: MemoryInput): Promise<MemoryEntry> {
    request = this.normalizeCreation(request);
    const signal = request.signal;
    return this.records.enqueueCreation(async () => {
      if (request.mode === "replace") return this.mutate(request.ref, await this.prepareReplacement(request), request);
      const { entry, existing, id, creationInput, lastOperation, guard } = await this.prepareCreation(request);
      if (existing) return entry;
        // **先落盘，再进表。** 反过来一次写不下去会留下「内存里有、盘上没有」。
        let storageAt: number | undefined;
        try {
          storageAt = await this.records.save(entry, { expectedAt: 0, beforeCommit: this.beforeCommit(guard,
            { action: this.action, target: memoryAccessTarget(entry), writeMode: request.mode ?? "append" }, { after: entry }), ...(creationInput === undefined ? {} : { creationInput }),
            ...(lastOperation === undefined ? {} : { lastOperation }),
            ...(signal === undefined ? {} : { signal }) });
        } catch (error) {
          if (lastOperation !== undefined) {
            const recovered = await this.keyCreationResult(id, request, lastOperation);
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
    async purge(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<void> {
      await this.purgeResult(ref, options);
    }

    async purgeResult(ref: ExactRef<"memory">, options: MemoryMutationOptions): Promise<
      { readonly status: "completed"; readonly version: number } | { readonly status: "already-absent" }
    > {
      this.access.assertManagement();
      ref = fixedMemoryRef(snapshotMemoryContent(ref, this.access.contentLimits));
      options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true });
      assertMemoryMutation(options);
      options = { ...options };
      return this.records.enqueueCreation(async () => {
        assertMemoryMutation(options);
        // 物理清除后的重试没有目标正文可再删除；不据此声称旧写入成功。
        const current = await this.records.reread(ref);
        if (current === undefined) return { status: "already-absent" } as const;
        const entry = await this.mutate(ref, { kind: "purge" }, options);
        const committed = this.records.held.get(ref.id)!;
        const guard = () => this.access.checkCurrent([{ action: "delete", target: memoryAccessTarget(entry, committed.deletedIdentity) }]);
        if (this.records.input.store !== undefined) {
          await this.records.input.store.purge(this.records.scopeOf(entry.scope, entry.owner), ref.id, this.records.ROW_VERSION,
            { retainIdentity: true, expectedAt: committed.at!, ...(options.signal === undefined ? {} : { signal: options.signal }),
              beforeCommit: guard });
        }
        else {
          (await guard())();
          checkMemoryCancellation(options.signal);
        }
        this.records.creations.set(ref.id, undefined);
        this.records.held.delete(ref.id);
        return { status: "completed", version: entry.version } as const;
      });
    }
}
