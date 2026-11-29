import { mintRef, stableStringify } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { appendMemoryRevision, type MemoryDeletedIdentity, type MemoryEntry, type MemoryMeta, type MemoryScope, type StoredMemory } from "./memory-record.js";
import type { MemoryRecords } from "./memory-storage.js";

/** The formal target an unfinished candidate decision would write, read from its own persisted reservation. */
export interface MemoryDecisionTarget {
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly candidateId: string;
  /** The candidate has a persistent creation identity, so its formal create uses the short address. */
  readonly shortId: boolean;
  readonly meta: MemoryMeta;
  readonly target: { readonly kind: "create" } | { readonly kind: "update"; readonly entryId: string; readonly expectedVersion: number };
  readonly operationId: string;
  readonly signal?: AbortSignal;
}

/**
 * A discard/expire/purge that wins against an unfinished accept or promote seals that decision's formal target
 * through the formal writer's own CAS: a create address gets a body-free tombstone, an untouched update target
 * moves one version. A late commit from another Runtime then fails its CAS and leaves no active entry.
 * A target already committed, changed or removed needs no seal: nothing late can land on it.
 */
export function sealDecisionTarget(records: MemoryRecords, access: MemoryAccess, input: MemoryDecisionTarget): Promise<void> {
  return records.enqueueCreation(async () => {
    const key = `candidate.${input.candidateId}`;
    const ref = mintRef("memory", input.target.kind === "update" ? input.target.entryId
      : await records.appendCreationId(input.scope, input.owner, key, input.shortId ? key : undefined));
    const found = (await records.readScoped(ref, input, input.signal === undefined ? {} : { signal: input.signal })).held;
    const expected = input.target.kind === "update" ? input.target.expectedVersion : 0;
    if (input.target.kind === "create" ? found !== undefined
      : found === undefined || found.entry.tombstoned || found.entry.version !== expected) return;
    const now = await records.clock();
    const { namespace, kind, classification, sessionRef } = input.meta;
    const deletedIdentity: MemoryDeletedIdentity | undefined = found !== undefined ? undefined : {
      ...(namespace === undefined ? {} : { namespace }), ...(kind === undefined ? {} : { kind }),
      ...(classification === undefined ? {} : { classification }), ...(sessionRef === undefined ? {} : { sessionRef }),
    };
    const entry: MemoryEntry = found === undefined
      ? { ref, scope: input.scope, owner: input.owner, text: "", origin: "", tags: [], version: 1, tombstoned: true, meta: {}, createdAtMs: now, updatedAtMs: now }
      : { ...found.entry, version: expected + 1, updatedAtMs: now };
    const lastOperation: StoredMemory["lastOperation"] = found === undefined ? undefined
      : { id: input.operationId, kind: "setMeta", expectedVersion: expected, input: stableStringify({ kind: "setMeta", meta: found.entry.meta }) };
    const history = found === undefined ? undefined : appendMemoryRevision(found, access.management.limits.maxRevisionsPerEntry);
    const creationInput = found === undefined ? undefined : records.creations.get(ref.id);
    const at = await records.save(entry, { expectedAt: found?.at ?? 0,
      beforeCommit: () => access.checkCurrent([{ action: "delete", target: memoryAccessTarget(entry, deletedIdentity) }]),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(lastOperation === undefined ? {} : { lastOperation }), ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
      ...(history?.revisions === undefined ? {} : { revisions: history.revisions }),
      ...(history?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: history.prunedThroughVersion }),
      ...(creationInput === undefined ? {} : { creationInput }) });
    records.assertRestorable({ id: ref.id, version: entry.version }, at ?? 0);
    records.held.set(ref.id, { entry, ...(at === undefined ? {} : { at }), ...(lastOperation === undefined ? {} : { lastOperation }),
      ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
      ...(history?.revisions === undefined ? {} : { revisions: history.revisions }),
      ...(history?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: history.prunedThroughVersion }) });
  });
}
