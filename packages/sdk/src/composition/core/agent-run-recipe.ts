/**
 * **开始一次 Agent 运行的配方：冻配方，再算这一轮的工具面。**
 *
 * 两段都是同步的、都不产生外部副作用。冻出来的 `resolved` 是后面幂等提交和整个 Run 认的那一份。
 */

import { questionParentOf } from "./agent-question.js";
import type { RuntimeScope } from "./runtime-scope.js";
import { bindAgentEffects } from "../../agent/core/index.js";
import { defaultExecutor, freezeCharacter, hasMemoryScene, memoryPolicyOf } from "../../character/core/index.js";
import { DEFAULT_CONTEXT_WINDOW_TOKENS } from "../../context/core/index.js";
import { MCP_TOOL_PREFIX } from "../../mcp/core/index.js";
import { pushLedgerFailure } from "./runtime-support.js";
import { createPrologueError, fingerprintText, mintRef, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { AuditEntry } from "../../observability/core/index.js";
import type { SourceRegistry } from "../../source/core/index.js";
import { DENY_ALL } from "../../host/core/index.js";
import { freezeStart, isToolAllowed, type AgentRunGrants } from "../../agent/core/index.js";
import { freezeSubagentWorkspaces, subagentWorkspaceFact } from "../../agent/core/index.js";
import { applyToolReadiness, reachableToolNames } from "./system-tool-readiness.js";
import {
  type SystemToolAvailability,
  type ToolRegistration,
  askUserDeclaration,
  deferredRoster,
  splitDeferredTools,
  SYSTEM_TOOL_NAMES,
  WORKSPACE_TOOL_NAMES,
  BOUND_ONLY_TOOL_NAMES,
  type DeferredSplit,
  type DynamicTool,
  type ToolCatalog,
} from "../../tool/core/index.js";
import { microCompaction } from "./config.js";
import type { AgentLaunch, RunCells } from "./agent-run-launch.js";

/** 运行授权名单里这台 Runtime 根本没有的工具名求交滤掉（诊断随 `tool-names-ignored` 一并记）；存在却超天花板的仍在开跑时拒。 */
export function admitGrantTools(grants: AgentRunGrants | undefined, tools: Pick<ToolCatalog, "list">, dynamicTools: readonly DynamicTool[]): AgentRunGrants | undefined {
  if (grants === undefined) return undefined;
  const known = knownToolNames(tools, dynamicTools);
  return Object.freeze({ ...grants, toolNames: Object.freeze(grants.toolNames.filter((name) => known.includes(name))) });
}

/**
 * 开始输入点了这一跑没有的工具名、档案或运行授权点了这台 Runtime 上根本不存在的（授权名单在准入时已滤掉）：都滤掉照常开跑（换包前存下的名单、已退役的工具），
 * 记一条开发期诊断（`tool-names-ignored`）让 App 知道该清名单了，不改业务结果。没有根的跑里，档案与授权点的工作区文件 / 命令工具
 * （`offRoot`）也一样滤掉记诊断：它们这一跑不可用，授了也什么都不放。
 */
function screenToolNames(ledger: AuditEntry[], available: readonly string[], known: readonly string[],
  startNames: readonly string[] | undefined, profileNames: readonly string[] | undefined, grantNames: readonly string[] | undefined,
  offRoot: (name: string) => boolean): void {
  const ignored = [...new Set([...(startNames ?? []).filter((name) => !available.includes(name)),
    ...[...(profileNames ?? []), ...(grantNames ?? [])].filter((name) => !known.includes(name) || offRoot(name))])].sort();
  if (ignored.length > 0) {
    pushLedgerFailure(ledger, { kind: "tool-names-ignored", detail: `Tools this run cannot use were left out: ${ignored.join(", ")}.` });
  }
}

/**
 * 开始输入点了这一跑用不了的 Skill：和工具名单同一条宽容规则，滤掉照常开跑（`freezeStart` 求交），这里记同一种
 * 开发期诊断。没有根时要工作区工具的那几份单独说一句。没点名时什么都不记。
 */
function screenSkillNames(agent: AgentLaunch["agent"], rootRef: AgentLaunch["rootRef"], skills: AgentLaunch["skillSnapshot"],
  available: readonly string[], ledger: AuditEntry[]): void {
  if (agent.skillNames === undefined) return;
  const here = new Set(skills.catalog({ capabilities: available }).entries.map((entry) => entry.id));
  const missing = agent.skillNames.filter((name) => !here.has(name));
  if (missing.length < 1) return;
  const withRoot = rootRef !== undefined ? new Set<string>()
    : new Set(skills.catalog({ capabilities: [...available, ...WORKSPACE_TOOL_NAMES] }).entries.map((entry) => entry.id));
  const rootOnly = missing.filter((name) => withRoot.has(name));
  const unknown = missing.filter((name) => !withRoot.has(name));
  if (rootOnly.length > 0) {
    pushLedgerFailure(ledger, { kind: "tool-names-ignored",
      detail: `Skills that need a workspace tool were left out (this run has no authorized root): ${[...rootOnly].sort().join(", ")}.` });
  }
  if (unknown.length > 0) {
    pushLedgerFailure(ledger, { kind: "tool-names-ignored", detail: `Skills this run cannot use were left out: ${[...unknown].sort().join(", ")}.` });
  }
}

/** Reuse the registration chosen by the first Run. Its index may have been
 * refreshed. Re-creating a source with that name does not transfer the grant. */
function availableMount(
  refs: readonly ExactRef<"source">[], sources: Pick<SourceRegistry, "get">, ledger: AuditEntry[],
) {
  const kept: ExactRef<"source">[] = [];
  const dropped: string[] = [];
  for (const ref of refs) {
    try {
      const current = sources.get(ref);
      if (!current.revoked && current.readyRevision !== undefined) { kept.push(current.ref); continue; }
    } catch (error) {
      if (!isPrologueError(error) || error.code !== "SOURCE_NOT_FOUND") throw error;
    }
    dropped.push(ref.id);
  }
  if (dropped.length) pushLedgerFailure(ledger, { kind: "mount-sources-dropped",
    detail: `Mounted sources that can no longer be searched were left out: ${dropped.sort().join(", ")}.` });
  return { mountedSourceRefs: Object.freeze(kept), names: Object.freeze(kept.map(ref => ref.id)) };
}

export function replayedMount(
  resolved: AgentLaunch["resolved"], stored: AgentLaunch["resolved"],
  sources: Pick<SourceRegistry, "get">, ledger: AuditEntry[],
): AgentLaunch["frozen"] {
  const { mountedSourceRefs, names } = availableMount(stored.mountedSourceRefs ?? [], sources, ledger);
  return Object.freeze({ ...resolved, mountedSourceRefs, mount: Object.freeze({ ...stored.mount, sources: names }) });
}

/** 这台 Runtime 上存在的工具名：系统闭集、目录里的登记、这一跑的动态工具。不在这里的名字是「根本没有」，不是「没给」。 */
function knownToolNames(tools: Pick<ToolCatalog, "list">, dynamicTools: readonly DynamicTool[]): readonly string[] {
  return [...SYSTEM_TOOL_NAMES, ...tools.list().map((one) => one.name), ...dynamicTools.map((one) => one.registration.name)];
}

type Branches = ReturnType<NonNullable<DynamicTool["parameterBranches"]>>;

/**
 * 登记时那一份参数，加上这条会话给的分支。
 *
 * 只换点了名的属性，换成 `anyOf: [...分支, 登记时那一份]`。顶层的参数名和必填项一个不变：Tool 那道门按登记
 * 核的正是这两样，所以声明和核对说的是同一件事，分支只多告诉模型几种写法长什么样。点了登记里没有的属性
 * 就是 App 写错了，这次请求整体失败，不悄悄丢掉。
 */
function withBranches(
  one: ToolRegistration,
  branches: Branches,
): Readonly<Record<string, unknown>> {
  if (branches === undefined) return one.parameters;
  const properties = ((one.parameters as { properties?: Record<string, unknown> }).properties ?? {});
  const changed: Record<string, unknown> = {};
  for (const [name, list] of Object.entries(branches)) {
    const base = properties[name];
    if (base === undefined || typeof base !== "object" || base === null) {
      throw createPrologueError("SCENARIO_PACK_INVALID", `This session added branches to "${name}", which "${one.name}" does not declare.`);
    }
    if (!Array.isArray(list) || list.some((each) => typeof each !== "object" || each === null || Array.isArray(each))) {
      throw createPrologueError("SCENARIO_PACK_INVALID", `The branches for "${name}" of "${one.name}" must be JSON Schema objects.`);
    }
    if (list.length === 0) continue;
    const said = (base as { description?: unknown }).description;
    changed[name] = { ...(typeof said === "string" ? { description: said } : {}), anyOf: [...list, base] };
  }
  return Object.keys(changed).length === 0 ? one.parameters : { ...one.parameters, properties: { ...properties, ...changed } };
}

/**
 * 这一轮**告诉模型有哪些工具**。
 *
 * 三样求交，只会更少：闭集里这台 Runtime 真装了的 ∩ 开始输入点的名单
 * ∩ 这一次冻住的 Character。抽出来是因为它是纯的——给同样三样东西，
 * 永远算出同一份名单，而混在六百行的开跑流程里看不出这一点。
 */
function visibleToolSpecs(input: {
  readonly systemTools: readonly SystemToolAvailability[];
  /**
   * 目录里这一轮看得见的登记。包括本次会话直接提供的工具。
   *
   * 和系统闭集分两份传进来，是因为两者的「在不在场」不是同一回事：
   * 系统工具永远列着、按 `available` 标可不可用（装配缺了也不消失）；
   * 目录里的东西是登记进来的，停用的在 `list()` 那一层就没了。
   */
  readonly catalogTools: readonly ToolRegistration[];
  readonly frozen: ReturnType<typeof freezeStart>;
  readonly character: { readonly tools: readonly string[] };
  /** 这条会话自己包里的工具加的分支（见 `withBranches`）。别的登记不问。 */
  readonly branchesFor?: (name: string) => Branches;
}): readonly { name: string; description: string; parameters: Readonly<Record<string, unknown>> }[] {
  const characterTools = new Set(input.character.tools);
  /*
   * 点了 MCP 连接名单就只认那几个连接带进来的工具。
   *
   * MCP 工具的名字带 `mcp:<连接>/` 前缀——这里就是那个前缀的用处，
   * 不必再维护一张「哪个工具来自哪个连接」的表。**不点就不收窄**，
   * 而不是「不点等于一个都不要」。
   */
  const fromAllowedConnection = (name: string): boolean => {
    if (input.frozen.mcpConnections === undefined || !name.startsWith(MCP_TOOL_PREFIX)) {
      return true;
    }
    const connection = name.slice(MCP_TOOL_PREFIX.length).split("/")[0] ?? "";
    return input.frozen.mcpConnections.includes(connection);
  };
  // 没绑任务图节点的跑里，协作工具不进名单（直调报 `TASKBOARD_NOT_BOUND`）。只收窄列出来的，不动天花板：
  // 点了这些名字的 Character 在没绑的跑里照样冻得出来，只是模型看不见它们。
  const bound = input.frozen.collaboration !== undefined;
  // 两份过**同样四道**：绑没绑、这一轮的名单、这一次的 Character、点了的连接。
  const passes = (name: string): boolean =>
    (bound || !BOUND_ONLY_TOOL_NAMES.includes(name)) &&
    isToolAllowed(input.frozen, name) && characterTools.has(name) && fromAllowedConnection(name);
  return [
    ...input.systemTools
      .filter((tool) => tool.available && passes(tool.name))
      .map((tool) => ({
        name: tool.registration.name,
        description: tool.registration.description,
        parameters: tool.registration.parameters,
      })),
    ...input.catalogTools.filter((one) => passes(one.name)).map((one) => ({
      name: one.name,
      description: one.description,
      parameters: input.branchesFor === undefined ? one.parameters : withBranches(one, input.branchesFor(one.name)),
    })),
  ];
}

function withDynamicFingerprint(
  startSnapshot: ReturnType<typeof freezeStart>,
  dynamicTools: AgentLaunch["dynamicTools"],
  dispatchAs?: string,
): ReturnType<typeof freezeStart> {
  if (dynamicTools.length === 0 && dispatchAs === undefined) return startSnapshot;
  return Object.freeze({
    ...startSnapshot,
    fingerprint: fingerprintText(JSON.stringify([
      startSnapshot.fingerprint,
      dynamicTools.map((one) => one.registration),
      ...(dispatchAs === undefined ? [] : [{ dispatchAs }]),
    ])),
  });
}

function buildBranchResolver(
  dynamicTools: AgentLaunch["dynamicTools"],
): ((name: string) => Branches) | undefined {
  const dynamicBranches = new Map(
    dynamicTools.filter((one) => one.parameterBranches !== undefined).map((one) => [one.registration.name, one.parameterBranches!]),
  );
  return dynamicBranches.size === 0 ? undefined : name => dynamicBranches.get(name)?.();
}

/** Freeze the memory recipe and bind its trusted identity before any asynchronous Run preparation. */
function freezeAgentMemory(
  scope: Pick<RuntimeScope, "bindRunMemory" | "lineageOf">,
  launch: Pick<AgentLaunch, "session" | "rootRef" | "grants">,
  startSnapshot: ReturnType<typeof freezeStart>,
  config: AgentLaunch["config"],
): Pick<AgentLaunch, "resolved" | "runMemory"> {
  const { session, rootRef, grants } = launch;
  const { bindRunMemory, lineageOf } = scope;
  const memoryFact = startSnapshot.memory;
  if (memoryFact.recall && (memoryFact.consumer === undefined || memoryFact.currentScene === undefined)) {
    throw createPrologueError("AGENT_START_INVALID", "Memory recall requires the App's consumer and current scene.");
  }
  const resolved = memoryFact.recall
    ? Object.freeze({ ...startSnapshot,
        fingerprint: fingerprintText(JSON.stringify([startSnapshot.fingerprint, session.ref, rootRef, grants, config.memory])),
      })
    : grants === undefined ? Object.freeze({ ...startSnapshot,
        /*
         * 有根没根是这一次开始的一部分：同一个键先有根后没根是两次不同的开始，撞键就冲突。只记「有没有」不记哪一个：
         * 进程重开后同一个目录重新授权会换根 id，同键同内容续上那一次仍应被接受（和本批之前一样）。
         */
        fingerprint: fingerprintText(JSON.stringify([startSnapshot.fingerprint, rootRef === undefined ? "no-root" : "rooted"])),
      }) : Object.freeze({ ...startSnapshot,
        fingerprint: fingerprintText(JSON.stringify([startSnapshot.fingerprint, session.ref, rootRef, grants])),
      });
  const runMemory = memoryFact.recall ? bindRunMemory({
    consumer: memoryFact.consumer!, currentScene: memoryFact.currentScene!, purpose: "task", sessionRef: session.ref,
    ...(memoryFact.facts === undefined ? {} : { facts: memoryFact.facts }),
  }, config.memory, [...lineageOf(session.ref.id)].filter((id) => id !== session.ref.id)) : undefined;
  return { resolved, runMemory };
}

/**
 * **一、冻住这一轮的配方。**
 *
 * 配置（包的那一层压在模块默认上）、摘要器和两个标量、这个名字这一轮看不看得见、档案、Skill 快照、
 * 子任务工作区，全部求交冻成一份 `resolved`——工具名单、模式、出网、工作目录都在里面。
 * 之后这一轮只认这一份。同步：读历史、读文本资料和提交幂等键是后面的事（那些要 await，留在编排里）。
 */
export function freezeAgentRecipe(
  scope: Pick<
    RuntimeScope,
    | "input" | "assembled" | "posture" | "guardrails" | "compactorImpl" | "workspace" | "tools"
    | "images" | "webSearch" | "speech" | "skills" | "mcp"
    | "artifacts" | "sources" | "configWith" | "bindRunMemory" | "lineageOf" | "ledgerFailures" | "random"
  >,
  launch: Pick<
    AgentLaunch,
    | "rootRef" | "session" | "agent" | "runCompactor" | "input_context" | "subagentOptions" | "collaboration"
    | "grants" | "installed" | "dynamicTools" | "runSystemTools" | "startInput" | "profile"
  >,
  registered?: ReadonlyMap<string, ExactRef<"source">>,
  inherited?: readonly ExactRef<"source">[],
): Pick<
  AgentLaunch,
  | "config" | "heldCompactor" | "compactAboveTokens" | "windowTokens" | "continueWhenCompactionFails" | "runSystemTools"
  | "available" | "packRules" | "skillSnapshot" | "frozenWorkspaces" | "resolved" | "runMemory"
> {
  const { input, assembled, posture, guardrails, compactorImpl, workspace, tools,
    images, webSearch, speech, skills, mcp, artifacts, sources, configWith } = scope;
  const { rootRef, agent, runCompactor, input_context, subagentOptions, collaboration,
    grants, installed, dynamicTools, runSystemTools } = launch;
  const systemTools = applyToolReadiness(runSystemTools, { images, webSearch, speech });

  // 包的配置作为一层进来，判据在 `configWith` 上——纯模型调用那条路也用它。
  const layered = configWith(installed);
  // The run's own say on clearing old observations and on the tail it keeps comes last, as its window and threshold do.
  const { microCompaction: clearing, keepTailRatio } = input_context ?? {};
  if (keepTailRatio !== undefined && !(keepTailRatio >= 0 && keepTailRatio <= 1)) {
    throw createPrologueError("AGENT_START_INVALID", "context.keepTailRatio must be between 0 and 1.");
  }
  const config = clearing === undefined && keepTailRatio === undefined ? layered : Object.freeze({ ...layered,
    context: Object.freeze({ ...layered.context, microCompaction: microCompaction(layered.context.microCompaction, clearing, "AGENT_START_INVALID"),
      ...(keepTailRatio !== undefined && { compaction: Object.freeze({ ...layered.context.compaction, keepTailRatio }) }) }) });
  /*
   * 摘要实现和两个标量在这一跑装配时冻一份。显式 per-Run 优先，
   * 没有才用已登记槽和配置默认。子任务只拿这份，不拿父亲的包、
   * 信任标记或权限。
   */
  const heldCompactor = runCompactor ?? compactorImpl;
  const windowTokens = input_context?.windowTokens ?? DEFAULT_CONTEXT_WINDOW_TOKENS;
  const ratio = config.context.compaction.triggerRatio;
  const compactAboveTokens = input_context?.compactAboveTokens ??
    (ratio === undefined ? config.context.compactAboveTokens : Math.max(1, Math.floor(ratio * windowTokens)));
  const continueWhenCompactionFails = input_context?.continueWhenCompactionFails !== false;
  // 一、冻住这一轮的配方：模式、工具名单、出网、工作目录，全求交。
  const dispatchAs = launch.subagentOptions?.dispatchAs;
  if (dispatchAs !== undefined) {
    const local = dynamicTools.find(tool => tool.registration.name === dispatchAs)?.registration;
    const props = local?.parameters.properties;
    if (typeof dispatchAs !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(dispatchAs)
      || (SYSTEM_TOOL_NAMES as readonly string[]).includes(dispatchAs) || tools.list().some(tool => tool.name === dispatchAs || tool.name === "dispatch-subagent")
      || dynamicTools.some(tool => tool.registration.name === "dispatch-subagent")
      || (local && (local.effectKind === "read" || !props || typeof props !== "object" || Object.hasOwn(props, "subagent")))) {
      throw createPrologueError("AGENT_START_INVALID", "Dispatch needs a distinct name or a run-local write tool without a subagent field.");
    }
  }
  const available = reachableToolNames(systemTools, tools, dynamicTools);
  /*
   * 档案那一层的默认要在冻之前拿到——**回落链是「这一次 → 档案 →
   * Runtime」，每层只能更窄**，所以冻的时候三层都得在手上。
   *
   * 这里读的是登记表里那份原始档案，工具名单还没求交（求交要用
   * 冻出来的天花板）。两步分开正是因为它们互为前提。
   */
  const profile = launch.profile;
  const offRoot = (name: string): boolean => rootRef === undefined && WORKSPACE_TOOL_NAMES.has(name);
  screenToolNames(scope.ledgerFailures, available, knownToolNames(tools, dynamicTools), agent.toolNames,
    profile?.input.tools, launch.startInput.grants?.toolNames, offRoot);
  /*
   * 本 Run 的 Skill 定义。**开跑这一刻冻一份**，目录摘要、精确
   * 版本、正文 / 参数 / 配方 / 工具需求和来源检查都认它；后面登记
   * 表上的更新、注销、原对象被改，都碰不到这份。
   *
   * 必须在第一次 catalog 之前同步取完——中间若夹了 await，目录
   * 和定义就可能来自两份不同的表。
   */
  const skillSnapshot = skills.snapshot(installed?.pack.skills);
  const packRules: AgentLaunch["packRules"] = (installed?.pack.rules ?? []).map(({ effect, floor, why }) =>
    ({ source: "runtime", effect, ...(floor === true ? { floor } : {}), why }));
  screenSkillNames(agent, rootRef, skillSnapshot, available, scope.ledgerFailures);
  /*
   * 没给开始键：这一次没有「重发同一个请求」可言，**不进幂等账**（不提交、`findAgentStart` 找不到，见开跑那一笔）。
   * 冻住的配方仍要一个只在这一跑里用的身份（任务图尝试、子任务展示键）：取 128 位随机数，不用会随进程重启
   * 从头数的编号——那样会撞上之前几次启动留下的记录。
   */
  const startAgent = agent.idempotencyKey === undefined
    ? { ...agent, idempotencyKey: `auto-${[0, 1, 2, 3].map(() => scope.random.nextBelow(0x7fffffff).toString(36)).join("-")}` }
    : agent;
  const frozenWorkspaces =
    subagentOptions === undefined || rootRef === undefined
      ? undefined
      : freezeSubagentWorkspaces({
          workspaces: subagentOptions.workspaces ?? [],
          requireWorkspace: subagentOptions.requireWorkspace === true,
          // 默认看得见孩子们的目录（只读）：那是父亲派出去的活。App 显式给 false 才只看自己的根。
          parentReads: subagentOptions.parentReads !== false,
          parentRootRef: rootRef,
          lookup: (ref) => workspace.get(ref),
        });
  const parent = inherited && availableMount(inherited, sources, scope.ledgerFailures);

  const startSnapshot = freezeStart({
    start: parent ? { ...startAgent, mount: { ...startAgent.mount, sources: parent.names } } : startAgent,
    posture,
    assembled,
    memoryLimits: config.memory.limits,
    defaultMaxTurns: config.agent.maxTurns,
    diagnosticCommands: config.agent.diagnosticCommands,
    referenceQuestions: (config.tool.askUserQuestionTypes ?? []).includes("reference"),
    ...(config.tool.questionnaire === undefined ? {} : { questionnaireLimits: config.tool.questionnaire }),
    // 这条会话装的那个包说的「先计划」。**只是默认**：点了名的照点的算；没装包按冻住的沙箱定。
    ...(installed?.roster.planFirst === true ? { planFirst: true } : {}),
    defaultWallClockMs: config.agent.maxWallClockMs,
    networkCeiling: input.network ?? DENY_ALL,
    availableToolNames: available,
    available: {
      skillNames: skillSnapshot
        .catalog({ capabilities: available })
        .entries.map((entry) => entry.id),
      mcpConnections: mcp.list().map((one) => one.id),
      guardrailNames: guardrails.map((rail) => rail.name),
      sources: parent?.names ?? (registered ? [...registered.keys()] : []),
      artifacts: artifacts.app.list().map((entry) => entry.ref.id),
    },
    ...(profile === undefined
      ? {}
      : {
          profile: {
            ...(profile.input.posture?.sandbox === undefined
              ? {}
              : { sandbox: profile.input.posture.sandbox }),
            memory: memoryPolicyOf(profile.input, hasMemoryScene(agent.memory)),
          },
        }),
    ...(frozenWorkspaces === undefined
      ? {}
      : { subagentWorkspaces: subagentWorkspaceFact(frozenWorkspaces) }),
    ...(collaboration === undefined ? {} : { collaboration }),
  });

  // 没有根时授权里的工作区工具已在上面滤掉记诊断（授了也什么都不放），不因它拒跑。
  if (grants !== undefined && grants.toolNames.some((name) => !offRoot(name) && (!isToolAllowed(startSnapshot, name) || !available.includes(name)))) {
    throw createPrologueError("AGENT_START_INVALID", "Run grants may name only tools available to this Run.");
  }
  const { resolved, runMemory } = freezeAgentMemory(scope, launch, withDynamicFingerprint(startSnapshot, dynamicTools, dispatchAs), config);
  // Bind the declaration once, using the same effective configuration as the runner, including the pack's question types.
  const types = config.tool.askUserQuestionTypes;
  const bound = types && (resolved.askUserReferenceKinds || installed?.pack.config?.tool)
    ? systemTools.map(tool => tool.name !== "ask-user" ? tool : {
        ...tool, registration: Object.freeze({ ...tool.registration,
          ...askUserDeclaration(types, resolved.askUserReferenceKinds ?? config.tool.askUserReferenceKinds, config.tool.allowModelTextLimit) }),
      })
    : systemTools;
  // Keep the request fingerprint independent of what "all" expanded to.
  const mountedSourceRefs = parent?.mountedSourceRefs ?? (registered && Object.freeze([...registered.values()]));
  const selection = mountedSourceRefs?.length ? Object.freeze({ ...resolved, mountedSourceRefs }) : resolved;
  return { config, heldCompactor, compactAboveTokens, windowTokens, continueWhenCompactionFails, available, packRules, skillSnapshot, frozenWorkspaces, resolved: selection, runMemory, runSystemTools: bound };
}

/**
 * **二、这一轮的工具面：谁能写、能用哪些工具、由谁干活。**
 *
 * 副作用的作用域（授权过的才有）、写入口、这一轮目录里这条会话看得见的登记、工具天花板，以及
 * **这一次由哪个角色干活**（`runCells.character`，接管会换它）。告诉模型有哪些工具的两个函数
 * （`splitSpecs` / `toolSpecs`）每一轮现算——接管换了角色之后下一轮拿到的就是新的。
 */
export function bindAgentTools(
  scope: Pick<
    RuntimeScope,
    | "posture"
    | "resources"
    | "effectScopes"
    | "effects"
    | "tools"
    | "speaks"
    | "mcp"
    | "subagentLineage"
    | "makeMutator" | "boards" | "ledgerFailures"
  >,
  launch: Pick<
    AgentLaunch,
    | "rootRef"
    | "session"
    | "agent"
    | "profile"
    | "grants"
    | "runSystemTools"
    | "config"
    | "packRules"
    | "skillSnapshot"
    | "frozen"
    | "subagentOptions"
    | "dynamicTools"
  >,
  runCells: RunCells,
): Pick<
  AgentLaunch,
  | "lineageDepth"
  | "scoped"
  | "runEffects"
  | "mutator"
  | "visibleCatalog"
  | "ceilingTools"
  | "splitSpecs"
  | "toolSpecs"
  | "listedToolNames"
  | "dispatchTool"
> {
  const {
    posture, resources, effectScopes, effects, tools, speaks, mcp, subagentLineage,
    makeMutator,
  } = scope;
  const { rootRef, session, agent, grants, config, skillSnapshot, frozen, dynamicTools,
    runSystemTools: systemTools } = launch;

  // 二、模式限制 ∩ 这一份根的档位。
  /**
   * 这一轮是哪一次 Run。
   *
   * mutator 要在 Run 之前造出来（工具执行器闭包住它），所以这里只
   * 留一个格子，驱动器一开跑就填上。工具都在循环里跑，也就是在
   * 驱动器里面——写盘那一刻这一格必然已经填好了。
   */
  runCells.currentRunId = undefined;
  /**
   * 这一跑的派出深度。根是 0；孩子在 fork 之后、startAgentRun 之前
   * 被记成父深度 + 1。并发名额仍是 Runtime 那一份。
   */
  const lineageDepth = subagentLineage.get(session.ref.id) ?? 0;
  const scoped = grants === undefined && !launch.packRules.length ? undefined : bindAgentEffects({
    effects, grants, restrictions: launch.packRules, session: session.ref, ...(rootRef === undefined ? {} : { root: Object.freeze({ ...rootRef }) }),
    runId: () => runCells.currentRunId, scopes: effectScopes,
  });
  const runEffects = scoped?.effects ?? effects;
  runCells.recordReceipt = async receipt => {
    const cell = runCells.collaboration;
    const run = runCells.currentRunId;
    if (!cell || !run) return;
    try {
      const { binding, attempt } = cell;
      const origin = runEffects.get(receipt.effectRef)?.proposal.origin;
      const step = origin?.step;
      if (!step || origin?.run !== run || origin.session !== session.ref.id ||
          step.board !== binding.board || step.node !== binding.node || step.generation !== binding.generation) return;
      await scope.boards.recordReceipt({ ref: mintRef("task-board", step.board), scope: step, attemptId: attempt,
        run, session: session.ref.id, receipt });
    } catch {
      pushLedgerFailure(scope.ledgerFailures, { kind: "ledger-write-failed",
        detail: "An execution receipt could not be indexed on its board attempt. Do not repeat the action." });
    }
  };
  const mutator = rootRef === undefined ? undefined : makeMutator({
    rootRef,
    mode: frozen.limits.mode,
    requireObserved: true,
    sessionId: session.ref.id,
    runId: () => runCells.currentRunId,
    // Every Run, including an ordinary root, retains its own frozen ceiling. The mutator intersects it with the grant.
    sandbox: frozen.sandbox,
  }, runEffects, (effectRef, checkpointId) => runCells.recordReceipt!({ kind: "file", effectRef, checkpointId }));

  /**
   * 二点五、Character。
   *
   * **不绑也能跑**——那时用默认执行者，它就是「这一次本来有什么」。
   * 绑了就冻住那一份档案，**并且只能收紧**：档案要的比天花板宽会在
   * 这里失败，而不是「尽力给一部分」。
   */
  // The session overlay is local to this Run. Disabled Runtime entries are absent from list().
  const dispatchAs = launch.subagentOptions?.dispatchAs;
  const dynamicRegs = dynamicTools.map((one) => one.registration);
  const visibleCatalog = (): readonly ToolRegistration[] => {
    const catalog = tools.list();
    if (dispatchAs && catalog.some(tool => tool.name === dispatchAs || tool.name === "dispatch-subagent"))
      throw createPrologueError("AGENT_START_INVALID", "Dispatch cannot target a catalog override.");
    return [...catalog, ...dynamicRegs];
  };
  const ceilingTools = [
    ...systemTools
      .filter((tool) => tool.available && isToolAllowed(frozen, tool.name))
      .map((tool) => tool.name),
    ...visibleCatalog()
      .filter((one) => isToolAllowed(frozen, one.name))
      .map((one) => one.name),
  ];
  // Granted past the character, never past this run's ceiling.
  const grantedTools = (agent.grantedTools ?? []).filter((name) => ceilingTools.includes(name));
  /**
   * 这一次由哪个角色干活。
   *
   * **可变**：同 Run 接管换的就是它。换完之后工具名单每一轮现取，
   * 所以「旧角色的配置不再生效」是真的不再生效，不是一句话。
   */
  runCells.character =
    launch.profile === undefined
      ? defaultExecutor({ ceilingTools })
      : freezeCharacter(launch.profile, {
          ceilingTools,
          ceilingSandbox: posture.sandbox,
          /*
           * **绑定可用性。** 每一条都问那本表自己：缺了、停用了的不冻进
           * 这次 Run（偏好落空，不让开跑失败）；模型说不了就回落到这一跑
           * 本来的模型。
           */
          checks: {
            skill: ref => (!frozen.skillNames || frozen.skillNames.includes(ref.id)) &&
              skillSnapshot.catalog({ capabilities: ceilingTools, ids: [ref.id] }).entries.length > 0,
            mcp: (ref) => {
              const one = mcp.list().find((each) => each.ref.id === ref.id);
              // **停用的算不可用**：它还在表上，但这一次用不了。
              return one !== undefined && one.enabled;
            },
            instructions: (ref) => resources.inspect(ref) !== undefined,
            // 协议认不认得，是选适配器那一步说了算。
            model: ({ protocol }) => speaks.has(protocol),
          },
        });

  // 三、告诉模型有哪些工具：闭集里可用的 ∩ 开始输入的名单 ∩ 档案。
  // **每一轮现算**：接管换掉 `character` 之后，下一轮拿到的就是新的。
  /**
   * 这一轮**真的会进模型**的那几条，以及被延后的那几条。
   *
   * 分在这儿而不是在循环里：循环有六处要工具名单，分在那边就要分
   * 六次，而六次之间只要有一次忘了，模型那一轮看到的工具面就和
   * 别的轮不一样。
   */
  /*
   * **延后了东西，`find-tools` 就在场**，不看这一轮的名单和角色点没点它。
   *
   * 名册只在它的说明里：少了它，延后的那几个名字跟着没了，模型手上的工具少了一截而它不知道。角色只点
   * 自己要用的那十几样是常事，延后却是工具多到超了界限才有的，两件事不该连在一起。调用那一边是同一个
   * 判据（`isToolCallable`）；一条都没延后时照旧摘掉（`toolSpecs`）。
   */
  const search = systemTools.find((tool) => tool.name === "find-tools" && tool.available);
  const withSearch = (split: DeferredSplit): DeferredSplit =>
    split.deferred.length === 0 || search === undefined || split.present.some((one) => one.name === search.name)
      ? split
      : Object.freeze({
          present: Object.freeze([...split.present, {
            name: search.registration.name,
            description: search.registration.description,
            parameters: search.registration.parameters,
          }]),
          deferred: split.deferred,
        });
  const branchesFor = buildBranchResolver(dynamicTools);
  const splitSpecs = (actor = runCells.character): {
    readonly all: ReturnType<typeof visibleToolSpecs>;
    readonly split: DeferredSplit;
  } => {
    /*
     * **算一次，两个人用。**
     *
     * 原来这儿算一遍、`findTools` 那边又算一遍——两份各自算出来的
     * 名单**必须一致**，而没有任何东西保证它们一致。真错开了，那边
     * 会报「名单上有这个名字、规格表里没有」，而那句话指的是一个
     * 根本不存在的毛病。
     */
    const visible = visibleToolSpecs({
      systemTools,
      catalogTools: visibleCatalog(),
      frozen,
      character: grantedTools.length < 1 ? actor : { tools: [...actor.tools, ...grantedTools] },
      ...(branchesFor === undefined ? {} : { branchesFor }),
    });
    return {
      all: visible,
      split: withSearch(splitDeferredTools({
        specs: visible,
        // 闭集永远带 schema。**硬边界，不看配置怎么说。**
        alwaysPresent: [...SYSTEM_TOOL_NAMES, ...config.tool.pinnedToolNames, ...(dispatchAs ? [dispatchAs] : [])],
        ...(config.tool.deferToolSchemasBeyond === undefined
          ? {}
          : { deferBeyond: config.tool.deferToolSchemasBeyond }),
      })),
    };
  };
  /**
   * 这一轮**声明**哪些、**只列名字**哪些：延后的里面，`find-tools` 交出过形状的算声明的。
   *
   * 只把形状写进一条工具结果不够：大多数模型不调 `tools` 里没有的名字。记账的是 Run 自己的 `tools-found`
   * （`runCells.foundTools`），重启、回放、接着这段历史的下一跑都是同一份；每一轮仍在这一轮可见的里面取，
   * 授权收回、换了角色之后就不再带。
   */
  const declaredSplit = (references?: () => ReadonlySet<string>) => {
    const { all, split } = splitSpecs();
    if (!split.deferred.length) return { split, native: [] };
    const deferred = new Set(split.deferred.map(note => note.name));
    const native = config.tool.deferLoading && split.deferred.some(note => !runCells.foundTools.has(note.name))
      ? references?.() : undefined;
    const present = [...split.present];
    const delayed = [];
    for (const spec of all) {
      if (!deferred.has(spec.name)) continue;
      if (runCells.foundTools.has(spec.name) && !native?.has(spec.name)) {
        present.push(spec);
        deferred.delete(spec.name);
      } else if (native) {
        delayed.push({ ...spec, deferLoading: true as const });
      }
    }
    return { split: { present, deferred: split.deferred.filter(note => deferred.has(note.name)) }, native: delayed };
  };
  /** 这一轮只列了名字、没带形状的工具。模型照名字直接调，Model 那道门照收（参数仍按真 schema 核）。 */
  const listedToolNames = (): readonly string[] => declaredSplit().split.deferred.map((note) => note.name);
  const shownSpecs = (split: DeferredSplit, native: boolean): ReturnType<typeof visibleToolSpecs> => {
    if (split.deferred.length === 0) {
      /*
       * 一条都没延后的时候，**把那个搜索入口也摘掉**。
       *
       * 它自己也是一份 schema。默认不延后的装配占绝大多数，让它们
       * 每一轮白付这几十个 token，正是这一刀要省的那笔钱。
       *
       * 摘的只是**这一轮给模型的名单**：`runtime.systemTools` 上它
       * 仍然在场——闭集不因为这一次用不上就少一个。
       */
      return split.present.filter((one) => one.name !== "find-tools");
    }
    /*
     * 延后了的那几个名字**摆进 `find-tools` 那一句话里**。
     *
     * 不另开一条进提示的路，是因为它本来就是这个工具的说明：「你能
     * 搜到的是这些」。摆在别处，模型得先知道该去看别处。
     */
    return split.present.map((one) =>
      one.name === "find-tools"
        ? { ...one, description: `${one.description}\n\n${deferredRoster(split.deferred, config.tool.discovery, native)}` }
        : one,
    );
  };
  const toolSpecs = (references?: () => ReadonlySet<string>) => {
    const { split, native } = declaredSplit(references);
    const eager = shownSpecs(split, native.length > 0);
    const offered = native.length ? [...eager, ...native] : [...eager];
    // Ask a delegated model to choose explicitly. Absent purpose still belongs to the person.
    const ask = offered.findIndex(tool => tool.name === "ask-user");
    if (ask >= 0 && runCells.collaboration && runCells.currentRunId) {
      const parent = questionParentOf(scope.boards, runCells.currentRunId);
      const tool = offered[ask]!;
      if (parent && parent.session !== session.ref.id) offered[ask] = {
        ...tool, description: "Request a missing fact from the delegating agent or ask the person for a decision.",
        parameters: { ...tool.parameters, required: ["why", "purpose"] },
      };
    }
    // Keep splitSpecs canonical for child grants, effects and tool lookup. Only the wire surface is shared.
    const child = dispatchAs && offered.find(tool => tool.name === "dispatch-subagent");
    if (!dispatchAs || !child) return offered;
    const app = offered.find(tool => tool.name === dispatchAs);
    const properties = app?.parameters.properties;
    const combined = {
      name: dispatchAs,
      description: app ? app.description + " Alternatively, for a board step pass only subagent with instruction and idempotencyKey." : child.description,
      parameters: {
        type: "object", additionalProperties: false,
        properties: { ...(properties && typeof properties === "object" ? properties : {}),
          subagent: { ...child.parameters, additionalProperties: false, ...(app && { description: child.description }) } },
        ...(app ? {} : { required: ["subagent"] }),
      },
    };
    return offered.filter(tool => tool.name !== dispatchAs).map(tool => tool === child ? combined : tool);
  };

  const appFields = dispatchAs && dynamicRegs.find(tool => tool.name === dispatchAs)?.parameters.properties;
  const nativeFields = dispatchAs && systemTools.find(tool => tool.name === "dispatch-subagent")?.registration.parameters.properties;
  const dispatchTool: AgentLaunch["dispatchTool"] = dispatchAs === undefined ? undefined : {
    name: dispatchAs,
    resolve(input) {
      let name = dispatchAs, args = input;
      if (Object.hasOwn(input, "subagent")) {
        const child = input.subagent;
        if (Object.keys(input).length !== 1 || !child || typeof child !== "object" || Array.isArray(child))
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Use the subagent object alone for child dispatch.");
        name = "dispatch-subagent";
        args = child as Readonly<Record<string, unknown>>;
      }
      // Recheck the current actor's canonical grant before charging either a script step or a direct call.
      if (!splitSpecs().all.some(tool => tool.name === name))
        throw createPrologueError("AGENT_TOOL_NOT_ALLOWED", "This form of delegation is unavailable to the current actor.");
      // Undeclared fields are normally stripped by the executor. A field from the other
      // branch can change the destination, lose a material or drop a tool/network restriction.
      // With both schemas known, unrelated extension keys retain normal executor pruning.
      const [own, other] = name === dispatchAs ? [appFields, nativeFields] : [nativeFields, appFields];
      const nativeOnly = name !== dispatchAs && !appFields;
      const misplaced = Object.keys(args).filter(key => own && !Object.hasOwn(own, key) && (nativeOnly || (other && Object.hasOwn(other, key))));
      if (own && misplaced.length) {
        const target = name === dispatchAs ? "top-level assignment" : "subagent";
        const fields = nativeOnly ? "unknown fields" : misplaced.join(", ");
        throw createPrologueError("TOOL_ARGUMENTS_INVALID", `Nothing ran. Invalid ${target} fields: ${fields}. Keep subagent separate. Allowed here: ${Object.keys(own).join(", ")}.`);
      }
      return { name, args };
    },
  };
  return { lineageDepth, scoped, runEffects, mutator, visibleCatalog, ceilingTools, splitSpecs, toolSpecs, listedToolNames, dispatchTool };
}
