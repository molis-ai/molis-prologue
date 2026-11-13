/**
 * **Runtime 句柄。**
 */

import type { Runtime } from "./runtime.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { runtimeStartAgentRun } from "./start-agent-run.js";
import { runtimeRefreshMcp, runtimeConnectMcp, runtimeReadMcpResource, runtimeReadMcpPrompt, runtimeAdoptMcpTools } from "./runtime-mcp.js";
import { runtimeParseResource, runtimeParseDocument, runtimeExtractFromSource, runtimeIngestSourceFrom, runtimeDiscoverSkillsIn } from "./runtime-resources.js";
import { runtimeShutdown, runtimeListOpenWork, runtimeAcceptInjection } from "./runtime-lifecycle.js";
import { runtimeHeartbeats, runtimeSessions, runtimeCredentials, runtimeProbeModel, runtimeCreateSystemToolRunner } from "./runtime-facades.js";
import { assertReady } from "./runtime-support.js";
import { ingestWebPage } from "../../source/core/index.js";
import type { UsageEntry } from "../../model/core/index.js";
import { createPrologueError, type ExactRef, type ClockReading, assertClockAdvanced } from "../../kernel/core/index.js";
import {
  assertAssembled,
  assertCapability,
  runIdempotent,
  findIdempotent,
  type IdempotentOutcome,
} from "../../runtime/core/index.js";
import { migrateCollection, type MigrateReceipt } from "../../app-data/core/index.js";
import { type IntakeBatch, type CollectReceipt, beginIntake } from "../../resource/core/index.js";
import type { WorkspaceMutator } from "../../workspace/core/index.js";
import type { FrozenStart } from "../../agent/core/index.js";
import type { ToolInvoker } from "../../tool/core/index.js";
import { loadPolicySnapshot, type PolicySnapshot } from "../../effect-policy/core/index.js";

/**
 * 句柄：`Runtime` 接口的实现。
 *
 * 大成员都已经搬到各自的文件里（`start-agent-run.ts`、`runtime-mcp.ts`、`runtime-resources.ts`、
 * `runtime-lifecycle.ts`、`runtime-facades.ts`），这里是它们和其余小成员的接线。句柄在最后一步造出来，
 * 并且**放回 scope**：成员被调用时才读 `scope.runtime`，那时它早已在。
 */
export function buildRuntimeHandle(scope: RuntimeScope): Runtime {
  const {
    input, assembled, posture, runtimeConfig, receipt, assembly, defaults, identity, cells, report,
    ledgerFailures, store, random, resources, policySnapshots, effects, workspace, tools,
    systemTools, models, fetchPageHere, usage, hooks, skills, mcpLifecycle, mcp, subagentRegistry,
    goals, boards, harnesses, queue, typesafe, images, webSearch, speech, surfaces, delivery,
    background, waits, characters, memory, bindMemory, memoryCandidates, artifacts, sources,
    collections, functions, functionEngine, buildInvoker, makeMutator,
  } = scope;

  const runtime: Runtime = {
    get identity() {
      return identity;
    },
    get state() {
      return cells.state;
    },
    get capabilities() {
      return receipt.manifest.capabilities;
    },
    get usage() {
      return usage.budget;
    },

    get ledgerFailures() {
      return [...ledgerFailures];
    },

    get capabilityReport() {
      return report;
    },
    assembly,
    defaults,
    get assembled() {
      return assembled;
    },
    get store() {
      // 落盘要 Host 真有存储。没有就在这里失败，外部副作用为零，
      // 而不是给一个假装能落盘的视图。
      assertReady(cells.state);
      assertCapability(report, "storage", "Local persistence");
      return store;
    },
    get random() {
      return random;
    },
    get models() {
      return models;
    },
    beginIntake(rootRef: ExactRef<"authorized-root">): IntakeBatch {
      assertAssembled(assembled, "workspace", "Taking in local files");
      return beginIntake({
        intake: input.host.intake,
        store: resources,
        rootRef,
        newId: () => {
          cells.nextId += 1;
          return `stage-${cells.nextId.toString(36)}-${random.nextBelow(0xffffff).toString(36)}`;
        },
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

    get goals() {
      return goals;
    },

    get boards() {
      return boards;
    },

    get delivery() {
      return delivery;
    },

    get background() {
      return background;
    },

    get waits() {
      return waits;
    },

    get characters() {
      return characters;
    },

    /**
     * 只把「看」和「掐」透出去。
     *
     * 登记表自己还有 `claim`、`wait`、`steer`、`cancelAll`——那几个是
     * **派活那条链在用的**：`claim` 会真的起一个子运行，`steer` 的发起
     * 人是父亲，`cancelAll` 是关门时用的。整份交出去等于让 App 从旁边
     * 再开一条派活的路。
     */
    subagents: {
      list: () => subagentRegistry.list(),
      get: (ref) => subagentRegistry.get(ref),
      // 返回时它已走到终态、回报已记下：回报要等它没做完的步骤先交回（落盘之后才算），不然掐完立刻读还是 running。
      cancel: async (ref) => {
        await subagentRegistry.cancel(ref);
        await subagentRegistry.settledOf(ref)?.catch(() => undefined);
      },
      /*
       * 继续：**同一子任务的新尝试**。沿原来的父子关系开在同一个子会话上，
       * 权限按登记时那份收窄求交——请求比它宽就拒，不静默削。
       */
      continue: async (input) => {
        const handle = subagentRegistry.get(input.child);
        if (handle === undefined) {
          throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${input.child.id}" is not registered.`);
        }
        if (handle.state === "running") {
          throw createPrologueError("SUBAGENT_NOT_RUNNING", `Subagent "${input.child.id}" is still running; wait for it or stop it before continuing.`);
        }
        if (handle.tools === undefined) {
          throw createPrologueError("SUBAGENT_ESCALATION", `Subagent "${input.child.id}" has no recorded permission envelope; it was dispatched before continuations were recorded, so nothing was started.`);
        }
        const asked = input.agent.toolNames ?? [];
        const outside = asked.filter((name) => !handle.tools!.includes(name));
        if (outside.length > 0) {
          throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot widen the subagent's permissions: ${outside.sort().join(", ")} ${outside.length === 1 ? "is" : "are"} outside the set it was dispatched with.`);
        }
        const session = await runtime.sessions.open(handle.session);
        if (session === undefined) {
          throw createPrologueError("SESSION_NOT_ACTIVE", "That subagent's session is not available; nothing was started.");
        }
        const started = await runtime.startAgentRun({
          session,
          ...(handle.root === undefined ? { workspace: "app" as const } : { rootRef: handle.root }),
          start: input.start,
          agent: {
            ...input.agent,
            toolNames: [...asked],
            ...(handle.character === undefined ? {} : { characterRef: handle.character }),
          },
        });
        subagentRegistry.recordAttempt(input.child, started.run.ref);
        /*
         * 这一跑收工时把登记表带回终态：续跑也是同一个子任务的一次尝试，
         * 它的结果同样要落得下。正文只留最后一段助手发言——和派出的回报
         * 是同一条口径。
         */
        let summary = "";
        started.run.subscribe((event) => {
          if (event.type === "tool-call") summary = "";
          else if (event.type === "text-delta") summary += event.text;
          else if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            subagentRegistry.recordContinuationEnd(input.child, {
              sessionRef: handle.session,
              state: event.type,
              summary,
              refs: [],
              terminal: true,
            });
          }
        });
        return { run: started.run, control: started.control };
      },
    },

    get memory() {
      return memory;
    },

    get memoryCandidates() {
      return memoryCandidates;
    },
    bindMemory,

    get artifacts() {
      return artifacts;
    },

    get sources() {
      return sources;
    },

    extractFromSource: (input) => runtimeExtractFromSource(scope, input),

    async ingestWebPage({ ref, url, onProgress }) {
      return ingestWebPage({
        registry: sources,
        ref,
        url,
        // **同一条出网路径**：这里不另开一个抓页面的口子。
        fetch: fetchPageHere,
        ...(onProgress === undefined ? {} : { onProgress }),
      });
    },

    discoverSkillsIn: (rootRef, options) => runtimeDiscoverSkillsIn(scope, rootRef, options),

    ingestSourceFrom: (request) => runtimeIngestSourceFrom(scope, request),

    readMcpResource: (input) => runtimeReadMcpResource(scope, input),

    readMcpPrompt: (input) => runtimeReadMcpPrompt(scope, input),

    adoptMcpTools: (ref) => runtimeAdoptMcpTools(scope, ref),

    get collections() {
      return collections;
    },

    async migrate(request): Promise<MigrateReceipt> {
      return migrateCollection({ store, ...request });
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
      return functionEngine.run;
    },

    get replayFunction() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Replaying a function result",
      );
      return functionEngine.replay;
    },

    get inspectFunction() {
      assertAssembled(
        assembled,
        "typedFunction",
        "Inspecting a function attempt",
      );
      return functionEngine.inspect;
    },

    usageEntries(request): readonly UsageEntry[] {
      return usage.entries(request);
    },

    get resources() {
      return resources;
    },

    get resourceLeases() {
      /*
       * **就是资源库自己那一本账**，不另开一本。
       *
       * 两本的话，一边说「还有人握着」另一边照样作废——而作废是按
       * 密钥来的，不可逆。
       *
       * 租约由**引用方**申明，而且不落盘：一个重启后还生效的租约会
       * 替一个已经不存在的持有者把东西留住。
       */
      return resources.life;
    },

    parseResource: (request) => runtimeParseResource(scope, request),

    parseDocument: (request) => runtimeParseDocument(scope, request),

    async collectResources(): Promise<CollectReceipt> {
      assertReady(cells.state);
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
      return resources.collect(now.wallTimeMs);
    },
    listOpenWork: () => runtimeListOpenWork(scope),

    async restorePendings() {
      assertReady(cells.state);
      return effects.pendings.restore(await runtime.readClock());
    },

    get effects() {
      assertReady(cells.state);
      return effects;
    },
    get queue() {
      assertReady(cells.state);
      return queue;
    },
    /**
     * 封口之后连**看一眼**都够不着。
     *
     * 派出那一半链自己会拦，但观察不派出——不在这儿拦的话，一台关掉
     * 的 Runtime 还能继续截屏。
     */
    get surfaces() {
      assertReady(cells.state);
      return surfaces;
    },
    get typesafe() { assertReady(cells.state); return typesafe; },
    get images() {
      assertReady(cells.state);
      return images;
    },
    get webSearch() {
      assertReady(cells.state);
      return webSearch;
    },
    get speech() {
      assertReady(cells.state);
      return speech;
    },
    get harnesses() {
      assertReady(cells.state);
      return harnesses;
    },
    heartbeats: runtimeHeartbeats(scope),
    get posture() {
      return posture;
    },
    get tools() {
      return tools;
    },
    get systemTools() {
      return systemTools;
    },
    createToolInvoker(): ToolInvoker {
      assertReady(cells.state);
      return buildInvoker();
    },
    createSystemToolRunner: (rootRef) => runtimeCreateSystemToolRunner(scope, rootRef),
    createMutator(request): WorkspaceMutator { return makeMutator(request); },
    connectMcp: (input) => runtimeConnectMcp(scope, input),
    refreshMcp: (input) => runtimeRefreshMcp(scope, input),

    async disconnectMcp(ref): Promise<void> {
      assertReady(cells.state);
      mcp.disconnect(ref);
      await mcpLifecycle.close(ref.id);
    },

    async loadPolicySnapshot(id: string): Promise<PolicySnapshot> {
      return loadPolicySnapshot(policySnapshots, id);
    },

    async findAgentStart(key: string): Promise<FrozenStart | undefined> {
      return findIdempotent<FrozenStart>(store, {
        command: "agent-start",
        key,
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
      assertReady(cells.state);
      assertCapability(report, "storage", "Idempotency keys");
      return runIdempotent(store, idempotentInput, run);
    },
    async readClock(): Promise<ClockReading> {
      assertReady(cells.state);
      return assertClockAdvanced(
        cells.lastClock,
        (cells.lastClock = await input.host.readClock()),
      );
    },
    credentials: runtimeCredentials(scope),
    probeModel: (probeInput) => runtimeProbeModel(scope, probeInput),

    acceptInjection: (acceptInput) => runtimeAcceptInjection(scope, acceptInput),

    sessions: runtimeSessions(scope),
    get workspace() {
      assertReady(cells.state);
      // 读盘要 Host 真有工作区能力，也要预设装了工作区。
      assertCapability(
        report,
        "workspace.read",
        "Reading an authorized project",
      );
      assertAssembled(assembled, "workspace", "Reading an authorized project");
      return workspace;
    },
    startAgentRun: (startInput) => runtimeStartAgentRun(scope, startInput),

    shutdown: () => runtimeShutdown(scope),
  };
  return runtime;
}
