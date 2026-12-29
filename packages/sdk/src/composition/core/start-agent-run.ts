import { watchSubagentAuthority } from "../../orchestration/core/index.js";
/**
 * **开始一次 Agent 运行。**
 *
 * 原来是 `createRuntime` 里那个对象字面量的一个成员，一个成员 1800 行、捕获 61 个外层局部变量——它不是「装配」，是一个完整的用例：
 * 冻这一轮的配方 → 装上下文 → 接工具 → 开跑 → 收尾。现在它是一条**编排**：
 *
 *  · 同步的几段各是一个具名函数（`agent-run-admission.ts` / `agent-run-recipe.ts` / `agent-run-collaborators.ts` / `agent-run-tool-runner.ts` / `agent-run-drive.ts`），
 *    读 `scope`（Runtime 的）和 `launch`（这一次的，见 `agent-run-launch.ts`），把自己算出来的放回 `launch`；
 *  · **所有 `await` 都留在这里**——历史、固定文本资料、幂等提交、召回的材料、钩子、打包、策略快照落盘、`startRun`。
 *    拆开之后每一步的先后和微任务次数都和原来一样；要是把带 `await` 的段也搬出去，每个函数边界都会多出一拍；
 *  · 会变的八样（当前 Run 的 id、角色、提示、取消 / 进度 / 事件出口、已提醒的检查数、找到过的工具）收在 `runCells` 里，
 *    不再是被闭包共享的局部变量。
 */

import { DEFAULT_MEMORY_POLICY_BUDGETS } from "../../memory/core/index.js";
import { copyContextOptions, createRunMemoryExpansion } from "../../agent/core/index.js";
import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { releaseSessionPackBinding } from "../../scenario-pack/core/index.js";
import type { ArtifactRegistry } from "../../artifact/core/index.js";
import { defaultExecutor, type Character, type FrozenCharacter } from "../../character/core/index.js";
import { bindMountedCitations, mountedSourceHits, type SourceCitation, type SourceRegistry } from "../../source/core/index.js";
import { historyForPack, historyWithCheckpoint, keepsHistory, untrustedCharLimit, type TrackedHistoryMessage } from "../../context/core/index.js";
import { freezeDynamicTools } from "../../tool/core/index.js";
import type { ChildRegistration } from "../../session/core/index.js";
import { sessionCommands, snapshotRunRequest, admitBoundRun, forkParentOf, openSessionCheckpoint, recordedConversation, writtenBy } from "../../session/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import { type ExactRef, createPrologueError, isPrologueError, mintRef, stableStringify } from "../../kernel/core/index.js";
import { findIdempotent, recordIdempotent, slotImpl } from "../../runtime/core/index.js";
import { agentStartKey, freezeStart, snapshotAgentRequest } from "../../agent/core/index.js";
import { assembleAgentContext, compactStoredHistory, namedSourceUsable, type FrozenStart, openThinking, heldByMounts, openingsTold, textsTold, readStandingMemory, tellOpening, type OpeningsTold, packToRecipeAndOpening, createSkillPreload, recordedOpening, withRunOpening, type SessionCompaction } from "../../agent/core/index.js";
import { verifyRequiredTextMaterials, readFrozenTextMaterials } from "../../agent/core/index.js";
import { freezePolicy } from "../../effect-policy/core/index.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";
import { admitAgentStart } from "./agent-run-admission.js";
import { chooseMemory, createRunMemoryContext, type RunMemoryBinding, type SelectedRunMemory } from "../../agent/core/index.js";
import type { MemoryModelOrigin } from "../../memory/core/index.js";
import { parkedRunCheck, unknownWritesCheck } from "../../orchestration/core/index.js";
import { bindAgentTools, freezeAgentRecipe, replayedMount } from "./agent-run-recipe.js";
import { observationBindings, outputStands, observationScopeOf, skillEntryOf, wireRunCollaborators } from "./agent-run-collaborators.js";
import { wireToolRunner } from "./agent-run-tool-runner.js";
import { driveAgentRun, watchAgentRun } from "./agent-run-drive.js";
import { resolveQueuedInputs } from "../../agent/core/index.js";
import { openCollaborationAttempt, settleCollaborationAttempt } from "../../orchestration/core/index.js";

/** 把根上的工作目录和这一次运行给的那一段接起来。两段都在根内。 */
function joinInsideRoot(base: string, rest: string): string {
  if (base === "." || base === "") {
    return rest;
  }
  if (rest === "." || rest === "") {
    return base;
  }
  return `${base}/${rest}`;
}

/**
 * 这一轮额外带进来的材料：召回的记忆、挂上的资料命中和资产。
 *
 * 抽出来是因为这两段说的是同一件事——**「这一轮桌上还摆着什么」**，
 * 而它们和「怎么打包」「怎么开跑」没有关系。
 *
 * 两样都**按数据进包**：一段召回的记忆和一段检索出来的文档都改不了
 * 指令，也改不了权限。**都不标必需**——放不下就丢掉，少一段材料是
 * 少一点帮助，让整包失败是这一轮干不成活。
 */
/**
 * 这一次由谁干活，摊成进包的那一两段。
 *
 * **不绑档案就是空的。** 默认执行者没有 `role`——它不是一份隐形档案，
 * 凭空多一句自我介绍等于替 App 定了人格。
 *
 * 绑了长指令就把正文读出来，**按项目指令同一个字数上限截断并留痕**：
 * 两者都是「该怎么干活」的说明，一份能塞满窗口另一份不能，是两套判据。
 */
async function gatherPersona(input: {
  readonly character: FrozenCharacter;
  readonly readChunk: (
    ref: ExactRef<"resource">,
    offset: number,
  ) => Promise<{ readonly bytes: Uint8Array; readonly done: boolean }>;
  readonly maxChars: number;
}): Promise<readonly { readonly text: string; readonly origin: string }[]> {
  const character = input.character;
  const out: { readonly text: string; readonly origin: string }[] = [];
  if (character.role !== undefined) {
    /*
     * 名字和职责一起给。
     *
     * 只给职责的话，一次接管之后模型说不出自己现在是谁——而事件账上
     * 那条 `handed-off` 记的是名字。
     */
    out.push({
      text: `You are ${character.name}. ${character.role}`,
      origin: `character:${character.ref.id}`,
    });
  }
  if (character.persona !== undefined && character.persona.length > 0) {
    out.push({
      text: character.persona.length <= input.maxChars ? character.persona : character.persona.slice(0, input.maxChars),
      origin: `character:${character.ref.id}/persona`,
    });
  }
  if (character.instructionsRef !== undefined) {
    const ref = character.instructionsRef;
    /*
     * **跨块解码。** 一个多字节字符会被切在两块之间，逐块 `decode`
     * 会在接缝处留下替换字符——而这是模型要照着干活的那份说明。
     */
    const decoder = new TextDecoder();
    let text = "";
    let offset = 0;
    for (;;) {
      /*
       * **读不动就让它抛。**
       *
       * 「这一份还在不在」预检已经核过（`checks.instructions`），所以到
       * 这里还失败的是 Host 那侧的真实 I/O——原始错误说得比包一层
       * 「绑定不可用」清楚，而对调用方结果一样：这一次起不来、出网为零。
       * 包过一层，变异测试证明没有任何判据覆盖得到它。
       */
      const chunk = await input.readChunk(ref, offset);
      text += decoder.decode(chunk.bytes, { stream: true });
      offset += chunk.bytes.length;
      // 够了就停：再读也要被截掉，而每一块都是一次真实读取。
      if (chunk.done || text.length >= input.maxChars) {
        break;
      }
    }
    text += decoder.decode();
    out.push({
      text:
        text.length <= input.maxChars
          ? text
          : `${text.slice(0, input.maxChars)}\n…[truncated: these character instructions were cut at ${String(
              input.maxChars,
            )} characters]`,
      origin: `character:${character.ref.id}/instructions`,
    });
  }
  return out;
}

async function gatherMaterial(input: {
  readonly maxUntrustedChars?: number;
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly memory: RunMemoryBinding | undefined;
  readonly modelOrigin: MemoryModelOrigin;
  readonly receiptId: string;
  readonly maxMountedHits: number;
  readonly sources: SourceRegistry;
  readonly artifacts: ArtifactRegistry;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}): Promise<{
  readonly mounted: readonly { readonly text: string; readonly origin: string; readonly citation?: SourceCitation }[];
  /** 注入、预算裁剪及已知引用缺失的结果；所有范围使用同一读取门。 */
  readonly selected?: SelectedRunMemory;
}> {
  /*
   * **只有档案说要读才读。** 默认不读——一个默认就把过去的东西塞进
   * 每次对话的 SDK，等于替 App 决定了「记得住」这件事。
   *
   * **冻住的那个说了算**：档案说读、这一次说不读，就不读；反过来
   * （档案不读、这一次要读）在冻的时候就已经失败了。
   */
  const chosen = input.frozen.memory.recall && input.memory !== undefined
    ? await chooseMemory({ ...input, memory: input.memory }) : undefined;

  /*
   * **挂了才看得见**：没挂的资料源这一轮搜不到，也不会有命中进包。
   *
   * 资产只带**标题和类型**：正文是资源，该走引用不该整份灌进上下文。
   * 「桌上有哪几样东西」是有用的，「每一样有多长」不是。
   */
  // 拿这一轮的问题去搜挂上的资料源。
  const question = input.frozen.mount.sources.length ? input.messages.map(message => message.text).join(" ") : "";
  const mounted = [
    ...(input.frozen.mountedSourceRefs ?? []).flatMap(ref =>
      mountedSourceHits(input.sources, ref, question, input.maxMountedHits)),
    ...input.frozen.mount.artifacts.flatMap((id) => {
      const found = input.artifacts.get(mintRef("artifact", id));
      return found === undefined ? [] : [{ text: `${found.type}: ${found.title}`, origin: id }];
    }),
  ];

  return { mounted, ...(chosen === undefined ? {} : { selected: chosen }) };
}

/** Hold only the submitted data. Functions belong to the caller and keep their identity. */
export function snapshotAgentRecipe<T extends Omit<Parameters<Runtime["startAgentRun"]>[0], "session">>(startInput: T): T {
  // Waiting on a parked run or claiming a step must not change which inputs or grants were submitted.
  const { start, agent, context, subagents, grants, rootRef, queued, identity, collaboration } = startInput;
  const request = snapshotRunRequest(start);
  const { onStarted, childScope, ...workspaces } = subagents ?? {};
  try {
    return { ...startInput, start: request, agent: snapshotAgentRequest(agent),
      ...(rootRef && { rootRef: { ...rootRef } }),
      ...(identity && { identity: structuredClone(identity) }),
      ...(grants && { grants: structuredClone(grants) }),
      ...(collaboration && { collaboration: { ...collaboration } }),
      ...(Array.isArray(queued) && { queued: [...queued] }),
      ...(context && { context: copyContextOptions(context) }),
      ...(subagents && { subagents: { ...structuredClone(workspaces), ...(childScope && { childScope }), ...(onStarted && { onStarted }) } }),
    };
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError("AGENT_START_INVALID", "Use plain data for Agent run declarations and permissions.");
  }
}

/**
 * Start an agent run. A run started under its step's continuation key takes the continuation up first and finds what the
 * wait brought already in its session, so the context it packs has it; should the start fail after that, the continuation
 * it claimed goes back to eligible (docs/slices/taskboard-collaboration.md, 接续).
 */
interface AgentStartAdmission {
  readonly inherited?: readonly ExactRef<"source">[];
  readonly submitted?: true;
  readonly assertBeforeAccept: (() => void) | undefined;
  readonly requiredInput?: string;
  readonly registration?: ChildRegistration;
  readonly allowQueuedOpening?: boolean;
  /** Stop once the history is open and compact it in place. No Run is started and no key is spent. */
  readonly compactOnly?: { readonly signal: AbortSignal };
}

export async function runtimeStartAgentRun(
  scope: Parameters<typeof startAgentRunHere>[0],
  startInput: Parameters<Runtime["startAgentRun"]>[0],
  assertCurrent?: () => void,
  startAdmission?: AgentStartAdmission,
  dispatchedProfile?: Character,
): ReturnType<Runtime["startAgentRun"]> {
  assertCurrent?.();
  startInput = { ...startInput };
  sessionCommands(startInput.session, scope.sessionLifecycle);
  const tools = startInput.tools && freezeDynamicTools(startInput.tools, scope.tools.limits);
  startInput = { ...(startAdmission?.submitted ? startInput : snapshotAgentRecipe(startInput)), ...(tools && { tools }) };
  // A session whose run is parked on a question starts nothing until that question is answered: refused before any write.
  const parked = parkedRunCheck({ parked: scope.parkedRuns, effects: scope.effects, boards: scope.boards, readClock: () => scope.runtime.readClock(),
    unknownWrites: unknownWritesCheck(scope.effects, scope.sessionTreeEdges) },
    startInput.session.ref.id);
  if (parked !== undefined) await parked;
  // 接续接的是一步：只绑板、不持步骤的跑接不上。
  const at = startInput.collaboration?.node === undefined ? undefined : { board: startInput.collaboration.board, node: startInput.collaboration.node };
  // 没给键就接不上任何接续（接续认的是它的请求键）；给了按规整后的键比。
  const admission = at === undefined ? undefined : admitBoundRun(startInput.session);
  try {
    const claimed = at === undefined || startInput.agent.idempotencyKey === undefined ? undefined
      : await scope.continuations.claimAtStart({ binding: at, key: agentStartKey(startInput.agent.idempotencyKey), session: startInput.session.ref });
    try {
      const started = await startAgentRunHere(scope, startInput, claimed, assertCurrent, startAdmission, admission?.start, dispatchedProfile);
      if ("compacted" in started) throw createPrologueError("AGENT_START_INVALID", "A compaction does not start a Run.");
      return started;
    } catch (error) {
      if (claimed?.own === true && at !== undefined) await scope.continuations.abandonAtStart({ binding: at, continuationId: claimed.continuationId, revision: claimed.revision }).catch(() => undefined);
      throw error;
    }
  } finally {
    admission?.release();
  }
}

/**
 * **停着的会话，现在就整理并存下来。** 收的是下一跑的那份开始输入：谁来跑、在哪个根上、用哪个摘要器都要对得上，
 * 存下的才接得上。不开 Run，不往会话里加一句话，不消耗开始键。
 */
export async function runtimeCompactSession(
  scope: AgentStartScope, { start, signal, ...input }: Parameters<Runtime["compactSession"]>[0],
): Promise<SessionCompaction> {
  sessionCommands(input.session, scope.sessionLifecycle);
  assertIdle(scope, input.session.ref.id);
  const outcome = await startAgentRunHere(scope, snapshotAgentRecipe({ ...input, history: "session" as const,
    start: { ...start, messages: [{ role: "user" as const, text: "compact" }] } }), undefined, undefined,
  { assertBeforeAccept: undefined, allowQueuedOpening: false, compactOnly: { signal: signal ?? new AbortController().signal } });
  if (!("compacted" in outcome)) throw createPrologueError("AGENT_START_INVALID", "A compaction must not start a Run.");
  return outcome.compacted;
}

function assertIdle(scope: Pick<RuntimeScope, "liveRuns" | "startingSessions" | "recoveringSessions">, session: string): void {
  if (scope.startingSessions.has(session) || scope.recoveringSessions.has(session) || [...scope.liveRuns.values()].some(run => run.session === session)) {
    throw createPrologueError("SESSION_RUN_ACTIVE", "This session is running; ask its run to compact instead.");
  }
}

type AgentStartScope = Pick<
    RuntimeScope,
    | "runtime"
    | "domainId"
    | "input"
    | "assembled"
    | "posture" | "approval"
    | "rules"
    | "runtimeConfig"
    | "guardrails"
    | "assembly"
    | "defaults"
    | "identity"
    | "cells"
    | "ledgerFailures"
    | "store"
    | "random"
    | "live"
    | "observations"
    | "resources"
    | "compactorImpl"
    | "policySnapshots"
    | "effectScopes"
    | "effects"
    | "runPermissions"
    | "workspace"
    | "tools"
    | "systemTools" | "images" | "webSearch" | "speech"
    | "selectAdapter"
    | "speaks"
    | "runtimeToolRunner"
    | "sessionPacks"
    | "pinnedPackBindings"
    | "activePackBindings"
    | "sessionDynamicTools"
    | "bindAttachmentsHere"
    | "exporter"
    | "exportAudit"
    | "usage"
    | "skills"
    | "mcp"
    | "fireObserved"
    | "callMcpTool"
    | "subagentConcurrent"
    | "subagentLineage"
    | "subagentParents"
    | "lineageUnknown"
    | "childStartBarrier"
    | "subagentRegistry" | "subagentPosts"
    | "sessionLinks"
    | "sessionTreeEdges"
    | "knownSessions"
    | "sessionLifecycle"
    | "keptThinking"
    | "effectTreePause"
    | "liveRuns"
    | "startingSessions"
    | "recoveringSessions"
    | "parkedRuns"
    | "boards"
    | "delivery"
    | "deliveryControl"
    | "clockMs"
    | "background"
    | "waits"
    | "lineageOf"
    | "continuations"
    | "characters"
    | "runTeardowns"
    | "artifacts"
    | "selectSources"
    | "sources"
    | "configWith"
    | "bindRunMemory"
    | "assertMemoryVersions"
    | "sessionDeps"
    | "sharedSystemToolDeps"
    | "buildInvoker"
    | "makeMutator"
  >;

async function startAgentRunHere(
  scope: AgentStartScope,
  startInput: Parameters<Runtime["startAgentRun"]>[0],
  /** When this run is its step's continuation: the revision of the claim it starts under. */
  continuing: { readonly continuationId: string; readonly revision: number } | undefined,
  assertCurrent?: () => void,
  startAdmission?: AgentStartAdmission,
  admittedStart?: ReturnType<typeof admitBoundRun>["start"],
  dispatchedProfile?: Character,
) {
  let launchedRun: AgentLaunch["run"] | undefined;
  let packedStart: AgentLaunch["packed"] | undefined;
  let currentCharacter: RunCells["character"] | undefined;
  let currentPrompt: RunCells["currentPrompt"] | undefined;
  const pending = {
    startInput,
    get run(): AgentLaunch["run"] {
      if (launchedRun === undefined) throw createPrologueError("RUNTIME_NOT_READY", "The Agent run is not started yet.");
      return launchedRun;
    },
    get packed(): AgentLaunch["packed"] {
      if (packedStart === undefined) throw createPrologueError("RUNTIME_NOT_READY", "The Agent request is not packed yet.");
      return packedStart;
    },
  };
  const runCells: RunCells = {
    ...(assertCurrent === undefined ? {} : { assertCurrent }),
    appliedSteers: 0,
    currentRunId: undefined,
    get character() {
      if (currentCharacter === undefined) throw createPrologueError("RUNTIME_NOT_READY", "The Agent character is not frozen yet.");
      return currentCharacter;
    },
    set character(next) { currentCharacter = next; },
    get currentPrompt() {
      if (currentPrompt === undefined) throw createPrologueError("RUNTIME_NOT_READY", "The Agent prompt is not packed yet.");
      return currentPrompt;
    },
    set currentPrompt(next) { currentPrompt = next; },
    requestRunCancel: async () => { throw createPrologueError("RUNTIME_NOT_READY", "The Agent run is not started yet."); },
    flushRunProgress: undefined,
    emitToRun: undefined,
    foundTools: new Set(),
    collaboration: undefined,
    carryDropped: new Set(),
  };
  const admitted = Object.assign(pending, admitAgentStart(scope, pending, startAdmission !== undefined && startAdmission.allowQueuedOpening !== false));
  const pinnedPack = admitted.installed;
  if (pinnedPack !== undefined) scope.pinnedPackBindings.add(pinnedPack);
  let packHandedOff = false;
  try {
  const profile = dispatchedProfile ?? (admitted.agent.characterRef && scope.characters.resolve(admitted.agent.characterRef));
  const held = Object.assign(admitted, { profile });
  const inherited = startAdmission?.inherited;
  const names = admitted.agent.mount?.sources;
  const registered = names && !inherited ? scope.selectSources(names) : undefined;
  // A named source can be gone on replay. Only the stored selection may
  // satisfy that name for fingerprint comparison. Recheck before use below.
  const key = admitted.agent.idempotencyKey;
  if (registered && names && names !== "all" && key !== undefined && names.some(name => !registered.has(name))) {
    const prior = await findIdempotent<AgentLaunch["frozen"]>(scope.store, { command: "agent-start", key: agentStartKey(key) });
    for (const ref of prior?.mountedSourceRefs ?? []) if (!registered.has(ref.id)) registered.set(ref.id, ref);
  }
  const recipe = Object.assign(held, freezeAgentRecipe(scope, held, registered, inherited));

  // 历史、固定文本资料和幂等提交：这几步要 await，所以留在编排里，先后和次数都和原来一样。
  const { store, resources } = scope;
  const { session, history, config, resolved } = recipe;
  // 只补交已经接受的信封；失败在开跑前暴露，不在缺报告的上下文上继续。
  await scope.deliveryControl.repair(session);
  /*
   * 会话排队里的输入带不带：App 说的算，没说按会话设置。点名的不在队列里，这一次起不来、
   * 不消耗幂等键、零出网。真正带走在 Session 开跑那一笔里再核一次。
   */
  const { carried, knownKeys } = await resolveQueuedInputs(session, recipe.queuedChoice);
  // freezeStart 已在第一次 await 前复制并冻结引用；历史读取失败仍不消耗幂等键。
  const conversation = history === "session" ? await session.conversation(recipe.readOpening === undefined ? undefined : { readOpening: recipe.readOpening }) : undefined;
  // A checkpoint belongs to the same authority as the opening that produced it.
  // Never substitute an old digest for material the App has excluded.
  const identityStart = { identity: startInput.identity, session: session.ref.id, child: forkParentOf(session) !== undefined };
  const runIdentity = scope.runPermissions ? scope.runPermissions.resolve(identityStart) : identityStart.identity;
  const root = recipe.rootRef && scope.workspace.get(recipe.rootRef);
  // Who may read this Run's history: the identity, the Character, the root, what is mounted, and the person's own words. A
  // summary, or the reasoning kept from the last Run, may repeat anything its Run was shown, as a reply may, so what was made for a
  // different Character or with different assets mounted is not handed on. Mode, step and this Run's own fixed text are not
  // compared: they change every time, and what a reply says about them stays in the conversation all the same.
  const readers = conversation?.omittedOpenings?.length || (scope.runPermissions && runIdentity === undefined) ? undefined : [
    runIdentity ?? null, recipe.agent.characterRef ?? null,
    root?.durableKey ?? recipe.rootRef?.id ?? null, root?.trusted ?? false,
    resolved.mount.sources, resolved.mount.artifacts, recipe.readOpening !== undefined,
  ];
  const packContext = slotImpl<typeof assembleAgentContext>(scope.assembly, scope.input.slots, "context-pack") ?? assembleAgentContext;
  // An App's own pack may keep parts of the conversation from the model. Stretches are written from the ledger, which does not know of it.
  const inSegments = recipe.heldCompactor?.segments !== undefined && packContext === assembleAgentContext;
  // Counted now, with the rest of the opening: a compaction does not fail over it.
  const roundsBefore = conversation || !inSegments ? 0 : (await session.terminalRuns()).length;
  const checkpoint = !session.ephemeral && recipe.heldCompactor && readers
    ? await openSessionCheckpoint({
        store, sessionId: session.ref.id,
        ...(config.context.compaction.maxSummaryBytes === undefined ? {} : { maxBytes: config.context.compaction.maxSummaryBytes }),
        ...(conversation && { turns: conversation.turns }),
        // A summary of everything stands for no stretch of its own: once the App has them written stretch by stretch, it starts over.
        binding: stableStringify([config.context.compaction.maxOriginChars ?? null, ...readers, ...(inSegments ? ["segments"] : [])]),
        contested: startAdmission?.compactOnly ? "give-way" : "replace",
      })
    : undefined;
  if (startAdmission?.compactOnly) {
    return { compacted: await compactOpened(scope, recipe, (recipe.agent.characterRef ?? defaultExecutor({ ceilingTools: [] }).ref).id, { conversation, checkpoint, inSegments }, startAdmission.compactOnly.signal) };
  }
  // 接着的这段历史里 `find-tools` 交出过形状的，这一跑照样声明：模型在历史里见过、用过它们。
  for (const turn of conversation?.turns ?? []) for (const name of turn.toolsFound ?? []) runCells.foundTools.add(name);

  /*
   * 固定文本资料在幂等提交前读完。引用已经冻在配方里；正文不进
   * FrozenStart。读失败不消耗键。
   */
  const { maxUntrustedChars: declaredLimit, ...contextSettings } = config.context;
  const maxUntrustedChars = untrustedCharLimit(declaredLimit, recipe.windowTokens);
  const effectiveLimit = maxUntrustedChars === undefined ? {} : { maxUntrustedChars };
  const contextConfig = Object.freeze({ ...contextSettings, ...effectiveLimit });
  const textLimits = {
    ...(scope.input.contextTokenCounter === undefined && packContext === assembleAgentContext
      ? { defaultWindowTokens: recipe.windowTokens } : {}),
    resourceMaxBytes: config.resource.publish.maxBytes,
    ...effectiveLimit,
    now: () => scope.runtime.readClock(),
  };
  const textResources = await readFrozenTextMaterials({ ...textLimits, store: resources, bindings: resolved.mount.textResources ?? [], maxItems: config.resource.intake.maxItemsPerBatch });

  /*
   * 一点五、**把这次解析提交一次**。
   *
   * 同键同内容只提交一次；同键不同内容**冲突**——一个被复用的
   * 幂等键要是能带进另一套权限，幂等就成了一个换配方的入口。
   * 提交结果是不可改回执，崩溃重启后按同一个键还找得回来。
   *
   * 提交的是**解析结果**，不是 Run：Run 活在内存里，重启之后复活
   * 不了；而「这个键当初解析成了什么」是能落盘也应该落盘的，
   * `findAgentStart` 就按这个键读它。
   *
   * 同键同内容时账上那份和刚算出来的这份是同一份内容（指纹相等正是这个意思），只有一处例外：
   * 挂载点了 `"all"` 时指纹记的是「全部」，展开的名单取账上那份。
   */
  // 没给开始键的不进账（键是这一跑现铸的，没有「同一个请求」可重发）。重发同一个键：按账上那份挂载走——
  // `mount: "all"` 的指纹记的是「全部」，不是展开的名单，之后登记的资料源不让重发变成冲突，也不悄悄多挂。
  // 解析结果是现成的值，中间没有事要挡：一笔写成「完成」（`recordIdempotent`），不先占位。
  const committed = startInput.agent.idempotencyKey === undefined ? undefined : await recordIdempotent(
    store,
    {
      command: "agent-start",
      key: resolved.idempotencyKey,
      fingerprint: resolved.fingerprint,
    },
    resolved,
  );
  const frozen = committed?.replayed === true
    ? replayedMount(resolved, committed.value, scope.sources, scope.ledgerFailures) : resolved;
  const frozenRecipe = Object.assign(recipe, { omittedOpenings: conversation?.omittedOpenings ?? [], frozen, carried, knownKeys });

  // 二、这一轮的工具面：谁能写、能用哪些工具、由谁干活。
  const tools = Object.assign(frozenRecipe, bindAgentTools(scope, frozenRecipe, runCells));
  // 存下的每份摘要各有来源：有一样这一跑不能用了，那一份就不用，它盖住的那一段从原始记录读。工具面定了才判得出。
  const offered = new Set(tools.splitSpecs().all.map(tool => tool.name));
  const told = openingsTold(conversation?.turns ?? [], resources);
  const { usable, mayShow } = observationsUsable(scope, tools, runCells.character.ref.id, told, offered);
  const openedAtMs = (await scope.runtime.readClock()).wallTimeMs;
  const thinking = await openThinking({
    store: scope.keptThinking, session: session.ref.id, unchanged: scope.sessionLifecycle.capture(session.ref),
    target: tools.start, readers: readers && stableStringify(readers), continues: conversation !== undefined,
    resources, refreshMemory: tools.runMemory?.refreshReads, checkMemory: tools.runMemory?.checkReads, assertVersions: scope.assertMemoryVersions, may: mayShow, nowMs: openedAtMs,
  });
  thinking.showResources([...frozen.mount.textResources ?? [], ...tools.start.attachments ?? []]);
  forgetUnusable(checkpoint, usable, openedAtMs);
  await told.read(checkpoint?.snapshot?.covered, textLimits);

  // 装上下文：召回的材料、已接受的注入、人的那段话（钩子可改可拦）、按预算打包、冻这一次的策略快照。
  // 这一段一半是 await、一半是同步，也留在编排里。
  const {
    input, identity, workspace, fireObserved,
    artifacts, sources,
  } = scope;
  const { rootRef, start, input_context, skillSnapshot } = tools;
  // 召回的记忆、挂载资料和资产按数据进包，不改变指令或权限。
  const { mounted: searched, selected } = await gatherMaterial({
    frozen,
    ...effectiveLimit,
    memory: tools.runMemory, modelOrigin: config.memory.modelOrigin, receiptId: `memory-${scope.domainId()}`,
    sources, maxMountedHits: config.source.maxMountedHits ?? Infinity,
    artifacts: artifacts.app,
    appId: identity.app.appId,
    messages: start.messages,
  });
  // An App's own pack sees no memory: what stood in the conversation does not reach it either.
  const standing = frozen.memory.recall && tools.runMemory && packContext === assembleAgentContext ? await readStandingMemory({ frozen, ...effectiveLimit,
    memory: tools.runMemory, modelOrigin: config.memory.modelOrigin }, told.memories(checkpoint?.snapshot?.covered)) : [];
  const memoryContext = createRunMemoryContext({ selected, standing, checkReads: tools.runMemory?.checkReads, refreshReads: tools.runMemory?.refreshReads, ...(input.contextTokenCounter === undefined ? {} : { counter: input.contextTokenCounter }),
    budgetTokens: Math.min(frozen.memory.budgetTokens ?? Number.MAX_SAFE_INTEGER, config.memory.budgets?.budgetTokens ?? DEFAULT_MEMORY_POLICY_BUDGETS.budgetTokens),
    assertVersions: scope.assertMemoryVersions });
  const tokenCounter = memoryContext.counter;
  const tracked = conversation === undefined ? undefined : openHistory(conversation.turns, checkpoint, {
    told: told.rows(memoryContext.standing, maxUntrustedChars), ...(maxUntrustedChars !== undefined && { maxUntrustedChars }),
    // Not in a request that declares no tools: a provider refuses calls there.
    ...(offered.size > 0 && { sameWriting: { protocol: tools.start.protocol, model: tools.start.model, writtenBy, pages: offered.has("read-resource"), takes: thinking.takes } }),
  });
  const { notice, texts: textMounted, items: openingTold, history: opened = tracked } = tellOpening({ told, board: frozen.collaboration,
    // An App's own pack may leave out what stood in the conversation: it is given everything this Run has to tell.
    history: packContext === assembleAgentContext ? tracked : undefined,
    texts: textResources, bindings: frozen.mount.textResources ?? [], maxChars: maxUntrustedChars });
  const historyMessages = opened && historyForPack(opened);
  const mounted = [...searched, ...textMounted];
  /*
   * 已接受的注入**进这一轮的包**。Session 那一层只把它们并进 Run 记录
   * （开场事件），而循环发给模型的是这里打的包——不进包的话，接受了
   * 的信在账上有、模型眼前没有。带走仍由 Session 在开跑那一刻清掉。
   */
  const injectedSnapshot = await sessionCommands(session).pendingInjections();
  const injected = injectedSnapshot.map((one) => ({
    envelope: Object.freeze({ ...one.envelope }),
    origin: `injected:${one.from.id}`,
    text: one.text,
  }));

  // 四、装上下文：项目指令（要信任）、嵌套规则、用户消息，按预算打包。
  // 打包这一段 App 换得掉。不换就用内置那套。
  /*
   * **人的这一段话送进模型之前**，先叫一声。
   *
   * 放在打包之前：钩子可以往里注入上下文（`rewrite` 回一份新的
   * 消息数组），也可以直接拒。送完再挡没有意义——那段话已经在
   * 对方那边了。
   *
   * 挡住是**这一次起不来**，不是「起来了但空跑」：后者会在账上
   * 留下一次谁也没打算做的 Run。
   */
  const submitted = await fireObserved(
    "prompt-submit",
    { session: session.ref.id, messages: start.messages },
    // 还没开跑，所以只有会话——**不编一个 Run 出来**。
    { session: session.ref.id },
  );
  if (submitted.blocked) {
    // 和工具那条路同一个码：被挡下就是**没被授权**，不另立一个。
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      `A hook blocked this prompt before it reached the model: ${
            submitted.why ?? "no reason was given"
          }`,
    );
  }
  const submittedMessages = Array.isArray(submitted.rewritten)
    ? (submitted.rewritten as typeof start.messages)
    : start.messages;
  const promptMessages: typeof start.messages = submittedMessages;

  /*
   * 本轮模型看得见哪些 Skill。
   *
   * **`autoSelect` 关着就不预先摆进提示。** 目录不进包时，模型仍能用
   * `find-skills` / `read-skill` 自己找、自己读；开着才把本轮目录直接
   * 摆进提示。
   *
   * 还要再过一次本轮名单：开跑时点了 `skillNames`，目录里也只能有那几条；能力按这一跑授权的
   * 工具名（含延后的）算，和调用时求交的是同一份——否则模型看得见却调不动。
   */
  const preload = config.skill.autoSelect ? createSkillPreload({
    onListed: entries => { for (const { id, ref } of entries) thinking.showSkill(id, ref, false); },
    skills: skillSnapshot, frozen, maxChars: maxUntrustedChars,
    registered: name => tools.dynamicTools.some(tool => tool.registration.name === name) || scope.tools.get(name) !== undefined,
    capabilities: who => tools.splitSpecs(who).all.map(one => one.name),
    active: () => runCells.character,
    trusted: ref => workspace.get(ref)?.trusted === true,
  }) : undefined;

  /*
   * 打一包。**接管时要再打一次**——所以它是个函数，不是一句调用。
   *
   * 换角色时变的只有「这一次由谁干活」那一段；项目指令、人的那句
   * 话、召回的材料、挂上的资料都还是原来那一份，重打一次得到的是
   * 同样的它们加上新的人格。
   *
   * 人格和上面那两样材料不同：召回的记忆和挂上的资料是**数据**，
   * 而这一段是 App 登记的指令——所以它按 `developer` 进包、标必需、
   * 排在项目指令之前。见 `character/profile` 的完成门。
   */
  // 历史放不下不必拒绝开跑：内置循环在第一次发送前会用同一个摘要器压一次，压不下仍以 `CONTEXT_BUDGET_EXCEEDED` 收场，
  // 出网为零。没装摘要器、或循环换成了 App 自己的，没有人保证先压，照旧在这里失败。
  const compactedConversationTokens = recipe.heldCompactor !== undefined &&
    slotImpl(scope.assembly, scope.input.slots, "agent-loop") === undefined
    // What this Run mounts and the conversation already says is held as well: no compaction makes room out of it.
    ? Math.floor(recipe.windowTokens * config.context.compaction.keepTailRatio) + (opened ?? []).reduce((sum, row) => row.told && row.preserve ? sum + tokenCounter.count(row.text).tokens : sum, 0)
    : undefined;
  const packFor = async (who: FrozenCharacter) => {
    const directory = preload?.project(who);
    const assembled = await packContext({
      ...(rootRef === undefined
        ? {}
        : { reader: workspace.reader(rootRef, workspace.ignoreFor(rootRef), { observe: false, limits: config.workspace.read }), workingDirectory: joinInsideRoot(
            workspace.get(rootRef)?.workingDirectory ?? ".", frozen.workingDirectory,
          ) }),
      rootIgnoreLines: rootRef === undefined ? [] : workspace.get(rootRef)?.ignoreLines ?? [],
      persona: await gatherPersona({
        character: who,
        readChunk: (ref, offset) => resources.readChunk(ref, offset),
        maxChars: config.context.maxInstructionChars,
      }),
      skills: directory?.declarations ?? [],
      // **读到底会落在哪**，就从哪一层往回走。
      //
      // 这里有两个「工作目录」：根上那一份（`changeWorkingDirectory`
      // 改的，读口按它解析）和这一次运行自己给的那一段。分层拼接要
      // 跟着**实际生效的那个**——只看其中一个的话，模型看到的规矩会
      // 和它实际能读到的文件对不上。

      // 钩子改写过的那一份。没改就是原来那一份。
      // 显式续聊保留本轮 `system`（含 Static 缓存前缀与 Dynamic 提示）与本轮新 `user` 任务，
      // 仅剔除 `assistant`；历史走 conversation 按原角色和数据来源入模，
      // 不经过 source:user 那条扁平路径，也不把旧工具调用放进待执行队列。
      messages:
        history === "session"
          ? promptMessages.filter((message) => message.role === "user" || message.role === "system")
          : promptMessages,
      options: input_context ?? {},
      config: contextConfig,
      now: () => scope.runtime.readClock(),
      recalled: [],
      counter: tokenCounter,
      injected,
      mounted,
      ...(historyMessages === undefined || historyMessages.length < 1
        ? {}
        : { conversation: historyMessages, ...(compactedConversationTokens !== undefined && { compactedConversationTokens }) }),
    });
    const pack = memoryContext.pack(assembled.pack, recipe.windowTokens, directory?.materials, compactedConversationTokens);
    return { ...assembled, pack: verifyRequiredTextMaterials(pack, textMounted) };
  };

  const assembledContext = await packFor(runCells.character);
  const assertMounted = frozen.mount.sources.length === 0 ? undefined : bindMountedCitations(
    sources, packContext === assembleAgentContext ? assembledContext.pack.items : searched,
  );
  assertMounted?.();
  // 记下这一跑实际用了哪几条记忆：窗口放不下而被丢掉的，算“没放下”。
  const memoryUsed = memoryContext.choices(assembledContext.pack);

  /*
   * 打好的包分两段。
   *
   * **能当指令的那几条是配方**：谁在干活、这个项目的规矩、档位和
   * 工具名单。其余是这一轮的内容：人说的那句话、召回的记忆、挂上
   * 的资料。
   *
   * 分界不用另立判据——就是打包那一侧已经在用的那条线：进得了
   * 系统位的是配方，其余以人的身份进去。配方每轮现取、压不掉；
   * 内容进历史，一条长会话里它本来就该让位给摘要。
   */
  const splitPack = (one: typeof assembledContext.pack) => packToRecipeAndOpening(one, memoryContext.canonical, preload?.access, frozen.memory.stays);
  const split = splitPack(assembledContext.pack);
  /** The letters that fitted, in the order the model reads them. The others are accepted too, as not read. */
  const openedWith = assembledContext.pack.items.flatMap(item => item.envelope ? [item.envelope.id] : []);
  tools.toolSpecs(); // 开跑前算一遍工具面：参数分支点了没登记的参数（SCENARIO_PACK_INVALID）是配错，在 Run 起来前失败、零模型调用。
  // 排队输入最后才接上：Session 开跑那一刻真正带走的才进开场（撤回的那一句不进模型）。
  // 不带历史开的一跑两边都是空的，也算没变：它存下的检查点照样给下一跑用。
  const unchanged = keepsHistory(historyMessages ?? [], assembledContext.pack.conversation);
  const openingWith = (kept: typeof carried) => withRunOpening(assembledContext.pack, split.opening, kept, unchanged ? opened : undefined, notice);
  // The reference only, in the order they were told. Memory is told only when this Run says it stays.
  if (frozen.memory.stays) for (const { memory } of assembledContext.pack.items) {
    if (memory) openingTold.push({ kind: "memory", memory: memory.ref.id, version: memory.version, readMode: memoryContext.admission.mode(memory), receiptId: memory.receiptId });
  }

  /*
   * 循环每一轮现取的那份配方。
   *
   * 开跑时是上面这一包；接管换了角色之后，那一步会重打一包放到这里，下一轮自然拿到新的人格。
   * `fingerprint` 是完整 `ContextPack` 指纹（供自定义 `agent-loop` 槽消费）；内置循环另算 Static `system` 缓存前缀。
   */
  runCells.currentPrompt = {
    messages: split.recipe,
    fingerprint: assembledContext.pack.fingerprint,
  };

  const policySnapshot = await snapshotRunPolicy(scope, frozen.sandbox, session.ephemeral !== true, tools.packRules);
  const recorded: AgentLaunch["recorded"] = async running => {
    const turns = [...conversation?.turns ?? [], running];
    return recordedConversation(turns, await textsTold(turns, resources, textLimits), roundsBefore);
  };
  const context = Object.assign(tools, { thinking, told, recorded, ownPack: packContext !== assembleAgentContext, openingTold, checkpoint: unchanged ? checkpoint : undefined, promptMessages, packFor, assembledContext, memoryUsed, memoryContext, assertMounted, tokenCounter, splitPack, openingWith, policySnapshot });

  // 接线：控制面、证据账、待办、调用器、子任务写回和派出。
  const collaborators = Object.assign(context, wireRunCollaborators(scope, context, runCells, (child, assertChild, childProfile) =>
    runtimeStartAgentRun(scope, child, () => { assertCurrent?.(); assertChild(); }, {
      assertBeforeAccept: undefined, allowQueuedOpening: false, inherited: frozen.mountedSourceRefs ?? [],
    }, childProfile)));

  // 接线：这一轮谁来跑工具，以及装成循环要的开始输入。
  const execution = wireToolRunner(scope, collaborators, runCells);
  packedStart = execution.packed;
  const { packed: _packed, ...executor } = execution;
  const launch = Object.assign(collaborators, executor);
  const packed = packedStart;
  // 准备完成后才开图尝试，驱动器在第一次 Provider 请求前绑定 Run。
  const boundTo = launch.collaboration;
  if (boundTo?.node !== undefined) {
    runCells.collaboration = await openCollaborationAttempt(
      scope.boards,
      { board: boundTo.board, node: boundTo.node },
      { session: session.ref, character: launch.agent.characterRef },
      frozen.idempotencyKey,
      (await scope.runtime.readClock()).wallTimeMs,
      assertCurrent === undefined ? undefined : { assertCurrent },
    );
  }
  let accepted = startInput.onAccepted;
  const noteAcceptance = (ref: ExactRef<"run">) => {
    const notify = accepted;
    if (!notify) return;
    accepted = undefined;
    try { void Promise.resolve(notify(Object.freeze({ ...ref }))).catch(() => undefined); }
    catch { /* A receipt observer cannot revoke an already accepted Run. */ }
  };
  let run: Awaited<ReturnType<typeof session.startRun>>;
  const acceptanceCheck = startAdmission?.assertBeforeAccept;
  try {
    assertCurrent?.();
    run = await (admittedStart ?? sessionCommands(session).startRun)(
      { ...packed, messages: history === "session" ? promptMessages.filter((message) => message.role === "user") : promptMessages },
      (ctx) => {
        noteAcceptance(ctx.runRef);
        // 这一跑在 App 权限口里是谁、在哪个根上：开始驱动时登记，终态时由 `track` 扔掉。分叉出来的会话（有父亲）认派出时记下的那一份。
        // 优先绑跨重启稳定的 `durableKey`（`RT-NEW-01`），让持久化路径授权跨重启生效；未提供时回落到 `rootRef.id`。
        const permissionRootId =
          launch.rootRef === undefined
            ? undefined
            : (scope.workspace.get(launch.rootRef)?.durableKey ?? launch.rootRef.id);
        scope.runPermissions?.bind(ctx.runRef.id, { identity: runIdentity, rootId: permissionRootId, session: session.ref.id,
          child: forkParentOf(session) !== undefined });
        return driveAgentRun(scope, launch, runCells, ctx);
      },
      { carry: carried.map((one) => one.inputId), injections: [...openedWith.map(id => ({ id })), ...injected.flatMap(({ envelope: { id } }) => openedWith.includes(id) ? [] : [{ id, unread: true as const }])],
        onCarried: (taken) => {
          const kept = new Set(taken);
          for (const one of carried) if (!kept.has(one.inputId)) runCells.carryDropped.add(one.inputId);
        },
        ...(startAdmission?.registration && { registration: startAdmission.registration }),
        ...(startAdmission?.requiredInput && { requiredInput: startAdmission.requiredInput }),
        ...(startAdmission !== undefined && startAdmission.allowQueuedOpening !== false && history === "session" ? { allowQueuedOpening: true } : {}),
        ...(acceptanceCheck === undefined ? {} : { assertBeforeAccept: acceptanceCheck === assertCurrent ? acceptanceCheck : () => { assertCurrent?.(); return acceptanceCheck(); } }),
      },
    );
  } catch (error) {
    // Run 没起来：这次尝试明确是被拒了，不留一条永远 `dispatching` 的。
    if (runCells.collaboration !== undefined) {
      await settleCollaborationAttempt(
        scope.boards,
        runCells.collaboration,
        { refused: isPrologueError(error) ? error.code : "RUN_START_FAILED" },
        (await scope.runtime.readClock()).wallTimeMs,
      ).catch((failure: unknown) => {
        pushLedgerFailure(scope.ledgerFailures, {
          kind: "collaboration-attempt-failed",
          detail: `attempt ${runCells.collaboration?.attempt ?? ""}: ${(failure as Error | undefined)?.message ?? "unknown reason"}`,
          ...(isPrologueError(failure) ? { code: failure.code } : {}),
        });
      });
    }
    throw error;
  }
  noteAcceptance(run.ref);
  launchedRun = run;
  // Only changes to the child's own step or a step above it can move its authority: route board events by board and node.
  if (assertCurrent !== undefined) {
    const authority = scope.subagentRegistry.linkForSession(session.ref.id)?.authority;
    await watchSubagentAuthority(scope.boards, run, assertCurrent,
      runCells.collaboration?.binding ?? (authority === undefined ? undefined : { board: authority.board.id, node: authority.node }));
  }
  if (runCells.collaboration !== undefined) {
    const binding = runCells.collaboration.binding;
    const started = run;
    scope.continuations.enter({ run: started.ref, session: session.ref, binding, cancel: () => started.cancel() });
    if (continuing !== undefined) {
      await scope.continuations.beginAtStart({ binding, continuationId: continuing.continuationId, revision: continuing.revision, run: started.ref, cancel: () => started.cancel() });
    }
  }

  // 开跑之后的订阅：脱敏时间线、终态收尾、父亲取消时孩子一起停。
  watchAgentRun(scope, launch, runCells);
  packHandedOff = true;

  return {
    run,
    control: launch.control,
    memory: createRunMemoryExpansion({ ...effectiveLimit, modelOrigin: config.memory.modelOrigin, binding: tools.runMemory, context: memoryContext, frozen, appId: identity.app.appId,
      nextId: scope.domainId, isStopped: () => launch.control.shouldStop() }),
    pack: assembledContext.pack,
    todo: launch.todo,
    evidence: launch.evidence,
    policy: policySnapshot,
  };
  } finally {
    // 没有交给一条跑起来的 Run：开跑失败了，或者这一次只整理历史。
    if (!packHandedOff && pinnedPack !== undefined) {
      scope.pinnedPackBindings.delete(pinnedPack);
      releaseSessionPackBinding({
        released: pinnedPack,
        remaining: scope.activePackBindings(),
        characters: scope.characters,
      });
    }
  }
}

type UsableObservation = (id: string, nowMs: number) => boolean;

/** Whether a Run of this Character may still use a stored output. `offered`: the tools it has; every registered one when not given. */
function observationsUsable(
  scope: Pick<AgentStartScope, "resources" | "observations" | "workspace" | "tools">,
  recipe: Pick<AgentLaunch, "session" | "runTool" | "rootRef" | "frozenWorkspaces" | "dynamicTools" | "runSystemTools" | "skillSnapshot"> & { readonly agent: Pick<AgentLaunch["agent"], "skillNames"> },
  character: string, told: Pick<OpeningsTold, "usable" | "toolOf">, offered?: ReadonlySet<string>,
): { readonly usable: UsableObservation; readonly mayShow: AgentLaunch["mayShow"] } {
  // An App's own tool runner keeps its outputs to the Run that made them. No other Run is named "".
  const reads = observationScopeOf(scope.workspace, { session: recipe.session.ref.id, character, run: recipe.runTool ? "" : null,
    rootRef: recipe.rootRef, workspaces: recipe.frozenWorkspaces });
  const catalog = scope.tools.freeze();
  const visible = offered ?? new Set([...recipe.runSystemTools.filter(tool => tool.available), ...scope.tools.list(), ...recipe.dynamicTools.map(tool => tool.registration)].map(tool => tool.name));
  const bindingOf = observationBindings(scope.workspace, { visible,
    registrationOf: name => recipe.runSystemTools.find(tool => tool.name === name && tool.available)?.registration ?? catalog.get(name),
    dynamicTools: recipe.dynamicTools, skillNames: recipe.agent.skillNames, skillSnapshot: recipe.skillSnapshot });
  const listing = (id: string) => skillEntryOf(scope.workspace, { visible, skillNames: recipe.agent.skillNames, skillSnapshot: recipe.skillSnapshot }, id)?.listing;
  const usable: UsableObservation = (id, nowMs) => told.usable(id, nowMs) ?? namedSourceUsable(id, { resources: scope.resources, listing }, nowMs) ??
    outputStands(id, { told, observations: scope.observations, reads, bindingOf });
  return { usable, mayShow: nowMs => ({ output: id => usable(id, nowMs), skill: id => bindingOf({ skill: id }), listing }) };
}

function forgetUnusable(checkpoint: AgentLaunch["checkpoint"], usable: UsableObservation, nowMs: number): void {
  checkpoint?.forget(id => usable(id, nowMs));
}

function openHistory(
  turns: Awaited<ReturnType<AgentLaunch["session"]["conversation"]>>["turns"],
  checkpoint: AgentLaunch["checkpoint"],
  as: Omit<NonNullable<Parameters<typeof historyWithCheckpoint>[1]>, "snapshot">,
): readonly TrackedHistoryMessage[] {
  // 存不下「压到了哪里」的会话（临时的、App 隐去过开场的），这一跑自己照样会压：哪些是人的话、哪一步已经做完，同样要说清。
  return historyWithCheckpoint(turns, { snapshot: checkpoint?.snapshot, ...as });
}

/** The history is open and belongs to exactly the Run described. Compact it and save where it reached. */
async function compactOpened(
  scope: Pick<AgentStartScope, "runtime" | "resources" | "observations" | "workspace" | "tools" | "fireObserved" | "liveRuns" | "startingSessions" | "recoveringSessions">,
  recipe: Parameters<typeof observationsUsable>[1] & Pick<AgentLaunch, "config" | "heldCompactor" | "windowTokens" | "compactAboveTokens"> & { readonly resolved: FrozenStart },
  character: string,
  opened: { readonly conversation: Awaited<ReturnType<AgentLaunch["session"]["conversation"]>> | undefined; readonly checkpoint: AgentLaunch["checkpoint"]; readonly inSegments: boolean },
  signal: AbortSignal,
): Promise<SessionCompaction> {
  const { session, config, heldCompactor } = recipe;
  const { conversation, checkpoint } = opened;
  if (heldCompactor === undefined) throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", 'Compacting a session needs the "context-compaction" slot or a compactor.');
  const last = conversation?.turns.at(-1)?.runRef;
  if (conversation === undefined || checkpoint === undefined || last === undefined) return { status: "skipped", usage: [] };
  const assertCurrent = (): void => {
    if (signal.aborted) throw createPrologueError("CANCELLED", "The compaction was cancelled.");
    if (session.state !== "active") throw createPrologueError("SESSION_NOT_ACTIVE", "This session is no longer active.");
    assertIdle(scope, session.ref.id);
  };
  assertCurrent();
  const hook = (when: "before" | "after") => scope.fireObserved(`compaction-${when}`, { session: session.ref.id }, { session: session.ref.id });
  if ((await hook("before")).blocked) return { status: "skipped", usage: [] };
  const told = openingsTold(conversation.turns, scope.resources);
  const { usable } = observationsUsable(scope, recipe, character, told);
  forgetUnusable(checkpoint, usable, (await scope.runtime.readClock()).wallTimeMs);
  // What is saved here outlives every permission to read memory: the memories told earlier are left out of it.
  const maxChars = untrustedCharLimit(config.context.maxUntrustedChars, recipe.windowTokens);
  const textLimits = { resourceMaxBytes: config.resource.publish.maxBytes, ...(maxChars !== undefined && { maxUntrustedChars: maxChars }), now: () => scope.runtime.readClock() };
  await told.read(checkpoint.snapshot?.covered, textLimits);
  // What the next Run mounts is held for it, as it is during a Run.
  const bindings = (recipe.resolved.mount.textResources ?? []).filter(one => one.stays !== undefined);
  const { history: tracked } = heldByMounts({ bindings, maxChars,
    texts: await readFrozenTextMaterials({ ...textLimits, store: scope.resources, bindings, maxItems: config.resource.intake.maxItemsPerBatch }),
    history: openHistory(conversation.turns, checkpoint, { told: told.rows([], maxChars), ...(maxChars !== undefined && { maxUntrustedChars: maxChars }) }) });
  const anchor = Math.max(1, (await session.replay(last)).length);
  const { compaction } = config.context;
  const outcome = await compactStoredHistory({
    opening: recordedOpening(tracked, tracked),
    compactor: heldCompactor,
    ...(opened.inSegments && { recorded: async () => recordedConversation(conversation.turns, await textsTold(conversation.turns, scope.resources, textLimits)) }),
    publish: (next, assertActive) => checkpoint.replace(last.id, anchor, next, assertActive),
    observations: { work: { canUseObservation: usable, canReadObservation: usable }, run: { now: () => scope.runtime.readClock() } },
    assertCurrent, signal,
    windowTokens: recipe.windowTokens, compactAboveTokens: recipe.compactAboveTokens, keepTailRatio: compaction.keepTailRatio,
    ...(compaction.maxOriginChars !== undefined && { maxOriginChars: compaction.maxOriginChars }),
    ...(compaction.maxSummaryBytes !== undefined && { maxSummaryBytes: compaction.maxSummaryBytes }),
  });
  if (outcome.status === "compacted") await hook("after");
  return outcome;
}

/**
 * **这一次 Run 真正生效的权限，冻成一份可寻址的快照。**
 *
 * Run 开始时写一次，Run 期间不许改——中途改规则影响的是下一次 Run。一次跑到一半权限被换掉的 Run，事后没有任何
 * 办法说清它到底是按哪一份跑的。**写不下去就是这一次起不来**：不允许「先跑着，权限稍后补」。同一份内容（同指纹）
 * 本进程里只落一次；临时会话不落盘，只在本进程里取得回（OM-C14）。
 */
async function snapshotRunPolicy(
  scope: Pick<RuntimeScope, "rules" | "posture" | "approval" | "runtime" | "policySnapshots">,
  sandbox: RuntimeScope["posture"]["sandbox"],
  durable: boolean,
  packRules: RuntimeScope["rules"],
): Promise<ReturnType<typeof freezePolicy>> {
  const snapshot = freezePolicy({
    rules: packRules.length ? [...scope.rules, ...packRules] : scope.rules,
    posture: { ...scope.posture, sandbox },
    approval: scope.approval,
    takenAtMs: (await scope.runtime.readClock()).wallTimeMs,
    mintRef: (id) => mintRef("policy-snapshot", id),
  });
  if (durable) await scope.policySnapshots.save(snapshot);
  else scope.policySnapshots.hold(snapshot);
  return snapshot;
}
