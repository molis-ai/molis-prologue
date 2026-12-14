/**
 * **一次模型调用**：发出前的检查（`prepareModelCall`）、逐个目标逐次尝试地发出去（`callModel`），
 * 以及流解析器的回调和退避的几个小函数。
 *
 * 阶段之间只传两样东西：作用域 `scope`（这一跑的账与规则）和这一轮自己的状态 `turnState`。
 */

import {
  armBoundedTimeout,
  createPrologueError,
  errorFromUnknown,
  type RandomSource,
} from "../../kernel/core/index.js";
import type { ModelNetworkHandle, ModelNetworkPort } from "../../host/core/index.js";
import {
  canSendAgain,
  DEFAULT_MODEL_TIMEOUT_MS,
  decidePromptCache,
  decideRetry,
  dispatchedUsage,
  Utf8ByteCounter,
  mergeUsageSnapshot,
  paramsForTarget,
  prepareWire,
  withParamDefaults,
  type ModelEvent,
  type ModelParamDefaults,
  type ModelTarget,
  type RetryPolicy,
  type RetrySignal,
  type ToolCall,
} from "../../model/core/index.js";
import { isContextOverflow, type MemoryMessageProjection } from "../../context/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import {
  assertWindowFits, dispatchReceipt,
  forgetForeignState,
  runtimePromptRecord,
  type AgentHistoryRecord,
  type WindowPicture,
} from "./compaction-history.js";
import { windowPictureMediaType } from "../../tool/core/index.js";
import { startAhead } from "./loop-concurrency.js";
import { repeatNoticeText } from "./repeat-notice.js";
import { sentHistoryOf, type LoopScope, type TurnState, type TurnStep } from "./loop-state.js";
import { projectDialogue, type PreviousDispatch } from "./model-dialogue.js";
import type { ModelRequestObservationContext } from "./loop-contract.js";
import type { AgentControl } from "./control.js";

import { keyFor, refreshMemoryHistory, refreshObservations } from "./loop-boundary.js";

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
    prefix, visibleTokens, applyModelBoundary, compactOnce,
  } = scope;
  // 准备阶段也在保护里。循环里抛出来没人接的话，Run 会停在半路——
  // 既没结束也没失败，和单次调用那边是同一个坑。
  let bound: BoundAttachments;
  try {
    if (await refreshObservations(input, history)) state.compactionEpoch += 1;
    if (await refreshMemoryHistory(input, history)) {
      state.compactionEpoch += 1;
    }
    // 附件走和单次调用**同一道门**。循环里另开一条路就等于给自己留了
    // 个绕过核对的暗门——第一轮过了不代表后面每一轮都过，中途被撤或
    // 过期要立刻生效。
    bound = input.work.bindAttachments(
      input.recipe.start.attachments ?? [],
      (await input.run.now()).wallTimeMs,
    );
    /*
     * 重复到阈值：**只提醒，不停。** 下一次请求带一句中立的事实（运行时身份，只这一次，不进历史），
     * 再发一条非终态事件让 App 能温和地提醒人；停不停由模型和人决定。
     */
    const notice = repeats.take();
    if (notice !== undefined) {
      state.repeatNote = runtimePromptRecord(repeatNoticeText(notice), "runtime:repeat-notice");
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
    if (
      aboveTokens !== undefined &&
      visibleTokens() >= Math.min(windowTokens, state.compactedContextTokens + aboveTokens)
    ) {
      const compacted = await compactOnce();
      if (compacted.status === "cancelled") {
        concludeHalt(turnState.pending, false);
        return;
      }
      if (compacted.status === "failed") {
        if (stopIfHalted(turnState.pending, false)) {
          return;
        }
        // 压是为了省窗口，不是窗口已经放不下：只是摘要坏了、原来的放得下，就用原来的接着跑（`compaction-failed` 已发），
        // 再攒一个 `compactAboveTokens` 后再压。调用方明说 `false` 才当场失败；记忆复核被拒照旧失败（`C-09`）。
        let fits = false;
        if (compacted.summaryOnly && input.guards.continueWhenCompactionFails !== false) {
          try {
            const visible = sentHistoryOf(history, input.guards.microCompaction);
            assertWindowFits({ prefix: prefix(), note: state.repeatNote, history: visible, windowTokens, tools: input.recipe.toolSpecs(), counter: input.guards.tokenCounter });
            fits = true;
          } catch { /* 放不下：照旧失败 */ }
        }
        if (!fits) {
          done({ type: "failed", error: compacted.error });
          return;
        }
        state.compactedContextTokens = visibleTokens();
      }
    }
    // 压缩是异步的：摘要在飞时请求的暂停/取消/转向，在发出之前生效。
    if (!(await applyModelBoundary())) {
      concludeHalt(turnState.pending, false);
      return;
    }
    if (await refreshObservations(input, history)) state.compactionEpoch += 1;
    assertWindowFits({
      prefix: prefix(),
      note: state.repeatNote,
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
 * 流里一条只读调用拼完整，就在流还没结束时提前开跑（见 `startEarly`）。
 *
 * 回调绑在**这一轮**的 `turnState` 上——迟到的帧只会写到它所属那一轮。
 */
function createParserEmit(scope: LoopScope, turnState: TurnState): (event: ModelEvent) => void {
  const { input, state, needsReconcile, runCancelled } = scope;
  /**
   * 流里刚拼完整的一条调用，能不能现在就开跑。
   *
   * 判据和流后补跑同一份（`startAhead`）：只对只读且幂等的、连着的这一批的前缀——前面有一条没提前，后面的也不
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
     * 不许重发、不许换目标（`readRetrySignal` 的第一道闸），所以这个句柄就是之后记 `usage-recorded.callId` 的那一个。
     * 不能等 `turnState.callId`：那一格要到这次调用整个成功之后才写，提前开跑的这一刻还是空的。
     */
    startAhead(scope, turnState, turnState.pending.indexOf(call), 0, state.liveHandle?.id);
  };
  const parserEmit = (event: ModelEvent): void => {
    if (event.type === "completed") {
      turnState.lastStop = event.stopReason;
    }
    if (event.type === "usage") {
      turnState.reportedUsage = mergeUsageSnapshot(turnState.reportedUsage, event.receipt);
    }
    /*
     * 解析器自己发的终态**也要写回控制面**。
     *
     * 它是另一条出口：流坏了、对方拒答、内容被过滤，这几种都由
     * 解析器直接发 `failed`，不经过循环里那几处 `done`。漏了这一条，
     * 恰恰是最该看见「失败了」的几种情况下界面还显示「在跑」。
     */
    if (event.type === "cancelled") {
      if (needsReconcile()) {
        return;
      }
      if (runCancelled()) {
        input.guards.control.settle(
          input.guards.control.state === "stopped" ? "stopped" : "cancelled",
        );
      }
      return;
    }
    if (event.type === "failed") {
      if (needsReconcile()) {
        return;
      }
      // 先结清当前调用，再将失败同步给控制面和 Run 事件账。
      turnState.failure = event;
      return;
    }
    if (event.type === "tool-call") {
      turnState.pending.push(event.call);
      // **先入账再调用。**
      input.run.emit({ type: "tool-call", call: event.call });
      startEarly(event.call);
      return;
    }
    if (event.type === "text-delta") {
      turnState.turnText += event.text;
      input.run.emit(event);
      return;
    }
    /*
     * 推理和未知帧**照原样转发出去，但不进 `turnText`**。
     *
     * 两件事各有理由：
     *   · 不转发的话，Agent 这条路上它们就消失了——单次调用看得见、
     *     循环里看不见，同一条协议在两条路上说的话就不一样了。
     *   · 不进 `turnText` 是因为 `turnText` 会作为「这一轮说了什么」
     *     回到下一轮的历史里。**推理进了历史，换一个协议续跑时就会
     *     被当成对方的原生推理送回去**——那是拿 A 模型的思考冒充 B
     *     模型的。未知帧同理：没读懂的东西不该变成模型说过的话。
     */
    if (
      event.type === "tool-generation" ||
      event.type === "model-reported" ||
      event.type === "reasoning-delta" ||
      event.type === "unknown" ||
      // 用量也照原样转发：**不转发的话「这次花了多少」在 Agent
      // 这条路上就看不见**，而单次调用那边看得见——同一条协议在
      // 两条路上说的话就不一样了。
      event.type === "usage"
    ) {
      input.run.emit(event);
      return;
    }
  };

  return parserEmit;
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
    input, target, adapter, state.repeatNote ? [...history, state.repeatNote] : history, images);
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

/**
 * **一次模型调用**：主目标排头、备选跟在后面，每个目标内部带重试；中间穿着前缀指纹、提示缓存、
 * 对方报窗口溢出时压一次再续、被人打断，以及「停下来等人」。
 *
 * 这是**一个不可分的算法**——依次试每个目标，放弃这个目标、换下一个靠 `break targets` / `continue targets`
 * 表达，拆开会把这条控制流打散成几个互相回调的函数。可命名的子步骤（`readRetrySignal`、`planWait`、
 * `sleepUnlessCancelled`）已经各自成名。
 *
 * 结果写在 `turnState` 里（`wired` / `usedTarget` / `interrupted` / 正文 / 工具调用 / 失败）；返回值只说这一轮
 * 接着怎么走。
 */
export async function callModel(scope: LoopScope, turnState: TurnState, bound: BoundAttachments): Promise<TurnStep> {
  const {
    input, state, budget, history, needsReconcile, runCancelled, done, abortLiveGeneration,
    emitUnexecuted, concludeHalt, stopIfHalted, applyModelBoundary, compactOnce,
  } = scope;
  const parserEmit = createParserEmit(scope, turnState);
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
  /*
   * 主目标排头，备选跟在后面。**没配备选就只有一个目标**，这条链一次也不会往下走——「默认关」就是这么落的。
   */
  const targets: readonly ModelTarget[] = [
    state.currentTarget,
    ...(input.recipe.start.fallback ?? []),
  ];
  const callTimeoutMs = input.recipe.start.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  targets: for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index] as ModelTarget;
    /*
     * **每换一个目标就重新走一遍准备**：换协议要换 adapter，换模型
     * 要换请求体。沿用上一个目标的请求体就是拿 A 的线发给 B。
     */
    let previous: PreviousDispatch | undefined;
    let messages: readonly MemoryMessageProjection[], observation: ModelRequestObservationContext, preparedSending: string;
    try {
      // 备选是另一笔调用；前一个目标已记账时，仍须在派出前服从预算。
      input.run.usage.assertCanDispatch();
      budget.assertCanDispatch(await input.run.now());
      if (forgetForeignState(history, target)) sentHistory = sentHistoryOf(history, input.guards.microCompaction);
      const prepared = prepareTargetRequest(scope, target, sentHistory, windowPlaceholders, bound, parserEmit, turnState);
      turnState.wired = prepared.wired;
      previous = prepared.previous;
      messages = prepared.messages; observation = prepared.observation; preparedSending = prepared.sending;
    } catch (error) {
      done({ type: "failed", error: errorFromUnknown(error) });
      return "end";
    }
    const ready = turnState.wired;
    const callStartedMs = (await input.run.now()).monotonicMs;
    for (let attempt = 1; ; attempt += 1) {
      let handle: ModelNetworkHandle | undefined;
      /** 这一次收到过多少字节。**收到过就不许重发也不许换目标**。 */
      const frames = new Utf8ByteCounter();
      state.generationInterrupted = false;
      let outcome: "completed" | "cancelled" | undefined;
      turnState.reportedUsage = undefined;
      let confirmed = false;
      const confirmDispatch = () => {
        if (confirmed) return;
        confirmed = true;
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
      };
      let recorded = false;
      const recordUsage = async (): Promise<void> => {
        if (handle === undefined || recorded) return;
        recorded = true;
        confirmDispatch();
        const raw = dispatchedUsage(turnState.reportedUsage, ready.body.byteLength, frames.bytes);
        const atMs = await input.run.now().then(now => now.wallTimeMs, () => undefined);
        const receipt = input.run.usage.record(raw, atMs, target);
        budget.record(receipt);
        input.run.emit({ type: "usage-recorded", callId: handle.id, receipt });
      };
      /*
       * 这个目标用哪把钥匙（C-02）：自己的；没有就只在和开始那个目标同一来源时沿用开始那把；来源不同就不带钥匙，
       * 按 `none` 发——只有 App 放行的回环或点了名的主机收，别的 Host 在准备时就拒、出网零次。
       */
      const { credentialRef, withheld } = keyFor(target, input.recipe.start);
      try {
        if (attempt > 1) {
          input.run.usage.assertCanDispatch();
          budget.assertCanDispatch(await input.run.now());
        }
        handle = await input.wire.host.prepareModelNetwork({
          channel: "model",
          endpoint: target.endpoint,
          ...(credentialRef === undefined ? {} : { credentialRef }),
          body: ready.body,
          attachments:
            windowSubstitutions.length === 0
              ? bound.substitutions
              : [...bound.substitutions, ...windowSubstitutions],
          timeoutMs: callTimeoutMs,
          authScheme: credentialRef === undefined ? "none" : ready.authScheme,
          extraHeaders: ready.extraHeaders,
        }, { messages, target: { protocol: target.protocol, model: target.model }, observation });
        state.liveHandle = handle;
        input.run.setHandleId(handle.id);
        abortLiveGeneration();
        if (stopIfHalted(turnState.pending, false)) {
          await input.wire.host.cancelModelNetwork(handle);
          return "end";
        }
        if (!state.generationInterrupted) {
          const skills = sentHistory.flatMap(record => record.skillAccess ? [record.skillAccess] : []);
          const sources = [...new Set(sentHistory.flatMap(record => record.observationIds ?? []))];
          outcome = await input.wire.host.executeModelNetwork({
            handle,
            ...((skills.length || sources.length) && { beforeDispatch: async () => {
              const now = sources.length ? (await input.run.now()).wallTimeMs : 0;
              return () => {
                if (!skills.every(available => available())) {
                  throw createPrologueError("SKILL_NOT_FOUND", "A skill was withdrawn before dispatch.");
                }
                if (input.work.canUseObservation && !sources.every(id => input.work.canUseObservation!(id, now))) {
                  throw createPrologueError("RESOURCE_NOT_PUBLISHED", "An observation was withdrawn before dispatch.");
                }
              };
            } }),
            onFrame: (chunk) => {
              if (chunk.length && !frames.bytes) confirmDispatch();
              frames.push(chunk);
              ready.parser.push(chunk);
              abortLiveGeneration();
            },
          });
          ready.parser.finish(outcome);
          if (outcome === "completed" || frames.bytes > 0 || (await input.wire.host.inspectModelNetwork(handle)).dispatched) {
            state.lastSent = preparedSending;
            state.lastDispatch = previous;
            await recordUsage();
          }
        } else {
          await input.wire.host.cancelModelNetwork(handle);
        }
        if (stopIfHalted(turnState.pending, false)) {
          return "end";
        }
        if (state.generationInterrupted) {
          turnState.interrupted = true;
          break targets;
        }
        if (outcome === "cancelled") {
          concludeHalt(turnState.pending, false);
          return "end";
        }
        turnState.usedTarget = target;
        turnState.callId = handle.id;
        state.repeatNote = undefined; // 带着重复提醒的那次请求发成了：提醒只给这一次。
        break targets;
      } catch (error) {
        if (frames.bytes > 0 && (runCancelled() || state.generationInterrupted || needsReconcile())) {
          ready.parser.finish("cancelled");
        }
        const signal = await readRetrySignal(input.wire.host, handle, frames.bytes);
        // Settle this handle once before any retry, fallback, overflow recovery or terminal path.
        if (frames.bytes > 0 || signal?.dispatched) {
          state.lastSent = preparedSending;
          state.lastDispatch = previous;
          await recordUsage();
        }
        if (stopIfHalted(turnState.pending, false)) {
          return "end";
        }
        if (state.generationInterrupted) {
          turnState.interrupted = true;
          break targets;
        }
        /*
         * 准备阶段就被拒、不带钥匙的那一种（Host 只收放行的回环或点了名的主机）：钥匙是这一跑**没送过去**的
         * （C-02，来源不同），照实说为什么，不让它看起来像一次说不清的出网失败。别的码原样交回。
         */
        const prepareRefusal = handle === undefined ? errorFromUnknown(error) : undefined;
        const keylessRefused = prepareRefusal !== undefined && credentialRef === undefined && prepareRefusal.code === "MODEL_NETWORK_FAILED";
        if (keylessRefused && withheld) {
          error = createPrologueError(
            "MODEL_NETWORK_FAILED",
            `"${target.model}" has no key of its own, and this run's key is only sent to the endpoint it started with; ` +
              "this target does not take keyless calls, so nothing was sent. Give this target its own credentialRef.",
          );
        }
        const refused = errorFromUnknown(error);
        if (isLocalModelRejection(refused.code)) {
          if (turnState.pending.length > 0) emitUnexecuted(turnState.pending, "interrupted", false);
          done({ type: "failed", error: refused });
          return "end";
        }
        /*
         * 准备时就被拒、再发一次也不会变的（地址闸、通道没放行、不带钥匙又不是放行的目标）：不等不重试，直接换备选或收尾。
         */
        const cannotChange = keylessRefused || refused.code === "MODEL_NOT_FOUND"
          || (prepareRefusal !== undefined && (prepareRefusal.code === "NETWORK_TARGET_DENIED" || prepareRefusal.code === "NETWORK_CHANNEL_DENIED"));
        const waitMs =
          signal === undefined || cannotChange
            ? undefined
            : planWait({
                attempt,
                policy: input.wire.retry,
                random: input.wire.random,
                signal,
                remainingMs: callTimeoutMs - ((await input.run.now()).monotonicMs - callStartedMs),
              });
        if (waitMs !== undefined && signal !== undefined) {
          try {
            input.run.usage.assertCanDispatch();
            budget.assertCanDispatch(await input.run.now());
          } catch (exhausted) {
            if (!stopIfHalted(turnState.pending, false)) done({ type: "failed", error: errorFromUnknown(exhausted) });
            return "end";
          }
          await waitAnnounced(input.run, { model: target.model, attempt, waitMs, signal, error }, runCancelled, input.guards.control);
          if (stopIfHalted(turnState.pending, false)) {
            return "end";
          }
          continue;
        }
        const next = targets[index + 1];
        /*
         * 这个目标不再试了。还有备选、而且这一次**还动得**（见
         * `readRetrySignal`），就换下一个——换目标是**新的一次调用**：
         * 新请求体、新回执、新用量条目，不是这一次的续跑。
         *
         * App 拒绝派出的不换：拒的是这一跑的授权，不是这个目标，换了也一样被拒。
         */
        if (next !== undefined && signal !== undefined && canSendAgain(signal) && errorFromUnknown(error).code !== "EFFECT_NOT_AUTHORIZED") {
          input.run.emit({
            type: "fallback",
            from: target.model,
            to: next.model,
            why: errorFromUnknown(error).safeMessage,
          });
          continue targets;
        }
        // Retry overflow once per actual model turn. A resampled request keeps its turn number.
        if (state.overflowRetriedTurn !== state.turn && isContextOverflow(errorFromUnknown(error))) {
          state.overflowRetriedTurn = state.turn;
          const compacted = await compactOnce(true);
          if (compacted.status === "compacted" || compacted.status === "referenced") {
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
        ready.parser.fail(mapNetworkError(error));
        break targets;
      } finally {
        state.liveHandle = undefined;
        input.run.setHandleId(undefined);
      }
    }
  }
  return "proceed";
}

function mapNetworkError(error: unknown): import("../../kernel/core/index.js").PrologueError {
  const mapped = errorFromUnknown(error);
  if (
    mapped.code === "CANCELLED" ||
    mapped.code === "MODEL_HTTP_ERROR" ||
    mapped.code === "MODEL_NOT_FOUND" ||
    mapped.code === "MODEL_NETWORK_FAILED" ||
    mapped.code === "MODEL_BUDGET_EXCEEDED" ||
    mapped.code === "AGENT_BUDGET_EXCEEDED" ||
    // App 在派出前拒绝：什么都没发出去，不是网络问题。
    mapped.code === "EFFECT_NOT_AUTHORIZED" ||
    // Run 已携带的记忆在实际派发前失效：保留领域拒绝，不报告网络故障。
    mapped.code === "MEMORY_SCOPE_DENIED" ||
    mapped.code === "MEMORY_NOT_ACCEPTED"
  ) {
    return mapped;
  }
  return createPrologueError("MODEL_NETWORK_FAILED", mapped.safeMessage);
}

/** Local authorization and context gates reject this Run, not a Provider target. */
function isLocalModelRejection(code: string): boolean {
  return code.startsWith("MEMORY_") || code === "SOURCE_REVISION_REVOKED" || ["CONTEXT_BUDGET_EXCEEDED", "CONTEXT_SOURCE_MISSING", "STORAGE_CONFLICT",
    "EFFECT_NOT_AUTHORIZED", "SKILL_NOT_FOUND", "RESOURCE_NOT_PUBLISHED", "AGENT_BUDGET_EXCEEDED", "MODEL_BUDGET_EXCEEDED"].includes(code);
}

/**
 * 先说在等，再等：哪个模型、第几次、等多久、墙钟上几点再试、为什么（见 `retry-waiting`）。
 * 对方给的 `Retry-After` 可能是几分钟，不说的话人只看到一轮停在原地。
 */
async function waitAnnounced(
  run: LoopScope["input"]["run"],
  wait: { readonly model: string; readonly attempt: number; readonly waitMs: number; readonly signal: RetrySignal; readonly error: unknown },
  isCancelled: () => boolean,
  control: Pick<AgentControl, "subscribe">,
): Promise<void> {
  const failure = errorFromUnknown(wait.error);
  run.emit({
    type: "retry-waiting",
    model: wait.model,
    attempt: wait.attempt,
    waitMs: wait.waitMs,
    retryAtMs: (await run.now()).wallTimeMs + wait.waitMs,
    reason: failure.status === 429 ? "rate-limited" : wait.signal.dispatched ? "unavailable" : "not-sent",
    why: failure.safeMessage,
    ...(failure.status === undefined ? {} : { status: failure.status }),
  });
  await sleepUnlessCancelled(wait.waitMs, isCancelled, run.signal, control);
}

/**
 * 退避地等。**取消了就立刻醒**——对方给的 `Retry-After` 可能是五分钟，
 * 人按了停止还要再等五分钟才看到「已取消」，那和没取消没区别。
 *
 * **不轮询**：Run 的取消信号一到、或控制面一有变更（停止）就醒，醒了再问一次 `isCancelled`。
 * **不读钟**，按定时器自己数——Runtime 那口钟在测试里是虚拟的，不会自己往前走。
 */
function sleepUnlessCancelled(
  waitMs: number,
  isCancelled: () => boolean,
  signal: AbortSignal | undefined,
  control: Pick<AgentControl, "subscribe">,
): Promise<void> {
  if (waitMs <= 0 || isCancelled() || signal?.aborted === true) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let unsubscribe: (() => void) | undefined;
    const finish = (): void => {
      disarm();
      signal?.removeEventListener("abort", finish);
      unsubscribe?.();
      resolve();
    };
    const disarm = armBoundedTimeout(waitMs, finish);
    signal?.addEventListener("abort", finish, { once: true });
    unsubscribe = control.subscribe(() => {
      if (isCancelled()) finish();
    });
  });
}

/**
 * 这次失败之后，还能不能再动它。**返回 `undefined` 就是不能**——
 * 不重发，也不换目标。
 *
 * 一道闸：收到过字节的不能动。已经吐出去的 delta 收不回来，再发一次
 * 会让新的正文接在残段后面，拼成一个看起来完整、其实是两段拼的回答。
 */
async function readRetrySignal(
  host: ModelNetworkPort,
  handle: ModelNetworkHandle | undefined,
  frameBytes: number,
): Promise<RetrySignal | undefined> {
  if (frameBytes > 0) {
    return undefined;
  }
  if (handle === undefined) {
    /*
     * 准备阶段就挂了——**确定一个字节都没上线**。
     *
     * 这恰恰是该换备选的形状：主目标的地址被拒了、凭证不在了，换一个
     * 目标就好了。`retryable` 是「对方说的」，这里对方一个字都没说过，
     * 所以留 `false`；能不能动全靠 `dispatched: false`。
     */
    return { dispatched: false, retryable: false, retryAfterMs: undefined };
  }
  const inspected = await host.inspectModelNetwork(handle).catch(() => undefined);
  if (inspected === undefined) {
    return undefined;
  }
  return {
    dispatched: inspected.dispatched,
    retryable: inspected.retryable,
    retryAfterMs: inspected.retryAfterMs,
    ...(inspected.unanswered === true ? { unanswered: true } : {}),
  };
}

/**
 * 同一个目标要不要再发一次，等多久。返回 `undefined` 就是不发了。
 *
 * 预算不在这里问——每一轮开头已经问过一次，而失败的那次不记账，
 * 同一轮的两次尝试之间预算不会变。在这儿再问一遍是句永远为真的话。
 */
function planWait(input: {
  readonly attempt: number;
  readonly policy: RetryPolicy;
  readonly random: RandomSource;
  readonly signal: RetrySignal;
  readonly remainingMs: number;
}): number | undefined {
  const decision = decideRetry({
    attempt: input.attempt,
    policy: input.policy,
    signal: input.signal,
    random: input.random,
    remainingMs: input.remainingMs,
  });
  return decision.kind === "retry" ? decision.waitMs : undefined;
}
