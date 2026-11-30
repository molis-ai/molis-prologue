/**
 * 单 Agent 的轮次循环。
 *
 * 它**只编排**：调模型、把工具请求交给 `ToolInvoker`、把观察回灌、再调模型。
 * 它不直接读文件、不持有密钥、不自己批准写入——真正动手在工具执行器和
 * 副作用链那一侧。
 *
 * 已有工具结果时**直接续跑**，不插入假的用户消息。
 */
import { runGuardrails, type GuardrailOutcome } from "./guardrail.js";
import { createPrologueError, errorFromUnknown } from "../../kernel/core/index.js";
import { createRunBudget } from "./budget.js";
import type { AgentLoopInput } from "./loop-contract.js";
import { createLoopScope, openTurnState } from "./loop-state.js";
import { callModel, prepareModelCall } from "./loop-model-call.js";
import { concludeAnswer, settleReply } from "./loop-reply.js";
import { runToolCalls } from "./loop-tools.js";

/**
 * 单 Agent 的轮次循环。
 *
 * **任何漏出来的异常都变成一次 `failed`。** 漏出去的话有两个后果，
 * 都很难查：Run 停在一个既不是成功也不是失败的状态上，订阅者等一
 * 辈子；而那个拒绝没人接，在 Node 里会把进程掀了。
 *
 * 最常见的一种是 Runtime 已经关了而这一跑还在走——那时连读一下钟
 * 都会抛。
 */
export async function runAgentLoop(input: AgentLoopInput): Promise<void> {
  try {
    await driveAgentLoop(input);
  } catch (error) {
    input.guards.control.settle("failed");
    input.run.emit({ type: "failed", error: errorFromUnknown(error) });
  }
}

/**
 * **逐轮的骨架。** 每一轮的顺序在这里一眼看得完：模型边界 → 让出 → 发出前的检查 → 调模型 → 读回复 → 收尾
 * （没有工具调用）或跑工具。每一步的实现在并列文件里，步与步之间只传两样东西：作用域 `scope`（这一跑的账与规则）
 * 和这一轮自己的状态 `turnState`；各步返回 `TurnStep` 说这一轮接着怎么走。
 */
async function driveAgentLoop(input: AgentLoopInput): Promise<void> {
  /** 一条护栏绊线就发终态，然后整条循环回来。 */
  const trip = (stage: "input" | "output", outcome: GuardrailOutcome): boolean => {
    if (outcome.kind === "passed") {
      return false;
    }
    // 绊停也是终态，也要写回控制面。它**不是成功**——跑成了但不许
    // 放行，写成 `completed` 等于让消费方以为产出可以用。
    input.guards.control.settle("failed");
    input.run.emit({
      type: "tripped",
      stage,
      rail: outcome.rail,
      why: outcome.why,
      // **「被它拦下」和「它自己挂了」在事件里分得开。**
      railFailed: outcome.kind === "failed",
    });
    return true;
  };
  if (input.guards.guardrails.length > 0) {
    /*
     * **输入护栏在开始前跑。**
     *
     * 绊线则整次不开始：一个字节都没发出去，也没有任何外部副作用。
     * 放到第一轮之后再跑就晚了——那时请求已经上线、钱已经花了。
     */
    const verdict = await runGuardrails({
      rails: input.guards.guardrails,
      stage: "input",
      // **整份输入都过一遍**：配方和人说的话分开是为了压缩和接管，
      // 不是给其中一半开一道免检的门。
      text: [...input.recipe.prompt().messages, ...input.recipe.opening]
        .map((one) => one.text)
        .join("\n"),
      onError: input.guards.guardrailOnError,
      isCancelled: input.run.isCancelled,
      ...(input.run.signal === undefined ? {} : { signal: input.run.signal }),
    });
    if (input.run.isCancelled() || input.guards.control.shouldStop()) {
      input.guards.control.settle(input.guards.control.state === "stopped" ? "stopped" : "cancelled");
      input.run.emit({ type: "cancelled" });
      return;
    }
    if (trip("input", verdict)) {
      return;
    }
  }
  /**
   * 这一跑自己的账：轮次、token、费用、墙钟。
   *
   * 和 Runtime 那本分开——一台跑了一整天的 Runtime 不该让这一跑的
   * 第一轮就被拦下，而这一跑跑飞了也不该等到 Runtime 的总账满了才停。
   */
  const budget = createRunBudget({
    limits: {
      maxTurns: input.recipe.frozen.maxTurns,
      ...(input.recipe.frozen.maxTokens === undefined
        ? {}
        : { maxTokens: input.recipe.frozen.maxTokens }),
      ...(input.recipe.frozen.maxCost === undefined
        ? {}
        : { maxCost: input.recipe.frozen.maxCost }),
      ...(input.recipe.frozen.maxWallClockMs === undefined
        ? {}
        : { maxWallClockMs: input.recipe.frozen.maxWallClockMs }),
      ...(input.recipe.frozen.maxToolCalls === undefined
        ? {}
        : { maxToolCalls: input.recipe.frozen.maxToolCalls }),
    },
    startedAt: await input.run.now(),
  });
  const scope = createLoopScope(input, budget, trip);
  const { state, earlyStarts, done, concludeHalt, applyModelBoundary, abortLiveGeneration } =
    scope;
  const stopInterruptWatch = input.guards.control.subscribe(abortLiveGeneration);
  try {
    for (state.turn = 0; state.turn < input.recipe.frozen.maxTurns; state.turn += 1) {
      // 人按了停止就在模型边界收尾。暂停则等到恢复，不写成终态。
      if (!(await applyModelBoundary())) {
        concludeHalt([], false);
        return;
      }
      /*
       * 让出：上一批工具里把活派给了孩子。**在模型边界收工**，不再开新
       * 一轮——父亲一边等一边空转正是要避免的事。账上是 `completed`，
       * 事件上标着让给了谁；叫醒归装配根，孩子一到终态就起续跑。
       */
      const yielded = input.guards.control.takeYield();
      if (yielded.length > 0) {
        done({ type: "completed", yielded });
        return;
      }
      earlyStarts.clear();
      const turnState = openTurnState();
      const bound = await prepareModelCall(scope, turnState);
      if (bound === undefined) {
        return;
      }
      const sent = await callModel(scope, turnState, bound);
      if (sent === "end") {
        return;
      }
      if (sent === "next") {
        continue;
      }
      const settled = settleReply(scope, turnState);
      if (settled === "end") {
        return;
      }
      if (settled === "next") {
        continue;
      }
      if (turnState.pending.length < 1) {
        if ((await concludeAnswer(scope, turnState)) === "end") {
          return;
        }
        continue;
      }
      if ((await runToolCalls(scope, turnState)) === "end") {
        return;
      }
    }
    // 轮次用完：说清用了几轮、怎么放宽。码仍是 `TOOL_FAILED`（改成预算码留待下一批接口变更）。
    done({
      type: "failed",
      error: createPrologueError(
        "TOOL_FAILED",
        `This run used all ${String(input.recipe.frozen.maxTurns)} of its turns and stopped before another model call; ` +
          "raise budget.maxTurns or config.agent.maxTurns to let it go further.",
      ),
    });
  } finally {
    stopInterruptWatch();
    state.liveHandle = undefined;
  }
}
