/**
 * **工作区写入口的共用底座。**
 *
 * 补丁、命令、交互进程、检查点各管各的状态；共用的只有这里这几样：授权根、「写盘那一刻是哪一次 Run」、归属、
 * 送一笔进链并在该等人时停在那儿，以及取消状态。各簇（`mutate-patch.ts`、`mutate-command.ts`、`checkpoint.ts`）只读它。
 */

import type { ClockReading, ExactRef } from "../../kernel/core/index.js";
import type {
  Effect,
  EffectGate,
  EffectOrigin,
  EffectProposal,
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
  readonly cancellation: { aborted: boolean; readonly controller: AbortController };
}

export function createMutatorContext(input: WorkspaceMutatorInput): MutatorContext {
  const rootRef: ExactRef<"authorized-root"> = input.root.ref;
  /** 写盘那一刻这是哪一次 Run。不给就是不属于任何一次。 */
  const runIdNow = (): string | undefined => input.runId?.();

  /**
   * 送一笔进链，该等人就停在那儿等。
   *
   * `gate` 是经手那一层递下来的。**这一笔只有这里准备一次**——过门的是
   * 这条路径、这条命令，那才是硬拒绝名单和路径规则比得上的形状。
   *
   * 等人**排在租约和排队之前**：租约的存活时长是按「一次写要多久」定
   * 的，不是按「一个人要想多久」定的，占着它等人会把别的进程堵到过期。
   */
  const boundOrigin = (gate?: EffectGate): EffectOrigin | undefined => {
    const session = gate?.origin?.session ?? input.sessionId;
    const run = gate?.origin?.run ?? runIdNow();
    const character = gate?.origin?.character;
    // 这一笔是哪次工具调用、哪次模型调用、板上哪一步：只有经手那一层的门知道（引擎盖的，见 `EffectOrigin`），
    // 原样带过来，这里不补、不猜。没过门的调用（`changePath`、交互进程）没有这几项。
    const toolCall = gate?.origin?.toolCall;
    const modelCall = gate?.origin?.modelCall;
    const step = gate?.origin?.step;
    if (
      session === undefined &&
      run === undefined &&
      character === undefined &&
      toolCall === undefined &&
      modelCall === undefined &&
      step === undefined
    ) {
      return undefined;
    }
    return {
      ...(session === undefined ? {} : { session }),
      ...(run === undefined ? {} : { run }),
      ...(character === undefined ? {} : { character }),
      ...(toolCall === undefined ? {} : { toolCall }),
      ...(modelCall === undefined ? {} : { modelCall }),
      ...(step === undefined ? {} : { step }),
    };
  };
  const gated = async (
    proposal: EffectProposal,
    now: ClockReading,
    gate: EffectGate | undefined,
  ): Promise<Effect> => {
    const origin = boundOrigin(gate);
    const effect = await input.effects.prepare(
      {
        ...proposal,
        ...(origin === undefined ? {} : { origin }),
        ...(gate?.approvalTtlMs === undefined ? {} : { approvalTtlMs: gate.approvalTtlMs }),
      },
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

  return { input, rootRef, runIdNow, boundOrigin, gated, cancellation };
}
