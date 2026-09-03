import {
  createPrologueError,
  mintRef,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import {
  evaluate,
  OUTCOME_SEVERITY,
  type EffectKind,
  type PolicyDecision,
  type PolicyOutcome,
  type PolicyRule,
  type PolicyTarget,
} from "./rules.js";
import { createPendingLedger, type Pending, type PendingLedger } from "./pending.js";
import type { Posture } from "./posture.js";

/**
 * 副作用的唯一一条门。
 *
 * ```text
 * 准备 → 策略求交 → 需要时等人 → Host 再检查 → 派出栅栏 → 最多一次 → 回执/对账
 * ```
 *
 * 写文件、跑命令、工具出网、改数据库、对外投递都从这里过。
 * **模型出网不在这条链上**（见 `engines/agent/modes.md`：两者分开计数）。
 */
export type EffectState =
  | "prepared"
  | "awaiting-approval"
  | "authorized"
  | "dispatching"
  | "completed"
  | "denied"
  | "cancelled"
  | "failed"
  | "reconcile-required";

export interface EffectProposal {
  readonly kind: EffectKind;
  /** 归一化目标，例如 `path:src/a.ts` 或 `command:pytest`。 */
  readonly target: string;
  /** 给人看的提案。不含密钥和不必需正文。 */
  readonly summary: string;
  /** 输入指纹。**同一键同一内容只准备一次**，不新长版本。 */
  readonly inputFingerprint: string;
  /** 等人的存活时间。 */
  readonly approvalTtlMs?: number;
}

export interface Effect {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  readonly proposal: EffectProposal;
  readonly decision: PolicyDecision;
  readonly pending: Pending | undefined;
}

/** Host 在执行前重新核对当前事实。返回 `false` 就是不执行。 */
export type HostRecheck = (effect: Effect) => Promise<boolean> | boolean;

/** 真正动手的那一下。抛出去表示失败；结果未知要抛 `reconcile`。 */
export type EffectRun = (effect: Effect) => Promise<void>;

export interface EffectReceipt {
  readonly ref: ExactRef<"effect">;
  readonly state: EffectState;
  /** 派出过几次。**最多一次**——这是硬约束，不是统计。 */
  readonly dispatches: number;
}

export interface EffectChain {
  /**
   * 只求值，不准备。
   *
   * 钩子要在**策略地板之上**加严，所以它得先知道地板是什么。而准备一笔
   * 再取消，会在账上留下一条从没打算做的动作。所以给一个纯求值入口。
   */
  evaluate(proposal: EffectProposal): PolicyDecision;
  /**
   * 准备。**这一步目标副作用次数为零**，也不签发批准或派出名额。
   *
   * `restrict` 是钩子这类外层加的额外收紧。**只能加严**：它把放行变成
   * 询问或拒绝，但把不了拒绝变成放行——那是硬边界。
   */
  prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Effect;
  get(ref: ExactRef<"effect">): Effect | undefined;
  /**
   * 按内容指纹找那一笔。
   *
   * 链上本来就维护着「同键同内容只准备一次」这张映射——这里只是把它读
   * 出来。**没有这个读口，消费 App 就做不出审批界面**：`dispatch` 在
   * 未授权时抛错，而抛错里没有待处理项的引用，于是「有一笔写在等你点」
   * 这件事在界面上无从表达，审批也就只剩「失败」一种观感。
   */
  find(inputFingerprint: string): Effect | undefined;
  /** 回答等人。授权与否由等人账说，不由调用方猜。 */
  readonly pendings: PendingLedger;
  /** 把等人的结果接回动作。 */
  settle(ref: ExactRef<"effect">, authorized: boolean): Effect;
  /** 派出。Host 先复核，再占名额，最多执行一次。 */
  dispatch(
    ref: ExactRef<"effect">,
    input: { readonly recheck: HostRecheck; readonly run: EffectRun },
  ): Promise<EffectReceipt>;
  /** 取消尚未派出的。**已派出的不能用取消冒充没执行。** */
  cancel(ref: ExactRef<"effect">): Effect;
}

interface Held {
  state: EffectState;
  proposal: EffectProposal;
  decision: PolicyDecision;
  pendingRef: ExactRef<"pending"> | undefined;
  dispatches: number;
}

export function createEffectChain(input: {
  readonly newId: () => string;
  readonly rules: readonly PolicyRule[];
  readonly posture: Posture;
}): EffectChain {
  const held = new Map<string, Held>();
  // 同一输入指纹只准备一次，不新长版本。
  const byFingerprint = new Map<string, string>();
  const pendings = createPendingLedger(input.newId);

  const view = (id: string, entry: Held): Effect => ({
    ref: mintRef("effect", id),
    state: entry.state,
    proposal: entry.proposal,
    decision: entry.decision,
    pending: entry.pendingRef === undefined ? undefined : pendings.get(entry.pendingRef),
  });

  const load = (ref: ExactRef<"effect">): { id: string; entry: Held } => {
    const entry = held.get(ref.id);
    if (entry === undefined) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "There is no such effect.");
    }
    return { id: ref.id, entry };
  };

  return {
    pendings,

    evaluate(proposal: EffectProposal): PolicyDecision {
      return evaluate(input.rules, { kind: proposal.kind, target: proposal.target }, input.posture);
    },

    prepare(proposal: EffectProposal, now: ClockReading, restrict?: PolicyOutcome): Effect {
      const existing = byFingerprint.get(proposal.inputFingerprint);
      if (existing !== undefined) {
        // 同一键同一内容再来一次：回原来那一笔，不新长版本。
        return view(existing, held.get(existing) as Held);
      }

      const target: PolicyTarget = { kind: proposal.kind, target: proposal.target };
      const ruled = evaluate(input.rules, target, input.posture);
      // **只能加严。** 外层给的 `restrict` 把放行变成询问或拒绝，
      // 但把不了拒绝变成放行。
      const decision: PolicyDecision =
        restrict === undefined || OUTCOME_SEVERITY[restrict] <= OUTCOME_SEVERITY[ruled.outcome]
          ? ruled
          : { ...ruled, outcome: restrict, reason: "hook-restricted" };

      const id = input.newId();
      const entry: Held = {
        state: decision.outcome === "deny" ? "denied" : decision.outcome === "ask" ? "awaiting-approval" : "authorized",
        proposal,
        decision,
        pendingRef: undefined,
        dispatches: 0,
      };

      if (decision.outcome === "ask") {
        // 不能先把动作标成等待却没有等待记录——所以这两件事一起落。
        const pending = pendings.open(
          {
            kind: "effect-approval",
            why: decision.why ?? proposal.summary,
            ttlMs: proposal.approvalTtlMs ?? 10 * 60 * 1000,
            effectRef: mintRef("effect", id),
          },
          now,
        );
        entry.pendingRef = pending.ref;
      }

      held.set(id, entry);
      byFingerprint.set(proposal.inputFingerprint, id);
      return view(id, entry);
    },

    find(inputFingerprint: string): Effect | undefined {
      const id = byFingerprint.get(inputFingerprint);
      return id === undefined ? undefined : view(id, held.get(id) as Held);
    },

    get(ref: ExactRef<"effect">): Effect | undefined {
      const entry = held.get(ref.id);
      return entry === undefined ? undefined : view(ref.id, entry);
    },

    settle(ref: ExactRef<"effect">, authorized: boolean): Effect {
      const { id, entry } = load(ref);
      if (entry.state !== "awaiting-approval") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${entry.state}; it is not waiting on a person.`,
        );
      }
      // 只有 allow 会把动作变成已授权。`later` 传进来的是 false——
      // 不能因为没人点按钮就把询问当成已经批准。
      entry.state = authorized ? "authorized" : "denied";
      return view(id, entry);
    },

    async dispatch(ref, { recheck, run }): Promise<EffectReceipt> {
      const { id, entry } = load(ref);
      if (entry.state === "dispatching" || entry.dispatches > 0) {
        // 派出栅栏：已派出不得再派。同一批准被重试，不变成第二次执行。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          "This effect already claimed its single dispatch slot.",
        );
      }
      if (entry.state !== "authorized") {
        throw createPrologueError(
          "EFFECT_NOT_AUTHORIZED",
          `This effect is ${entry.state}; only an authorized effect may be dispatched.`,
        );
      }

      // Host 在执行前重新核对当前事实。不过就失败，执行次数为零。
      const stillGood = await recheck(view(id, entry));
      if (!stillGood) {
        entry.state = "failed";
        throw createPrologueError(
          "POLICY_DENIED",
          "The Host rechecked current facts before dispatch and refused; nothing was executed.",
        );
      }

      entry.state = "dispatching";
      entry.dispatches += 1;
      try {
        await run(view(id, entry));
        entry.state = "completed";
      } catch (error) {
        // 结果未知的那种失败进对账，绝不自动再做一次。
        const code = (error as { code?: unknown } | undefined)?.code;
        entry.state = code === "EFFECT_RECONCILE_REQUIRED" ? "reconcile-required" : "failed";
        throw error;
      }
      return { ref, state: entry.state, dispatches: entry.dispatches };
    },

    cancel(ref: ExactRef<"effect">): Effect {
      const { id, entry } = load(ref);
      if (entry.dispatches > 0 || entry.state === "dispatching") {
        // 已经派出的不能用取消冒充没执行。
        throw createPrologueError(
          "EFFECT_ALREADY_DISPATCHED",
          "This effect was already dispatched; cancelling cannot pretend it did not happen.",
        );
      }
      if (entry.state === "completed" || entry.state === "denied" || entry.state === "cancelled") {
        return view(id, entry);
      }
      if (entry.pendingRef !== undefined) {
        const pending = pendings.get(entry.pendingRef);
        if (pending?.state === "open") {
          pendings.cancel(entry.pendingRef);
        }
      }
      entry.state = "cancelled";
      return view(id, entry);
    },
  };
}
