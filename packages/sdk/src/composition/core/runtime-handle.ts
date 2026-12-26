import { appWaits, appBackground } from "../../orchestration/core/index.js";
import { handoffSession } from "./session-handoff.js";
import { runtimeSubagents } from "./runtime-subagents.js";
/**
 * **Runtime 句柄。**
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { answerAndContinue } from "./answer-continuation.js";
import { runtimeCompactSession, runtimeStartAgentRun } from "./start-agent-run.js";
import { runtimeRefreshMcp, runtimeConnectMcp, runtimeReadMcpResource, runtimeReadMcpPrompt, runtimeAdoptMcpTools } from "./runtime-mcp.js";
import { runtimeParseResource, runtimeParseDocument, runtimeExtractFromSource, runtimeIngestSourceFrom, runtimeDiscoverSkillsIn } from "./runtime-resources.js";
import { runtimeShutdown, runtimeListOpenWork } from "./runtime-lifecycle.js";
import { applyToolReadiness } from "./system-tool-readiness.js";
import { runtimeSessions, runtimeCredentials, runtimeProbeModel, runtimeCreateSystemToolRunner } from "./runtime-facades.js";
import { assertReady } from "./runtime-support.js";
import { appEffects } from "../../effect-policy/core/index.js";
import { appQueue, appBoards, type RunBoard } from "../../orchestration/core/index.js";
import { ingestWebPage } from "../../source/core/index.js";
import type { UsageEntry } from "../../model/core/index.js";
import { createPrologueError, type ExactRef, type ClockReading, assertClockAdvanced, validateClockReading } from "../../kernel/core/index.js";
import {
  assertAssembled,
  assertCapability,
  newInstanceId,
  assertSlotReady,
  runIdempotent,
  findIdempotent,
  inspectIdempotent,
  releaseIdempotent,
  assertAppCommand,
  isSdkCommand,
  type IdempotentOutcome,
} from "../../runtime/core/index.js";
import { migrateCollection, type MigrateReceipt } from "../../app-data/core/index.js";
import { type IntakeBatch, type CollectReceipt, beginIntake, appResources } from "../../resource/core/index.js";
import { appWorkspace, type WorkspaceMutator } from "../../workspace/core/index.js";
import { agentStartKey, type FrozenStart } from "../../agent/core/index.js";
import { fetchWebPage, type ToolInvoker } from "../../tool/core/index.js";
import { loadPolicySnapshot, type PolicySnapshot } from "../../effect-policy/core/index.js";

async function advanceRuntimeClock(
  host: RuntimeScope["input"]["host"],
  cells: RuntimeScope["cells"],
): Promise<ClockReading> {
  const next = validateClockReading(await host.readClock());
  assertClockAdvanced(cells.lastClock, next);
  cells.lastClock = next;
  return next;
}

/**
 * 句柄：`Runtime` 接口的实现。
 *
 * 大成员都已经搬到各自的文件里（`start-agent-run.ts`、`runtime-mcp.ts`、`runtime-resources.ts`、
 * `runtime-lifecycle.ts`、`runtime-facades.ts`），这里是它们和其余小成员的接线。句柄在最后一步造出来，
 * 并且**放回 scope**：成员被调用时才读 `scope.runtime`，那时它早已在。
 */
export function buildRuntimeHandle(scope: RuntimeScope): Runtime {
  const {
    input, assembled, posture, approval, runtimeConfig, receipt, assembly, defaults, identity, cells, report,
    ledgerFailures, store, random, resources, policySnapshots, effects, workspace, tools,
    systemTools, models, usage, hooks, skills, mcpLifecycle, mcp,
    boards, queue, typesafe, images, webSearch, speech, surfaces,
    background, waits, characters, currentMemory, bindMemory, artifacts, sources,
    collections, functions, functionEngine, buildInvoker, makeMutator,
  } = scope;
  // App 拿到的板只有 App 那一面：主流程那 14 个方法不在这个对象上。
  const imageView: Runtime["images"] = {
    useDefaults: images.useDefaults, defaults: images.defaults,
    generate: request => images.generate(request),
  };
  const workspaceView = appWorkspace(workspace);
  const operations = appEffects(effects, () => scope.runtime.readClock(), () => assertReady(cells), listener => scope.effectTreePause.subscribeSettled(listener));
  const queueFace = appQueue(queue, () => assertReady(cells));
  const waitView = appWaits(waits, () => scope.clockMs(), () => assertReady(cells), session => scope.continuations.askAgain(session));
  const resourceView = appResources(resources, () => scope.clockMs(), () => assertReady(cells), input.host);
  const jobs = appBackground(background, () => assertReady(cells));
  const appFacing = appBoards(boards, () => assertReady(cells));
  const subagentsFacade = runtimeSubagents(scope);

  const runtime: Runtime = {
    get identity() { return identity; },
    get state() { return cells.state; },
    get capabilities() { return receipt.manifest.capabilities; },
    get usage() { return usage.budget; },
    get ledgerFailures() { return [...ledgerFailures]; },
    get capabilityReport() { return report; },
    assembly,
    defaults,
    get assembled() { return assembled; },
    get random() { return random; },
    get models() { return models; },
    beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch {
      assertReady(cells);
      assertAssembled(assembled, "workspace", "Taking in local files");
      return beginIntake({
        prepareCapacity: scope.prepareCapacity,
        intake: input.host.intake,
        assertActive: () => assertReady(cells),
        store: resources,
        rootRef,
        // The Host may be shared by independent Runtimes with the same seed.
        newId: () => `stage-${newInstanceId()}`,
        limits: runtimeConfig.resource.intake,
        resourceLimits: runtimeConfig.resource.publish,
      });
    },

    get hooks() {
      return hooks;
    },

    get skills() {
      assertAssembled(assembled, "agent", "Registering a skill");
      return skills;
    },

    get mcp() {
      return mcp;
    },

    get boards() {
      assertReady(cells);
      assertSlotReady(assembly, "collaboration", "Using task boards");
      return appFacing;
    },

    get delivery() {
      return scope.deliveryControl.mail;
    },

    get background() {
      return jobs;
    },

    get waits() {
      return waitView;
    },

    get characters() {
      return characters;
    },

    get subagents() {
      assertSlotReady(assembly, "collaboration", "Using subagents");
      return subagentsFacade;
    },

    get memory() {
      return currentMemory().memory;
    },

    get memoryCandidates() {
      return currentMemory().candidates;
    },
    replaceMemoryConfig(config) {
      assertReady(cells);
      scope.replaceMemoryConfig(config);
    },
    bindMemory,

    get artifacts() {
      return artifacts.app;
    },

    get sources() {
      return sources;
    },

    extractFromSource: (input) => runtimeExtractFromSource(scope, input),

    async ingestWebPage({ ref, url, signal, onProgress }) {
      assertReady(cells);
      let published: Awaited<ReturnType<typeof ingestWebPage>> | undefined;
      try {
        return await scope.modelResponses.run(undefined, async shutdown => {
          const receipt = await ingestWebPage({
            registry: sources, ref, url,
            signal: signal ? AbortSignal.any([shutdown, signal]) : shutdown,
            fetch: (address, active, check) => fetchWebPage(input.host, address, {
              indexChars: runtimeConfig.source.maxChunks * runtimeConfig.source.maxChunkChars,
            }, runtimeConfig.tool.maxTimeoutMs, active, check),
            limits: runtimeConfig.source,
            ...(onProgress === undefined ? {} : { onProgress }),
          });
          if (receipt.build.ready) published = receipt;
          return receipt;
        });
      } catch (error) {
        if (published) return published;
        if (cells.stopping) throw createPrologueError("CANCELLED", "The Runtime closed during page ingestion.");
        throw error;
      }
    },

    discoverSkillsIn: (rootRef, options) => runtimeDiscoverSkillsIn(scope, rootRef, options),

    ingestSourceFrom: (request) => runtimeIngestSourceFrom(scope, request),

    readMcpResource: (input) => runtimeReadMcpResource(scope, input),

    readMcpPrompt: (input) => runtimeReadMcpPrompt(scope, input),

    adoptMcpTools: (ref) => runtimeAdoptMcpTools(scope, ref),

    get collections() {
      assertReady(cells);
      assertCapability(report, "storage", "Application collections");
      return collections;
    },

    async migrate(request): Promise<MigrateReceipt> {
      assertReady(cells);
      assertCapability(report, "storage", "Application collections");
      return migrateCollection({ ...request, store });
    },

    get functions() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Registering a function contract",
      );
      return functions;
    },

    get runFunction() {
      assertAssembled(assembled, "typedFunction", "Running a function");
      return (async (request) => {
        assertReady(cells);
        assertSlotReady(assembly, "model-protocol", "Running a function");
        const receipt = await functionEngine.run(request);
        assertReady(cells);
        return receipt;
      }) as typeof functionEngine.run;
    },

    get replayFunction() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Replaying a function result",
      );
      return (async (key, ref) => {
        assertReady(cells);
        const receipt = await functionEngine.replay(key, ref);
        assertReady(cells);
        return receipt;
      }) as typeof functionEngine.replay;
    },

    usageEntries(request): readonly UsageEntry[] {
      return usage.entries(request);
    },

    get resources() { return resourceView; },

    parseResource: (request) => runtimeParseResource(scope, request),

    parseDocument: (request) => runtimeParseDocument(scope, request),

    async collectResources(): Promise<CollectReceipt> {
      assertReady(cells);
      /*
       * **过了保留窗口、又没人握着的，按密钥作废。**
       *
       * 作废的是密钥不是字节：字节可能已经被 Host 摊到别处（页缓存、
       * 备份），删一遍删不干净；密钥没了，剩下的那些字节谁也拼不回来。
       *
       * 有人还握着的**留下**——租约的意思就是「我还要用」。
       * 物理销毁走 Resource 自己的入口，不绕过存储主人。
       */
      const now = await runtime.readClock();
      assertReady(cells);
      return structuredClone(await resources.collect(now.wallTimeMs));
    },
    listOpenWork: () => runtimeListOpenWork(scope),

    async restorePendings() {
      assertReady(cells);
      return effects.pendings.restore(await runtime.readClock());
    },

    get effects() {
      assertReady(cells);
      return operations;
    },
    get queue() {
      assertReady(cells);
      return queueFace;
    },
    /**
     * 封口之后连**看一眼**都够不着。
     *
     * 派出那一半链自己会拦，但观察不派出——不在这儿拦的话，一台关掉
     * 的 Runtime 还能继续截屏。
     */
    get surfaces() {
      assertReady(cells);
      return surfaces;
    },
    get typesafe() { assertReady(cells); return typesafe; },
    get images() {
      assertReady(cells);
      return imageView;
    },
    get webSearch() {
      assertReady(cells);
      return webSearch;
    },
    get speech() {
      assertReady(cells);
      return speech;
    },
    // 两根轴开跑前就冻住了，不会再变：直接给值。
    posture,
    approval,
    get tools() {
      return tools;
    },
    get systemTools() {
      return applyToolReadiness(systemTools, { images, webSearch, speech });
    },
    createToolInvoker(): ToolInvoker {
      assertReady(cells);
      assertSlotReady(assembly, "tool-executor", "Creating a tool invoker");
      return buildInvoker();
    },
    createSystemToolRunner: (rootRef) => runtimeCreateSystemToolRunner(scope, rootRef),
    createMutator(request): WorkspaceMutator { return makeMutator(request); },
    connectMcp: (input) => runtimeConnectMcp(scope, input),
    refreshMcp: (input) => runtimeRefreshMcp(scope, input),

    async disconnectMcp(ref): Promise<void> {
      assertReady(cells);
      mcp.disconnect(ref);
      await mcpLifecycle.close(ref.id);
    },

    async loadPolicySnapshot(id: string): Promise<PolicySnapshot> {
      return loadPolicySnapshot(policySnapshots, id);
    },

    async findAgentStart(key: string): Promise<FrozenStart | undefined> {
      // 和开跑时同一条规整：给开跑时那一串就找得回来。
      return findIdempotent<FrozenStart>(store, {
        command: "agent-start",
        key: agentStartKey(key),
      });
    },
    async idempotent<T>(
      idempotentInput: {
        readonly command: string;
        readonly key: string;
        readonly fingerprint: string;
      },
      run: () => Promise<T>,
    ): Promise<IdempotentOutcome<T>> {
      assertReady(cells);
      assertCapability(report, "storage", "Idempotency keys");
      assertAppCommand(idempotentInput.command);
      return runIdempotent(store, idempotentInput, run);
    },
    async inspectIdempotent<T>(input: { readonly command: string; readonly key: string }) {
      assertReady(cells);
      assertCapability(report, "storage", "Idempotency keys");
      return inspectIdempotent<T>(store, agentStartKeyed(input));
    },
    async releaseIdempotent(input: { readonly command: string; readonly key: string }) {
      assertReady(cells);
      assertCapability(report, "storage", "Idempotency keys");
      // SDK 自己的命令账（agent-start）：卡住的可以放，已完成的解析不让 App 抹掉。
      // `agent-start` 的键按开跑时同一条规整：App 给开跑时那一串原文就放得开。
      await releaseIdempotent(store, agentStartKeyed(input), { keepCompleted: isSdkCommand(input.command) });
    },
    async readClock(): Promise<ClockReading> {
      assertReady(cells);
      return advanceRuntimeClock(input.host, cells);
    },
    credentials: runtimeCredentials(scope),
    probeModel: (probeInput) => runtimeProbeModel(scope, probeInput),

    acceptInjection: scope.deliveryControl.accept,

    handoffSession: input => handoffSession(scope, input),
    sessions: runtimeSessions(scope),
    get workspace() {
      assertReady(cells);
      // 读盘要 Host 真有工作区能力，也要预设装了工作区。
      assertCapability(
        report,
        "workspace.read",
        "Reading an authorized project",
      );
      assertAssembled(assembled, "workspace", "Reading an authorized project");
      return workspaceView;
    },
    answerAndContinue: request => answerAndContinue(scope, request),
    startAgentRun: (startInput) => runtimeStartAgentRun(scope, startInput),
    compactSession: (input) => runtimeCompactSession(scope, input),

    shutdown: () => runtimeShutdown(scope),
  };
  runBoards.set(runtime, boards);
  return runtime;
}

const runBoards = new WeakMap<Runtime, RunBoard>();
/**
 * 一个 Runtime 的主流程那一面，和装配根拿着的是同一个对象。仓库里的测试用它造「跑到一半进程没了」这类主流程才走得到的
 * 现场；不从任何包入口导出，App 拿不到。
 */
export function runBoardOf(runtime: Runtime): RunBoard {
  const run = runBoards.get(runtime);
  if (run === undefined) throw new Error("This Runtime was not built here.");
  return run;
}

/** `agent-start` 账上的键是规整过的（`agentStartKey`）；App 拿开跑时那一串原文来查、来放，也按同一条规整。 */
function agentStartKeyed<I extends { readonly command: string; readonly key: string }>(input: I): I {
  return input.command === "agent-start" ? { ...input, key: agentStartKey(input.key) } : input;
}
