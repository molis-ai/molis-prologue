/**
 * **跑工具**：这一轮模型要调的那一批。
 */

import { createPrologueError, errorFromUnknown, type ExactRef } from "../../kernel/core/index.js";
import { DISCOVERY_OBSERVATION, outcomeUnknown, screenInbound } from "../../context/core/index.js";
import { isUnknownWriteError, contextTextOf, readDeliveryOf, observationSourcesOf } from "../../tool/core/index.js";
import { dispatchReceipt, referenceObservation, assistantToolsRecord, toolResultRecord, windowTokensUsed } from "./compaction-history.js";
import { mayRunCall, type LoopScope, type TurnState, type TurnStep } from "./loop-state.js";
import { fillPool } from "./loop-concurrency.js";

/**
 * **跑这一轮要调的工具**：先把带工具调用的助手这一条记进历史，再按顺序一条条过工具调用器，每条的结果发事件、
 * 喂重复提醒、回灌历史；最后从回执算出这一轮真的改了哪些文件。
 *
 * 连续的可并发读调用不必一条条等。轮到它们时先把池补满（`fillPool`，最多池宽那么多条同时在飞），结果仍按原序
 * 一条条交回、发事件、写历史，与谁先完成无关。其余每一条都是屏障：轮到它时前面的都已交回，它独自跑完再往下。
 *
 * 每一条前后都认一遍停机：停了就给没跑的补占位，不留孤立调用。返回 `"end"` 表示整次运行到此为止，
 * `"proceed"` 表示这一轮跑完了，回循环头开下一轮。
 */
export async function runToolCalls(scope: LoopScope, turnState: TurnState): Promise<Exclude<TurnStep, "next">> {
  const {
    input, state, budget, repeats, history, earlyStarts, needsReconcile, runCancelled, done, emitUnexecuted,
    concludeHalt, invokeCall,
  } = scope;
  const emitTurnChanges = (): void => {
    const changedThisTurn = input.guards.turnChanges?.();
    if (changedThisTurn !== undefined && changedThisTurn.length > 0) {
      input.run.emit({ type: "turn-changes", turn: state.turn, changes: changedThisTurn });
    }
  };
  const nativeBlocks = turnState.lifted ? undefined : turnState.wired?.parser.nativeContent?.();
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
              ...(turnState.usedTarget.credentialRef && { credentialRef: turnState.usedTarget.credentialRef }),
              model: turnState.usedTarget.model,
            },
          }
        : undefined,
    ),
  );
  /*
   * 只有同参同果的只读（`read` 且 `idempotent: true`）才能再调一次拿回同一份观察。可并发的读也可能每次返回新值。改世界的调用留下的回执是模型知道
   * 「已经做过了、做成什么样」的唯一凭据，旧观察微压缩时不能换成「需要就再调」——那等于叫它再做一遍。
   */
  const rereadable = (name: string): boolean | undefined => {
    const registration = input.work.invoker.registrationOf?.(name);
    return registration === undefined ? undefined : registration.effectKind === "read" && registration.idempotent === true;
  };
  // 带工具调用的这一段回复留进了历史：它读到了此前放进上下文的补充。
  input.guards.control.noteReplyKept(turnState.callId);
  for (const [index, call] of turnState.pending.entries()) {
    await input.run.flushProgress?.();
    if (needsReconcile() || runCancelled()) {
      emitTurnChanges();
      concludeHalt(turnState.pending.slice(index), true);
      return "end";
    }
    // 轮到的这一条起，连着的可并发调用能先开几条开几条（这一条是屏障就一条都不开）。
    fillPool(scope, turnState, index, turnState.callId);
    let material: string | undefined;
    let dependencies: string[] = [];
    let skillAccess: (() => boolean) | undefined;
    let text: string;
    let errorCode: string | undefined;
    let deniedBy: import("../../kernel/core/index.js").DeniedBy | undefined;
    let resultMeta: Readonly<{ desktopSurfaceIds?: readonly string[]; observationId?: string }> | undefined;
    /** 整份被卸到哪。没卸就是 `undefined`。 */
    let offloaded: ExactRef<"resource"> | undefined;
    /** 这一步的窗口图。失败的调用不带。 */
    let windowImage: ExactRef<"resource"> | undefined;
    /** 内联的那一份截过（头 + 尾）。 */
    let toolReferences: readonly string[] | undefined;
    let confirmRead: (() => void) | undefined;
    let truncated = false;
    let unknown = false;
    try {
      const early = earlyStarts.get(call);
      let executing = call;
      if (early === undefined) {
        /*
         * 只跑**这一次请求摆出来、这一跑也调得动**的名字（`mayRunCall`）。别的——编出来的、历史里旧角色的、
         * 名单外的——在这里拦住，连 invoker 都不进、不算工具次数，只回一条失败的工具结果进历史，
         * 模型下一轮看得见、自己改；同一批里合法的照跑。
         */
        if (!mayRunCall(input, turnState, call.name)) {
          throw createPrologueError(
            "AGENT_TOOL_NOT_ALLOWED",
            `"${call.name}" is not offered to you in this turn; nothing ran. Call only the tools listed for this request.`,
          );
        }
        // 这棵会话树暂停着改写（有一笔结果未知的写）：这一下停住，不吃工具次数、不进执行器，结果照常交回模型。
        const dispatch = input.recipe.dispatchTool;
        if (dispatch?.name === call.name) {
          const target = dispatch.resolve(call.input);
          executing = { ...call, name: target.name, input: target.args };
        }
        const paused = input.work.invoker.pausedFor?.(executing.name);
        if (paused !== undefined) throw paused;
        /*
         * 工具次数也走预算，**在派出去之前**。
         *
         * 轮次拦不住它：一轮里可以并排发十几个工具调用，而那十几次
         * 都是真副作用。
         */
        budget.toolCallStarted();
      }
      // 先开跑过的取现成结果；没跑过的（屏障，或先开时核不过的）现在跑。名单和预算先开那一步已经核过。
      const observed = await (early ?? invokeCall(executing, await input.run.now(), turnState.callId));
      const sources = observationSourcesOf(observed);
      dependencies = [...new Set(sources.flatMap(source => typeof source !== "string" && "resource" in source ? [source.resource] : []))];
      const skills = sources.flatMap(source => typeof source !== "string" && "skill" in source ? [source.skill] : []);
      if (skills.length) skillAccess = input.work.bindSkillAccess?.(skills, call.name);
      if (skillAccess && !skillAccess()) {
        skillAccess = undefined;
        throw createPrologueError("SKILL_NOT_FOUND", "This skill is no longer available.");
      }
      const attached = contextTextOf(observed);
      text = observed.text;
      unknown = observed.unknownOutcome === true;
      // 整份太大时被卸到资源里。**引用单独带出去**，让事件账能直接
      // 跳过去——从正文里刮一个 id 出来不算「查得到」。
      offloaded = observed.resourceRef;
      if (attached && skillAccess) {
        const mayPage = input.recipe.listedToolNames?.().includes("read-resource") ||
          input.recipe.toolSpecs().some(spec => spec.name === "read-resource");
        if (!offloaded && mayPage && attached.publish) {
          const withMethod = [...history, toolResultRecord({ callId: call.id, name: call.name, text: attached.text })];
          if (windowTokensUsed(scope.prefix(), withMethod, input.recipe.toolSpecs(), input.guards.tokenCounter) > scope.windowTokens) {
            offloaded = await attached.publish(skillAccess);
          }
        }
        material = attached.text;
      }
      toolReferences = observed.toolReferences;
      resultMeta = input.guards.takeResultMeta?.(call.id);
      windowImage = observed.imageRef;
      truncated = observed.truncated;
      const deliver = readDeliveryOf(observed);
      if (deliver) {
        const now = truncated ? (await input.run.now()).wallTimeMs : undefined;
        confirmRead = () => deliver(now);
      }
    } catch (error) {
      const mapped = errorFromUnknown(error);
      errorCode = mapped.code;
      if (mapped.code === "EFFECT_NOT_AUTHORIZED" && mapped.deniedBy !== undefined) {
        deniedBy = mapped.deniedBy;
      }
      // Only a dispatched, unresolved write can stop the run for reconciliation, including inside a script or recipe.
      if (isUnknownWriteError(error)) {
        const held = `${mapped.code}: ${mapped.safeMessage}`;
        state.resultCount++;
        input.run.emit({ type: "tool-result", callId: call.id, name: call.name, text: held, outcome: "failed", errorCode: mapped.code, unknownOutcome: true });
        history.push(toolResultRecord({ callId: call.id, name: call.name, text: held, rereadable: false, unknownOutcome: true }));
        input.guards.control.markReconcileRequired();
        emitTurnChanges();
        emitUnexecuted(turnState.pending.slice(index + 1), "reconcile", true);
        done({ type: "failed", error: mapped });
        return "end";
      }
      if (runCancelled() || mapped.code === "CANCELLED") {
        if (needsReconcile() || runCancelled()) {
          const held = `${mapped.code}: ${mapped.safeMessage}`;
          state.resultCount++;
          input.run.emit({ type: "tool-result", callId: call.id, name: call.name, text: held, outcome: "failed", errorCode: mapped.code });
          history.push(toolResultRecord({ callId: call.id, name: call.name, text: held, failed: true }));
          emitTurnChanges();
          concludeHalt(turnState.pending.slice(index + 1), true);
          return "end";
        }
      }
      text = `${mapped.code}: ${mapped.safeMessage}`;
    }
    // 工具跑成没跑成，喂给重复提醒。成功一次就清零。
    repeats.noteToolCall({ name: call.name, args: JSON.stringify(call.input), ok: errorCode === undefined });
    // 工具结果是外面来的字。它在线路上是 `tool-result` 帧，提不了权
    // ——但**人该看得见**它想干什么，所以报上去，不拦。
    const screened = screenInbound(material ?? text);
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
    // 被授权拦下的读不算「再读一次就好」：那句拒绝要留在眼前，不进摘要。
    const again = rereadable(call.name) && !unknown && errorCode !== "EFFECT_NOT_AUTHORIZED" && errorCode !== "POLICY_DENIED";
    unknown ||= !again && outcomeUnknown(errorCode);
    const group = turnState.groups.get(call);
    if (confirmRead && !errorCode && !runCancelled() && !needsReconcile()) confirmRead();
    input.run.emit({
      type: "tool-result",
      callId: call.id,
      name: call.name,
      text,
      ...(dependencies.length && { observationIds: dependencies }),
      ...(skillAccess && { skillBound: true as const }),
      ...(again && { rereadable: true as const }),
      ...(unknown && { unknownOutcome: true as const }),
      outcome: errorCode === undefined ? "returned" : "failed",
      ...(errorCode === undefined ? {} : { errorCode }),
      ...(deniedBy === undefined ? {} : { deniedBy }),
      ...(resultMeta === undefined ? {} : { meta: resultMeta }),
      ...(offloaded === undefined ? {} : { resourceRef: offloaded }),
      ...(truncated ? { truncated: true } : {}),
      ...(group === undefined ? {} : { group }),
    });
    // The next request carries live declarations. Historical matches are neither a second
    // copy of a schema nor authority to send it after the tool has been withdrawn.
    const observation = toolReferences ? DISCOVERY_OBSERVATION : material ?? text;
    const receipts: (() => void)[] = [];
    let pushed: (typeof history)[number] | undefined;
    const stillPending = (): boolean =>
      pushed !== undefined && pushed[dispatchReceipt]?.acknowledge !== undefined && history.includes(pushed);
    const reminded = needsReconcile() || runCancelled() ? observation :
      scope.remind(observation, call.name !== "find-skills", acknowledge => {
        receipts.push(acknowledge);
        return stillPending;
      });
    // **下一轮的模型前缀里只留有界的那一截。** 整份在资源里，事件账
    // 指得过去；把它整份灌回去，两三次工具调用就能把窗口吃光。
    if (offloaded && (again || skillAccess)) dependencies = [...dependencies, offloaded.id];
    pushed = { ...toolResultRecord({
      callId: call.id,
      name: call.name,
      text: reminded,
      ...(errorCode !== undefined && { failed: true as const }),
      ...(unknown && { unknownOutcome: true as const }),
      ...(offloaded && (input.recipe.listedToolNames?.().includes("read-resource") ||
        input.recipe.toolSpecs().some((spec) => spec.name === "read-resource")) && { resourceRef: offloaded }),
      ...(again === undefined ? {} : { rereadable: again }),
      ...(toolReferences && { toolReferences }),
      ...(windowImage === undefined ? {} : { imageRef: windowImage }),
    }), cursor: { through: ++state.resultCount },
      ...(skillAccess && { skillAccess }),
      ...(receipts.length && { [dispatchReceipt]: { acknowledge() { for (const accept of receipts) accept(); } } }),
      ...(reminded !== observation && { reminderStart: observation.length }),
      ...(dependencies.length && { observationIds: dependencies }) };
    history.push(pushed);
    // Independent from preview limits. Prefer the entire method. Only fall back to
    // a live paged reference when the actual model window can't fit that method.
    if (material && offloaded && history.at(-1)?.resourceRef && scope.visibleTokens() > scope.windowTokens) {
      history.push(referenceObservation(history.pop()!, offloaded));
    }
    if (needsReconcile() || runCancelled()) {
      emitTurnChanges();
      concludeHalt(turnState.pending.slice(index + 1), true);
      return "end";
    }
  }
  /*
   * 这一轮真的改了哪些文件：从回执算出来，不靠模型口头汇报。
   * 只读的一轮什么都没记，就不发。
   */
  emitTurnChanges();
  return "proceed";
}
