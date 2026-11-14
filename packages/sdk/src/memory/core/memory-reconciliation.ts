import { isPrologueError, mintRef, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess, type MemoryAccessRequest } from "./access.js";
import { appendMemoryRevision, checkMemoryCancellation, type MemoryChange, type MemoryEntry, type MemoryMeta, type MemoryMutationOptions, type MemoryScope, type StoredMemory } from "./memory-record.js";
import type { CandidateDecisionReceipt } from "./candidate-records.js";
import { MemoryRecords, type Held } from "./memory-storage.js";

/** The candidate owner supplies its persisted decision, never caller-replaceable target data. */
export interface MemoryCandidateDecision {
  readonly appId: string;
  readonly candidate: ExactRef<"memory-candidate">;
  readonly candidateVersion: number;
  readonly decisionOperationId: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly meta: MemoryMeta;
  readonly original: { readonly kind: "create"; readonly text: string; readonly origin: string; readonly tags: readonly string[]; readonly shortId: boolean }
    | { readonly kind: "update"; readonly ref: ExactRef<"memory">; readonly expectedVersion: number; readonly change: MemoryChange };
}
export type MemoryDecisionProof = Pick<CandidateDecisionReceipt, "futureCommit" | "pastCommit" | "target">;

/** One formal record supplies both the write barrier and its recoverable, body-free proof. */
export class MemoryDecisionReconciliation {
  constructor(private readonly records: MemoryRecords, private readonly access: MemoryAccess) {}

  private async target(input: MemoryCandidateDecision): Promise<ExactRef<"memory">> {
    if (input.original.kind === "update") return input.original.ref;
    const key = `candidate.${input.candidate.id}`;
    return mintRef("memory", await this.records.appendCreationId(input.scope, input.owner, key, input.original.shortId ? key : undefined));
  }

  private async retained(input: MemoryCandidateDecision, ref: ExactRef<"memory">): Promise<boolean> {
    const identity = await this.records.input.store?.identity?.(this.records.scopeOf(input.scope, input.owner), ref.id, 1);
    return identity?.tombstoned === true && Number.isSafeInteger(identity.at) && identity.at > 0;
  }

  private proof(input: MemoryCandidateDecision, ref: ExactRef<"memory">, found: Held | undefined, operation: NonNullable<StoredMemory["lastOperation"]>): MemoryDecisionProof | undefined {
    if (found === undefined) return undefined;
    const original = input.original, last = found.lastOperation, expected = original.kind === "create" ? 0 : original.expectedVersion;
    const target = { ref, observedVersion: found.entry.version, state: found.entry.tombstoned ? "cleared" as const : "present" as const };
    if (found.entry.version <= expected && !found.entry.tombstoned) return undefined;
    let pastCommit: MemoryDecisionProof["pastCommit"] = "unknown";
    if (last?.kind === "cancelCandidate" && last.id === operation.id && last.input === operation.input && last.expectedVersion === expected) pastCommit = "not-committed";
    else if (original.kind === "create" && this.records.creations.get(ref.id) === stableStringify({ scope: input.scope, owner: input.owner,
      ...(ref.id.startsWith("once1.") ? { idempotencyKey: `candidate.${input.candidate.id}` } : {}),
      text: original.text, origin: original.origin, tags: original.tags, meta: input.meta })) pastCommit = "committed";
    else if (original.kind === "update" && last?.id === input.decisionOperationId && last.expectedVersion === expected
      && last.kind === "update" && last.input === stableStringify({ kind: "update", change: original.change })) pastCommit = "committed";
    else if (found.entry.version === expected + 1 && last?.expectedVersion === expected && last.id !== input.decisionOperationId) pastCommit = "not-committed";
    return { futureCommit: "blocked", pastCommit, target };
  }

  async reconcile(input: MemoryCandidateDecision, options: MemoryMutationOptions, candidate: MemoryAccessRequest): Promise<MemoryDecisionProof> {
    return this.records.enqueueCreation(async () => {
      const ref = await this.target(input), expected = input.original.kind === "create" ? 0 : input.original.expectedVersion;
      const identity = { appId: input.appId, scope: input.scope, owner: input.owner, candidate: input.candidate,
        candidateVersion: input.candidateVersion, decisionOperationId: input.decisionOperationId,
        target: ref, targetExpectedVersion: expected };
      const operation: NonNullable<StoredMemory["lastOperation"]> = {
        id: options.operationId, kind: "cancelCandidate", expectedVersion: expected, input: stableStringify(identity),
      };
      const missing: MemoryEntry = { ref, scope: input.scope, owner: input.owner, text: "", origin: "", tags: [], version: expected || 1,
        tombstoned: false, meta: input.meta, createdAtMs: 0, updatedAtMs: 0 };
      const unknown: MemoryDecisionProof = { futureCommit: "unknown", pastCommit: "unknown", target: { ref, state: "unknown" } };
      const cleared: MemoryDecisionProof = { futureCommit: "blocked", pastCommit: "unknown", target: { ref, state: "cleared" } };
      checkMemoryCancellation(options.signal);
      let found: Held | undefined;
      try { found = (await this.records.readScoped(ref, input, options)).held; }
      catch (error) {
        if (isPrologueError(error) && ["MEMORY_SCOPE_DENIED", "CANCELLED"].includes(error.code)) throw error;
        return unknown;
      }
      const guard = () => this.access.checkCurrent([candidate,
        { action: "delete", target: memoryAccessTarget(found?.entry ?? missing, found?.deletedIdentity) }]);
      await guard(); checkMemoryCancellation(options.signal);
      const known = this.proof(input, ref, found, operation);
      if (known !== undefined) return known;
      if (found === undefined) {
        try { if (await this.retained(input, ref)) return cleared; } catch { return unknown; }
        if (expected !== 0) return unknown;
      } else if (found.entry.version !== expected) return unknown;
      const now = await this.records.clock();
      const entry: MemoryEntry = found === undefined
        ? { ...missing, version: 1, tombstoned: true, meta: {}, createdAtMs: now, updatedAtMs: now }
        : { ...found.entry, version: expected + 1, updatedAtMs: now };
      const { namespace, kind, classification, sessionRef } = input.meta;
      const deletedIdentity = found?.deletedIdentity ?? (found === undefined ? {
        ...(namespace === undefined ? {} : { namespace }), ...(kind === undefined ? {} : { kind }),
        ...(classification === undefined ? {} : { classification }), ...(sessionRef === undefined ? {} : { sessionRef }),
      } : undefined);
      const creationInput = found === undefined ? undefined : this.records.creations.get(ref.id);
      const historyUpdate = found === undefined || entry.tombstoned ? undefined
        : appendMemoryRevision(found, this.access.management.limits.maxRevisionsPerEntry);
      try {
        const at = await this.records.save(entry, { expectedAt: found?.at ?? 0, ...(options.signal === undefined ? {} : { signal: options.signal }), beforeCommit: guard,
          lastOperation: operation, ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
          ...(historyUpdate?.revisions === undefined ? {} : { revisions: historyUpdate.revisions }),
          ...(historyUpdate?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: historyUpdate.prunedThroughVersion }),
          ...(creationInput === undefined ? {} : { creationInput }) });
        this.records.assertRestorable({ id: ref.id, version: entry.version }, at ?? 0);
        this.records.held.set(ref.id, {
          entry,
          ...(at === undefined ? {} : { at }),
          lastOperation: operation,
          ...(deletedIdentity === undefined ? {} : { deletedIdentity }),
          ...(historyUpdate?.revisions === undefined ? {} : { revisions: historyUpdate.revisions }),
          ...(historyUpdate?.prunedThroughVersion === undefined ? {} : { prunedThroughVersion: historyUpdate.prunedThroughVersion }),
        });
        return { futureCommit: "blocked", pastCommit: "not-committed", target: { ref, observedVersion: entry.version, state: entry.tombstoned ? "cleared" : "present" } };
      } catch (error) {
        if (isPrologueError(error) && ["MEMORY_SCOPE_DENIED", "RUNTIME_MODULE_UNAVAILABLE"].includes(error.code)) throw error;
        // One bounded reconciliation read. An error or ordinary absence is never proof.
        try {
          const after = (await this.records.readScoped(ref, input)).held;
          const proof = this.proof(input, ref, after, operation);
          await this.access.checkMany([candidate, { action: "delete", target: memoryAccessTarget(after?.entry ?? missing, after?.deletedIdentity) }]);
          if (proof !== undefined) return proof;
          if (after === undefined && await this.retained(input, ref)) return cleared;
        } catch (readError) {
          if (isPrologueError(readError) && readError.code === "MEMORY_SCOPE_DENIED") throw readError;
        }
        return unknown;
      }
    });
  }
}
