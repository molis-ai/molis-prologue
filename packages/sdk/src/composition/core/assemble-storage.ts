/**
 * **装配的第二、三相：存储与目录。**
 *
 * 存储、资源库、副作用链、工作区，以及各张目录和注册表。这两相都只造**对象**，不碰 Host。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { createWebSearchAdapterRegistry } from "../../source/core/index.js";
import type { ContextCompactor } from "../../context/core/index.js";
import { createPackRegistry } from "../../scenario-pack/core/index.js";
import type { SessionPackBinding } from "../../scenario-pack/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import { type ExactRef, isPrologueError } from "../../kernel/core/index.js";
import { createSeededRandom, createSystemRandom, ScopedStorage, slotImpl } from "../../runtime/core/index.js";
import type { Run } from "../../session/core/index.js";
import {
  BUILT_IN_ADAPTERS,
  BUILT_IN_IMAGE_ADAPTERS,
  BUILT_IN_SPEECH_ADAPTERS,
  BUILT_IN_TRANSCRIPT_ADAPTERS,
} from "../../model/plugin/registry.js";
import { BUILT_IN_WEB_SEARCH_ADAPTERS } from "../../source/plugin/registry.js";
import {
  type ProtocolAdapter,
  type ProtocolCapabilities,
  type SelectAdapter,
  createAdapterRegistry,
  createModelCatalog,
  protocolCapabilitiesOf,
  type ResourceBinding,
  createImageAdapterRegistry,
  createSpeechAdapterRegistry,
  createTranscriptAdapterRegistry,
} from "../../model/core/index.js";
import {
  type ResourceStore,
  createResourceStore,
  createStoredPublishedResources,
  isLineageSnapshot,
  type DocumentParser,
  type BoundAttachments,
  bindAttachments,
} from "../../resource/core/index.js";
import { createWorkspace } from "../../workspace/core/index.js";
import {
  createToolCatalog,
  resolveSystemTools,
  type DynamicTool,
  type ToolRunner,
  DEFAULT_TOOL_LIMITS,
  toolPoolWidth,
} from "../../tool/core/index.js";
import {
  createEffectChain,
  createStoredPolicy,
  isPolicySnapshot,
  type PolicySnapshot,
} from "../../effect-policy/core/index.js";
import type { RuntimePolicySnapshots } from "./runtime-scope.js";
import { decodeMetadata, encodeMetadata } from "../../host/core/index.js";
import type { ConditionCheckers } from "../../orchestration/core/index.js";
import type { CheckerParams } from "../../tool/core/index.js";
import { createRunPermissions } from "./runtime-permissions.js";
import { createCredentialNames } from "./credential-names.js";
import { resolveQuestionnaireLimits } from "../../effect-policy/core/index.js";

/**
 * 原 Review 是否仍能经 Resource 公开分块读口完整读出。
 * 核原引用、分块边界、实际结束和总长度；不解析正文、不复制、不新建资源。
 */
async function originalReviewBytesReadable(
  resources: Pick<ResourceStore, "inspect" | "readChunk">,
  ref: ExactRef<"resource">,
): Promise<boolean> {
  const handle = resources.inspect(ref);
  if (
    handle === undefined ||
    handle.ref.id !== ref.id ||
    handle.ref.revision !== ref.revision ||
    !Number.isInteger(handle.byteLength) ||
    handle.byteLength < 0
  ) {
    return false;
  }
  try {
    let offset = 0;
    let seen = 0;
    for (;;) {
      const chunk = await resources.readChunk(ref, offset);
      if (chunk.offset !== offset) {
        return false;
      }
      const size = chunk.bytes.byteLength;
      if (size < 1) {
        return chunk.done && seen === handle.byteLength && offset === handle.byteLength;
      }
      seen += size;
      offset += size;
      if (seen > handle.byteLength) {
        return false;
      }
      if (chunk.done) {
        return seen === handle.byteLength;
      }
      if (offset >= handle.byteLength) {
        return false;
      }
    }
  } catch {
    return false;
  }
}

/**
 * 批准时核原 Review 还在不在（OM-C16）：每次只查元数据（引用、修订、长度）；整份按块读通**只在本进程第一次**，
 * 读通过的引用记下——同一引用同一修订就是同一份字节，不在每次批准时整份重读。读不通的不记，下次照样再核。
 */
function reviewAvailability(
  resources: Pick<ResourceStore, "inspect" | "readChunk">,
): (ref: ExactRef<"resource">) => Promise<boolean> {
  const readable = new Set<string>();
  return async (ref) => {
    const handle = resources.inspect(ref);
    if (handle === undefined || handle.ref.id !== ref.id || handle.ref.revision !== ref.revision) return false;
    const key = `${ref.id}@${ref.revision}`;
    if (readable.has(key)) return true;
    const ok = await originalReviewBytesReadable(resources, ref);
    if (ok) readable.add(key);
    return ok;
  };
}

/**
 * 权限快照落盘。**跨重启还在，能按引用取回**——审计正是事后的事。
 *
 * 引用就是指纹：本进程里落过（或确认已在盘上）的那一份记在 `known`，同一份再来零读零写（OM-C14）。临时会话的
 * 那一份只 `hold` 在本进程、不落盘——会话本身就不跨重启。
 */
function policySnapshotStore(store: ScopedStorage): RuntimePolicySnapshots {
  const known = new Map<string, PolicySnapshot>();
  const durable = new Set<string>();
  return {
    hold(snapshot) {
      if (!known.has(snapshot.ref.id)) known.set(snapshot.ref.id, snapshot);
    },
    async save(snapshot) {
      if (durable.has(snapshot.ref.id)) return;
      const key = { kind: "policy-snapshot" as const, id: snapshot.ref.id };
      const held = await store.get(key);
      if (held !== undefined && !held.tombstoned) {
        // 同一份内容同一个引用，已经写过就不用再写。
        durable.add(snapshot.ref.id);
        return;
      }
      try {
        await store.commit({
          ...key,
          expectedVersion: 0,
          metadata: encodeMetadata(snapshot),
        });
      } catch (error) {
        /*
         * 两个同引用的 Run 都看见缺失时，第二次条件写会撞上已经
         * 成功的那一条。只承认这一次冲突，并且重读必须真的拿到
         * 同一引用的非墓碑记录——读失败、别的存储故障、仍缺失
         * 都不能当成已经保存。
         */
        if (!isPrologueError(error) || error.code !== "STORAGE_CONFLICT") {
          throw error;
        }
        const confirmed = await store.get(key);
        if (confirmed === undefined || confirmed.tombstoned) {
          throw error;
        }
      }
      durable.add(snapshot.ref.id);
      known.set(snapshot.ref.id, snapshot);
    },
    async load(id) {
      const remembered = known.get(id);
      if (remembered !== undefined) return remembered;
      const held = await store.get({ kind: "policy-snapshot", id });
      return held === undefined || held.tombstoned
        ? undefined
        : decodeMetadata(held, isPolicySnapshot, "policy snapshot");
    },
  };
}

/**
 * 存储、资源库、副作用链和工作区。
 *
 * 副作用链（`effects`）和它的等待账在这里建：**整台 Runtime 只有这一条**，
 * 工具、命令、补丁、子任务后面都挂在它上面。落盘失败报到事件账失败那一处，不吞。
 */
export function assembleStorage(
  scope: Pick<
    RuntimeScope,
    | "assembly"
    | "cells"
    | "identity"
    | "input"
    | "posture"
    | "approval"
    | "rules"
    | "runtimeConfig"
  >,
): Pick<
  RuntimeScope,
  | "ledgerFailures"
  | "credentialNames"
  | "store"
  | "random"
  | "live"
  | "resources"
  | "compactorImpl"
  | "documentParsers"
  | "policySnapshots"
  | "dispatchHold"
  | "effectScopes"
  | "effects"
  | "runPermissions"
  | "workspace"
> {
  const { input, posture, approval, runtimeConfig, rules, assembly, identity, cells } = scope;

  // 没人接的事件账失败。**至少留在这里问得出来**，不彻底消失。
  const ledgerFailures: AuditEntry[] = [];
  const store = new ScopedStorage(input.host.storage, identity, input.storageGuard);
  const random =
    input.randomSeed === undefined
      ? createSystemRandom()
      : createSeededRandom(input.randomSeed);
  // 关闭时要排空，所以开出去的 Run 都记着。
  const live = new Set<Run>();
  const resources = createResourceStore(
    () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    runtimeConfig.resource.publish,
    {
      /**
       * 血缘与保留窗口落盘。**元数据即可**——它是一张图，不是正文。
       * 租约不在里面：需求要求重启后重新申明。
       */
      async load() {
        const held = await store.get({ kind: "lineage", id: "graph" });
        if (held === undefined || held.tombstoned) {
          return undefined;
        }
        return decodeMetadata(held, isLineageSnapshot, "lineage graph");
      },
      async save(state) {
        const held = await store.get({ kind: "lineage", id: "graph" });
        await store.commit({
          kind: "lineage",
          id: "graph",
          expectedVersion: held?.version ?? 0,
          metadata: encodeMetadata(state),
        });
      },
      // 血缘里一条读不了的记录单独跳过、Runtime 照常建起来；跳过要看得见（不带 id）。
      onSkipped(detail) {
        pushLedgerFailure(ledgerFailures, { kind: "stored-row-skipped", detail });
      },
    },
    createStoredPublishedResources(store, runtimeConfig.resource.publish.maxChunkBytes),
  );
  /** 装了哪些文档解析器。**没装就是没有**——不给一个假的。 */
  /**
   * 压缩摘要器：**这一槽 ready 时才有**。
   *
   * 读一次存起来，不在三元里调两遍——调两遍时编译器认不出第二遍已经
   * 判过，而更要紧的是「判的那一份」和「用的那一份」得是同一份。
   */
  const compactorImpl = slotImpl<ContextCompactor>(assembly, input.slots, "context-compaction");
  const documentParsers =
    slotImpl<readonly DocumentParser[]>(assembly, input.slots, "document-parser") ?? [];
  const policySnapshots = policySnapshotStore(store);
  const policyStore = createStoredPolicy(store);
  const effectScopes = new WeakMap<object, import("../../effect-policy/core/index.js").EffectScopeAuthority>();
  const runPermissions = createRunPermissions(input.permissions, ledgerFailures, live, store);
  const dispatchHold: RuntimeScope["dispatchHold"] = { current: undefined };
  const effects = createEffectChain({
    store: policyStore,
    scopeAuthority: effectScopes,
    // 派出权威在 Host 那边。**JS 侧的计数器不算已派出。**
    authority: input.host,
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    rules,
    posture,
    approval,
    // 问卷开题与答题用同一份上界（`config.tool.questionnaire`）；`ask-user` 解析参数时也是这一份。
    ...(runtimeConfig.tool.questionnaire === undefined ? {} : { questionnaireLimits: runtimeConfig.tool.questionnaire }),
    reviewAvailable: reviewAvailability(resources),
    ...(runPermissions === undefined ? {} : { permissions: runPermissions.wiring }),
    // 会话树停写的那一道在子任务登记建好之后才接上（`assembleSubagents`）；之前没有会话树，也就不停。
    dispatchHold: (effect) => dispatchHold.current?.(effect),
    // 已知的派出结果没落上盘：记一笔，不吞（内存里仍是那个结果，重启时按 Host 栅栏重新分类）。
    onDispatchStoreFailure: (id, error) => {
      pushLedgerFailure(ledgerFailures, {
        kind: "ledger-write-failed",
        detail: `effect ${id}: ${(error as Error | undefined)?.message ?? "unknown reason"}`,
      });
    },
  });
  /*
   * 落盘失败报到事件账失败那一处去。**不吞**——吞了就等于重启之后
   * 那笔等待悄悄不见了，而链上那一笔副作用还在等一个永远不来的答案。
   */
  effects.pendings.onStoreFailure((id, error) => {
    pushLedgerFailure(ledgerFailures, {
      kind: "pending-store-failed",
      detail: `pending ${id}: ${(error as Error | undefined)?.message ?? "unknown reason"}`,
    });
  });
  const workspace = createWorkspace({
    host: input.host,
    defaultPosture: posture.sandbox,
    defaultIgnored: runtimeConfig.context.ignored,
    ...(runtimeConfig.workspace.read === undefined ? {} : { readLimits: runtimeConfig.workspace.read }),
  });
  return {
    ledgerFailures,
    credentialNames: createCredentialNames(input.host),
    store,
    random,
    live,
    resources,
    compactorImpl,
    documentParsers,
    policySnapshots,
    dispatchHold,
    effectScopes,
    effects,
    runPermissions,
    workspace,
  };
}

function mergeByProtocol<T extends { readonly protocol: string }>(
  supplied: readonly T[] | undefined,
  builtIn: readonly T[],
): readonly T[] {
  const extra = supplied ?? [];
  return [...extra, ...builtIn.filter((one) => !extra.some((given) => given.protocol === one.protocol))];
}

/**
 * 装配协议线。**App 自带的盖掉同名内置。**
 *
 * 注册表本身拒重名（两份抢同一个协议名，取到哪份要看装配顺序），所以
 * 在**进它之前**就去重——覆盖这件事发生在这里，看得见，而不是靠一个
 * 不确定的遍历顺序。
 *
 * `speaks` 是「这次装配说得了哪些协议」。目录据此报就绪，**不照一份
 * 硬编码名单**：硬编码的话，App 装上第三条 adapter，目录还会说它
 * `unknown`——「能不能用」和「装了什么」就成了两个互不相干的答案。
 */
function assembleProtocols(extra: readonly ProtocolAdapter[] | undefined): {
  readonly select: SelectAdapter;
  readonly speaks: ReadonlySet<string>;
  readonly capabilities: readonly ProtocolCapabilities[];
} {
  const supplied = extra ?? [];
  const overridden = new Set(supplied.map((one) => one.protocol));
  const assembled = [
    ...supplied,
    ...BUILT_IN_ADAPTERS.filter((one) => !overridden.has(one.protocol)),
  ];
  return {
    select: createAdapterRegistry(assembled),
    speaks: new Set(assembled.map((one) => one.protocol)),
    capabilities: Object.freeze(assembled.map(protocolCapabilitiesOf)),
  };
}

/**
 * 各张目录和注册表：工具、协议、出图 / 说话 / 听写 / 搜索四张适配器表、场景包、
 * 模型目录，以及两个被好几处共用的小闭包（抓网页、挂附件）。
 *
 * 四张适配器表**各自独立**：它们只在「按协议名选、选不到就失败」这件事上一样，
 * 消息形状、解析、计费单位都不同，合成一张会让一个只接了一样的 App 拿到不认识消息的 adapter。
 */
export function assembleCatalogs(
  scope: Pick<
    RuntimeScope,
    | "assembled"
    | "assembly"
    | "cells"
    | "input"
    | "ledgerFailures"
    | "random"
    | "report"
    | "resources"
    | "runtimeConfig"
  >,
): Pick<
  RuntimeScope,
  | "tools"
  | "systemTools"
  | "selectAdapter"
  | "speaks"
  | "imageAdapters"
  | "speechAdapters"
  | "transcriptAdapters"
  | "webSearchAdapters"
  | "runtimeToolRunner"
  | "sessionPacks"
  | "pinnedPackBindings"
  | "activePackBindings"
  | "sessionDynamicTools"
  | "providedExecutorNames"
  | "packs"
  | "models"
  | "fetchPageHere"
  | "bindAttachmentsHere"
> {
  const { input, assembled, runtimeConfig, assembly, cells, report, random, resources, ledgerFailures } = scope;

  const clamped = (what: string, askedMs: number, appliedMs: number): void => {
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: `${what} asked for a ${String(askedMs)} ms timeout; it runs with the Runtime ceiling of ${String(appliedMs)} ms.` });
  };
  // App 自己把快的那一档配得高过天花板：配置里已按天花板算，这里告诉它一声。
  const askedQuick = input.config?.tool?.quickTimeoutMs;
  if (askedQuick !== undefined && Number.isSafeInteger(askedQuick) && askedQuick > runtimeConfig.tool.quickTimeoutMs) {
    clamped("config.tool.quickTimeoutMs", askedQuick, runtimeConfig.tool.quickTimeoutMs);
  }
  // 池宽写坏了（小于 1、不是数）：配置里已按 1 算，这里告诉 App 一声。
  const askedPool = input.config?.tool?.maxParallel;
  if (askedPool !== undefined && toolPoolWidth(askedPool).clamped) {
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: `config.tool.maxParallel asked for ${String(askedPool)}; read-only tool calls run one at a time (pool width 1).` });
  }
  /*
   * 写坏的超时（不是正数、带小数、不是安全整数）：配置里已夹紧或按缺省算，这里告诉 App 一声。
   * 合法的快档高过天花板那一种上面已经说过，不重复。
   */
  for (const name of ["maxTimeoutMs", "quickTimeoutMs"] as const) {
    const asked = input.config?.tool?.[name];
    const applied = name === "maxTimeoutMs" ? runtimeConfig.tool.maxTimeoutMs : runtimeConfig.tool.quickTimeoutMs;
    if (asked === undefined || asked === applied || (name === "quickTimeoutMs" && Number.isSafeInteger(asked) && asked > applied)) continue;
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: asked === Number.POSITIVE_INFINITY
        ? `config.tool.${name} asked for no ceiling (Infinity); ${String(applied)} ms is used, the largest whole number that can be stored.`
        : `config.tool.${name} asked for ${String(asked)}; it is not a whole number of milliseconds of at least 1, so ${String(applied)} ms is used.` });
  }
  // 问卷上界写坏了的那几项：已夹紧或按缺省算。
  const questionnaireClamped = resolveQuestionnaireLimits(input.config?.tool?.questionnaire).clamped;
  if (questionnaireClamped.length > 0) {
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: `config.tool.questionnaire had values that are not whole numbers from 1 to 1000000 (${questionnaireClamped.join(", ")}); they were clamped or left at the default.` });
  }
  // 别的计数上限写坏了（不到 1、带小数、并发超过物理顶）：配置里已夹紧，这里告诉 App 一声（113-7 OM-C13）。
  const counts: readonly [string, unknown, number | undefined][] = [
    ["skill.maxSummaryChars", input.config?.skill?.maxSummaryChars, runtimeConfig.skill.maxSummaryChars],
    ["session.maxInputOriginalChars", input.config?.session?.maxInputOriginalChars, runtimeConfig.session.maxInputOriginalChars],
    ["memory.maxRevisionsPerEntry", input.config?.memory?.maxRevisionsPerEntry ?? input.config?.memory?.limits?.maxRevisionsPerEntry,
      runtimeConfig.memory.maxRevisionsPerEntry],
    ["source.maxChunkChars", input.config?.source?.maxChunkChars, runtimeConfig.source.maxChunkChars],
    ["source.maxChunks", input.config?.source?.maxChunks, runtimeConfig.source.maxChunks],
    ["source.maxParallelReads", input.config?.source?.maxParallelReads, runtimeConfig.source.maxParallelReads],
  ];
  for (const [name, asked, applied] of counts) {
    if (typeof asked !== "number" || asked === applied) continue;
    // 「不设上限」（Infinity）不是写坏：只是夹到了能存下的最大值或物理顶，分开说。
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: asked === Number.POSITIVE_INFINITY
        ? `config.${name} asked for no ceiling (Infinity); the highest allowed value, ${String(applied)}, is used.`
        : `config.${name} asked for ${String(asked)}; it is not a whole number in the allowed range, so ${String(applied)} is used.` });
  }
  // 单条不可信内容上限写坏了：按没给算（不截，或按包给的数），这里告诉 App 一声。`Infinity` 是明说不截，不算写坏。
  const askedUntrusted = input.config?.context?.maxUntrustedChars;
  if (typeof askedUntrusted === "number" && askedUntrusted !== Number.POSITIVE_INFINITY
    && !(Number.isFinite(askedUntrusted) && askedUntrusted >= 1)) {
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: `config.context.maxUntrustedChars asked for ${String(askedUntrusted)}; it is not a number of at least 1, so it is ignored and untrusted items are not cut.` });
  }
  // 存盘累计上限写坏了：按没给算（不设上限，或按包给的数），同样告诉 App 一声。
  const askedStored = input.config?.resource?.publish?.maxStoredBytes;
  if (typeof askedStored === "number" && askedStored !== Number.POSITIVE_INFINITY
    && !(Number.isFinite(askedStored) && askedStored >= 1)) {
    pushLedgerFailure(ledgerFailures, { kind: "tool-timeout-clamped",
      detail: `config.resource.publish.maxStoredBytes asked for ${String(askedStored)}; it is not a number of at least 1, so it is ignored and stored resources are not capped.` });
  }
  const tools = createToolCatalog({ ...DEFAULT_TOOL_LIMITS, maxTimeoutMs: runtimeConfig.tool.maxTimeoutMs,
    onTimeoutClamped: ({ tool, askedMs, appliedMs }) => clamped(`Tool "${tool}"`, askedMs, appliedMs) });
  const systemTools = resolveSystemTools({
    assembled,
    timeouts: { maxTimeoutMs: runtimeConfig.tool.maxTimeoutMs, quickTimeoutMs: runtimeConfig.tool.quickTimeoutMs },
    ...(runtimeConfig.tool.askUserQuestionTypes === undefined ? {} : { askUserQuestionTypes: runtimeConfig.tool.askUserQuestionTypes }),
    ...(runtimeConfig.tool.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: runtimeConfig.tool.askUserReferenceKinds }),
    // 检查器各收什么参数：`board-wait` 的 `params` 照它们写类型。
    checkerParams: checkerParamsOf(input.conditionCheckers),
  });
  const protocols = assembleProtocols(
    slotImpl<Parameters<typeof assembleProtocols>[0]>(assembly, input.slots, "model-protocol"),
  );
  const selectAdapter = protocols.select;
  const speaks = protocols.speaks;
  /**
   * 出图那张表**和语言模型那张各自独立**。
   *
   * 两者只在「按协议名选、选不到就失败」这件事上一样；消息形状、解析、
   * 计费单位都不同。合成一张表的话，一个只接了出图的 App 会在调语言
   * 模型时拿到一份根本不认识消息的 adapter。
   */
  const imageAdapters = createImageAdapterRegistry(mergeByProtocol(input.imageAdapters, BUILT_IN_IMAGE_ADAPTERS));
  /** 说话和听写**各一张表**：两样常常不是同一家，合成一张就得给只干一样
   * 的那家写两个「调了就抛」的方法。 */
  const speechAdapters = createSpeechAdapterRegistry(mergeByProtocol(input.speechAdapters, BUILT_IN_SPEECH_ADAPTERS));
  const transcriptAdapters = createTranscriptAdapterRegistry(mergeByProtocol(input.transcriptAdapters, BUILT_IN_TRANSCRIPT_ADAPTERS));
  /** 搜索那张表同样独立。**同名不冲突，各管各的。** */
  const webSearchAdapters = createWebSearchAdapterRegistry(mergeByProtocol(input.webSearchAdapters, BUILT_IN_WEB_SEARCH_ADAPTERS));
  /**
   * Runtime 级的工具执行器。**`startAgentRun` 还能按次覆盖它。**
   *
   * 不给就用内置那套系统工具执行器。
   */
  const runtimeToolRunner = slotImpl<ToolRunner>(assembly, input.slots, "tool-executor");
  /**
   * 这条会话装了什么。**每条会话一份，跟着这台 Runtime 活。**
   *
   * 只有 Session 这一层才谈得上「场景包」：一台 Runtime 上可以同时开着
   * 一条写代码的和一条做研究的，它们要的默认值、工具和技能名单不一样。
   * 装在 Runtime 上就成了「这个 App 只做一件事」。
   *
   * **不落盘**，理由在 `sessions.create` 那一段：执行器是活对象，存了包
   * 却存不了它，重启后是一条工具全不可调的会话。
   *
   * 「换装只对下一个 Run 生效」不需要另加机制——正在跑的那个 Run 早就
   * 冻了它开跑那一刻的名单、配置和这一条的执行器，改这张表碰不到它。
   */
  const sessionPacks = new Map<string, SessionPackBinding>();
  const pinnedPackBindings = new Set<SessionPackBinding>();
  const activePackBindings = (): readonly SessionPackBinding[] => [...sessionPacks.values(), ...pinnedPackBindings];
  const sessionDynamicTools = new Map<string, readonly DynamicTool[]>();
  /**
   * 目录启用要看的执行器名字。**只是名字**，不是回调。
   *
   * 回调活在各条会话的绑定上。这里并起来只为了让共享目录知道「有人
   * 提供过这些缝」，好把工具标成可调；真正干活的那一份在开跑时冻在
   * 那个 Run 上。
   */
  const providedExecutorNames = new Set<string>();
  /**
   * 包注册表。**一台 Runtime 一个**，因为工具目录只有一本。
   *
   * 每条会话各开一个的话，两条会话装同一个包时第二次登记会撞「同名
   * 已存在」——而那不是冲突，那是同一个包。所以「装了哪些包」由这一个
   * 管，「哪条会话用哪个包、哪一组回调」由上面那张表管。
   */
  const packs = createPackRegistry({
    catalog: tools,
    // 只有真的有（`present`）那些算。四态里另外三态都不是「能用」。
    hostCapabilities: () => report.effective,
    /*
     * 这一次提供了哪几个执行器**名字**。所有成功绑定过的并起来。
     *
     * `enable` 用它判目录里的工具可不可调。并的是名字，不是回调——
     * 另一条会话给了同名执行器，不算本条已经提供。
     */
    executors: () => [...providedExecutorNames],
  });

  const models = createModelCatalog(() => {
    cells.nextId += 1;
    return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
  }, speaks, protocols.capabilities);
  // 协议名单在装配根落一次。加一个协议 = 往 `slots["model-protocol"].impl` 里放一份
  // adapter；Session、Run、Agent 循环一行都不用改。
  /**
   * 工具调用器**只在这里建**。
   *
   * 之前公开入口和 Agent 循环各建一份，接钩子的时候两边都漏了——
   * 一个必须发生的检查，只有在唯一的构造点上才谈得上「一定接上」。
   */
  /**
   * 抓一页公开网页。**走的是同一条出网路径**，只是通道标成 `web`
   * ——网页地址闸（回环、私网、链路本地、云元数据一律拒，不吃回环开关；
   * 明文只给 App 点了名的局域网主机）、重定向逐跳复核，这几条判据在出网那一侧
   * 只有一份，不在这儿再写一遍。
   *
   * 出网放行没开 `web` 的话，`prepareModelNetwork` 自己就拒了。
   *
   * 提成一个函数是因为**摄资料也要它**：两处各写一遍的话，其中一处
   * 的截断上界迟早会和另一处不一样。
   */
  const fetchPageHere = async (
    url: string,
  ): Promise<{ readonly text: string; readonly truncated: boolean }> => {
    const handle = await input.host.prepareModelNetwork({
      channel: "web" as const,
      endpoint: url,
      // 公开网页没有钥匙——**不给一把**，也不加任何认证头。
      body: new Uint8Array(0),
      timeoutMs: 15_000,
      connectTimeoutMs: 5_000,
      authScheme: "none" as const,
    });
    const cap = runtimeConfig.tool.observation.maxBytes;
    let text = "";
    let truncated = false;
    await input.host.executeModelNetwork({
      handle,
      onFrame: (chunk) => {
        /*
         * **每一块之后就截**，不是攒完再截。
         *
         * 攒完再截的话，一个两 GB 的页面会先被整个吃进内存——输出看着
         * 是对的，进程已经没了。正文是对方给的，长度不由我们说了算。
         *
         * 峰值因此是 `cap` 加一块，而不是整页。
         */
        text += chunk;
        truncated = truncated || text.length > cap;
        text = text.slice(0, cap);
      },
    });
    return { text, truncated };
  };

  /**
   * 挂附件时的血缘核对。
   *
   * **只有这一份。** 原来两处各写一遍同样的闭包（Session 那条路一份、
   * Agent 那条路一份）——占位串的随机段得走 Runtime 的随机源，而
   * **固定串意味着消息正文里写上同一串就能把图片替到那里去**。两份
   * 各写一遍的东西，改一处忘一处时不会有任何提示，而这一处忘了是个
   * 安全洞。
   */
  const bindAttachmentsHere = (
    bindings: readonly ResourceBinding[],
    nowMs: number,
  ): BoundAttachments =>
    bindAttachments({
      store: resources,
      bindings,
      nonce: random.nextBelow(0xffffffff).toString(36),
      nowMs,
    });
  return {
    tools,
    systemTools,
    selectAdapter,
    speaks,
    imageAdapters,
    speechAdapters,
    transcriptAdapters,
    webSearchAdapters,
    runtimeToolRunner,
    sessionPacks,
    pinnedPackBindings,
    activePackBindings,
    sessionDynamicTools,
    providedExecutorNames,
    packs,
    models,
    fetchPageHere,
    bindAttachmentsHere,
  };
}

/** App 列出的检查器各收什么参数（没列或没给 schema 的不在里面），原样交给 `board-wait` 写类型。 */
function checkerParamsOf(checkers: ConditionCheckers | undefined): readonly CheckerParams[] {
  const shapes: CheckerParams[] = [];
  for (const { id, version } of checkers?.list?.() ?? []) {
    const params = checkers?.describe(id, version)?.params;
    if (params !== undefined) shapes.push(Object.freeze({ id, version, params }));
  }
  return Object.freeze(shapes);
}
