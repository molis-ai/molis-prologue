/**
 * **读回复与收尾**：对方回完之后，先读（失败 / 打断 / 明文工具调用），再看有没有答案——没有工具调用就收尾或续写，
 * 有就交给 `loop-tools.ts` 去跑。
 */

import { runGuardrails } from "./guardrail.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { withoutLiftedCalls } from "../../model/core/index.js";
import { readLiftedCalls } from "./repair.js";
import { runtimePromptRecord } from "./compaction-history.js";
import { mayRunCall, type LoopScope, type TurnState, type TurnStep } from "./loop-state.js";

export interface ReplyLimits {
  /** Additional samples after an empty answer, across this Run. */
  readonly maxResamples: number;
  /** Additional requests for a cut-off answer which is still producing text. */
  readonly maxContinuations: number;
}
export const DEFAULT_REPLY_LIMITS: ReplyLimits = Object.freeze({ maxResamples: 2, maxContinuations: 8 });

/**
 * **读回复**：对方回完之后、判断「有没有答案」之前，先处理三件事——流里报了失败（收尾）、这一轮被人打断（当轮作废，循环继续）、模型把工具调用写成了明文（提升成真调用）。
 *
 * 同步的：这里没有任何一步要等。
 */
export function settleReply(scope: LoopScope, turnState: TurnState): TurnStep {
  const { input, state, repeats, done, emitUnexecuted, stopIfHalted } = scope;
  /**
   * 这一轮能调哪些工具。提升明文调用时按它认名字：这一次请求摆出来、这一跑也调得动的（和真调用同一道门）。
   */
  const allowedToolNames = (): readonly string[] =>
    [...turnState.offered].filter((name) => mayRunCall(input, turnState, name));
  if (turnState.failure !== undefined) {
    if (stopIfHalted(turnState.pending, false)) return "end";
    if (turnState.pending.length > 0) emitUnexecuted(turnState.pending, "interrupted", false);
    done(turnState.failure);
    return "end";
  }
  if (stopIfHalted(turnState.pending, false)) {
    return "end";
  }
  if (turnState.interrupted) {
    // 打断：当轮说了半句的话**不进历史**，半截原生块也不回放。
    // 已发出的工具调用必须有未执行占位，这一跑接着走。
    // 打断前截断续写攒下的文本与计数一并清零，避免串进转向后的回答或输出护栏。
    emitUnexecuted(turnState.pending, "interrupted", false);
    input.guards.control.clearInterrupt();
    state.generationInterrupted = false;
    state.continuedText = "";
    state.continuations = 0;
    state.turn -= 1;
    return "next";
  }
  repeats.noteText(turnState.turnText);
  if (turnState.pending.length < 1 && turnState.turnText.length > 0) {
    /*
     * **明文工具调用先提升，再当成回答。**
     *
     * 模型把调用写成一段 XML 或一段 JSON 正文是常事。直接当完成的话，
     * 一次本来能干的活变成一句谁也用不上的话，而模型下一轮多半还
     * 这么写——没有任何地方告诉过它写错了。
     */
    let liftedAt = 0;
    const { calls, lifted } = readLiftedCalls(turnState.turnText, allowedToolNames(), () => `lift-${state.turn}-${(liftedAt += 1)}`);
    if (calls.length > 0) {
      turnState.pending = [...calls];
      turnState.turnText = withoutLiftedCalls(turnState.turnText, lifted);
      turnState.lifted = true;
      calls.forEach((call, index) => input.run.emit({ type: "tool-call", call, ...(index === 0 && { lifted }) }));
    }
  }
  if (turnState.pending.length > 0) {
    // 续写走到了工具调用：前面几段已在历史里，下一段回答重新计。
    state.continuedText = "";
    state.continuations = 0;
  }
  return "proceed";
}

/**
 * **没有工具调用时怎么收尾**：被上限截断就续写、一个字没说就重采样（都不扣轮次，且各有上界），否则依次过输出护栏、
 * 目标、收工钩子，等已保存的转向都进来，最后写终态：`completed`，目标卡死到上限的写 `failed`。
 *
 * 永远收尾：要么写了终态（`"end"`），要么这一轮作废、回循环头再来（`"next"`）。
 */
export async function concludeAnswer(scope: LoopScope, turnState: TurnState): Promise<Exclude<TurnStep, "proceed">> {
  const { input, state, budget, trip, history, done, stopIfHalted } = scope;
  const { maxResamples, maxContinuations } = input.guards.reply ?? DEFAULT_REPLY_LIMITS;
  const truncated = turnState.lastStop === "max-tokens";
  if (truncated && turnState.turnText.trim().length > 0) {
    /*
     * 被上限截在半句，但写出了新正文：**接着写**。
     *
     * 截下来的那段先进历史，再说「从断的地方接着」——不放进去的话模型根本不知道断在哪，
     * 只能从头再写一遍，而那一遍多半又被截在同一个地方。续写不扣轮次（两边都退），
     * 界面上几段正文本来就连成一条回答。
     */
    if (state.continuations >= maxContinuations) {
      done({
        type: "failed",
        error: createPrologueError(
          "MODEL_OUTPUT_TRUNCATED",
          `The answer was still cut off at the output limit after ${maxContinuations} continuations.`,
        ),
      });
      return "end";
    }
    state.continuations += 1;
    state.turn -= 1;
    budget.turnResampled();
    state.continuedText += turnState.turnText;
    history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
    input.guards.control.noteReplyKept(turnState.callId);
    history.push(
      runtimePromptRecord(
        "Your last message was cut off at the output limit. Continue from exactly where it stopped; do not repeat what you already wrote.",
        "runtime:truncated",
      ),
    );
    input.run.emit({ type: "model-response-repair", reason: "output-truncated" });
    return "next";
  }
  /*
   * 这一轮没往前走：一个字没说——没开口，或者还没写正文就撞上了上限（思考把上限用完了）。
   *
   * **重采样，而且不扣轮次**——这一轮什么也没产出，扣它等于让
   * 一次网络抖动吃掉用户的预算。重试本身有上界，否则「不扣轮次」
   * 就成了一个不会停的循环。
   */
  const stalled = turnState.turnText.trim().length < 1 ? (truncated ? "truncated" : "empty") : undefined;
  if (stalled !== undefined && state.resamples < maxResamples) {
    state.resamples += 1;
    // **两边都退。** 只退循环那个计数的话，重采样照样吃掉轮次预算，
    // 只是吃得更隐蔽。
    state.turn -= 1;
    budget.turnResampled();
    history.push(
      runtimePromptRecord(
        stalled === "truncated"
          ? "Your last message reached the output limit before any answer text was written. Keep your reasoning shorter and write the answer."
          : "That turn produced nothing. Either call a tool to make progress, or answer the question.",
        stalled === "truncated" ? "runtime:truncated" : "runtime:empty",
      ),
    );
    return "next";
  }
  if (stalled !== undefined) {
    // 重采样用完仍然一个字没写出来：**失败，不是完成**。空回答当完成，人会以为拿到了答案。
    done({
      type: "failed",
      error: createPrologueError(
        "MODEL_OUTPUT_TRUNCATED",
        state.continuedText
          ? "The previous answer was cut off and the model returned no continuation."
          : "The model returned no answer text or tool call.",
      ),
    });
    return "end";
  }
  // 护栏和记忆看的是整段回答；历史里前几段已经放过，只补最后这段。
  const answerText = state.continuedText + turnState.turnText;
  if (input.guards.guardrails.length > 0) {
    /*
     * **输出护栏在终态前跑。**
     *
     * 绊线则这次终态是「绊停」，不是「完成」——产出跑成了但不许
     * 放行。发完 `completed` 再核就没意义了：那段文本已经出去了。
     */
    const verdict = await runGuardrails({
      rails: input.guards.guardrails,
      stage: "output",
      text: answerText,
      onError: input.guards.guardrailOnError,
      isCancelled: input.run.isCancelled,
      ...(input.run.signal === undefined ? {} : { signal: input.run.signal }),
    });
    // 核的时候被取消了：收成取消，不写成绊停。
    if (stopIfHalted([], false)) return "end";
    if (trip("output", verdict)) {
      return "end";
    }
  }
  /*
   * **目标还活着就不许自然收工。**
   *
   * 放在输出护栏之后、`completed` 之前：护栏管的是「这段话能不能
   * 放出去」，目标管的是「这一趟能不能结束」。护栏绊了就已经是
   * 终态，轮不到这里。
   */
  let verdict;
  try {
    verdict = await input.guards.objective?.check();
  } catch (failure) {
    if (stopIfHalted([], false)) return "end";
    throw failure;
  }
  if (stopIfHalted([], false)) return "end";
  if (verdict !== undefined && !verdict.mayFinish) {
    if (turnState.turnText.length > 0) {
      history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
    }
    input.guards.control.noteReplyKept(turnState.callId);
    state.continuedText = "";
    state.continuations = 0;
    // 把还差什么塞回去，接着跑。**说的是形状不是正文**——
    // 「还缺一份 npm test 的回执」，不是替它写一段测试结果。
    history.push(
      runtimePromptRecord(
        `Not done yet. The objective still needs: ${verdict.missing.join("; ")}. Keep working; do not claim completion without a real receipt.`,
        "runtime:objective",
      ),
    );
    return "next";
  }
  /*
   * **收工钩子。** 放在目标判断之后：目标管「证据够不够」，钩子管
   * App 自己的收工条件。挡住就把这段回答留在历史里（模型要看得见
   * 自己刚说了什么），再放入钩子的理由，接着跑；这一轮不扣轮次预算
   * 以外的东西，也不提记忆候选——还没收工。停下来等结果、卡死到上限的不问它：那不是模型说做完了。
   */
  const held = verdict?.parked || verdict?.giveUp;
  if (input.guards.fireStop !== undefined && !held) {
    const stop = await input.guards.fireStop({ text: answerText });
    if (stopIfHalted([], false)) return "end";
    if (stop.blocked) {
      state.continuedText = "";
      state.continuations = 0;
      history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
      input.guards.control.noteReplyKept(turnState.callId);
      history.push(runtimePromptRecord(
        stop.why ?? "Not done yet. If the task needs actions, call the tools now; if it is finished or blocked, say so plainly.",
        "runtime:stop-hook",
      ));
      input.run.emit({ type: "model-response-repair", reason: "stop-held" });
      return "next";
    }
  }
  // 怎么收场都走这一段：做完了、停下来等结果、卡死到上限，人在最后这段回复时说的话都先读完再结束。
  // Persist/publish the response before deciding that the person has no
  // further input. Receipt writes may still be in flight at this point.
  await input.run.flushProgress?.();
  // 停下来等结果、卡死到上限的，还有轮次和预算才为后到的话再走一轮；没有就照自己的结论结束，话留在会话排队里。
  const mayAnswer = !held || await roomForAnotherTurn(scope);
  await input.guards.control.waitForSteers();
  if (stopIfHalted([], false)) return "end";
  if (input.guards.control.queuedSteers > 0 && mayAnswer) {
    state.continuedText = "";
    state.continuations = 0;
    history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
    input.guards.control.noteReplyKept(turnState.callId);
    return "next";
  }
  // 收工这一段也是被留下的回复；「读到」要落在终态之前，终态之后的事件不收。
  input.guards.control.noteReplyKept(turnState.callId);
  // No await between the queue check and terminal control transition.
  // 卡死到上限：**停下来说明卡在哪，不假装完成**——发 `completed` 的话，人会以为目标达成了。
  done(verdict?.giveUp
    ? {
        type: "failed",
        error: createPrologueError(
          "SESSION_OBJECTIVE_STALLED",
          `This objective stopped making progress and is still missing: ${verdict.missing.join("; ")}`,
        ),
      }
    : { type: "completed" });
  return "end";
}

async function roomForAnotherTurn({ input, state, budget }: LoopScope): Promise<boolean> {
  if (state.turn + 1 >= input.recipe.frozen.maxTurns) return false;
  try {
    input.run.usage.assertCanDispatch();
    budget.assertCanDispatch(await input.run.now());
    return true;
  } catch {
    return false;
  }
}
