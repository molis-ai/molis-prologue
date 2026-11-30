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
  /** 现在不许派的原因（装配根给的 `dispatchHold`）；`undefined` 就是可以派。 */
  holdReason(id: string, entry: Held): string | undefined;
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
      /*
       * 写链里、落 `dispatching` 之前的最后一刻：现在不许派（这一笔所在的会话树里有结果未知的写）就撤成 `cancelled`，
       * Host 那边一行都不开。钩子跑得慢、等人、排队等租约，这些等待之后都走到这里，所以哪条派出路都躲不过它。
       */
      const hold = this.state.holdReason(id, entry);
      if (hold !== undefined) {
        const cancelled: Held = { ...entry, state: "cancelled", heldBack: true };
        await persist({ effects: [{ id, entry: cancelled }] });
        held.set(id, cancelled);
        throw createPrologueError("EFFECT_PAUSED_FOR_RECONCILE", hold);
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
    const byPerson = proof.kind === "person-confirmed-happened";
    /*
     * 人确认已经发生：Host 把还停在 `unknown` 的那一行收成「已派出、成功、无回执 id」；Host 那边没有这一行（或根本
     * 没有派出栅栏）时也照人说的收成成功——人担保它发生了，不能悄悄记成失败。只有这两种情形才盖「人确认」的章；Host
     * 那一行早已由别的路收过口（带回执的成功、已知没发生），就按 Host 的事实收，不盖章。
     */
    const settled = this.authority === undefined
      ? (byPerson ? { state: "not-dispatched" as const, receiptId: undefined, ok: undefined } : undefined)
      : await this.authority.settleDispatch({ fingerprint: entry.proposal.inputFingerprint, proof });
    if (settled === undefined || settled.state === "unknown") {
      return view(id, held.get(id) ?? entry);
    }
    return enqueue(async () => {
      const current = held.get(id);
      if (current === undefined || current.state !== "reconcile-required") {
        return view(id, current ?? entry);
      }
      const confirmed = byPerson && settled.receiptId === undefined &&
        ((settled.state === "dispatched" && settled.ok === true) || (settled.state === "not-dispatched" && settled.ok === undefined));
      const completed = confirmed || (settled.state === "dispatched" && settled.ok === true);
      const why = byPerson ? proof.why?.trim() : undefined;
      const next: Held = {
        ...current,
        state: completed ? "completed" : "failed",
        ...(confirmed ? { confirmedBy: why === undefined || why.length < 1 ? { by: "person" as const } : { by: "person" as const, why } } : {}),
      };
      await persist({ effects: [{ id, entry: next }] });
      held.set(id, next);
      return view(id, next);
    });
  };
}
