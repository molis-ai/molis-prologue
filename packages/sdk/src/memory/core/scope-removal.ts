import { createPrologueError, isPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import type { MemoryAccess } from "./access.js";
import { readMemoryInput } from "./content.js";
import type { MemoryStore } from "./memory.js";
import type { MemoryReads } from "./memory-read.js";
import type { MemoryRecords } from "./memory-storage.js";
import { MemoryMutations } from "./memory-mutations.js";
import { checkMemoryCancellation, type MemoryScopeDecisions, type ScopeSelection } from "./memory-record.js";

type Request = Parameters<MemoryStore["removeScope"]>[0];

function changed(): never {
  throw createPrologueError("MEMORY_SCOPE_CHANGED", "That scope or removal decision changed; nothing was removed. Preview it again.");
}

function checked(value: ScopeSelection): ScopeSelection {
  const ids = new Set<string>();
  if (!Array.isArray(value)) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The stored memory selection is unavailable.");
  return value.map(one => {
    const ref = validateExactRef(one?.ref, "memory");
    if (ref.revision !== 1 || ids.has(ref.id) || !Number.isSafeInteger(one.version) || one.version < 1)
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The stored memory selection is unreadable.");
    ids.add(ref.id);
    return { ref, version: one.version };
  });
}

/** Only the original selection is retained. Each mutation owns its normal commit, replay and access checks. */
export class ScopeRemovals {
  private readonly local = new Map<string, { fingerprint: string; value: ScopeSelection }>();
  constructor(private readonly decisions?: MemoryScopeDecisions) {}

  async run(request: Request, records: MemoryRecords, reads: MemoryReads, access: MemoryAccess) {
    const { scope, owner, fingerprint, operationId, signal } = readMemoryInput(request, access.contentLimits, { signal: true });
    access.assertManagement();
    if (typeof operationId !== "string" || !operationId.trim() || (fingerprint !== undefined && typeof fingerprint !== "string"))
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "A scope removal needs an operation ID and an optional preview fingerprint.");
    checkMemoryCancellation(signal);
    if (records.input.store && !this.decisions && fingerprint === undefined)
      throw createPrologueError("STORAGE_UNAVAILABLE", "Direct removal needs a persistent scope decision store. Supply scopeDecisions or a current preview.");
    const address = { scope, owner };
    const command = JSON.stringify([scope, owner]);
    const key = JSON.stringify([command, operationId]);
    const intent = JSON.stringify(fingerprint ?? null);
    const read = await access.authorize({ operation: access.readAction, scopes: [address] });
    const prior = this.decisions ? await this.decisions.get(command, operationId) : this.local.get(key);
    read.assertCurrent();
    checkMemoryCancellation(signal);
    let replayed = prior !== undefined;
    let selection: ScopeSelection;
    if (prior) {
      if (prior.fingerprint !== intent) changed();
      selection = checked(prior.value);
    } else {
      const preview = await reads.previewScope(address, read, signal);
      if (fingerprint !== undefined && preview.fingerprint !== fingerprint) changed();
      selection = preview.entries.map(({ ref, version }) => ({ ref, version }));
    }
    const grant = await access.authorize({ operation: "delete", scopes: [address], refs: selection.map(one => one.ref) });
    const current = () => {
      checkMemoryCancellation(signal);
      read.assertCurrent();
      grant.assertCurrent();
    };
    current();
    if (!prior) {
      if (this.decisions) {
        const result = await this.decisions.record(command, operationId, intent, selection,
          { beforeDispatch: current, ...(signal && { stopWaiting: signal }) }).catch(error => {
            current();
            if (isPrologueError(error) && error.code === "RUNTIME_IDEMPOTENCY_CONFLICT") changed();
            throw error;
          });
        if (result.replayed) {
          replayed = true;
          selection = checked(result.value);
        }
      } else {
        const held = this.local.get(key);
        if (held && held.fingerprint !== intent) changed();
        if (held) {
          replayed = true;
          selection = held.value;
        }
        else this.local.set(key, { fingerprint: intent, value: selection });
      }
    }
    const writes = new MemoryMutations(records, access, "save", { grant, check: async () => current });
    const removed: ExactRef<"memory">[] = [];
    for (const { ref, version } of selection) {
      current();
      try {
        const row = await writes.enqueue(ref, { kind: "remove" }, { identity: address, expectedVersion: version,
          operationId: `${operationId}:${ref.id}`, ...(signal && { signal }) });
        removed.push(row.ref);
      } catch (error) {
        if (!replayed || !isPrologueError(error) || error.code !== "MEMORY_NOT_FOUND") throw error;
        const rows = records.input.store;
        const identity = await (rows?.inspectIdentity ?? rows?.identity)?.call(rows, records.scopeOf(scope, owner), ref.id);
        current();
        // The original record existed when selected. A confirmed tombstone at that identity
        // is sufficient. Its storage revision and the business version are independent.
        if (!identity?.tombstoned) throw error;
        removed.push(ref);
      }
    }
    current();
    return Object.freeze(removed);
  }
}
