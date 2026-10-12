/**
 * **读回复与收尾**：对方回完之后，先读（失败 / 打断 / 明文工具调用），再看有没有答案——没有工具调用就收尾或续写，
 * 有就交给 `loop-tools.ts` 去跑。
 */

import { runGuardrails } from "./guardrail.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { liftToolCalls } from "./repair.js";
import { isToolAllowed } from "./start-input.js";
import { runtimePromptRecord } from "./compaction-history.js";
import type { LoopScope, TurnState, TurnStep } from "./loop-state.js";

const MAX_RESAMPLES = 2;
const MAX_CONTINUATIONS = 8;
// 收工钩子一次 Run 里最多挡这么多次；之后照常收工，不再问。
const MAX_STOP_HOLDS = 2;

/**
 * **读回复**：对方回完之后、判断「有没有答案」之前，先处理三件事——流里报了失败（模型点了没声明的工具时纠正一次，
 * 其余失败收尾）、这一轮被人打断（当轮作废，循环继续）、模型把工具调用写成了明文（提升成真调用）。
 *
 * 同步的：这里没有任何一步要等。
 */
export function settleReply(scope: LoopScope, turnState: TurnState): TurnStep {
  const { input, state, breaker, history, done, emitUnexecuted, stopIfHalted } = scope;
  /**
   * 这一轮能调哪些工具。提升明文调用时按它认名字。
   *
   * 同样**每一轮现算**：接管之后名单会变，而这一份要是停在开跑那一
   * 刻，一句写成明文的旧工具调用还会被提升成真调用。
   */
  const allowedToolNames = (): readonly string[] =>
    input.recipe
      .toolSpecs()
      .map((spec) => spec.name)
      .filter((name) => isToolAllowed(input.recipe.frozen, name));
  if (turnState.failure !== undefined) {
    if (stopIfHalted(turnState.pending, false)) return "end";
    if (turnState.failure.error.code === "MODEL_TOOL_NOT_DECLARED") {
      /*
       * Model 整批拒绝了：改世界的一笔都没进工具链。名字合法、排在前面
       * 的那几条已经在账上，给它们补占位（提前开跑过的读说清结果丢了），
       * 不进历史——这一轮作废。
       */
      emitUnexecuted(turnState.pending, "rejected", false);
    }
    // 只纠正一次，正常扣轮次与用量。
    if (turnState.failure.error.code === "MODEL_TOOL_NOT_DECLARED" &&
        !state.toolNameRepaired && state.turn + 1 < input.recipe.frozen.maxTurns) {
      state.toolNameRepaired = true;
      history.push(runtimePromptRecord(
        "The previous model response requested a tool not declared for that request. Nothing in that batch changed anything: world-changing tools did not run, and any read-only tool that had started was discarded. Only the tools declared in this request are available; names seen in history or prompts are not.",
        "runtime:tool-not-declared",
      ));
      input.run.emit({ type: "model-response-repair", reason: "tool-not-declared" });
      return "next";
    }
    done(turnState.failure);
    return "end";
  }
  if (stopIfHalted(turnState.pending, false)) {
    return "end";
  }
  if (turnState.interrupted) {
    // 打断：当轮说了半句的话**不进历史**，半截原生块也不回放。
    // 已发出的工具调用必须有未执行占位，这一跑接着走。
    emitUnexecuted(turnState.pending, "interrupted", false);
    input.guards.control.clearInterrupt();
    state.generationInterrupted = false;
    state.turn -= 1;
    return "next";
  }
  breaker.noteText(turnState.turnText);
  if (turnState.pending.length < 1 && turnState.turnText.length > 0) {
    /*
     * **明文工具调用先提升，再当成回答。**
     *
     * 模型把调用写成一段 XML 或一段 JSON 正文是常事。直接当完成的话，
     * 一次本来能干的活变成一句谁也用不上的话，而模型下一轮多半还
     * 这么写——没有任何地方告诉过它写错了。
     */
    let liftedAt = 0;
    const lifted = liftToolCalls(turnState.turnText, allowedToolNames(), () => `lift-${state.turn}-${(liftedAt += 1)}`);
    if (lifted.length > 0) {
      turnState.pending = [...lifted];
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
 * 目标、收工钩子，提一次记忆候选，等已保存的转向都进来，最后写 `completed`。
 *
 * 永远收尾：要么写了终态（`"end"`），要么这一轮作废、回循环头再来（`"next"`）。
 */
export async function concludeAnswer(scope: LoopScope, turnState: TurnState): Promise<Exclude<TurnStep, "proceed">> {
  const { input, state, budget, trip, history, done, stopIfHalted } = scope;
  const truncated = turnState.lastStop === "max-tokens";
  if (truncated && turnState.turnText.trim().length > 0) {
    /*
     * 被上限截在半句，但写出了新正文：**接着写**。
     *
     * 截下来的那段先进历史，再说「从断的地方接着」——不放进去的话模型根本不知道断在哪，
     * 只能从头再写一遍，而那一遍多半又被截在同一个地方。续写不扣轮次（两边都退），
     * 界面上几段正文本来就连成一条回答。
     */
    if (state.continuations >= MAX_CONTINUATIONS) {
      done({
        type: "failed",
        error: createPrologueError(
          "MODEL_OUTPUT_TRUNCATED",
          `The answer was still cut off at the output limit after ${MAX_CONTINUATIONS} continuations.`,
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
  if (stalled !== undefined && state.resamples < MAX_RESAMPLES) {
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
  if (stalled === "truncated") {
    // 重采样用完仍然一个字没写出来：**失败，不是完成**。空回答当完成，人会以为拿到了答案。
    done({
      type: "failed",
      error: createPrologueError(
        "MODEL_OUTPUT_TRUNCATED",
        "The output limit was reached before any answer text was written.",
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
    });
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
   *
   * 和熔断的分工：熔断管「出错太多要停」，这一册管「没做完不许
   * 停」。**熔断优先**——它在回合开头就返回了，根本走不到这儿，
   * 而一个原地打转的循环不该因为目标没达成就继续转。
   */
  const verdict = await input.guards.objective?.check();
  if (verdict !== undefined && verdict.giveUp) {
    /*
     * 卡死到上限：**停下来说明卡在哪，不假装完成**。
     *
     * 发 `completed` 是最坏的一种收场——人会以为目标达成了，而
     * 实际上它一轮都没往前走过。
     */
    done({
      type: "failed",
      error: createPrologueError(
        "SESSION_OBJECTIVE_STALLED",
        `This objective stopped making progress and is still missing: ${verdict.missing.join("; ")}`,
      ),
    });
    return "end";
  }
  if (verdict !== undefined && !verdict.mayFinish) {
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
   * 以外的东西，也不提记忆候选——还没收工。
   */
  if (input.guards.fireStop !== undefined && state.stopHolds < MAX_STOP_HOLDS) {
    const held = await input.guards.fireStop({ text: answerText });
    if (held.blocked) {
      state.stopHolds += 1;
      history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
      input.guards.control.noteReplyKept(turnState.callId);
      history.push(runtimePromptRecord(
        held.why ?? "Not done yet. If the task needs actions, call the tools now; if it is finished or blocked, say so plainly.",
        "runtime:stop-hook",
      ));
      input.run.emit({ type: "model-response-repair", reason: "stop-held" });
      return "next";
    }
  }
  /*
   * **读到了却没说明的输入，收工前挡一次**（`holdFinish` 打开时）。放在收工钩子之后：钩子管 App 自己的
   * 收工条件，这一条管「人中途说的话被说明了没有」。受提醒上限约束，到上限必须放行；只在还剩轮次时挡——
   * 挡掉最后一轮会把一次本来完成的跑变成轮次耗尽，等于用一句声明改写了结局。挡了也不是失败，
   * 模型说明了（或挡满了）照常 `completed`。
   */
  const unacknowledged = state.turn + 1 < input.recipe.frozen.maxTurns ? input.guards.inputHandling?.holdFinish() : undefined;
  if (unacknowledged !== undefined) {
    history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
    input.guards.control.noteReplyKept(turnState.callId);
    history.push(runtimePromptRecord(unacknowledged, "runtime:input-unacknowledged"));
    input.run.emit({ type: "model-response-repair", reason: "input-unacknowledged" });
    return "next";
  }
  /*
   * **收工那一刻提一次候选。**
   *
   * 放在这里而不是每一轮：中间那些轮次多半是工具往返，从里面提
   * 出来的东西是过程不是结论。而且这一步**只提候选**——它不写库，
   * 人不点头就什么都没发生。
   */
  try {
    // 空话不成候选，那一条在提炼那一侧判——**这里不重复一遍**。
    input.work.extractMemory?.({ text: answerText });
  } catch {
    // **提炼失败不影响这一次的收场。** 它是附加物，不是主体。
  }
  // Persist/publish the response before deciding that the person has no
  // further input. Receipt writes may still be in flight at this point.
  await input.run.flushProgress?.();
  await input.guards.control.waitForSteers();
  if (stopIfHalted([], false)) return "end";
  if (input.guards.control.queuedSteers > 0) {
    history.push({ kind: "text", role: "assistant", text: turnState.turnText, source: "assistant" });
    input.guards.control.noteReplyKept(turnState.callId);
    return "next";
  }
  // 收工这一段也是被留下的回复；「读到」要落在终态之前，终态之后的事件不收。
  input.guards.control.noteReplyKept(turnState.callId);
  // No await between the queue check and terminal control transition.
  done({ type: "completed" });
  return "end";
}
