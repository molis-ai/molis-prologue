/**
 * **工作区写入口的共用底座。**
 *
 * 补丁、命令、交互进程、检查点各管各的状态；共用的只有这里这几样：授权根、「写盘那一刻是哪一次 Run」、归属、
 * 送一笔进链并在该等人时停在那儿，以及取消状态。各簇（`mutate-patch.ts`、`mutate-command.ts`、`checkpoint.ts`）只读它。
 */

import type { ClockReading, ExactRef } from "../../kernel/core/index.js";
import {
  carryOwnerToolAsk,
  freezeOrigin,
  type Effect,
  type EffectChain,
  type EffectGate,
  type EffectOrigin,
  type EffectProposal,
} from "../../effect-policy/core/index.js";
import type { WorkspaceMutatorInput } from "./mutate-contract.js";

/**
 * 补丁、命令、交互进程、检查点**共用**的那几样。
 *
 * 其余的状态都在各簇自己的工厂里：补丁的排队与租约、命令的前台 / 后台 / 停止原因记账、交互进程的名单。
 * 共用的只有这些：授权根、「写盘那一刻是哪一次 Run」、把归属带上、送一笔进链并在该等人时停在那儿，以及
 * 取消状态（补丁等租约和命令派出前都要看它，`abortForeground` 写它）。
 */
export interface MutatorContext {
  readonly input: WorkspaceMutatorInput;
  readonly rootRef: ExactRef<"authorized-root">;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  readonly runIdNow: () => string | undefined;
  readonly boundOrigin: (gate?: EffectGate) => EffectOrigin | undefined;
  readonly gated: (proposal: EffectProposal, now: ClockReading, gate: EffectGate | undefined) => Promise<Effect>;
  readonly gates: GateRunner;
  readonly cancellation: { aborted: boolean; readonly controller: AbortController };
}

export interface GateRunner {
  /** 把外层门包上一层「等的时候被取消就撤掉」。 */
  readonly gateFor: (gate: EffectGate | undefined, stopped: () => boolean) => EffectGate | undefined;
  /** 撤掉所有还在等人回答的 Effect；已派出或已取消的跳过。 */
  readonly cancelAwaiting: () => Promise<void>;
}

/**
 * 等人回答的那些 Effect 归一个 **set** 管，不再是一个变量。
 *
 * 前台、后台、交互三条路都可能同时停在审批上；共用一个变量的话，
 * 后一笔会盖掉前一笔，取消时只叫醒最后一个。
 */
export function createGateRunner(effects: Pick<EffectChain, "cancel">): GateRunner {
  const awaiting = new Set<ExactRef<"effect">>();
  return {
    gateFor(gate, stopped) {
      if (gate === undefined) {
        return undefined;
      }
      return carryOwnerToolAsk<EffectGate>(gate, {
        ...gate,
        awaitApproval: async (waiting, at) => {
          awaiting.add(waiting.ref);
          try {
            if (stopped()) return await effects.cancel(waiting.ref);
            const next = gate.awaitApproval !== undefined ? await gate.awaitApproval(waiting, at) : waiting;
            if (stopped() && next.state === "awaiting-approval") {
              return await effects.cancel(waiting.ref);
            }
            return next;
          } finally {
            awaiting.delete(waiting.ref);
          }
        },
      });
    },
    async cancelAwaiting() {
      for (const ref of [...awaiting]) {
        try {
          await effects.cancel(ref);
        } catch {
          // 已经派出或已经取消。取消意图仍然要送到 Host。
        }
      }
    },
  };
}

export function createMutatorContext(input: WorkspaceMutatorInput): MutatorContext {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  const runIdNow = (): string | undefined => input.runId?.();

  /**
   * 这一笔的归属：门给的那份原样带过来（哪次工具调用、哪次模型调用、板上哪一步，只有经手那一层的门知道），
   * Session 与 Run 门没给时用这里的兜底。**不逐栏列举**：归属多一栏，这里不用跟着改；形状由 `freezeOrigin` 核，
   * 不合规就 `EFFECT_ORIGIN_INVALID`。没过门的调用（`changePath`、交互进程）只有兜底那两栏；一栏都没有就是没有。
   */
  const boundOrigin = (gate?: EffectGate): EffectOrigin | undefined =>
    freezeOrigin({
      ...gate?.origin,
      session: gate?.origin?.session ?? input.sessionId,
      run: gate?.origin?.run ?? runIdNow(),
    });
  /**
   * 送一笔进链，该等人就停在那儿等。
   *
   * `gate` 是经手那一层递下来的。**这一笔只有这里准备一次**——过门的是
   * 这条路径、这条命令，那才是硬拒绝名单和路径规则比得上的形状。
   *
   * 等人**排在租约和排队之前**：租约的存活时长是按「一次写要多久」定
   * 的，不是按「一个人要想多久」定的，占着它等人会把别的进程堵到过期。
   */
  const gated = async (
    proposal: EffectProposal,
    now: ClockReading,
    gate: EffectGate | undefined,
  ): Promise<Effect> => {
    const origin = boundOrigin(gate);
    const effect = await input.effects.prepare(
      carryOwnerToolAsk(gate, {
        ...proposal,
        ...(origin === undefined ? {} : { origin }),
        ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
      }),
      now,
      gate?.restrict,
    );
    return effect.state === "awaiting-approval" && gate?.awaitApproval !== undefined
      ? await gate.awaitApproval(effect, now)
      : effect;
  };

  const cancellation = {
    /**
     * 这一跑已经被取消。之后的前台命令零派出；正在跑的立刻通知 Host。
     *
     * 只对这一份 mutator 生效——相邻 Run 各有各的 mutator。
     */
    aborted: false,
    /** 排队等租约的那一段按它取消：票撤掉，不留一份没人要的租约。 */
    controller: new AbortController(),
  };
  /** 三条路（命令、交互、路径）共用一份等人中的 Effect 集合。 */
  const gates = createGateRunner(input.effects);

  return { input, rootRef, runIdNow, boundOrigin, gated, gates, cancellation };
}
