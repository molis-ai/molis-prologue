import { createPrologueError, isPrologueError, mintRef, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { candidateView, type CandidateDecisionReceipt, type CandidateRecords, type StoredCandidate } from "./candidate-records.js";
import { snapshotMemoryContent } from "./content.js";
import { assertMemoryChange, assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation, freezeMemoryValue, type MemoryChange, type MemoryMeta, type MemoryMutationOptions } from "./memory-record.js";
import type { MemoryCandidateDecision } from "./memory-reconciliation.js";

/** Stopping a reservation uses its original formal target, then conditionally closes that candidate. */
export class CandidateReconciliation {
  constructor(private readonly records: CandidateRecords, private readonly access: MemoryAccess) {}

  private decision(row: StoredCandidate): MemoryCandidateDecision {
    const decision = row.decision;
    if (decision === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate has no pending decision to reconcile.");
    let input: { state?: string; entryId?: string; expectedVersion?: number; change?: MemoryChange; text?: string; origin?: string; meta?: MemoryMeta };
    try { input = JSON.parse(decision.input) as typeof input; }
    catch { throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate decision cannot be read."); }
    if (input === null || typeof input !== "object" || !["accepted", "promoted"].includes(input.state ?? "")) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Only a reserved formal decision can be reconciled.");
    }
    const base = { appId: this.records.input.appId, candidate: mintRef("memory-candidate", row.id), candidateVersion: decision.expectedVersion,
      decisionOperationId: decision.operationId, scope: row.scope, owner: row.owner };
    if (input.entryId !== undefined) {
      if (typeof input.entryId !== "string" || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion! < 1 || input.change === undefined) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "That reserved target identity is invalid.");
      }
      assertMemoryChange(input.change); const meta = input.change.meta ?? row.meta;
      return { ...base, meta, original: { kind: "update", ref: mintRef("memory", input.entryId), expectedVersion: input.expectedVersion!, change: input.change } };
    }
    if (typeof input.text !== "string" || typeof input.origin !== "string" || input.meta === undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That reserved creation is invalid.");
    }
    assertMemoryMeta(input.meta);
    return { ...base, meta: input.meta, original: { kind: "create", text: input.text, origin: input.origin, tags: row.tags, shortId: row.creation !== undefined } };
  }

  async reconcile(ref: ExactRef<"memory-candidate">, options: MemoryMutationOptions): Promise<CandidateDecisionReceipt> {
    this.access.assertManagement();
    ref = validateExactRef(ref, "memory-candidate");
    if (ref.revision !== 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate needs its canonical reference.");
    options = snapshotMemoryContent(options, this.access.contentLimits, { signal: true }); assertMemoryMutation(options);
    const fixed = options;
    return this.records.enqueue(async () => {
      checkMemoryCancellation(fixed.signal);
      const row = await this.records.load(ref), at = this.records.at(row);
      const candidate = { action: "delete" as const, target: memoryAccessTarget(candidateView(row)) };
      const guard = async (): Promise<void> => { await this.access.check(candidate); };
      await guard();
      if (row.resolution !== undefined) {
        if (row.resolution.expectedVersion !== fixed.expectedVersion || row.resolution.receipt.operationId !== fixed.operationId) {
          throw createPrologueError("STORAGE_CONFLICT", "That candidate was closed by another cancellation.");
        }
        return freezeMemoryValue(row.resolution.receipt);
      }
      if (row.state !== "pending" || row.version !== fixed.expectedVersion) {
        throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before reconciliation.");
      }
      const decision = this.decision(row);
      if (fixed.operationId === decision.decisionOperationId) throw createPrologueError("MEMORY_NOT_ACCEPTED", "Cancelling a decision needs a different operation identity.");
      const proof = await this.records.input.memory.reconcileCandidate(decision, fixed, this.access, candidate);
      const pending: CandidateDecisionReceipt = { ...proof, outcome: "needs-reconcile", candidate: { ref, version: row.version },
        operationId: fixed.operationId, decisionOperationId: decision.decisionOperationId };
      if (proof.futureCommit !== "blocked" || fixed.signal?.aborted) return freezeMemoryValue(pending);
      const receipt: CandidateDecisionReceipt = { ...pending, outcome: "closed", candidate: { ref, version: row.version + 1 } };
      const { decision: _oldDecision, ...body } = row;
      try {
        const next: StoredCandidate = { ...body, state: "cancelled", version: row.version + 1,
          settledAtMs: await this.records.clock(), resolution: { expectedVersion: fixed.expectedVersion, receipt } };
        await this.records.save(next, guard, fixed.signal, at);
      }
      catch (error) {
        if (isPrologueError(error) && error.code === "MEMORY_SCOPE_DENIED") throw error;
        // A concurrent finish or a lost receipt is inspected once, never overwritten with a refreshed at.
        try {
          const current = await this.records.reread(ref);
          if (current?.resolution?.expectedVersion === fixed.expectedVersion && current.resolution.receipt.operationId === fixed.operationId) {
            await this.access.check({ action: "delete", target: memoryAccessTarget(candidateView(current)) });
            return freezeMemoryValue(current.resolution.receipt);
          }
        } catch (readError) {
          if (isPrologueError(readError) && readError.code === "MEMORY_SCOPE_DENIED") throw readError;
        }
        return freezeMemoryValue(pending);
      }
      return freezeMemoryValue(receipt);
    });
  }
}
