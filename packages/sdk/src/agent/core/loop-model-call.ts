/**
 * **一次模型调用**：发出前的检查（`prepareModelCall`）、委托 Model 派发（`callModel`），
 * 以及工具流和上下文溢出恢复。
 *
 * 阶段之间只传两样东西：作用域 `scope`（这一跑的账与规则）和这一轮自己的状态 `turnState`。
 */

import {
  createPrologueError,
  errorFromUnknown,
} from "../../kernel/core/index.js";
import {
  decidePromptCache,
  paramsForTarget,
  sendModelAttempts,
  prepareWire,
  withParamDefaults,
  type ModelEvent,
  type ModelParamDefaults,
  type ModelTarget,
  type ToolCall,
} from "../../model/core/index.js";
import { isContextOverflow } from "../../context/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import {
  assertWindowFits, dispatchReceipt,
  forgetForeignState,
  type AgentHistoryRecord,
  type WindowPicture,
} from "./compaction-history.js";
import { windowPictureMediaType } from "../../tool/core/index.js";
import { nameWhatWasUsed } from "./loop-compaction.js";
import { startAhead } from "./loop-concurrency.js";
import { repeatNoticeText } from "./repeat-notice.js";
import { sentHistoryOf, type LoopScope, type TurnState, type TurnStep } from "./loop-state.js";
import { frontsOf, projectDialogue } from "./model-dialogue.js";

import { refreshMemoryHistory, refreshObservations } from "./loop-boundary.js";
import { isToldText } from "./opening-told.js";
import { isTorn } from "./segmented-compaction.js";
import { leaveUnbound, thoughtOver } from "./thinking.js";

/** 对方说放不下时，下一次最多送刚才那一份的多少。 */
const OVERFLOW_ROOM = 0.75;

/** Internal carrier attached by composition for config.model defaults resolved per target protocol. */
const AGENT_MODEL_PARAM_DEFAULTS = Symbol.for("prologue.agent.modelParamDefaults");

/**
 * **发出前的检查**：附件走同一道门、重复提醒、超预算先压一次、窗口放不放得下、两本账的上限。
 *
 * 上限已到就一轮也不发——出网次数为零。返回绑好的附件；返回 `undefined` 表示这一轮已经收了尾
 * （终态写回了控制面、事件发了），调用方直接结束整次运行。
 */
export async function prepareModelCall(scope: LoopScope, turnState: TurnState): Promise<BoundAttachments | undefined> {
  const {
    input, state, budget, repeats, windowTokens, history, done, concludeHalt, stopIfHalted,
    prefix, visibleTokens, applyModelBoundary, compactOnce, release, refreshThinking, letEarlierThinkingGo, say,
  } = scope;
  // 准备阶段也在保护里。循环里抛出来没人接的话，Run 会停在半路——
  // 既没结束也没失败，和单次调用那边是同一个坑。
  let bound: BoundAttachments;
  try {
    if (await refreshObservations(input, history)) state.compactionEpoch += 1;
    if (await refreshMemoryHistory(input, history)) {
      state.compactionEpoch += 1;
    }
    await refreshThinking();
    // 附件走和单次调用**同一道门**。循环里另开一条路就等于给自己留了
    // 个绕过核对的暗门——第一轮过了不代表后面每一轮都过，中途被撤或
    // 过期要立刻生效。
    bound = input.work.bindAttachments(
      input.recipe.start.attachments ?? [],
      (await input.run.now()).wallTimeMs,
    );
    /*
     * 重复到阈值：**只提醒，不停。** 说一句中立的事实（运行时身份，见 `LoopScope.say`），
     * 再发一条非终态事件让 App 能温和地提醒人；停不停由模型和人决定。
     */
    const notice = repeats.take();
    if (notice !== undefined) {
      say(repeatNoticeText(notice));
      input.run.emit({ type: "repeat-noticed", kind: notice.kind, count: notice.count, ...(notice.tool === undefined ? {} : { tool: notice.tool }) });
    }
    // 预算先问。**上限已到就一轮也不发。** 循环里每一轮都要问——
    // 第一轮还在预算里不代表第十轮还在。
    //
    // 两本账各问一次：Runtime 那本管「这台机器一共花了多少」，
    // 这一跑这本管「这一跑花了多少」。少问一本，另一本就形同虚设。
    /*
     * **超预算就先压一次再发。**
     *
     * 判据是估出来的 token 数：报的那个数要等对方回话才有，而压缩
     * 要在发出之前做完。
     */
    const aboveTokens = input.guards.compactAboveTokens;
    if (aboveTokens !== undefined) nameWhatWasUsed({ state, history, visibleTokens, threshold: aboveTokens });
    const full = aboveTokens !== undefined &&
      visibleTokens() >= Math.min(windowTokens, state.compactedContextTokens + aboveTokens);
    // 人点了「现在就整理」：不等装满。
    const asked = input.guards.control.takeCompactionRequest();
    let mayRelease = true;
    // 一段摘要或「现在的情况」的来源收回了：先补上再发。补不成就照现在这样发，等下一次压缩，不每一步都再试。
    const mend = !full && !asked && state.mendGivenUp !== true && input.guards.compactor?.segments !== undefined && isTorn(history);
    if (full || asked || mend) {
      const compacted = await compactOnce(!full, false, mend);
      state.mendGivenUp = isTorn(history);
      if (compacted.status === "cancelled") {
        concludeHalt(turnState.pending, false);
        return;
      }
      if (compacted.status === "failed") {
        if (stopIfHalted(turnState.pending, false)) {
          return;
        }
        // 只是摘要坏了、原来的放得下，就用原来的接着跑（`compaction-failed` 已发），再攒一个 `compactAboveTokens` 后再压；
        // 放不下就丢掉旧内容接着跑。调用方明说 `false` 才当场失败；记忆复核被拒照旧失败（`C-09`）。
        const goesOn = compacted.summaryOnly && (!full || (input.guards.continueWhenCompactionFails !== false &&
          (visibleTokens() <= windowTokens || await release() === "released")));
        if (!goesOn) {
          if (!stopIfHalted(turnState.pending, false)) done({ type: "failed", error: compacted.error });
          return;
        }
        if (visibleTokens() >= (aboveTokens ?? windowTokens)) state.compactedContextTokens = visibleTokens();
      }
      if (compacted.status === "skipped") mayRelease = !compacted.blocked;
      // Asked for and nothing came of it. A summary that turned out no shorter has said so already.
      if (asked && (compacted.status === "referenced" || compacted.status === "skipped") && !compacted.reported) {
        input.run.emit({ type: "compaction-skipped" });
      }
    }
    // 压缩是异步的：摘要在飞时请求的暂停/取消/转向，在发出之前生效。
    for (;;) {
      if (!(await applyModelBoundary())) {
        concludeHalt(turnState.pending, false);
        return;
      }
      if (await refreshObservations(input, history)) state.compactionEpoch += 1;
      // 写摘要的这几秒里记忆也会变：改过、停用、删掉的，连同用到它的摘要一起拿掉再发，和两次请求之间一样。
      if (await refreshMemoryHistory(input, history)) state.compactionEpoch += 1;
      await refreshThinking();
      if (!mayRelease || visibleTokens() <= windowTokens) break;
      const released = await release();
      if (released === "cancelled") {
        concludeHalt(turnState.pending, false);
        return;
      }
      if (released === "kept") break;
    }
    // 收不动了还放不下：先放下前几跑想过的，再说放不下。没装摘要器的会话不会因为带着它们就做不下去。
    if (visibleTokens() > windowTokens) letEarlierThinkingGo();
    assertWindowFits({
      prefix: prefix(),
      history: sentHistoryOf(history, input.guards.microCompaction),
      windowTokens,
      tools: input.recipe.toolSpecs(),
      counter: input.guards.tokenCounter,
    });
    input.run.usage.assertCanDispatch();
    budget.turnStarted();
    budget.assertCanDispatch(await input.run.now());
  } catch (error) {
    if (stopIfHalted(turnState.pending, false)) return;
    done({ type: "failed", error: errorFromUnknown(error) });
    return;
  }
  return bound;
}

/**
 * **这一轮流进来的事件怎么收**：正文累加、工具调用入列、用量和停止原因记下、失败先攥着，其余照原样转发。
 * 流里一条读调用拼完整，就判断能否提前开跑（见 `startEarly`）。
 *
 * 回调绑在**这一轮**的 `turnState` 上——迟到的帧只会写到它所属那一轮。
 */
function createParserEmit(scope: LoopScope, turnState: TurnState, emit: (event: ModelEvent) => void): (event: ModelEvent) => void {
  const { input, state } = scope;
  /**
   * 流里刚拼完整的一条调用，能不能现在就开跑。
   *
   * 判据和流后补跑同一份（`startAhead`），只提前跑开头连续的可并发读调用。前面有一条没提前，后面的也不
   * 提前，顺序是合同的一部分，一条读可能依赖前面那条写；同时最多池宽那么多条；名单、预算、取消和原路同一份判据，
   * 核不过就不提前，留给原路照常报错。流里多出这两条：登记明说不提前的不提前，人打断了也不提前。结果先攥着，
   * 流结束后按原顺序消费——外面看到的顺序一个字不变，变的只有等待时间。
   */
  const startEarly = (call: ToolCall): void => {
    // 登记明说不提前的不提前：它依赖「这段回复已被留下」（例如要核读到），流还没结束时这一条还没成立。
    if (input.work.invoker.registrationOf?.(call.name)?.startsEarly === false) return;
    if (input.guards.control.shouldInterrupt()) return;
    /*
     * 这条调用是哪一次模型调用的回复里长出来的：此刻在飞的那次请求。
     *
     * 能提前开跑说明这次请求已经收到过字节（解析器是在 `onFrame` 里喂的，先记了 `frameBytes`），而收到过字节就
     * 不许重发、不许换目标，所以这个句柄就是之后记 `usage-recorded.callId` 的那一个。
     * 不能等 `turnState.callId`：那一格要到这次调用整个成功之后才写，提前开跑的这一刻还是空的。
     */
    startAhead(scope, turnState, turnState.pending.indexOf(call), 0, state.liveHandle?.id);
  };
  return event => {
    if (event.type === "tool-call") {
      turnState.pending.push(event.call);
      // 先入账再调用。
      emit(event);
      startEarly(event.call);
      return;
    }
    // 推理和未知帧照常发出，但绝不拼进下一轮的可见正文。
    if (event.type === "text-delta") turnState.turnText += event.text;
    emit(event);
  };
}

function microCompactionCutKey(
  rawHistory: readonly AgentHistoryRecord[],
  sentHistory: readonly AgentHistoryRecord[],
): string {
  if (sentHistory === rawHistory) return "none";
  const compacted: number[] = [];
  for (let i = 0; i < sentHistory.length; i += 1) {
    if (sentHistory[i] !== rawHistory[i]) compacted.push(i);
  }
  return compacted.length === 0 ? "none" : compacted.join(",");
}

/** Freeze one target's prompt and final transcript together before creating any request handle. */
function prepareTargetRequest(
  scope: LoopScope,
  target: ModelTarget,
  history: readonly AgentHistoryRecord[],
  images: ReadonlyMap<AgentHistoryRecord | string, WindowPicture>,
  bound: BoundAttachments,
  emit: (event: ModelEvent) => void,
  turnState: TurnState,
) {
  const { input, state } = scope;
  const adapter = input.wire.selectAdapter(target.protocol);
  const { prompt, tools, listedTools, offered, observation, messages, transcript, declarations } = projectDialogue(
    input, target, adapter, history, images);
  turnState.offered = offered;
  const { prefixHash, toolsHash: toolsFingerprint } = observation;
  const cutKey = microCompactionCutKey(scope.history, history);
  const sending = [
    target.protocol,
    target.endpoint,
    target.model,
    prefixHash,
    toolsFingerprint,
    state.compactionEpoch,
    cutKey,
  ].join("|");
  const cache = decidePromptCache({
    state: { mode: input.recipe.start.promptCache ?? "off", fingerprint: state.lastSent },
    fingerprint: sending,
    providerSupports: adapter.supportsPromptCache,
  });
  // 旋钮不支持或体积超限也在这一步失败——**出网次数为零**。
  // 来自 `config.model` 的默认档（`reasoningEffort` / `maxOutputTokens` / `includeUsage`）按每个实际命中的
  // target 协议判定，避免跨协议 fallback / switchModel 误伤不支持该旋钮的目标，或漏带目标协议支持的默认档。
  const rawDefaults = (
    input.recipe.start as { readonly [AGENT_MODEL_PARAM_DEFAULTS]?: ModelParamDefaults }
  )[AGENT_MODEL_PARAM_DEFAULTS];
  const targetDefaults: Record<string, unknown> = {};
  if (rawDefaults !== undefined) {
    if (rawDefaults.reasoningEffort !== undefined && adapter.supports.includes("reasoningEffort")) {
      targetDefaults.reasoningEffort = rawDefaults.reasoningEffort;
    }
    if (rawDefaults.maxOutputTokens !== undefined && adapter.supports.includes("maxOutputTokens")) {
      targetDefaults.maxOutputTokens = rawDefaults.maxOutputTokens;
    }
    if (rawDefaults.includeUsage !== undefined && adapter.supports.includes("includeUsage")) {
      targetDefaults.includeUsage = rawDefaults.includeUsage;
    }
  }
  if (
    targetDefaults.includeUsage === undefined &&
    input.recipe.defaultIncludeUsage !== undefined &&
    adapter.supports.includes("includeUsage")
  ) {
    targetDefaults.includeUsage = input.recipe.defaultIncludeUsage;
  }
  const params = withParamDefaults(targetDefaults as ModelParamDefaults, paramsForTarget(input.recipe.start, target));
  const wired = prepareWire(adapter, {
    model: target.model,
    messages: prompt.messages,
    params,
    tools,
    listedTools,
    transcript,
    attachments: bound.wire,
    cache: { useCache: cache.useCache },
  }, emit);
  const previous = input.guards.compactor && input.recipe.start.promptCache !== "off"
    ? { target, transcript, declarations } : undefined;
  return { wired, sending, messages, observation, previous };
}

/** Agent owns the turn context and tool execution. Model owns all sends and their settlement. */
export async function callModel(scope: LoopScope, turnState: TurnState, bound: BoundAttachments): Promise<TurnStep> {
  const {
    input, state, budget, history, needsReconcile, runCancelled, done, abortLiveGeneration,
    emitUnexecuted, concludeHalt, stopIfHalted, applyModelBoundary, compactOnce, release, visibleTokens, windowTokens, dropAllThinking,
  } = scope;
  // 旧观察收成标记只发生在这一层：历史本身、事件账都一字不改。
  let sentHistory = sentHistoryOf(history, input.guards.microCompaction);
  /** 这一步窗口图的占位串和类型（按记录对象索引，防重复 `callId` 碰撞）。只服务这一次模型调用，不写进历史。 */
  const windowPlaceholders = new Map<AgentHistoryRecord, WindowPicture>();
  let windowSubstitutions: BoundAttachments["substitutions"] = [];
  try {
    const pictured: { record: AgentHistoryRecord; ref: NonNullable<(typeof sentHistory)[number]["imageRef"]> }[] = [];
    for (const record of sentHistory) {
      if (record.kind === "tool-result" && record.imageRef !== undefined) {
        pictured.push({ record, ref: record.imageRef });
      }
    }
    if (pictured.length > 0) {
      // 和开头的附件分开绑：两次随机段不同，占位串不会撞车。
      const embedded = input.work.bindAttachments(
        pictured.map((one) => ({ ref: one.ref, as: "original" as const })),
        (await input.run.now()).wallTimeMs,
      );
      if (embedded.wire.length !== pictured.length) {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "Could not bind the tool result image to this model request.",
        );
      }
      for (const [index, one] of pictured.entries()) {
        const placeholder = embedded.wire[index]?.placeholder;
        // 图的类型是暂存时按字节认出来记在资源上的那一个；不是窗口图认得的三种之一就不发。
        const mediaType = windowPictureMediaType(embedded.wire[index]?.mediaType);
        if (placeholder === undefined || mediaType === undefined || windowPlaceholders.has(one.record)) {
          throw createPrologueError(
            "RESOURCE_NOT_PUBLISHED",
            "Could not bind the tool result image to this model request.",
          );
        }
        windowPlaceholders.set(one.record, { placeholder, mediaType });
      }
      windowSubstitutions = embedded.substitutions;
    }
  } catch (error) {
    done({ type: "failed", error: errorFromUnknown(error) });
    return "end";
  }
  const attachments = windowSubstitutions.length
    ? [...bound.substitutions, ...windowSubstitutions] : bound.substitutions;
  state.generationInterrupted = false;
  let thinkingLost = false, thinkingSent = false, textLost = false;
  const result = await sendModelAttempts({
    start: input.recipe.start, primary: state.currentTarget, host: input.wire.host,
    retry: { policy: input.wire.retry, random: input.wire.random }, answers: input.wire.answers,
    budget, usage: input.run.usage, now: input.run.now, emit: input.run.emit,
    cancelled: () => runCancelled() || needsReconcile() || state.generationInterrupted,
    signal: input.run.signal, subscribe: wake => input.guards.control.subscribe(wake),
    setHandle(handle) {
      state.liveHandle = handle;
      input.run.setHandleId(handle?.id);
      if (handle) abortLiveGeneration();
    },
    afterFrame: abortLiveGeneration,
    prepare(target, emit) {
      if (forgetForeignState(history, target)) sentHistory = sentHistoryOf(history, input.guards.microCompaction);
      // A signed thought holds only behind what it was signed behind. Once anything in front of it has moved, it is left out.
      if (target.protocol === "anthropic-compatible") {
        const fronts = frontsOf(input, target, input.wire.selectAdapter(target.protocol), sentHistory);
        turnState.front = fronts.at(-1)!;
        if (leaveUnbound(history, fronts)) sentHistory = sentHistoryOf(history, input.guards.microCompaction);
      }
      thinkingSent = sentHistory.some(thoughtOver);
      const thinking = thinkingSent ? scope.thinking : undefined;
      const prepared = prepareTargetRequest(scope, target, sentHistory, windowPlaceholders, bound,
        createParserEmit(scope, turnState, emit), turnState);
      turnState.wired = prepared.wired;
      const skills = sentHistory.flatMap(record => record.skillAccess ? [record.skillAccess] : []);
      const sources = [...new Set(sentHistory.flatMap(record => record.observationIds ?? []))];
      return {
        wired: prepared.wired, attachments,
        prepareNetwork: request => input.wire.host.prepareModelNetwork(request, {
          messages: prepared.messages, target: { protocol: target.protocol, model: target.model },
          observation: prepared.observation,
        }),
        beforeDispatch: async () => {
          const now = (await input.run.now()).wallTimeMs;
          return () => {
            if (!skills.every(available => available())) {
              throw createPrologueError("SKILL_NOT_FOUND", "A skill was withdrawn before dispatch.");
            }
            const may = input.work.canUseObservation as typeof input.work.canUseObservation & { readonly [isToldText]?: (id: string) => boolean };
            const gone = may ? sources.filter(id => !may(id, now)) : [];
            if (gone.length > 0) {
              // Whatever else went with it reads as withdrawn in the next one, as it does between two requests.
              textLost = gone.some(id => may?.[isToldText]?.(id) === true);
              throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn before dispatch.");
            }
            if (thinking?.lost(now)) {
              thinkingLost = true;
              throw createPrologueError("RESOURCE_NOT_PUBLISHED", "Something shown earlier was withdrawn before dispatch.");
            }
            // What has no row of its own to leave, a picture or a text lent to this Run, ends it here as it does while a request is prepared.
            input.work.bindAttachments(input.recipe.start.attachments ?? [], now);
          };
        },
        onDispatched() {
          state.lastSent = prepared.sending;
          state.lastDispatch = prepared.previous;
          for (const record of history) Object.assign(record, { sent: true });
          // Only the dispatched target counts. A summary, dropped record, compacted observation or
          // a handle cancelled before dispatch cannot consume the Session's unread notices.
          for (const [index, record] of sentHistory.entries()) {
            if (record.kind === "tool-result" && history[index] !== record) {
              const original = history[index]?.[dispatchReceipt];
              if (original?.acknowledge) delete original.acknowledge;
              continue;
            }
            const receipt = record[dispatchReceipt];
            if (!receipt?.acknowledge) continue;
            const acknowledge = receipt.acknowledge;
            delete receipt.acknowledge;
            acknowledge();
          }
        },
      };
    },
  });
  if (stopIfHalted(turnState.pending, false)) return "end";
  if (state.generationInterrupted) {
    turnState.interrupted = true;
    return "proceed";
  }
  const { terminal } = result;
  if (terminal.type === "cancelled") {
    concludeHalt(turnState.pending, false);
    return "end";
  }
  if (terminal.type === "tripped") {
    scope.trip(terminal.stage, { kind: terminal.railFailed ? "failed" : "tripped", rail: terminal.rail, why: terminal.why });
    return "end";
  }
  // The provider answered nothing but 400: the reasoning may no longer fit what is around it in some way not seen from here.
  const refused = terminal.type === "failed" && thinkingSent && result.noAnswerBytes && terminal.error.status === 400 && !isContextOverflow(terminal.error);
  if (refused) dropAllThinking();
  if (terminal.type === "failed" && (thinkingLost || textLost || refused)) {
    // Write the request again, without the reasoning, or without the text that was taken back: the next one carries none of it, so
    // this happens once for each. The turn produced nothing and is not counted.
    state.turn -= 1;
    budget.turnResampled();
    return "next";
  }
  if (terminal.type === "failed") {
    // Retry an overflow at most twice per actual model turn, with less each time. A resampled request keeps its turn number.
    if (state.overflowRetriedTurn !== state.turn) state.overflowRetries = 0;
    if (state.overflowRetries < 2 && result.noAnswerBytes && isContextOverflow(terminal.error)) {
      state.overflowRetriedTurn = state.turn;
      state.overflowRetries += 1;
      // 窗口的数不可信了：压不动，或压过还说放不下，就按刚才送出去的那一份往下收。
      const sent = Math.min(windowTokens, visibleTokens());
      const compacted = state.overflowRetries === 1 ? await compactOnce(true, true) : { status: "skipped" as const, blocked: undefined };
      const releasable = (compacted.status === "skipped" && !compacted.blocked) || (compacted.status === "failed" && compacted.summaryOnly);
      let shorter = compacted.status === "compacted" || compacted.status === "referenced";
      if (releasable) {
        try { shorter = await release(Math.floor(sent * OVERFLOW_ROOM)) === "released"; } catch (error) {
          done({ type: "failed", error: errorFromUnknown(error) });
          return "end";
        }
      }
      if (shorter) {
        if (!(await applyModelBoundary())) {
          concludeHalt(turnState.pending, false);
          return "end";
        }
        // 不扣轮次：这一轮什么也没产出。
        state.turn -= 1;
        budget.turnResampled();
        return "next";
      }
      if (compacted.status === "cancelled") {
        concludeHalt(turnState.pending, false);
        return "end";
      }
      if (compacted.status === "failed") {
        if (stopIfHalted(turnState.pending, false)) {
          return "end";
        }
        if (turnState.pending.length > 0) emitUnexecuted(turnState.pending, "interrupted", false);
        done({ type: "failed", error: compacted.error });
        return "end";
      }
    }
    turnState.failure = terminal;
  } else {
    turnState.lastStop = terminal.stopReason;
    turnState.usedTarget = result.target;
    turnState.callId = result.callId;
  }
  return "proceed";
}
