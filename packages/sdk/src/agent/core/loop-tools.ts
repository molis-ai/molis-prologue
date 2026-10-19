/**
 * **跑工具**：这一轮模型要调的那一批。
 */

import { createPrologueError, errorFromUnknown, type ExactRef } from "../../kernel/core/index.js";
import { screenInbound, withReminders, withReminderTexts } from "../../context/core/index.js";
import { isToolCallable } from "./start-input.js";
import { assistantToolsRecord, toolResultRecord } from "./compaction-history.js";
import type { LoopScope, TurnState, TurnStep } from "./loop-state.js";

/**
 * **跑这一轮要调的工具**：先把带工具调用的助手这一条记进历史，再按顺序一条条过工具调用器，每条的结果发事件、
 * 喂熔断、回灌历史；最后从回执算出这一轮真的改了哪些文件。
 *
 * 每一条前后都认一遍停机：停了就给没跑的补占位，不留孤立调用。返回 `"end"` 表示整次运行到此为止，
 * `"proceed"` 表示这一轮跑完了，回循环头开下一轮。
 */
export async function runToolCalls(scope: LoopScope, turnState: TurnState): Promise<Exclude<TurnStep, "next">> {
  const {
    input, state, budget, breaker, history, earlyStarts, runCancelled, done, emitUnexecuted,
    stopIfHalted, invokeCall,
  } = scope;
  const nativeBlocks = turnState.wired?.parser.nativeContent?.();
  history.push(
    assistantToolsRecord(
      turnState.turnText,
      turnState.pending,
      nativeBlocks !== undefined && nativeBlocks.length > 0 && turnState.usedTarget !== undefined
        ? {
            blocks: nativeBlocks,
            target: {
              protocol: turnState.usedTarget.protocol,
              endpoint: turnState.usedTarget.endpoint,
              model: turnState.usedTarget.model,
            },
          }
        : undefined,
    ),
  );
  /*
   * 这条观察能不能「再调一次」拿回来：只有 `safe-read` 那一档能。改世界的调用留下的回执是模型知道
   * 「已经做过了、做成什么样」的唯一凭据，旧观察微压缩时不能换成「需要就再调」——那等于叫它再做一遍。
   */
  const rereadable = (name: string): boolean | undefined => {
    const kind = input.work.invoker.registrationOf?.(name)?.effectKind;
    return kind === undefined ? undefined : kind === "safe-read";
  };
  // 带工具调用的这一段回复留进了历史：它读到了此前放进上下文的补充。
  input.guards.control.noteReplyKept(turnState.callId);
  for (const [index, call] of turnState.pending.entries()) {
    await input.run.flushProgress?.();
    if (stopIfHalted(turnState.pending.slice(index), true)) {
      return "end";
    }
    let text: string;
    let errorCode: string | undefined;
    /** 整份被卸到哪。没卸就是 `undefined`。 */
    let offloaded: ExactRef<"resource"> | undefined;
    /** 这一步的窗口图。失败的调用不带。 */
    let windowImage: ExactRef<"resource"> | undefined;
    try {
      const early = earlyStarts.get(call.id);
      if (early === undefined) {
        // 开始输入给了名单就只有名单里的能调。**名单之外调用为零**——
        // 在这里就拦住，连 invoker 都不进。延后了东西时的 `find-tools` 除外（见 `isToolCallable`）。
        if (!isToolCallable(input.recipe, call.name)) {
          throw createPrologueError(
            "AGENT_TOOL_NOT_ALLOWED",
            `"${call.name}" is not in this run's tool list.`,
          );
        }
        /*
         * 工具次数也走预算，**在派出去之前**。
         *
         * 轮次拦不住它：一轮里可以并排发十几个工具调用，而那十几次
         * 都是真副作用。
         */
        budget.toolCallStarted();
      }
      // 提前开跑过的取现成结果；没跑过的现在跑。名单和预算提前那一步已经核过。
      const observed = await (early ?? invokeCall(call, await input.run.now(), turnState.callId));
      text = observed.text;
      // 整份太大时被卸到资源里。**引用单独带出去**，让事件账能直接
      // 跳过去——从正文里刮一个 id 出来不算「查得到」。
      offloaded = observed.resourceRef;
      windowImage = observed.imageRef;
    } catch (error) {
      const mapped = errorFromUnknown(error);
      errorCode = mapped.code;
      if (mapped.code === "EFFECT_RECONCILE_REQUIRED") {
        const held = `${mapped.code}: ${mapped.safeMessage}`;
        input.run.emit({ type: "tool-result", callId: call.id, name: call.name, text: held, outcome: "failed", errorCode: mapped.code });
        history.push(toolResultRecord({ callId: call.id, name: call.name, text: held, rereadable: false }));
        input.guards.control.markReconcileRequired();
        emitUnexecuted(turnState.pending.slice(index + 1), "reconcile", true);
        done({ type: "failed", error: mapped });
        return "end";
      }
      if (runCancelled() || mapped.code === "CANCELLED") {
        if (stopIfHalted(turnState.pending.slice(index + 1), true)) {
          return "end";
        }
      }
      text = `${mapped.code}: ${mapped.safeMessage}`;
    }
    // 工具跑成没跑成，喂给熔断。**成功一次就清零**——一次跑到一半
    // 修好了的会话不该在几轮之后莫名其妙地熔断。
    breaker.noteToolCall({
      name: call.name,
      args: JSON.stringify(call.input),
      ok: errorCode === undefined,
    });
    // 工具结果是外面来的字。它在线路上是 `tool-result` 帧，提不了权
    // ——但**人该看得见**它想干什么，所以报上去，不拦。
    const screened = screenInbound(text);
    if (screened.verdict === "hold") {
      input.run.emit({
        type: "inbound-flagged",
        kind: call.name,
        origin: call.id,
        rules: screened.reasons.map((reason) => reason.rule),
      });
    }
    /*
     * **触发点固定**：工具执行完之后、把观察交回模型之前。
     *
     * 提醒只进给模型的那一份，**不进事件账正文**——账上记的是它引用
     * 的那些真实事件，重启之后由那些事件重新算得出来。发事件用的还是
     * 工具自己那份 `text`。
     */
    input.run.emit({
      type: "tool-result",
      callId: call.id,
      name: call.name,
      text,
      outcome: errorCode === undefined ? "returned" : "failed",
      ...(errorCode === undefined ? {} : { errorCode }),
      ...(offloaded === undefined ? {} : { resourceRef: offloaded }),
    });
    const reminded =
      input.work.reminders === undefined ? text : withReminders(text, input.work.reminders);
    /*
     * 读到了却还没说明的输入，**只在一批工具的最后一条观察上**提醒一次：批里先后跑的说明工具
     * 先算进去，做对了的不被冤枉。提醒只写编号、不带输入正文，也不进事件账正文。
     */
    const remindedInputs = index === turnState.pending.length - 1 ? input.guards.inputHandling?.reminder() : undefined;
    const shown = remindedInputs === undefined ? reminded : withReminderTexts(reminded, "unacknowledged-input", [remindedInputs]);
    // **下一轮的模型前缀里只留有界的那一截。** 整份在资源里，事件账
    // 指得过去；把它整份灌回去，两三次工具调用就能把窗口吃光。
    const again = rereadable(call.name);
    history.push(toolResultRecord({
      callId: call.id,
      name: call.name,
      text: shown,
      ...(again === undefined ? {} : { rereadable: again }),
      ...(windowImage === undefined ? {} : { imageRef: windowImage }),
    }));
    if (stopIfHalted(turnState.pending.slice(index + 1), true)) {
      return "end";
    }
  }
  /*
   * 这一轮真的改了哪些文件：从回执算出来，不靠模型口头汇报。
   * 只读的一轮什么都没记，就不发。
   */
  const changedThisTurn = input.guards.turnChanges?.();
  if (changedThisTurn !== undefined && changedThisTurn.length > 0) {
    input.run.emit({ type: "turn-changes", turn: state.turn, changes: changedThisTurn });
  }
  return "proceed";
}
