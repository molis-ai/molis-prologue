/**
 * **同一轮里先开跑的那几条**：可并发的读调用（`runsConcurrently`）不必等前一条交回结果，最多 `maxParallel` 条
 * 同时在飞。流里提前开跑和流后补跑都从这里开，判据只有一份。
 *
 * 只开**连着的一段**：从还没交回结果的那一条往后数，前面每一条都已经开跑，才开下一条——遇到屏障（写、命令、
 * 提问、派活……）或一条核不过的就停，留给原路按顺序处理。核的顺序（名单 → 停机 → 工具次数）就是模型给的顺序；
 * 结果仍由 `loop-tools.ts` 按原序一条条交回，谁先完成都一样。
 */

import { DEFAULT_TOOL_LIMITS, runsConcurrently, toolPoolWidth } from "../../tool/core/index.js";
import { mayRunCall, type LoopScope, type TurnState } from "./loop-state.js";

/** 这一跑的池宽：调用器说的那个数，没说就是默认；写坏了按 1。 */
export function poolWidthOf(scope: LoopScope): number {
  return toolPoolWidth(scope.input.work.invoker.maxParallel ?? DEFAULT_TOOL_LIMITS.maxParallel).width;
}

/**
 * 试着先开 `turnState.pending[index]`。`from` 是还没交回结果的第一条（流里是 0）。开了回 `true`。
 *
 * 开不了的情形都不算错、不吃次数：交给原路按顺序处理，原路照常报它该报的错。
 */
export function startAhead(scope: LoopScope, turnState: TurnState, index: number, from: number, modelCallId: string | undefined): boolean {
  const { input, budget, earlyStarts, runCancelled, needsReconcile, invokeCall } = scope;
  const call = turnState.pending[index];
  if (call === undefined || call.name === input.recipe.dispatchTool?.name || earlyStarts.has(call)) return false;
  // 池满了：已经开跑、还没交回结果的就是在飞的。
  if (index - from >= poolWidthOf(scope)) return false;
  // 只开连着的一段：前面有一条没开（屏障、核不过的），这一条就等原路。
  if (turnState.pending.slice(from, index).some(one => !earlyStarts.has(one))) return false;
  if (!mayRunCall(input, turnState, call.name)) return false;
  if (runCancelled() || needsReconcile()) return false;
  if (turnState.concurrencyDecision?.call !== call) {
    turnState.concurrencyDecision = {
      call, concurrent: runsConcurrently(input.work.invoker.registrationOf?.(call.name), call.input),
    };
  }
  if (!turnState.concurrencyDecision.concurrent) return false;
  try {
    budget.toolCallStarted();
  } catch {
    return false;
  }
  const started = input.run.now().then((now) => invokeCall(call, now, modelCallId));
  // 失败留到按顺序交回那一刻处理；这里只是不让它变成没人接的拒绝。
  started.catch(() => undefined);
  earlyStarts.set(call, started);
  /*
   * 前一条还在飞，这一条就和它算同一个并发段；段号按这一轮里出现的顺序从 1 数。独自跑的那一条不标段。
   */
  const before = index > from ? turnState.pending[index - 1] : undefined;
  if (before !== undefined) {
    const group = turnState.groups.get(before) ?? (turnState.groupCount += 1);
    turnState.groups.set(before, group);
    turnState.groups.set(call, group);
  }
  return true;
}

/** 从 `from` 起把池补满：连着的可并发调用能开几条开几条。 */
export function fillPool(scope: LoopScope, turnState: TurnState, from: number, modelCallId: string | undefined): void {
  for (let index = from; index < turnState.pending.length; index += 1) {
    const call = turnState.pending[index]!;
    if (scope.earlyStarts.has(call)) continue;
    if (!startAhead(scope, turnState, index, from, modelCallId)) return;
  }
}
