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

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { acceptSessionInjection } from "./session-injection.js";
import type { ArtifactRegistry } from "../../artifact/core/index.js";
import type { FrozenCharacter } from "../../character/core/index.js";
import type { MemoryEntry, MemoryStore } from "../../memory/core/index.js";
import type { SourceRegistry } from "../../source/core/index.js";
import { boundedCompactionOrigin, historyFromTurns, historyToOpening, wrapInputNote } from "../../context/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import { type ExactRef, createPrologueError, isPrologueError, mintRef } from "../../kernel/core/index.js";
import { runIdempotent, slotImpl } from "../../runtime/core/index.js";
import { freezeStart, inputIdText, offersAcknowledgement } from "../../agent/core/index.js";
import { assembleAgentContext, packToRecipeAndOpening } from "./agent-context.js";
import { assertRequiredTextMaterialsPacked, readFrozenTextMaterials } from "./agent-materials.js";
import { freezePolicy } from "../../effect-policy/core/index.js";
import type { AgentLaunch, MemoryChoice, RunCells } from "./agent-run-launch.js";
import { admitAgentStart } from "./agent-run-admission.js";
import { parkedRunCheck } from "./run-parking.js";
import { bindAgentTools, freezeAgentRecipe } from "./agent-run-recipe.js";
import { wireRunCollaborators } from "./agent-run-collaborators.js";
import { wireToolRunner } from "./agent-run-tool-runner.js";
import { driveAgentRun, watchAgentRun } from "./agent-run-drive.js";
import { resolveQueuedInputs } from "./agent-run-inputs.js";
import { openCollaborationAttempt, settleCollaborationAttempt } from "./agent-run-collaboration.js";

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
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly memory: MemoryStore | undefined;
  readonly receiptId: string;
  readonly sources: SourceRegistry;
  readonly artifacts: ArtifactRegistry;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}): Promise<{
  readonly recalled: readonly { readonly text: string; readonly origin: string }[];
  readonly mounted: readonly { readonly text: string; readonly origin: string }[];
  /** 注入、预算裁剪及已知引用缺失的结果；所有范围使用同一读取门。 */
  readonly memoryChoice?: MemoryChoice;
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
  const recalled = chosen?.items ?? [];

  /*
   * **挂了才看得见**：没挂的资料源这一轮搜不到，也不会有命中进包。
   *
   * 资产只带**标题和类型**：正文是资源，该走引用不该整份灌进上下文。
   * 「桌上有哪几样东西」是有用的，「每一样有多长」不是。
   */
  // 拿这一轮的问题去搜挂上的资料源。
  const question = input.messages.map((message) => message.text).join(" ");
  const mounted = [
    ...input.frozen.mount.sources.flatMap((id) => {
      const found = input.sources.search({
        ref: mintRef("source", id),
        query: question,
        limit: 3,
      });
      return found.hits.map((hit) => ({
        text: hit.chunk.text,
        origin: `${id}#${hit.chunk.origin}`,
      }));
    }),
    ...input.frozen.mount.artifacts.flatMap((id) => {
      const found = input.artifacts.list().find((one) => one.ref.id === id);
      return found === undefined ? [] : [{ text: `${found.type}: ${found.title}`, origin: id }];
    }),
  ];

  return { recalled, mounted, ...(chosen === undefined ? {} : { memoryChoice: chosen.choice }) };
}

/** 召回条目在包里的出处尾巴：从包里认回是哪一条、哪一版，不靠比正文。 */
const MEMORY_ORIGIN_TAG = /\s\[memory:([^@\]\s]+)@v(\d+)\]$/;

/**
 * App 点名的几条（`pinned`），或按几个格子自己召回（`scopes`，中文按两字切）。
 *
 * **点名的也要重读**：App 挑的那一刻和开跑这一刻之间，那条可能刚被删、被暂停或到期了——
 * 这时它不进包，记在 `unavailable` 里，而不是照着 App 手里的旧副本注入。
 */
async function chooseMemory(input: {
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly memory: MemoryStore;
  readonly receiptId: string;
  readonly appId: string;
  readonly messages: readonly ModelMessage[];
}): Promise<{ readonly items: readonly { readonly text: string; readonly origin: string }[]; readonly choice: MemoryChoice }> {
  const budget = input.frozen.memory.budgetChars ?? 2000;
  const unavailable: string[] = [];
  let entries: MemoryEntry[] = [];
  let segmentation: MemoryChoice["segmentation"] = "given";
  let retrieval: MemoryChoice["retrieval"];
  if (input.frozen.memory.pinned !== undefined) {
    for (const ref of input.frozen.memory.pinned) {
      const entry = await input.memory.get(ref, { readMode: input.frozen.memory.readMode ?? "task" });
      if (entry === undefined) unavailable.push(ref.id);
      else entries.push(entry);
    }
  } else {
    const text = input.messages.map((message) => message.text).join(" ");
    const result = await input.memory.recall({
      receiptId: input.receiptId,
      scopes: input.frozen.memory.scopes ?? [{ scope: "app", owner: input.appId }], text,
      readMode: input.frozen.memory.readMode ?? "task",
    });
    if (result.outcome === "cancelled") throw createPrologueError("CANCELLED", "Memory recall was cancelled.");
    // Recall is optional task context. Failed retrieval contributes no body and
    // remains distinguishable from an ordinary empty result in the Run event.
    retrieval = { receiptId: result.receiptId, outcome: result.outcome,
      ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }) };
    entries = result.hits.map((hit) => hit.entry);
    segmentation = result.segmentation;
  }
  // pinned 与跨范围合并也经过 Memory 的 canonical 重读、去重和整批预算求交。
  const packed = await input.memory.toContextItems({
    hits: entries.map((entry) => ({ entry, score: 1, by: "keyword" as const })),
    readMode: input.frozen.memory.readMode ?? "task",
  }, budget);
  const injected = packed.map((entry) => ({ id: entry.ref.id, version: entry.version }));
  const selected = new Set(injected.map((entry) => entry.id));
  const omitted = [...new Map(entries.filter((entry) => !selected.has(entry.ref.id))
    .map((entry) => [entry.ref.id, { id: entry.ref.id, version: entry.version }])).values()];
  const items = packed.map((entry) => ({ text: entry.text, origin: `${entry.origin} [memory:${entry.ref.id}@v${entry.version}]` }));
  return {
    items,
    choice: {
      method: input.frozen.memory.pinned !== undefined ? "pinned" : "recall",
      segmentation,
      ...(retrieval === undefined ? {} : { retrieval }),
      injected: Object.freeze(injected),
      omitted: Object.freeze(omitted),
      unavailable: Object.freeze(unavailable),
    },
  };
}

/** Recheck every carried reference immediately before each real model dispatch. */
function currentMemoryGuard(memory: MemoryStore | undefined, choice: MemoryChoice | undefined, readMode: "explicit" | "task", assertVersions: RuntimeScope["assertMemoryVersions"]) {
  return async (): Promise<() => void> => {
    const injected = choice?.injected ?? [];
    const entries = injected.length === 0 ? [] : await memory?.getMany(injected.map((used) => mintRef("memory", used.id)), { readMode });
    for (const used of injected) {
      const current = entries?.find((entry) => entry.ref.id === used.id);
      if (current === undefined || current.version !== used.version) {
        throw createPrologueError("MEMORY_NOT_ACCEPTED", "Memory carried by this Run is no longer current or authorized.");
      }
    }
    return () => assertVersions(choice?.injected ?? []);
  };
}

/** 包打好之后：因窗口放不下被丢掉的召回条目，从“注入”挪到“没放下”。 */
function settleMemoryChoice(choice: MemoryChoice, packOmitted: readonly { readonly source: string; readonly origin: string }[]): MemoryChoice {
  const dropped = new Set(packOmitted.filter((item) => item.source === "memory-recall")
    .map((item) => MEMORY_ORIGIN_TAG.exec(item.origin)?.[1]).filter((id): id is string => id !== undefined));
  if (dropped.size === 0) return choice;
  return {
    ...choice,
    injected: Object.freeze(choice.injected.filter((one) => !dropped.has(one.id))),
    omitted: Object.freeze([...choice.omitted, ...choice.injected.filter((one) => dropped.has(one.id))]),
  };
}

/**
 * Start an agent run. A run started under its step's continuation key takes the continuation up first and finds what the
 * wait brought already in its session, so the context it packs has it; should the start fail after that, the continuation
 * it claimed goes back to eligible (docs/slices/taskboard-collaboration.md, 接续).
 */
export async function runtimeStartAgentRun(
  scope: Parameters<typeof startAgentRunHere>[0],
  startInput: Parameters<Runtime["startAgentRun"]>[0],
) {
  // A session whose run is parked on a question starts nothing until that question is answered: refused before any write.
  const parked = parkedRunCheck({ parked: scope.parkedRuns, effects: scope.effects, boards: scope.boards, readClock: () => scope.runtime.readClock() },
    startInput.session.ref.id);
  if (parked !== undefined) await parked;
  const at = startInput.collaboration;
  const claimed = at === undefined ? undefined
    : await scope.continuations.claimAtStart({ binding: at, key: startInput.agent.idempotencyKey, session: startInput.session.ref });
  try {
    return await startAgentRunHere(scope, startInput, claimed?.revision);
  } catch (error) {
    if (claimed?.own === true && at !== undefined) await scope.continuations.abandonAtStart({ binding: at, revision: claimed.revision }).catch(() => undefined);
    throw error;
  }
}

async function startAgentRunHere(
  scope: Pick<
    RuntimeScope,
    | "runtime"
    | "domainId"
    | "input"
    | "assembled"
    | "posture"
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
    | "resources"
    | "compactorImpl"
    | "policySnapshots"
    | "effectScopes"
    | "effects"
    | "workspace"
    | "tools"
    | "systemTools"
    | "selectAdapter"
    | "speaks"
    | "runtimeToolRunner"
    | "sessionPacks"
    | "packs"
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
    | "childStartBarrier"
    | "subagentRegistry"
    | "knownSessions"
    | "liveRuns"
    | "recoveringSessions"
    | "parkedRuns"
    | "boards"
    | "harnesses"
    | "surfaces"
    | "delivery"
    | "clockMs"
    | "background"
    | "waits"
    | "lineageOf"
    | "toldTasks"
    | "continuations"
    | "characters"
    | "artifacts"
    | "sources"
    | "configWith"
    | "bindRunMemory"
    | "assertMemoryVersions"
    | "sessionDeps"
    | "sharedSystemToolDeps"
    | "buildInvoker"
    | "makeMutator"
  >,
  startInput: Parameters<Runtime["startAgentRun"]>[0],
  /** When this run is its step's continuation: the revision of the claim it starts under. */
  continuing: number | undefined,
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
    remindedChecks: 0,
    foundTools: new Set(),
    collaboration: undefined,
    hasTodos: () => false,
    acknowledgementTargets: undefined,
  };
  const admitted = Object.assign(pending, admitAgentStart(scope, pending));
  const recipe = Object.assign(admitted, freezeAgentRecipe(scope, admitted));

  // 历史、固定文本资料和幂等提交：这几步要 await，所以留在编排里，先后和次数都和原来一样。
  const { store, resources } = scope;
  const { session, history, config, resolved } = recipe;
  // 只补交已经接受的信封；失败在开跑前暴露，不在缺报告的上下文上继续。
  for (const envelope of scope.delivery.list({ to: session.ref })) {
    if (envelope.kind === "inject" && envelope.state === "accepted") {
      await acceptSessionInjection({ delivery: scope.delivery, session, envelope: envelope.ref, nowMs: (await scope.runtime.readClock()).wallTimeMs });
    }
  }
  /*
   * 会话排队里的输入带不带：App 说的算，没说按会话设置。点名的不在队列里，这一次起不来、
   * 不消耗幂等键、零出网。真正带走在 Session 开跑那一笔里再核一次。
   */
  const { carried, knownKeys } = await resolveQueuedInputs(session, recipe.queuedChoice);
  // freezeStart 已在第一次 await 前复制并冻结引用；历史读取失败仍不消耗幂等键。
  const conversation = history === "session" ? await session.conversation() : undefined;
  const historyMessages = conversation === undefined ? undefined : historyFromTurns(conversation.turns);
  // 接着的这段历史里 `find-tools` 交出过形状的，这一跑照样声明：模型在历史里见过、用过它们。
  for (const turn of conversation?.turns ?? []) for (const name of turn.toolsFound ?? []) runCells.foundTools.add(name);

  /*
   * 固定文本资料在幂等提交前读完。引用已经冻在配方里；正文不进
   * FrozenStart。读失败不消耗键。
   */
  const textMounted = await readFrozenTextMaterials({
    store: resources,
    bindings: resolved.mount.textResources ?? [],
    maxItems: config.resource.intake.maxItemsPerBatch,
    resourceMaxBytes: config.resource.publish.maxBytes,
    now: () => scope.runtime.readClock(),
  });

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
   * 这一笔不产出值——同键同内容时账上那份和刚算出来的这份是同一
   * 份内容（指纹相等正是这个意思），所以直接用 `resolved`。要它是
   * 为了那道**门**和那份**落盘回执**。
   */
  await runIdempotent(
    store,
    {
      command: "agent-start",
      key: resolved.idempotencyKey,
      fingerprint: resolved.fingerprint,
    },
    async () => resolved,
  );
  const frozen = resolved;
  const frozenRecipe = Object.assign(recipe, { historyMessages, textMounted, frozen, carried, knownKeys });

  // 二、这一轮的工具面：谁能写、能用哪些工具、由谁干活。
  const tools = Object.assign(frozenRecipe, bindAgentTools(scope, frozenRecipe, runCells));

  // 装上下文：召回的材料、已接受的注入、人的那段话（钩子可改可拦）、按预算打包、冻这一次的策略快照。
  // 这一段一半是 await、一半是同步，也留在编排里。
  const {
    input, posture, assembly, identity, policySnapshots, workspace, fireObserved,
    artifacts, sources,
  } = scope;
  const { rootRef, start, input_context, rootless, available, skillSnapshot } = tools;
  /*
   * 三点五 / 三点六、这一轮**额外带进来的材料**：召回的记忆、
   * 挂上的资料命中和资产。
   *
   * 两样都**按数据进包**，一视同仁——一段召回的记忆和一段检索出来
   * 的文档都改不了指令，也改不了权限。
   */
  const { recalled, mounted: searched, memoryChoice } = await gatherMaterial({
    frozen,
    memory: tools.runMemory, receiptId: `memory-${scope.domainId()}`,
    sources,
    artifacts,
    appId: identity.app.appId,
    messages: start.messages,
  });
  const mounted = [...searched, ...textMounted];
  /*
   * 已接受的注入**进这一轮的包**。Session 那一层只把它们并进 Run 记录
   * （开场事件），而循环发给模型的是这里打的包——不进包的话，接受了
   * 的信在账上有、模型眼前没有。带走仍由 Session 在开跑那一刻清掉。
   */
  const injected = (await session.pendingInjections()).map((one) => ({
    origin: `injected:${one.from.id}`,
    text: one.text,
  }));

  // 四、装上下文：项目指令（要信任）、嵌套规则、用户消息，按预算打包。
  // 打包这一段 App 换得掉。不换就用内置那套。
  const packContext =
    slotImpl<typeof assembleAgentContext>(assembly, input.slots, "context-pack") ??
    assembleAgentContext;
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
  const promptMessages = Array.isArray(submitted.rewritten)
    ? (submitted.rewritten as typeof start.messages)
    : start.messages;

  /*
   * 本轮模型看得见哪些 Skill。
   *
   * **`autoSelect` 关着就一个都不给。** 目录不进包时，模型手上那个
   * `invoke-skill` 只有在 App 或人点名之后才用得上——它自己找不到
   * 可调的东西。开着才把「允许自动选用」的那几条摆出来：
   * `forAutoSelection` 会把没打开自动选用的挡在外面。
   *
   * 还要再过一次本轮名单：开跑时点了 `skillNames`，目录里也只能
   * 有那几条，否则模型看得见却调不动。
   */
  const visibleSkills = !rootless && config.skill.autoSelect
    ? skillSnapshot
        .catalog({ capabilities: available, forAutoSelection: true })
        .entries.filter(
          (entry) => frozen.skillNames === undefined || frozen.skillNames.includes(entry.id),
        )
        .map((entry) => {
          const parameters = skillSnapshot.resolve(entry.ref).manifest.parameters;
          const summary = `skill ${entry.id}@${entry.version} (${entry.shape}): ${entry.label}`;
          return {
            origin: `skill:${entry.id}@${entry.version}`,
            // 原有摘要加上调用参数合同。无 schema 明确不收参数；
            // 有 schema 给完整 JSON。正文按需才读。
            text:
              parameters === undefined
                ? `${summary}\nThis skill takes no parameters; omit parameters or pass an empty object.`
                : `${summary}\nparameters: ${JSON.stringify(parameters)}`,
          };
        })
    : [];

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
  const packFor = async (who: FrozenCharacter) => {
    const assembled = await packContext({
      ...(rootRef === undefined
        ? { workspace: "none" as const }
        : { reader: workspace.reader(rootRef, workspace.ignoreFor(rootRef)), workingDirectory: joinInsideRoot(
            workspace.get(rootRef)?.workingDirectory ?? ".", frozen.workingDirectory,
          ) }),
      rootIgnoreLines: rootRef === undefined ? [] : workspace.get(rootRef)?.ignoreLines ?? [],
      persona: await gatherPersona({
        character: who,
        readChunk: (ref, offset) => resources.readChunk(ref, offset),
        maxChars: config.context.maxInstructionChars,
      }),
      skills: visibleSkills,
      // **读到底会落在哪**，就从哪一层往回走。
      //
      // 这里有两个「工作目录」：根上那一份（`changeWorkingDirectory`
      // 改的，读口按它解析）和这一次运行自己给的那一段。分层拼接要
      // 跟着**实际生效的那个**——只看其中一个的话，模型看到的规矩会
      // 和它实际能读到的文件对不上。

      // 钩子改写过的那一份。没改就是原来那一份。
      // 显式续聊只把本轮新用户任务送进 `messages`；历史走 conversation，
      // 按原角色和数据来源入模，不经过 source:user 那条扁平路径，
      // 也不把旧工具调用放进待执行队列。
      messages:
        history === "session"
          ? promptMessages.filter((message) => message.role === "user")
          : promptMessages,
      options: input_context ?? {},
      config: config.context,
      now: () => scope.runtime.readClock(),
      recalled,
      injected,
      mounted,
      ...(historyMessages === undefined || historyMessages.length < 1
        ? {}
        : { conversation: historyMessages }),
    });
    assertRequiredTextMaterialsPacked(assembled.pack, textMounted);
    return assembled;
  };

  const assembledContext = await packFor(runCells.character);
  // 记下这一跑实际用了哪几条记忆：窗口放不下而被丢掉的，算“没放下”。
  const memoryUsed = memoryChoice === undefined ? undefined : settleMemoryChoice(memoryChoice, assembledContext.pack.omitted);
  const assertMemoryCurrent = currentMemoryGuard(tools.runMemory, memoryUsed, frozen.memory.readMode ?? "task", scope.assertMemoryVersions);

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
  const splitPack = (one: typeof assembledContext.pack) => packToRecipeAndOpening(one);
  const opened = splitPack(assembledContext.pack);
  const acknowledging = offersAcknowledgement(tools.toolSpecs());
  const opening = [
    ...historyToOpening(assembledContext.pack.conversation).map((message) => {
      const origin = boundedCompactionOrigin(message.origin);
      return {
        role: message.role,
        text: message.text,
        source: message.source,
        preserve: false as const,
        ...(origin === undefined ? {} : { origin }),
      };
    }),
    ...opened.opening,
    /*
     * 从会话排队里带进来的那几条，排在本轮任务之后，和这一跑里收下的补充同一个样子：人的原样，
     * 应用 / 同伴的以数据包裹。保留到压缩之后——它们是人交代的话。
     */
    ...carried.flatMap((one) => [
      one.source === "person"
        ? { role: "user" as const, text: one.text, source: "user" as const, origin: "steer", preserve: true }
        : { role: "user" as const, text: wrapInputNote(one.source, one.text), source: "context-data" as const, origin: "steer", preserve: true },
      // 紧跟一条只有编号的说明：模型凭它在 `acknowledge-inputs` 里点名这一条（不带正文，压缩后仍在）。名单里没有它就不写。
      ...(acknowledging
        ? [{ role: "user" as const, text: inputIdText(one.inputId), source: "runtime" as const, origin: "runtime:input-id", preserve: true }]
        : []),
    ]),
  ];

  /*
   * 循环每一轮现取的那份配方。
   *
   * 开跑时是上面这一包；接管换了角色之后，那一步会重打一包放到
   * 这里，下一轮自然拿到新的人格。**指纹跟着包一起换**——提示
   * 缓存按它判前缀变没变。
   */
  runCells.currentPrompt = {
    messages: opened.recipe,
    fingerprint: assembledContext.pack.fingerprint,
  };

  /*
   * **这一次 Run 真正生效的权限，冻成一份可寻址的快照。**
   *
   * Run 开始时写一次，Run 期间不许改——中途改规则影响的是下一次
   * Run。一次跑到一半权限被换掉的 Run，事后没有任何办法说清它
   * 到底是按哪一份跑的。
   *
   * **写不下去就是这一次起不来**：不允许「先跑着，权限稍后补」。
   */
  const policySnapshot = freezePolicy({
    rules: input.rules ?? [],
    posture: { ...posture, sandbox: frozen.sandbox },
    takenAtMs: (await scope.runtime.readClock()).wallTimeMs,
    mintRef: (id) => mintRef("policy-snapshot", id),
  });
  await policySnapshots.save(policySnapshot);
  const context = Object.assign(tools, { promptMessages, packFor, assembledContext, memoryUsed, assertMemoryCurrent, splitPack, opening, policySnapshot });

  // 接线：控制面、证据账、待办、调用器、子任务写回和派出。
  const collaborators = Object.assign(context, wireRunCollaborators(scope, context, runCells));

  // 接线：这一轮谁来跑工具，以及装成循环要的开始输入。
  const execution = wireToolRunner(scope, collaborators, runCells);
  packedStart = execution.packed;
  const { packed: _packed, ...executor } = execution;
  const launch = Object.assign(collaborators, executor);
  const packed = packedStart;
  /*
   * 绑了任务图节点的跑，**到了要开跑的这一步才开尝试**：前面任何一步失败（钩子拦下、打包失败）都不在图上留
   * 一次没人收场的尝试。Run 绑到尝试上是驱动器开跑后的第一件事，早于首个 Provider 请求。
   */
  const boundTo = launch.collaboration;
  if (boundTo !== undefined) {
    runCells.collaboration = await openCollaborationAttempt(
      scope.boards,
      boundTo,
      { session: session.ref, character: launch.agent.characterRef },
      frozen.idempotencyKey,
      (await scope.runtime.readClock()).wallTimeMs,
    );
  }
  let run: Awaited<ReturnType<typeof session.startRun>>;
  try {
    run = await session.startRun(
      packed,
      (ctx) => driveAgentRun(scope, launch, runCells, ctx),
      carried.length < 1 ? undefined : { carry: carried.map((one) => one.inputId) },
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
        scope.ledgerFailures.push({
          seq: scope.ledgerFailures.length + 1,
          kind: "collaboration-attempt-failed",
          detail: `attempt ${runCells.collaboration?.attempt ?? ""}: ${(failure as Error | undefined)?.message ?? "unknown reason"}`,
          ...(isPrologueError(failure) ? { code: failure.code } : {}),
        });
      });
    }
    throw error;
  }
  launchedRun = run;
  if (runCells.collaboration !== undefined) {
    const binding = runCells.collaboration.binding;
    const started = run;
    scope.continuations.enter({ run: started.ref, session: session.ref, binding, cancel: () => started.cancel() });
    if (continuing !== undefined) {
      await scope.continuations.beginAtStart({ binding, revision: continuing, run: started.ref, cancel: () => started.cancel() });
    }
  }

  // 开跑之后的订阅：脱敏时间线、终态收尾、父亲取消时孩子一起停。
  watchAgentRun(scope, launch, runCells);

  const { control, todo, evidence } = launch;
  return {
    run,
    control,
    pack: assembledContext.pack,
    todo,
    evidence,
    policy: policySnapshot,
  };
}
