import type { DispatchPermit, DispatchProof, DispatchReceipt } from "../../host/core/index.js";
import {
  createPrologueError,
  isPrologueError,
  type ExactRef,
  type PrologueError,
} from "../../kernel/core/index.js";
import { confirmedHappenedBy, type DispatchAuthority, type Effect, type EffectChain, type EffectProof, type Held, type LateOutcome } from './chain.js';
/**
 * The refusal for an effect that may not be dispatched. The model reads it as the tool's result, so it says who
 * refused: a person's own "no" is never told as a policy block, and the decision's internal reason code stays out.
 */
export function effectNotAuthorized(effect: Pick<Effect, "state" | "decision" | "deniedBy">): PrologueError {
  const { state, decision, deniedBy = "policy" } = effect;
  if (state !== "denied") {
    return createPrologueError("EFFECT_NOT_AUTHORIZED", `This effect is ${state}; only an authorized effect may be dispatched.`);
  }
  const said = deniedBy === "person"
    ? "The person declined this action. It was their own decision, not a policy or sandbox limit."
    : decision.outcome === "ask"
      ? "This action needed a person's approval and its approval closed without an answer."
      : `Policy blocked this action: ${decision.why ?? "no reason was given."}`;
  return createPrologueError("EFFECT_NOT_AUTHORIZED", `Nothing was executed. ${said}`, { deniedBy });
}

/**
 * 派出许可的有效期：这一下自己说要跑多久（`timeoutMs`）再加一段缓冲；没说的按一分钟。
 *
 * 只是给开闸方看的提示，不是上限：Host 收口不看过期（`HP-20`），跑得比许可久的那一笔照样收得了口。
 */
const DISPATCH_TTL_MS = 60_000;
const DISPATCH_TTL_GRACE_MS = 30_000;

function dispatchTtl(timeoutMs: number | undefined): number {
  return timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs + DISPATCH_TTL_GRACE_MS
    : DISPATCH_TTL_MS;
}

/** The execution boundary explicitly reported a possibly completed external operation. */
export function dispatchOutcomeUnknown(error: unknown): boolean {
  const code = (error as { readonly code?: unknown } | undefined)?.code;
  return code === "EFFECT_RECONCILE_REQUIRED" || code === "TOOL_TIMEOUT";
}

/**
 * 结果说不清时落在哪儿。**只有改外界的那几档才进对账**：一笔读（`read`）没有要对的账——基础设施失败（开派出、
 * 收口、落盘出错，或重启后停在 `dispatching` 说不出结果）一律收成 `failed`，再读一次就是了（底线 #3：纯只读
 * 绝不推进对账态）。
 */
function unknownOutcome(entry: Held): "failed" | "reconcile-required" {
  return entry.proposal.kind === "read" ? "failed" : "reconcile-required";
}

interface DispatchState {
  dispatchKey(fingerprint: string): string;
  load(ref: ExactRef<'effect'>): { id: string; entry: Held };
  view(id: string, entry: Held): Effect;
  held: Map<string, Held>;
  enqueue<T>(work: () => Promise<T>): Promise<T>;
  persist(batch: { readonly effects?: readonly { readonly id: string; readonly entry: Held }[] }): Promise<void>;
  assertScope(id: string, request: object): void;
  /** 这一笔所靠的 App 授权是否已被撤销。 */
  isRevoked(entry: Held): boolean;
  /** 动手前最后一道：这一笔所靠的 App 授权在派出途中被撤了就拒，零执行。 */
  assertGranted(id: string, entry: Held): void;
  /** 本笔进入 `dispatching` 后的进程内观测通知（供 ToolInvoker 追踪 ownerGated 写入状态）。 */
  onDispatched?(id: string, entry: Held): void;
  /** 现在不许派的原因（装配根给的 `dispatchHold`）；`undefined` 就是可以派。 */
  holdReason(id: string, entry: Held): string | undefined;
  /** 已知的结果（重试过一次）仍没落上盘：报出去，不吞。 */
  storeFailed(id: string, error: unknown): void;
  /**
   * 第一次写撞上 `STORAGE_CONFLICT`：重读一次这一笔在盘上的版本。盘上仍是本进程写下的 `dispatching`（派出次数相同）
   * 才回 `true`、可以重写；别的 Runtime 已收口或记录没了回 `false`，不重写。
   */
  refreshStored(id: string, dispatches: number): Promise<boolean>;
  reconcile: EffectChain['reconcile'];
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
      throw effectNotAuthorized(entry);
    }
  };
  hostKnowsNotDispatched = async (entry: Held): Promise<boolean> => {
    if (this.authority === undefined) {
      return false;
    }
    try {
      const receipt = await this.authority.inspectDispatch({
        fingerprint: this.state.dispatchKey(entry.proposal.inputFingerprint),
      });
      return receipt.state === "not-dispatched";
    } catch {
      return false;
    }
  };
  classifyDispatched = async (entry: Held): Promise<Held> => {
    if (this.authority === undefined) {
      return { ...entry, state: unknownOutcome(entry) };
    }
    let receipt: DispatchReceipt;
    try {
      receipt = await this.authority.inspectDispatch({
        fingerprint: this.state.dispatchKey(entry.proposal.inputFingerprint),
      });
    } catch {
      return { ...entry, state: unknownOutcome(entry) };
    }
    if (receipt.state === "not-dispatched") {
      return { ...entry, state: "failed" };
    }
    if (receipt.state === "unknown") {
      return { ...entry, state: unknownOutcome(entry) };
    }
    return {
      ...entry,
      state: receipt.ok === true ? "completed" : "failed",
    };
  };
  /**
   * The change was left as "not known", and the one that carried it out now knows: the Host's row is closed with its receipt, and
   * the change is reconciled with that same receipt. A person who settled it meanwhile has the last word; what cannot be
   * written stays unknown, as after a restart.
   */
  private settleLate = async (ref: ExactRef<"effect">, permit: DispatchPermit, late: Promise<LateOutcome>): Promise<void> => {
    const outcome = await late;
    if (outcome !== "happened" && outcome !== "not-happened") return;
    if (this.state.load(ref).entry.state !== "reconcile-required") return;
    if (outcome === "not-happened") {
      await this.state.reconcile(ref, { kind: "known-not-happened", why: "The one carrying it out reported that it did not happen." });
      return;
    }
    const receipt = await this.authority?.closeDispatch({ permit, ok: true });
    if (receipt?.receiptId !== undefined) await this.state.reconcile(ref, { kind: "host-receipt", receiptId: receipt.receiptId });
  };
  dispatch: EffectChain['dispatch'] = async (ref, request) => {
    const { load, view, held, enqueue, persist, assertScope } = this.state;
    const { recheck, run, timeoutMs } = request;
    const loaded = load(ref);
    assertScope(loaded.id, request);
    this.rejectUnlessDispatchable(loaded.entry);
    const stillGood = this.state.isRevoked(loaded.entry)
      ? false
      : await recheck(view(loaded.id, loaded.entry));
    await enqueue(async () => {
      const { id, entry } = load(ref);
      this.rejectUnlessDispatchable(entry);
      this.state.assertGranted(id, entry);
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
      this.state.onDispatched?.(id, next);
    });

    const { id, entry } = load(ref);
    /*
     * 派出之后的结果落盘。**结果是什么由 Host 和这一下自己说了算，落盘只是记下来**：写不下去就再写一次，仍写不下去
     * 就报一笔（`storeFailed`），内存里照样记成已知的那个结果——不把一笔做完了的、明确失败了的伪造成「结果未知」去锁
     * 对账，也不拿存储的错盖掉这一下自己的结果。盘上留着 `dispatching`，重启时按 Host 派出栅栏重新分类（有回执就是
     * 那个结果）。
     */
    const rememberResult = async (state: Held["state"]): Promise<void> => {
      await enqueue(async () => {
        const written: Held = { ...load(ref).entry, state };
        try {
          await persist({ effects: [{ id, entry: written }] });
        } catch (first) {
          try {
            // 版本冲突：盘上那一笔还是我们写的 `dispatching` 才按新版本重写；别人已收口（或记录没了）就不覆盖，报一笔。
            if (isPrologueError(first) && first.code === "STORAGE_CONFLICT" && !(await this.state.refreshStored(id, written.dispatches))) {
              throw first;
            }
            await persist({ effects: [{ id, entry: written }] });
          } catch (error) {
            this.state.storeFailed(id, error);
          }
        }
        held.set(id, written);
      });
    };

    let permit: DispatchPermit | undefined;
    try {
      assertScope(id, request);
      this.state.assertGranted(id, load(ref).entry);
    } catch (error) {
      await rememberResult("failed");
      throw error;
    }
    try {
      permit = await this.authority?.openDispatch({
        fingerprint: this.state.dispatchKey(entry.proposal.inputFingerprint),
        policyReceipt: id,
        ttlMs: dispatchTtl(timeoutMs),
      });
    } catch (error) {
      const knownClear = await this.hostKnowsNotDispatched(load(ref).entry);
      await rememberResult(knownClear ? "failed" : unknownOutcome(entry));
      throw error;
    }
    /*
     * The runner said that it does not know yet, and who will: from here on the change is not known however the runner itself
     * ends, a plain error included. It may say so after its caller has already stopped waiting.
     */
    let handed: Promise<LateOutcome> | undefined, left = false;
    const settleHanded = () => { if (permit !== undefined && handed !== undefined) void this.settleLate(ref, permit, handed).catch(() => undefined); };
    const late = (outcome: Promise<LateOutcome>): void => {
      if (handed !== undefined) return;
      handed = outcome;
      // Nobody may come to ask for it (the change ended some other way), and then its failing is nobody's news either.
      outcome.catch(() => undefined);
      if (left) settleHanded();
    };
    try {
      assertScope(id, request);
      this.state.assertGranted(id, load(ref).entry);
      await run(view(id, load(ref).entry), late);
    } catch (error) {
      const unknown = handed !== undefined || dispatchOutcomeUnknown(error);
      await rememberResult(unknown ? unknownOutcome(entry) : "failed");
      // 收成 `failed` 的（含读的「结果未知」）都在 Host 那边收口成失败，那一行不停在 `unknown`；真未知的写不收，留给对账。
      if (permit !== undefined && (!unknown || unknownOutcome(entry) === "failed")) {
        await this.authority?.closeDispatch({ permit, ok: false }).catch(() => undefined);
      }
      left = unknown;
      if (left) settleHanded();
      throw error;
    }
    try {
      if (permit !== undefined) {
        await this.authority?.closeDispatch({ permit, ok: true });
      }
    } catch (error) {
      await rememberResult(unknownOutcome(entry));
      throw error;
    }
    await rememberResult("completed");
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
    const fingerprint = entry.proposal.inputFingerprint;
    const receipt = await this.authority.inspectDispatch({ fingerprint: this.state.dispatchKey(fingerprint) });
    return { ...receipt, fingerprint };
  };
  reconcile: EffectChain['reconcile'] = async (ref: ExactRef<"effect">, proof: EffectProof) => {
    const { load, view, held, enqueue, persist } = this.state;
    const { id, entry } = load(ref);
    if (entry.state !== "reconcile-required") {
      throw createPrologueError(
        "EFFECT_RECONCILE_REQUIRED",
        `This effect is ${entry.state}; only a reconciling effect can be settled with a proof.`,
      );
    }
    const by = confirmedHappenedBy(proof), why = "why" in proof ? proof.why : undefined;
    // The Host keeps whether it happened, not whose word it is: it knows one proof for that.
    const forHost: DispatchProof = proof.kind === "app-confirmed-happened"
      ? { kind: "person-confirmed-happened", ...(why === undefined ? {} : { why }) } : proof;
    /*
     * 人确认（或 App 查明）已经发生：Host 把还停在 `unknown` 的那一行收成「已派出、成功、无回执 id」；Host 那边没有这一行（或根本
     * 没有派出栅栏）时也照说的收成成功——担保了它发生了，不能悄悄记成失败。只有这两种情形才盖「确认」的章；Host
     * 那一行早已由别的路收过口（带回执的成功、已知没发生），就按 Host 的事实收，不盖章。
     */
    const settled = this.authority === undefined
      ? (by !== undefined || proof.kind === "known-not-happened"
        ? { state: "not-dispatched" as const, receiptId: undefined, ok: undefined }
        : undefined)
      : await this.authority.settleDispatch({ fingerprint: this.state.dispatchKey(entry.proposal.inputFingerprint), proof: forHost });
    if (settled === undefined || settled.state === "unknown") {
      return view(id, held.get(id) ?? entry);
    }
    return enqueue(async () => {
      const current = held.get(id);
      if (current === undefined || current.state !== "reconcile-required") {
        return view(id, current ?? entry);
      }
      const confirmed = by !== undefined && settled.receiptId === undefined &&
        ((settled.state === "dispatched" && settled.ok === true) || (settled.state === "not-dispatched" && settled.ok === undefined));
      const completed = confirmed || (settled.state === "dispatched" && settled.ok === true);
      const said = why?.trim();
      const next: Held = {
        ...current,
        state: completed ? "completed" : "failed",
        ...(confirmed && by !== undefined && { confirmedBy: { by, ...(said && { why: said }) } }),
      };
      await persist({ effects: [{ id, entry: next }] });
      held.set(id, next);
      return view(id, next);
    });
  };
}
