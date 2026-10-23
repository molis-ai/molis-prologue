import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import { memoryAccessTarget, type MemoryAccess } from "./access.js";
import { CandidateRecords, candidateView, assertCandidateIntent, type StoredCandidate } from "./candidate-records.js";
import { CandidateSources, candidateCreationId, assertMemorySourceRefs } from "./candidate-sources.js";
import type { CandidateBox, ScopedCandidate } from "./candidates.js";
import { snapshotMemoryContent } from "./content.js";
import { assertMemoryMeta, assertMemoryMutation, checkMemoryCancellation, type MemoryMutationOptions } from "./memory-record.js";

export interface CandidateProposalResult { readonly candidate: ScopedCandidate; readonly outcome: "created" | "replayed" }

/** Conditional creation and recovery use the same candidate record and persistence owner. */
export class CandidateProposals {
  constructor(private readonly records: CandidateRecords, private readonly access: MemoryAccess, private readonly sources: CandidateSources) {}

  private guard = (row: StoredCandidate, signal?: AbortSignal) => async (): Promise<() => void> => {
    const owner = this.records.input.memory, target = memoryAccessTarget(candidateView(row));
    let request = await owner.candidateRequest(target, row.replacement);
    if (row.sources !== undefined) {
      await this.access.check(request);
      await this.sources.check(request.target, row.sources, signal);
      request = await owner.candidateRequest(target, row.replacement);
    }
    const current = await this.access.checkCurrent([request]);
    checkMemoryCancellation(signal);
    return () => {
      current();
      if (request.before !== undefined) owner.assertCurrent([{ id: request.before.ref.id, version: request.before.version }]);
      checkMemoryCancellation(signal);
    };
  };

  private replay = async (row: StoredCandidate, input: string, operationId: string, signal?: AbortSignal): Promise<ScopedCandidate> => {
    // Permission precedes comparison so another caller cannot probe the original command.
    (await this.guard(row, signal)())();
    if (row.creation?.operationId !== operationId || row.creation.input !== input) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That proposal operation was already used with different content.");
    }
    const current = await this.records.readCreation(row.scope, row.owner, row.id);
    if (current === undefined || current.version !== row.version) {
      throw createPrologueError("STORAGE_CONFLICT", "That candidate changed before its creation could be returned.");
    }
    (await this.guard(current, signal)())();
    this.records.assertCurrent([current]);
    return candidateView(current);
  };

  async propose(request: Parameters<CandidateBox["propose"]>[0], options: MemoryMutationOptions): Promise<ScopedCandidate> {
    return (await this.proposeResult(request, options)).candidate;
  }
  async proposeResult(request: Parameters<CandidateBox["propose"]>[0], options: MemoryMutationOptions): Promise<CandidateProposalResult> {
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
    const fixed = request, operation = options;
    return this.records.enqueue(async () => {
      checkMemoryCancellation(operation.signal);
      const id = await candidateCreationId({ appId: this.records.input.appId, scope: fixed.scope, owner: fixed.owner, operationId: operation.operationId });
      checkMemoryCancellation(operation.signal);
      const existing = await this.records.readCreation(fixed.scope, fixed.owner, id);
      if (existing !== undefined) return { candidate: await this.replay(existing, input, operation.operationId, operation.signal), outcome: "replayed" };
      let row: StoredCandidate = { id, version: 1, scope: fixed.scope, owner: fixed.owner, text: fixed.text,
        origin: fixed.origin, tags: [...(fixed.tags ?? [])], meta, state: "pending", createdAtMs: await this.records.clock(),
        creation: { operationId: operation.operationId, input },
        ...(fixed.replacement === undefined ? {} : { replacement: fixed.replacement }),
        ...(fixed.suggestedBasis === undefined ? {} : { suggestedBasis: fixed.suggestedBasis }) };
      (await this.guard(row, operation.signal)())();
      if (fixed.sources !== undefined) row = { ...row,
        sources: await this.sources.resolve(memoryAccessTarget(candidateView(row)), fixed.sources, operation.signal) };
      const guard = this.guard(row, operation.signal);
      (await guard())();
      try { await this.records.save(row, guard, operation.signal, 0); }
      catch (error) {
        // A lost receipt or a same-operation competitor is resolved by the persisted fact,
        // never by retrying the target write with a new id or a newer expectedAt.
        let committed: StoredCandidate | undefined;
        try { committed = await this.records.readCreation(fixed.scope, fixed.owner, id); } catch { throw error; }
        if (committed !== undefined) return { candidate: await this.replay(committed, input, operation.operationId, operation.signal), outcome: "replayed" };
        throw error;
      }
      return { candidate: candidateView(row), outcome: "created" };
    });
  }
}
