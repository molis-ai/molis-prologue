/**
 * **模型边界**：下一次模型请求之前的安全点——等暂停结束、认取消、一次吃掉排队的转向、落地中途换模型。
 *
 * 轮次开头走这里；异步压缩结束之后、对方报窗口溢出压完之后也要再走一次——摘要在飞时请求的暂停或转向，不能等下一轮才看见。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import type { ContextMemoryReference } from "../../context/core/index.js";
import type { ModelTarget } from "../../model/core/index.js";
import type { CircuitBreaker } from "./circuit-breaker.js";
import { inputIdRecord, openingToHistory, steerRecord, type AgentHistoryRecord } from "./compaction-history.js";
import { offersAcknowledgement } from "./input-handling.js";
import type { AgentLoopInput } from "./loop-contract.js";

/** 造出模型边界那一步：回 `false` 表示该收尾了（已取消、已停止，或暂停期间被取消）。 */
export function createModelBoundary(parts: {
  readonly input: AgentLoopInput;
  readonly state: { currentTarget: ModelTarget };
  readonly history: AgentHistoryRecord[];
  readonly breaker: CircuitBreaker;
}): () => Promise<boolean> {
  const { input, state, history, breaker } = parts;
  /**
   * 在模型边界等暂停结束。恢复为 true，取消/终态为 false。
   *
   * 取消走 Run 的 signal（`onCancelRequest`），不另加轮询。
   */
  const waitForResume = async (): Promise<boolean> => {
    if (input.guards.control.shouldStop() || input.run.isCancelled()) {
      return false;
    }
    if (!input.guards.control.shouldHaltAtBoundary()) {
      return true;
    }
    const signal = input.run.signal;
    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (value: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        resolve(value);
      };
      const onAbort = (): void => finish(false);
      if (signal !== undefined) {
        signal.addEventListener("abort", onAbort);
        if (signal.aborted) {
          finish(false);
          return;
        }
      }
      if (input.run.isCancelled() || input.guards.control.shouldStop()) {
        finish(false);
        return;
      }
      void input.guards.control.waitAtBoundary().then(finish);
    });
  };
  /**
   * 下一次模型请求前的安全边界：暂停、取消、一次吃掉排队的转向。
   *
   * 轮次开头走这里。异步压缩结束之后也必须再走一次——摘要在飞时
   * 请求的暂停或转向，不能等下一轮开头才看见。
   */
  const applyModelBoundary = async (): Promise<boolean> => {
    await input.run.flushProgress?.();
    await input.guards.control.waitForSteers();
    if (input.guards.control.shouldStop() || input.run.isCancelled()) {
      return false;
    }
    if (input.guards.control.shouldHaltAtBoundary()) {
      const continued = await waitForResume();
      if (!continued || input.guards.control.shouldStop() || input.run.isCancelled()) {
        return false;
      }
      // 暂停期间也能提交补充；恢复时不能消费尚未保存的条目。
      await input.guards.control.waitForSteers();
    }
    history.push(...openingToHistory(input.recipe.takeMemory?.() ?? []));
    history.push(...openingToHistory(await input.recipe.receiveInjections?.() ?? []));
    if (input.guards.control.shouldStop() || input.run.isCancelled()) return false;
    // 转向在**下一个模型边界**生效：当轮已经冻住的东西一律不动。
    /*
     * 排着的转向**一次全带上**，按人说的顺序。
     *
     * 一轮只取一条的话，人连说的两句话会被拆到两轮，中间还夹着模型
     * 对第一句的反应——而那两句往往是一件事的两半。
     */
    let steered = false;
    // 编号说明只给名单里有 `acknowledge-inputs` 的这一轮（见 `offersAcknowledgement`）。
    const acknowledging = offersAcknowledgement(input.recipe.toolSpecs());
    for (let steer = input.guards.control.takeSteerInput(); steer !== undefined; ) {
      history.push(steerRecord(steer.text, steer.source));
      if (acknowledging) history.push(inputIdRecord(steer.steerId));
      steered = true;
      steer = input.guards.control.takeSteerInput();
    }
    if (steered) {
      // 人给了新指示：三个计数一起清零。**会话留着，接着跑。**
      breaker.noteNewInstruction();
    }
    /*
     * 中途换模型也在这个边界落地——转向之后、下一次请求之前。历史一条
     * 不动；上一个模型的原生思考块在 `wire(target)` 那一步因为目标对不上
     * 而自然不带，不用在这里再擦一遍。
     */
    const switched = input.guards.control.takeModelSwitch();
    if (switched !== undefined) {
      input.run.emit({
        type: "model-switched",
        from: { protocol: state.currentTarget.protocol, model: state.currentTarget.model },
        to: { protocol: switched.protocol, model: switched.model },
      });
      state.currentTarget = {
        protocol: switched.protocol,
        endpoint: switched.endpoint,
        model: switched.model,
        credentialRef: switched.credentialRef ?? input.recipe.start.credentialRef,
      };
    }
    await input.run.flushProgress?.();
    // 没有当前生成：打断只把纠正留给下一次请求，不能把带纠正的新响应废掉。
    input.guards.control.clearInterrupt();
    return !(input.run.isCancelled() || input.guards.control.shouldStop());
  };

  return applyModelBoundary;
}

/** Remove only SDK-associated history, after the Memory owner checks current permission. */
export async function refreshMemoryHistory(input: AgentLoopInput, history: AgentHistoryRecord[]): Promise<void> {
  if (input.guards.refreshMemory === undefined || !history.some((one) => one.memory !== undefined)) return;
  const signal = input.run.signal;
  if (signal?.aborted || input.run.isCancelled()) throw createPrologueError("CANCELLED", "Memory context preparation was cancelled.");
  let cancel!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    cancel = () => reject(createPrologueError("CANCELLED", "Memory context preparation was cancelled."));
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted || input.run.isCancelled()) cancel();
  });
  let invalid: readonly ContextMemoryReference[];
  try {
    invalid = await Promise.race([input.guards.refreshMemory(history.map((one) => ({ text: one.text,
      ...(one.memory === undefined ? {} : { memory: one.memory }) })), signal), cancelled]);
  } finally { signal?.removeEventListener("abort", cancel); }
  if (signal?.aborted || input.run.isCancelled()) throw createPrologueError("CANCELLED", "Memory context preparation was cancelled.");
  if (invalid.length === 0) return;
  const matches = (one: ContextMemoryReference) => invalid.some((old) => old.receiptId === one.receiptId && old.ref.id === one.ref.id && old.version === one.version);
  const kept = history.filter((one) => one.memory === undefined || !one.memory.sources.some(matches));
  history.splice(0, history.length, ...kept);
  input.run.emit({ type: "memory-recalled", method: "recall", segmentation: "given", injected: [], omitted: [],
    unavailable: [...new Set(invalid.map((one) => one.ref.id))] });
}
