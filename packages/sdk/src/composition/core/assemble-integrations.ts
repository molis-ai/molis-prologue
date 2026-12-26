/**
 * **对外的集成面：审计出口、钩子、MCP，以及模型那一侧的几个面。**
 *
 * 它们的共同点是都有一个可替换的出口（槽或 adapter），所以放在一起。
 */

import type { RuntimeScope } from "./runtime-scope.js";
import { assertReady, pushLedgerFailure } from "./runtime-support.js";
import { createTypeSafeSurface, DEFAULT_MODEL_TIMEOUT_MS } from "../../model/core/index.js";
import { createImageSurface } from "../../model/core/index.js";
import { createWebSearchSurface } from "../../source/core/index.js";
import { createSpeechSurface } from "../../model/core/index.js";
import { createUiControlOwner } from "../../ui-control/core/index.js";
import type { ToolAbort } from "../../tool/core/index.js";
import { createSkillRegistry } from "../../skill/core/index.js";
import {
  createMcpLifecycle,
  createMcpRegistry,
  type McpLiveSession,
  listResourcesOn,
  readResourceOn,
  listPromptsOn,
  getPromptOn,
  type McpConnection,
  type McpResourcePort,
} from "../../mcp/core/index.js";
import { createHookBus } from "../../hooks/plugin/observer-scope.js";
import { unavailableHookBus, type DetachedHookTrouble, type HookBus } from "../../hooks/core/index.js";
import { createUsageLedger } from "../../model/core/index.js";
import { readAllBytes } from "../../resource/core/index.js";
import { redactAuditEntry, type AuditEntry, type AuditExporter } from "../../observability/core/index.js";
import { isPrologueError, mintRef, redactPublicText, type ExactRef, createPrologueError } from "../../kernel/core/index.js";
import { slotImpl } from "../../runtime/core/index.js";
import type { EffectOrigin } from "../../effect-policy/core/index.js";

/**
 * 审计出口和跨次用量账。
 *
 * `exporter` 槽把审计投影往外送：成批、异步、失败隔离；一批送不出去记一条
 * `exporter-failed`，这一条自己不再导出，否则坏出口会无限送自己的失败。
 */
export function assembleAudit(
  scope: Pick<
    RuntimeScope,
    | "assembly"
    | "input"
    | "ledgerFailures"
    | "runtimeConfig"
  >,
): Pick<RuntimeScope, "exporter" | "exportAudit" | "flushExports" | "recordAudit" | "usage"> {
  const { input, runtimeConfig, assembly, ledgerFailures } = scope;

  const MAX_EXPORT_QUEUE = 4_096;

  /*
   * `exporter` 槽：审计投影往外送。**成批、异步、失败隔离**——一批送不出去
   * 记一条 `exporter-failed`（这一条自己不再导出，不然坏出口会无限送自己的
   * 失败）。不装就是 `undefined`，下面每一处都是零调用。
   */
  const exporter = slotImpl<AuditExporter>(assembly, input.slots, "exporter");
  let exportQueue: AuditEntry[] = [];
  let exportScheduled = false;
  /** 单条在途排水循环：严禁为慢 exporter 无限叠加 `exportTail.then(...)` 闭包链。 */
  let exportRunning: Promise<void> | undefined;
  const scheduleExportDrain = (): void => {
    if (exportScheduled || exportRunning !== undefined || exportQueue.length === 0) return;
    exportScheduled = true;
    queueMicrotask(() => {
      exportScheduled = false;
      startExportDrain();
    });
  };
  const startExportDrain = (): void => {
    if (exporter === undefined || exportRunning !== undefined || exportQueue.length === 0) return;
    let active = true;
    let run: Promise<void> | undefined;
    run = (async (): Promise<void> => {
      try {
        while (exportQueue.length > 0) {
          const batch = exportQueue;
          exportQueue = [];
          try {
            await exporter.export(batch);
          } catch (error) {
            const rawReason =
              error instanceof Error
                ? error.message
                : typeof error === "string"
                  ? error
                  : "unknown reason";
            const safeReason = redactPublicText(rawReason).slice(0, 200);
            const entry = pushLedgerFailure(ledgerFailures, {
              kind: "exporter-failed",
              detail: `${batch.length} entries were not exported: ${safeReason}`,
              ...(isPrologueError(error) ? { code: error.code } : {}),
            });
            // App 的 audit sink 该知道出口坏了；exporter 自己按 `exportAudit` 的守卫跳过这一条，不递归。
            recordAudit(entry);
          }
        }
      } finally {
        // 在 async 函数内部同步清理 exportRunning 并复查队列，消除外层 .finally() 微任务空窗；
        // 用 `active` 守住同步抛错路径（此时 `finally` 先于 `exportRunning = run` 执行）。
        active = false;
        if (run !== undefined && exportRunning === run) exportRunning = undefined;
        if (exportQueue.length > 0) scheduleExportDrain();
      }
    })();
    if (active) exportRunning = run;
  };
  const exportAudit = (entry: AuditEntry): void => {
    if (exporter === undefined || entry.kind === "exporter-failed") return;
    // 送出前再脱敏一遍：无密钥无裸路径是硬边界，不靠上游每一处都记得。
    exportQueue.push(redactAuditEntry(entry));
    if (exportQueue.length > MAX_EXPORT_QUEUE) {
      exportQueue.splice(0, exportQueue.length - MAX_EXPORT_QUEUE);
    }
    scheduleExportDrain();
  };
  /** Runtime 自身的审计记录：App 的 sink 和 exporter 同一条出口。**自己不抛。** */
  const recordAudit = (entry: AuditEntry): void => {
    try {
      input.audit?.record(entry);
    } catch {
      // 落点坏了不是业务失败。
    }
    exportAudit(entry);
  };
  // 跨次预算。**一个 Runtime 一本账**——每条 Session 一本就不叫「跨次」了。
  const usage = createUsageLedger(runtimeConfig.model.tokenBudget, runtimeConfig.model.priceEstimator);
  const drainExports = async (): Promise<void> => {
    while (exportQueue.length > 0 || exportRunning !== undefined) {
      if (exportRunning === undefined) startExportDrain();
      await exportRunning;
    }
  };
  return {
    exporter,
    exportAudit,
    flushExports: drainExports,
    recordAudit,
    usage,
  };
}

/**
 * 后台钩子没好好收场时记进审计（只有 id、触发点和结果码），业务结果不变。App 自带的总线自己管这件事。
 *
 * **按（钩子、触发点、结果）抽样**：一条每次工具调用都挂的钩子不该把失败记录撑到无限长。第 1、2、4、8……次各记一条
 * （新的 `seq`，`count` 是到这一次为止的次数），其余只计数——N 次失败只留下约 log₂N 条。
 */
function detachedHookTrouble(
  ledgerFailures: AuditEntry[],
  recordAudit: (entry: AuditEntry) => void,
): (trouble: DetachedHookTrouble) => void {
  const counts = new Map<string, number>();
  return ({ id, event, outcome, code }) => {
    const key = JSON.stringify([id, event, outcome]);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if ((count & (count - 1)) !== 0) return;
    const entry = pushLedgerFailure(ledgerFailures, {
      kind: "hook-detached-failed",
      detail: `background hook "${id}" on ${event}: ${outcome}`,
      count,
      ...(code === undefined ? {} : { code }),
    });
    recordAudit(entry);
  };
}

/**
 * 钩子总线和 MCP 的登记表与会话口。
 *
 * 钩子**一条总线，接在工具那道门上**，关掉那一槽时不回落到内置——给一条封住的总线。
 * MCP 的活会话和登记表是两本，`registeredMcp` / `markMcpDead` 正是处理它们不同步的地方。
 */
export function assembleHooksAndMcp(
  scope: Pick<
    RuntimeScope,
    | "assembly"
    | "input"
    | "ledgerFailures"
    | "recordAudit"
  >,
): Pick<
  RuntimeScope,
  | "hooks"
  | "skills"
  | "mcpLifecycle"
  | "mcpShutdown"
  | "mcp"
  | "fireObserved"
  | "liveMcp"
  | "registeredMcp"
  | "markMcpDead"
  | "mcpResourcePort"
  | "callMcpTool"
> {
  const { input, assembly, ledgerFailures, recordAudit } = scope;

  /**
   * 钩子总线。**一条总线，接在工具那道门上**——不另开一条写文件的链。
   *
   * **App 换得掉**：进程内、子进程、HTTP 是三种投法。换掉它不改
   * 「钩子只能加严」那条，那是笼子。
   *
   * 关掉这一槽时**不回落到内置**：那样「已关闭」就是一句谎话，App
   * 明明关了投递，钩子照样在跑。给一条封住的总线——注册立刻失败，
   * 触发照旧原样交回地板（见 `unavailableHookBus`）。
   */
  const hooks =
    assembly.slots["hook-transport"].state === "ready"
      ? (slotImpl<HookBus>(assembly, input.slots, "hook-transport") ?? createHookBus({ onDetachedTrouble: detachedHookTrouble(ledgerFailures, recordAudit) }))
      : unavailableHookBus(assembly.slots["hook-transport"].state);
  const skills = createSkillRegistry();
  const mcpLifecycle = createMcpLifecycle();
  const mcpShutdown = new AbortController();
  const mcp = createMcpRegistry({
    onInvalidate: (ref) => mcpLifecycle.revoke(ref.id),
  });

  /**
   * 真的把一次 `tools/call` 发出去。
   *
   * 到这一步，名字、版本、形状和副作用链都已经过完了——这里只负责
   * 发。**连接不在就是不在**：报出来，不假装成功。
   */
  /**
   * 只观察那几个点上的触发。
   *
   * **地板取 `allow`**：这几个点没有一笔待批的副作用可以求值——它们
   * 不是「要不要放这一笔出去」，而是「这件事发生了 / 要发生了」。
   * 钩子仍然只能加严：说 `deny` 就是挡住。
   */
  const fireObserved = async (
    event: "prompt-submit" | "compaction-before" | "compaction-after" | "subagent-start" | "subagent-end" | "session-stop",
    payload: unknown,
    /**
     * 这一次是谁的。**每个触发点都要给**——给不出来的那几项留空，
     * 但不能整个不给：归属原来散在各个 `payload` 里，而且各说各的
     * （`prompt-submit` 带 session 不带 run，`subagent-*` 两样都没有），
     * 于是想问「这一次是不是我的」的处理器得先认得出每一种载荷。
     */
    origin?: EffectOrigin,
  ): Promise<{ blocked: boolean; why: string | undefined; rewritten: unknown }> => {
    const held = await hooks.fire(
      { event, input: payload, ...(origin === undefined ? {} : { origin }) },
      { outcome: "allow", reason: "rule-allow", source: "runtime" } as never,
    );
    return {
      blocked: held.outcome === "deny",
      why: held.notes.find((one) => one.kind === "deny")?.why,
      rewritten: held.rewritten,
    };
  };

  /**
   * 那条连接的活会话。**没连上就是没连上**——一份过期快照看起来和
   * 活的一模一样，而按它读回来的东西会被当成「现在那边就是这样」。
   */
  const liveMcp = (connectionId: string): McpLiveSession => mcpLifecycle.sessionOf(connectionId);

  /**
   * 按引用取那条登记。**取不到就明确失败，不拿 `undefined` 往下递。**
   *
   * 会话表和登记表是两本：`markMcpDead` 上那句「登记已经没了，会话这边
   * 收掉即可」说的就是它们会不同步。
   *
   * 原来这两处写的是 `mcp.list().find(...) as never`。**公开入口今天走不到
   * 那一步**——摘登记会把会话一起收掉，所以前面那道「有没有活会话」先拦
   * 下了。留这个判断不是为了那条路，是因为那个转换**本身是假话**：它跟
   * 类型系统说「这里一定找得到」，而同一个文件里另一处明写着两本表会不
   * 同步。真走到了的话，`undefined` 会一路递进资料那一册再变成一句读不懂
   * 的 TypeError，而真正的原因在那儿一个字都看不见。
   */
  const registeredMcp = (ref: ExactRef<"mcp-connection">): McpConnection => {
    const held = mcp.list().find((one) => one.ref.id === ref.id);
    if (held === undefined) {
      throw createPrologueError(
        "MCP_NOT_CONNECTED",
        "That MCP connection is no longer registered on this runtime.",
      );
    }
    return held;
  };

  const markMcpDead = (connectionId: string): void => {
    try {
      const one = mcp.list().find((each) => each.id === connectionId);
      if (one?.health === "connected") {
        mcp.disconnect(one.ref);
      }
    } catch {
      // 登记已经没了，会话这边收掉即可。
    }
  };

  /**
   * 把一条活会话包成资料那一册要的那个口。
   *
   * stdio 和 HTTP 两种管子，**话是同一套**——所以这里只挑管子，不
   * 在两边各写一遍怎么问。
   */
  const mcpResourcePort = (session: McpLiveSession): McpResourcePort => ({
    /*
     * **`dropped` 如实转出。** 这里原先硬写 0，而目录那一侧本来就数着
     * 有几条读不准、没要——抹成 0 就等于告诉调用方「对方只有这么几条」。
     */
    listResources: () => listResourcesOn(session),
    readResource: (_ref, uri) => readResourceOn(session, uri),
    listPrompts: () => listPromptsOn(session),
    getPrompt: (_ref, name, args) => getPromptOn(session, name, args),
  });

  const callMcpTool = async (input: {
    readonly connection: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    readonly abort?: ToolAbort;
    readonly signal?: AbortSignal;
  }): Promise<string> => {
    if (!stillOffered(input.connection, input.tool)) {
      // 对方刷新后已不再提供这件工具：明确不可用，零外发。参数本身原样透传，由对方判。
      throw createPrologueError("TOOL_UNAVAILABLE", `"${input.tool}" is no longer offered by that MCP server; the call was not made.`);
    }
    return mcpLifecycle.callTool({
      connection: input.connection,
      tool: input.tool,
      args: input.args,
      ...(input.abort === undefined ? {} : { abort: input.abort }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
  };
  /** 这条连接最新那份快照里还有没有这件工具。拿不到快照（没连上）就交给生命周期那一层照它的码报。 */
  const stillOffered = (connection: string, tool: string): boolean => {
    try {
      return mcp.snapshotOf(mintRef("mcp-connection", connection)).tools.some((one) => one.name === tool);
    } catch {
      return true;
    }
  };
  return {
    hooks,
    skills,
    mcpLifecycle,
    mcpShutdown,
    mcp,
    fireObserved,
    liveMcp,
    registeredMcp,
    markMcpDead,
    mcpResourcePort,
    callMcpTool,
  };
}

/**
 * 模型那一侧的几个面：类型安全调用、出图、网页搜索、说话与听写、界面控制。
 *
 * 都是**同一个 adapter 的按钮**：系统工具那一侧和 `runtime.*` 公开入口用的是同一份，
 * 不另起第二套。
 */
export function assembleModelSurfaces(
  scope: Pick<
    RuntimeScope,
    | "cells"
    | "effects"
    | "typeSafeAdapter"
    | "imageAdapters"
    | "input"
    | "modelResponses"
    | "random"
    | "resources"
    | "runtimeConfig"
    | "speechAdapters"
    | "transcriptAdapters"
    | "usage"
    | "webSearchAdapters"
  >,
): Pick<RuntimeScope, "typesafe" | "images" | "webSearch" | "speech" | "surfaces" | "surfaceForTools" | "settleDetachedSurfaces" | "surfaceGuard" | "surfaceShowsModel"> {
  const {
    input, runtimeConfig, cells, random, resources, effects, imageAdapters, speechAdapters,
    transcriptAdapters, webSearchAdapters, usage, modelResponses,
  } = scope;

  const typesafe = createTypeSafeSurface({ responses: modelResponses, selectAdapter: scope.typeSafeAdapter, usage,
    timeoutMs: runtimeConfig.model.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS,
    assertReady: () => assertReady(cells), maxResponseBytes: runtimeConfig.model.maxStructuredResponseBytes });
  const modelResources = {
    inspect: (ref: ExactRef<"resource">) => resources.inspect(ref),
    assertUsable: (ref: ExactRef<"resource">, atMs: number) => resources.assertUsable(ref, atMs),
    readAllBytes: (ref: ExactRef<"resource">, maxBytes: number) => readAllBytes(resources, ref, maxBytes),
    stage: (decl: { readonly mediaKind: "binary"; readonly byteLength: number; readonly label: string }) => resources.stage(decl),
    stageDerived: (
      decl: { readonly mediaKind: "text"; readonly byteLength: number; readonly label: string },
      derivation: { readonly parent: ExactRef<"resource">; readonly kind: "output" },
    ) => resources.stageDerived(decl, derivation),
    revoke: (ref: ExactRef<"resource">) => resources.revoke(ref),
  };
  const images = createImageSurface({
    responses: modelResponses,
    limits: runtimeConfig.model.images,
    resources: modelResources,
    usage,
    selectAdapter: imageAdapters,
    assertReady: () => {
      assertReady(cells);
    },
    defaultTimeoutMs: 120_000,
  });
  const webSearch = createWebSearchSurface({
    responses: modelResponses,
    usage,
    selectAdapter: webSearchAdapters,
    assertReady: () => {
      assertReady(cells);
    },
    defaultTimeoutMs: 30_000,
  });
  const speech = createSpeechSurface({
    responses: modelResponses,
    maxAudioBytes: runtimeConfig.resource.publish.maxBytes,
    resources: modelResources,
    usage,
    selectSpeech: speechAdapters,
    selectTranscript: transcriptAdapters,
    assertReady: () => {
      assertReady(cells);
    },
    defaultTimeoutMs: 120_000,
  });
  const surfaceOwner = createUiControlOwner({
    chain: effects,
    store: resources,
    newId: () => {
      cells.nextId += 1;
      return `${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
    },
    limits: runtimeConfig["ui-control"],
    ...(input.surfaces?.screenshots === undefined ? {} : { screenshots: input.surfaces.screenshots }),
    ...(input.surfaces?.redactScreenshot === undefined
      ? {}
      : { redactScreenshot: input.surfaces.redactScreenshot }),
  }, runtimeConfig.resource.publish.maxBytes);
  return {
    typesafe,
    images,
    webSearch,
    speech,
    surfaces: surfaceOwner.control,
    surfaceForTools: surfaceOwner.forTools,
    settleDetachedSurfaces: surfaceOwner.settleDetached,
    surfaceGuard: surfaceOwner.guard,
    surfaceShowsModel: surfaceOwner.showsModel,
  };
}
