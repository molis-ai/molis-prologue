import type { DispatchPermit, DispatchProof, DispatchReceipt } from "../../host/core/index.js";
import {
  createPrologueError,
  type ExactRef
} from "../../kernel/core/index.js";
import type { DispatchAuthority, Effect, EffectChain, Held } from './chain.js';
const DISPATCH_TTL_MS = 60_000;
interface DispatchState {
  load(ref: ExactRef<'effect'>): { id: string; entry: Held };
  view(id: string, entry: Held): Effect;
  held: Map<string, Held>;
  enqueue<T>(work: () => Promise<T>): Promise<T>;
  persist(batch: { readonly effects?: readonly { readonly id: string; readonly entry: Held }[] }): Promise<void>;
  assertScope(id: string, request: object): void;
  /** 动手前最后一道：这一笔所靠的 App 授权在派出途中被撤了就拒，零执行。 */
  assertGranted(entry: Held): void;
}
/** The only dispatch/reconciliation path; state commits still use the chain's write lane. */
export class EffectDispatch {
  constructor(private readonly state: DispatchState, private readonly authority: DispatchAuthority | undefined) { }
  rejectUnlessDispatchable = (entry: Held): void => {
    if (entry.state === "dispatching" || entry.dispatches > 0) {
      throw createPrologueError(
        "EFFECT_ALREADY_DISPATCHED",
        "This effect already claimed its single dispatch slot.",
      );
    }
    if (entry.state !== "authorized") {
      throw createPrologueError(
        "EFFECT_NOT_AUTHORIZED",
        `This effect is ${entry.state}; only an authorized effect may be dispatched.` +
        (entry.state === "denied"
          ? ` Policy blocked it: ${entry.decision.why ?? `the decision was "${entry.decision.reason}"`}`
          : ""),
      );
    }
  };
  hostKnowsNotDispatched = async (entry: Held): Promise<boolean> => {
    if (this.authority === undefined) {
      return false;
    }
    try {
      const receipt = await this.authority.inspectDispatch({
        fingerprint: entry.proposal.inputFingerprint,
      });
      return receipt.state === "not-dispatched";
    } catch {
      return false;
    }
  };
  classifyDispatched = async (entry: Held): Promise<Held> => {
    if (this.authority === undefined) {
      return { ...entry, state: "reconcile-required" };
    }
    let receipt: DispatchReceipt;
    try {
      receipt = await this.authority.inspectDispatch({
        fingerprint: entry.proposal.inputFingerprint,
      });
    } catch {
      return { ...entry, state: "reconcile-required" };
    }
    if (receipt.state === "not-dispatched") {
      return { ...entry, state: "failed" };
    }
    if (receipt.state === "unknown") {
      return { ...entry, state: "reconcile-required" };
    }
    return {
      ...entry,
      state: receipt.ok === true ? "completed" : "failed",
    };
  };
  dispatch: EffectChain['dispatch'] = async (ref, request) => {
    const { load, view, held, enqueue, persist, assertScope } = this.state;
    const { recheck, run } = request;
    const loaded = load(ref);
    assertScope(loaded.id, request);
    this.rejectUnlessDispatchable(loaded.entry);
    const stillGood = await recheck(view(loaded.id, loaded.entry));
    await enqueue(async () => {
      const { id, entry } = load(ref);
      this.rejectUnlessDispatchable(entry);
      assertScope(id, request);
      if (!stillGood) {
        const failed: Held = { ...entry, state: "failed" };
        await persist({ effects: [{ id, entry: failed }] });
        held.set(id, failed);
        throw createPrologueError(
          "POLICY_DENIED",
          "The Host rechecked current facts before dispatch and refused; nothing was executed.",
        );
      }
      const next: Held = { ...entry, state: "dispatching", dispatches: entry.dispatches + 1 };
      await persist({ effects: [{ id, entry: next }] });
      held.set(id, next);
    });

    const { id, entry } = load(ref);
    const rememberResult = async (next: Held, required: boolean): Promise<void> => {
      await enqueue(async () => {
        const live = load(ref).entry;
        const written: Held = { ...live, state: next.state };
        try {
          await persist({ effects: [{ id, entry: written }] });
          held.set(id, written);
        } catch (error) {
          held.set(id, { ...live, state: "reconcile-required" });
          if (required) {
            throw error;
          }
        }
      });
    };

    let permit: DispatchPermit | undefined;
    try {
      permit = await this.authority?.openDispatch({
        fingerprint: entry.proposal.inputFingerprint,
        policyReceipt: id,
        ttlMs: DISPATCH_TTL_MS,
      });
    } catch (error) {
      const knownClear = await this.hostKnowsNotDispatched(load(ref).entry);
      await rememberResult({ ...load(ref).entry, state: knownClear ? "failed" : "reconcile-required" }, false);
      throw error;
    }
    try {
      assertScope(id, request);
      this.state.assertGranted(load(ref).entry);
      await run(view(id, load(ref).entry));
    } catch (error) {
      const code = (error as { code?: unknown } | undefined)?.code;
      const unknown = code === "EFFECT_RECONCILE_REQUIRED";
      await rememberResult(
        { ...load(ref).entry, state: unknown ? "reconcile-required" : "failed" },
        true,
      );
      if (permit !== undefined && !unknown) {
        await this.authority?.closeDispatch({ permit, ok: false }).catch(() => undefined);
      }
      throw error;
    }
    try {
      if (permit !== undefined) {
        await this.authority?.closeDispatch({ permit, ok: true });
      }
    } catch (error) {
      await rememberResult({ ...load(ref).entry, state: "reconcile-required" }, false);
      throw error;
    }
    try {
      await rememberResult({ ...load(ref).entry, state: "completed" }, true);
    } catch (error) {
      await rememberResult({ ...load(ref).entry, state: "reconcile-required" }, false);
      throw error;
    }
    const done = load(ref).entry;
    return { ref, state: done.state, dispatches: done.dispatches };
  };
  inspectDispatch: EffectChain['inspectDispatch'] = async (ref: ExactRef<"effect">) => {
    const { load } = this.state;
    const { entry } = load(ref);
    if (this.authority === undefined) {
      return {
        fingerprint: entry.proposal.inputFingerprint,
        state: "unknown",
        receiptId: undefined,
        ok: undefined,
      };
    }
    return this.authority.inspectDispatch({ fingerprint: entry.proposal.inputFingerprint });
  };
  reconcile: EffectChain['reconcile'] = async (ref: ExactRef<"effect">, proof: DispatchProof) => {
    const { load, view, held, enqueue, persist } = this.state;
    const { id, entry } = load(ref);
    if (entry.state !== "reconcile-required") {
      throw createPrologueError(
        "EFFECT_RECONCILE_REQUIRED",
        `This effect is ${entry.state}; only a reconciling effect can be settled with a proof.`,
      );
    }
    if (this.authority === undefined) {
      return view(id, entry);
    }
    const settled = await this.authority.settleDispatch({
      fingerprint: entry.proposal.inputFingerprint,
      proof,
    });
    if (settled.state === "unknown") {
      return view(id, held.get(id) ?? entry);
    }
    return enqueue(async () => {
      const current = held.get(id);
      if (current === undefined || current.state !== "reconcile-required") {
        return view(id, current ?? entry);
      }
      const completed = settled.state === "dispatched" && settled.ok === true;
      // 人确认已经发生的那一笔：记下来源，审计分得清这不是 Host 回执。
      const confirmed = completed && proof.kind === "person-confirmed-happened";
      const next: Held = {
        ...current,
        state: completed ? "completed" : "failed",
        ...(confirmed ? { confirmedBy: proof.why === undefined || proof.why.trim().length < 1 ? { by: "person" as const } : { by: "person" as const, why: proof.why } } : {}),
      };
      await persist({ effects: [{ id, entry: next }] });
      held.set(id, next);
      return view(id, next);
    });
  };
}
