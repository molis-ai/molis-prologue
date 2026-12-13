import { createPrologueError, isPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import type { Effect, EffectProposal, Held } from "./chain.js";
import type { HeldPending } from "./pending-state.js";
import { stricter, type PolicyDecision, type PolicyOutcome } from "./rules.js";
import type { StoredEffectRecord, StoredPolicy } from "./stored-policy.js";

const STRICTNESS: Record<PolicyOutcome, number> = { allow: 0, ask: 1, deny: 2 };

/**
 * Final policy merge at `EffectChain.prepare`: `restrict` only ever tightens `ruled.outcome`
 * (a `neverPrompt` runtime has already turned an `ask` restriction into `deny`).
 */
export function resolvePreparedDecision(
  ruled: PolicyDecision,
  effectiveSaid: PolicyOutcome | undefined,
): PolicyDecision {
  const merged = stricter(ruled.outcome, effectiveSaid);
  return merged === undefined || merged === ruled.outcome
    ? ruled
    : { ...ruled, outcome: merged, reason: "hook-restricted" };
}

/**
 * Reuse of a prepared effect by `inputFingerprint` must never accept a different proposal
 * or a looser decision than the caller's current `restrict` floor.
 */
export function assertMatchingCachedProposal(
  entry: Held,
  proposal: EffectProposal,
  restrict: PolicyOutcome | undefined,
): Held {
  const prev = entry.proposal;
  const sameShape =
    prev.kind === proposal.kind && prev.executor === proposal.executor &&
    (prev.executor !== "app" || (prev.summary === proposal.summary && prev.approvalTtlMs === proposal.approvalTtlMs
      && stableStringify(prev.reviewRef ?? null) === stableStringify(proposal.reviewRef ?? null))) &&
    stableStringify(prev.subject) === stableStringify(proposal.subject) &&
    prev.escalation === proposal.escalation &&
    stableStringify(prev.grants ?? null) === stableStringify(proposal.grants ?? null);
  if (!sameShape) {
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      "That input fingerprint already belongs to a different effect proposal.",
    );
  }
  if (
    entry.state !== "completed" &&
    restrict !== undefined &&
    STRICTNESS[restrict] > STRICTNESS[entry.decision.outcome]
  ) {
    throw createPrologueError(
      restrict === "deny" ? "POLICY_DENIED" : "EFFECT_NOT_AUTHORIZED",
      "A stricter restriction now applies to that prepared effect; cached authorization cannot be reused.",
    );
  }
  return entry;
}

const UNCERTAIN_COMMIT = Symbol("uncertain-policy-commit");

/** Private evidence from the original persistence boundary; a business refusal cannot manufacture it. */
export function isUncertainPolicyCommit(error: unknown): boolean {
  return typeof error === "object" && error !== null && UNCERTAIN_COMMIT in error;
}

function uncertainCommit(error: unknown): unknown {
  const wrapped = isPrologueError(error)
    ? createPrologueError(error.code, error.safeMessage, error.status === undefined ? undefined : { status: error.status })
    : createPrologueError("STORAGE_RECONCILE_REQUIRED", "The Host commit result is unknown; recover the original stored policy before retrying.");
  Object.defineProperty(wrapped, UNCERTAIN_COMMIT, { value: true });
  return wrapped;
}

export function assertSynchronousPreparation(check: (() => void) | undefined): void {
  const result: unknown = check?.();
  if (result !== null && (typeof result === "object" || typeof result === "function") && "then" in result && typeof result.then === "function") {
    void Promise.resolve(result).catch(() => undefined);
    throw createPrologueError("EFFECT_NOT_AUTHORIZED", "The preparation check must be synchronous.");
  }
}

/** Persist through the original owner and keep a revoked preparation out of storage-failure notifications. */
export function createEffectPersistence(input: {
  readonly store: StoredPolicy | undefined;
  readonly snapshot: (id: string, entry: Held) => StoredEffectRecord;
  readonly notifyFailure: (id: string, error: unknown) => void;
}) {
  return async (batch: {
    readonly effects?: readonly { readonly id: string; readonly entry: Held }[];
    readonly pendings?: readonly { readonly id: string; readonly held: HeldPending }[];
  }, assertCurrent?: () => void): Promise<void> => {
    let refused = false;
    let hostStarted = false;
    const beforeCommit = (): void => {
      try { assertCurrent?.(); } catch (error) { refused = true; throw error; }
      hostStarted = true;
    };
    assertCurrent?.();
    if (input.store === undefined) return;
    try {
      await input.store.commit({
        ...(assertCurrent && { beforeCommit }),
        ...(batch.effects === undefined ? {} : { effects: batch.effects.map((one) => input.snapshot(one.id, one.entry)) }),
        ...(batch.pendings === undefined ? {} : { pendings: batch.pendings }),
      });
    } catch (error) {
      // These contracts refuse before writing. Other failures after the storage
      // boundary can be write-then-lost-response and need original recovery.
      const rejectedBeforeWrite = isPrologueError(error) && (
        error.code === "STORAGE_CONFLICT" || error.code === "STORAGE_KEY_INVALID" ||
        error.code === "STORAGE_ENCRYPTION_UNAVAILABLE" || error.code === "RUNTIME_NOT_READY"
      );
      const failure = !refused && hostStarted && assertCurrent !== undefined && !rejectedBeforeWrite
        ? uncertainCommit(error) : error;
      if (!refused) for (const one of batch.pendings ?? []) input.notifyFailure(one.id, failure);
      throw failure;
    }
  };
}

/** A private publisher supplied by the domain that owns the immutable material. */
export interface ReviewMaterial {
  readonly retainAllowed: boolean;
  publish(): Promise<ExactRef<"resource">>;
  readonly discard: ((ref: ExactRef<"resource">) => Promise<void>) | undefined;
}

interface Publication {
  readonly ready: Promise<ExactRef<"resource">>;
  readers: number;
  retained: boolean;
}

/** Resource I/O never holds the policy writer. Only an unbound, unshared, known orphan can be discarded. */
export class ReviewPublications {
  private readonly publishing = new Map<string, Publication>();
  private readonly uncertain = new Set<string>();

  async prepare(
    proposal: EffectProposal,
    review: ReviewMaterial,
    enqueue: <T>(work: () => Promise<T>) => Promise<T>,
    attempt: (ref?: ExactRef<"resource">) => Promise<Effect | undefined>,
  ): Promise<Effect> {
    const key = JSON.stringify([proposal.origin?.session, proposal.origin?.run, proposal.inputFingerprint]);
    const commit = (ref?: ExactRef<"resource">) => enqueue(async () => {
      if (this.uncertain.has(key)) {
        throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "Reopen the original policy store before preparing this operation again.");
      }
      try { return await attempt(ref); }
      catch (error) {
        if (isUncertainPolicyCommit(error)) this.uncertain.add(key);
        throw error;
      }
    });
    const existing = await commit();
    if (existing) return existing;
    const work = this.publishing.get(key) ?? { ready: review.publish(), readers: 0, retained: false };
    this.publishing.set(key, work);
    work.readers++;
    let ref: ExactRef<"resource"> | undefined;
    try {
      ref = await work.ready;
      const result = await commit(ref);
      if (!result) throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Required review material was not published.");
      if (result.proposal.reviewRef?.id === ref.id) work.retained = true;
      return result;
    } finally {
      if (--work.readers === 0) {
        this.publishing.delete(key);
        if (ref && !work.retained && !this.uncertain.has(key)) await review.discard?.(ref);
      }
    }
  }
}
