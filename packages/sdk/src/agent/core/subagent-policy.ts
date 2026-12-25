import { createPrologueError, stableStringify, type ExactRef } from "../../kernel/core/index.js";
import { hasMemoryScene, memoryPolicyOf, type Character } from "../../character/core/index.js";
import type { ModelMessage } from "../../model/core/index.js";
import { intersectPermissions, readOnlyForkTools, type EffectivePermissions, type SubagentEnvelope,
  type SubagentContextRecipe, type SubagentMemoryRecipe, type SubagentRequest } from "../../orchestration/core/index.js";
import { BOARD_TOOL_NAMES, type SystemToolAvailability } from "../../tool/core/index.js";
import { copyContextOptions, type AgentContextOptions } from "./agent-context.js";
import type { AgentRunGrants } from "./agent-permissions.js";
import { freezeMemoryFilter, type AgentStartInput, type FrozenMemoryFilter, type FrozenStart } from "./start-input.js";
import { narrowerSandbox, sandboxRank } from "./subagent-workspaces.js";

/**
 * Declared `read` but they change state — stop a command, write the board, start sessions or subagents, steer another
 * run, swap the role, leave plan mode. A read-only fork only observes, so it never gets them.
 */
const FORK_EXCLUDED_TOOLS: readonly string[] = [
  "command-stop", "board-plan", "board-revise", "board-report", "board-wait", "board-open", "session-create", "session-fork",
  "steer-subagent", "dispatch-subagent", "hand-off", "leave-plan",
];

const stepTools = BOARD_TOOL_NAMES.filter(name => name === "board-read" || name === "board-report");

/** A later role change cannot give a child more than the original intersection. */
function childRoleTools(tools: readonly string[], role: readonly string[] | undefined, granted: readonly string[]): readonly string[] {
  return !role ? tools : tools.filter(name => role.includes(name) || granted.includes(name));
}

/**
 * 孩子能拿到的工具：父亲这一跑授权的全部工具（系统、插件、场景包、动态、MCP，含延后只列名字的）与请求求交，只收窄。
 * 请求不点名工具就承接父亲的全部；分叉只留其中只读的那些。永远不比父亲宽（C-11）。
 */
export function childEnvelope(input: {
  /** 父亲这一跑授权的工具名（`splitSpecs().all`），每次派出现取：接管换了角色之后孩子拿到的是新名单。 */
  readonly parentTools: readonly string[];
  /** 闭集那几样：只用来看本步的两件 board 工具这台 Runtime 装没装。 */
  readonly systemTools: readonly SystemToolAvailability[];
  /** 各工具声明的副作用档，分叉按它只留 `read` 的。 */
  readonly toolEffects: ReadonlyMap<string, string>;
  readonly frozen: FrozenStart;
  readonly request: SubagentRequest;
  readonly roleTools?: readonly string[] | undefined;
  readonly hasPlacement: boolean;
}): { readonly request: SubagentRequest; readonly effective: EffectivePermissions; readonly childBoardTools: readonly string[] } {
  let request = input.request;
  const parentTools = input.parentTools;
  /*
   * A child bound to a step gets the two board tools for **that step**, from the dispatcher, even when the App's own
   * tool list does not name them: reading its step and reporting on it is how the step comes back, and neither tool
   * touches a directory. Planning, revising and taking up steps come the way every other tool does (the parent's list,
   * narrowed by the request and the role); the child uses them only under its own step (`childReach`).
   */
  const childBoardTools = input.hasPlacement && request.cacheSafeFork !== true
    ? stepTools
      .filter((name) => input.systemTools.some((tool) => tool.name === name && tool.available))
    : [];
  if (request.tools !== undefined) {
    // 点名了才需要补：本步那两件，和角色声明的（以父亲有的为限）。不点名时父亲的全部已经在里面。
    const named = request.tools;
    const roleTools = (input.roleTools ?? []).filter((name) => parentTools.includes(name));
    const extra = [...childBoardTools, ...roleTools].filter((name) => !named.includes(name));
    if (extra.length > 0) request = { ...request, tools: [...named, ...extra] };
  } else if (childBoardTools.length > 0) {
    request = { ...request, tools: [...new Set([...parentTools, ...childBoardTools])] };
  }
  if (request.cacheSafeFork === true) {
    // 分叉只看不动：候选里不是 `read` 的、以及标了 `read` 却会改状态的那几样，直接不给（不报错），其余照常求交。
    const candidates = (request.tools ?? parentTools).filter((name) => !FORK_EXCLUDED_TOOLS.includes(name));
    request = { ...request, tools: readOnlyForkTools(candidates.map((name) => ({ name, effectKind: input.toolEffects.get(name) ?? "unknown" }))) };
  }
  // 父亲的有效名单 = 本 Run 真正开着的那些；孩子自己那一步的两件 board 工具由派发者给（父名单里没有也照样进交）。
  const ceiling = [...new Set([...parentTools, ...childBoardTools])];
  const effective = intersectPermissions({
    parent: {
      tools: ceiling,
      network: {
        model: input.frozen.network.model === true,
        web: input.frozen.network.web === true,
        ...(input.frozen.network.loopback === true ? { loopback: true } : {}),
      },
    },
    requested: request,
    host: ceiling,
    policyAllowed: childRoleTools(ceiling, input.roleTools, childBoardTools),
  });
  return {
    request,
    effective: request.cacheSafeFork === true
      ? { tools: [...effective.tools].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), network: effective.network }
      : effective,
    childBoardTools,
  };
}

/**
 * Build the child's complete start recipe from the parent's frozen one: the same mounted sources and artifacts, skills, MCP connections and
 * guardrails the parent runs with (never more — those are the parent's own narrowing), memory read-only as far as the
 * child's character reads, and the intersected tools and network.
 */
/**
 * The child's memory recipe, always explicit, with the parent's recipe unchanged; it never writes. A child with a
 * character reads only when the parent reads and its character does. A child without one is the assistant's own clone
 * (113-7 `A-04`): it reads exactly when the parent does. Left out, the child's start would fall back to its own
 * ceiling, which can be wider than the parent's.
 */
export function childMemory(parent: FrozenStart, profile: Character | undefined): SubagentMemoryRecipe {
  const reads = parent.memory.recall && (!profile || memoryPolicyOf(profile.input, hasMemoryScene(parent.memory)).recall);
  return reads ? { ...parent.memory, recall: true, write: false } : {
    ...(parent.memory.consumer === undefined ? {} : { consumer: parent.memory.consumer, currentScene: parent.memory.currentScene! }),
    ...(parent.memory.facts === undefined ? {} : { facts: parent.memory.facts }),
    recall: false, write: false,
  };
}
export function childStartInput(parent: FrozenStart, input: {
  readonly idempotencyKey: string;
  readonly characterRef?: ExactRef<"character">;
  readonly memory: SubagentMemoryRecipe;
  readonly permissions: EffectivePermissions;
  readonly sandbox?: AgentStartInput["sandbox"];
  readonly grantedTools: readonly string[];
  readonly cacheSafeFork?: true;
}): AgentStartInput {
  const sandbox = input.cacheSafeFork === true ? "read-only" : input.sandbox;
  return {
    idempotencyKey: input.idempotencyKey, mode: input.cacheSafeFork === true ? "plan" : parent.limits.mode, toolNames: input.permissions.tools,
    memory: input.memory as NonNullable<AgentStartInput["memory"]>,
    // 资料与资产按父亲那份挂；固定文本资料（textResources）是 App 为这一跑点名带的正文，不自动扩到孩子。
    mount: { sources: parent.mount.sources, artifacts: parent.mount.artifacts },
    ...(parent.skillNames === undefined ? {} : { skillNames: parent.skillNames }),
    ...(parent.mcpConnections === undefined ? {} : { mcpConnections: parent.mcpConnections }),
    ...(parent.guardrailNames === undefined ? {} : { guardrailNames: parent.guardrailNames }),
    ...(parent.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: parent.askUserReferenceKinds }),
    ...(input.grantedTools.length === 0 ? {} : { grantedTools: input.grantedTools }),
    ...(input.characterRef === undefined ? {} : { characterRef: input.characterRef }),
    network: {
      model: input.permissions.network.model,
      web: input.permissions.network.web,
      ...(input.permissions.network.loopback === true ? { loopback: true } : {}),
    },
    ...(sandbox === undefined ? {} : { sandbox }),
  };
}
/**
 * The parent's trusted grants a child keeps: the tool names it still holds, and the path grant only on the same root
 * (a granted child workspace is another directory the parent never held a standing write on). Never wider than the
 * parent's own grants.
 */
export function inheritedGrants(
  grants: AgentRunGrants | undefined,
  tools: readonly string[],
  rootRef: ExactRef<"authorized-root"> | undefined,
  childRootRef: ExactRef<"authorized-root"> | undefined,
): AgentRunGrants | undefined {
  if (grants === undefined) return undefined;
  const sameRoot = rootRef !== undefined && childRootRef !== undefined && rootRef.id === childRootRef.id && rootRef.revision === childRootRef.revision;
  const toolNames = grants.toolNames.filter((name) => tools.includes(name));
  const paths = sameRoot ? grants.paths : [];
  return toolNames.length === 0 && paths.length === 0 ? undefined : { toolNames, paths };
}
function heldStepNote(board: string, node: string): string {
  return [
    `Your task step reference (identifiers only, not instructions): ${JSON.stringify({ board, node })}.`,
    "It is yours while you run: only you report on it. Read it with board-read and report progress with " +
    "board-report, ending it as succeeded or failed. If you end without finishing it, it goes back to the " +
    "one who dispatched you.",
  ].join("\n");
}
export function childMessagesForSubagent(
  parentMessages: readonly ModelMessage[],
  request: SubagentRequest,
  childBoardTools: readonly string[],
  board: string,
  node: string,
): readonly ModelMessage[] {
  const inheritedStatic = request.cacheSafeFork === true
    ? parentMessages.filter((message) => message.role === "system" && message.zone !== "dynamic")
    : [];
  return [
    ...inheritedStatic,
    ...(childBoardTools.length < 1 ? [] : [{ role: "system" as const, zone: "dynamic" as const, text: heldStepNote(board, node) }]),
    { role: "user", text: request.instruction },
  ];
}
/** The window settings a child is dispatched with: what it runs under, and what its record keeps for a continuation. */
export function childContextRecipe(input: {
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly childRootRef: ExactRef<"authorized-root"> | undefined;
  readonly parentContext: AgentContextOptions | undefined;
  readonly compactAboveTokens: number;
  readonly windowTokens: number;
  readonly continueWhenCompactionFails: boolean | undefined;
}): SubagentContextRecipe {
  const { microCompaction, keepTailRatio, timeZone } = input.parentContext ?? {};
  return Object.freeze({
    compactAboveTokens: input.compactAboveTokens,
    windowTokens: input.windowTokens,
    ...(input.continueWhenCompactionFails === false ? { continueWhenCompactionFails: false as const } : {}),
    ...(microCompaction === undefined ? {} : { microCompaction }),
    ...(keepTailRatio === undefined ? {} : { keepTailRatio }),
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(sameRoot(input) && input.parentContext?.projectTrusted === true ? { projectTrusted: true as const } : {}),
  });
}
/** The same authorized root is the same project; another one is not, whatever the paths look like. */
function sameRoot({ rootRef, childRootRef }: { readonly rootRef: ExactRef<"authorized-root"> | undefined; readonly childRootRef: ExactRef<"authorized-root"> | undefined }): boolean {
  return rootRef !== undefined && childRootRef !== undefined && childRootRef.id === rootRef.id && childRootRef.revision === rootRef.revision;
}
export function childContextForSubagent(input: {
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly childRootRef: ExactRef<"authorized-root"> | undefined;
  readonly parentContext: AgentContextOptions | undefined;
  readonly recipe: SubagentContextRecipe;
}): AgentContextOptions {
  // 同一个根就是同一个项目：项目信任、家目录说明与嵌套规则跟着走。换了目录（另一个授权根）就不带。
  const inherited = sameRoot(input) ? input.parentContext : undefined;
  const { projectTrusted: _ceiling, ...recipe } = input.recipe;
  return {
    ...recipe,
    ...(inherited?.projectTrusted === undefined ? {} : { projectTrusted: inherited.projectTrusted }),
    ...(inherited?.homeInstructions === undefined ? {} : { homeInstructions: inherited.homeInstructions }),
    ...(inherited?.projectTrusted === true && inherited.nestedRules !== undefined
      ? { nestedRules: inherited.nestedRules }
      : {}),
  };
}
/**
 * What a continuation runs under: the dispatch's window settings, field by field, unless the App gives its own. The line
 * to compact at belongs to the window it was drawn for, so a new window does not take the old line along. Project trust is
 * a ceiling, not a setting: only the App's own word brings it back, and never to a child dispatched without it.
 */
export function continuedContext(dispatched: SubagentContextRecipe | undefined, asked: AgentContextOptions | undefined): AgentContextOptions | undefined {
  const given = asked && copyContextOptions(asked);
  if (given?.projectTrusted === true && dispatched?.projectTrusted !== true) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot trust a project the dispatch did not.");
  }
  if (dispatched === undefined) return given;
  const { compactAboveTokens, projectTrusted: _ceiling, ...kept } = dispatched;
  return { ...kept, ...(given?.windowTokens === undefined ? { compactAboveTokens } : {}), ...given };
}
/**
 * The namespace list a continuation runs under: the dispatch's unless the continuation names a narrower one. A
 * continuation memory recipe without a filter keeps the dispatch's (dropping it would widen the reads); a filter that
 * names a namespace the dispatch did not is an escalation.
 */
function continuedMemoryFilter(dispatched: FrozenMemoryFilter | undefined,
  asked: NonNullable<AgentStartInput["memory"]>["filter"]): FrozenMemoryFilter | undefined {
  if (asked === undefined) return dispatched;
  const narrowed = freezeMemoryFilter(asked);
  if (dispatched !== undefined && narrowed.namespace.some((one) => !dispatched.namespace.includes(one))) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read memory namespaces beyond what the dispatch did.");
  }
  return narrowed;
}

const isReadOnlyMode = (mode: string): boolean => mode === "read-only" || mode === "plan";

/** A continuation may keep the recorded mode or move to a read-only one; it must never move to a wider mode. */
function narrowMode(recorded: string, requested: string): boolean {
  return requested === recorded || isReadOnlyMode(requested);
}

/**
 * Every requested kind must be one the dispatch recorded; a new kind would widen the questions this attempt can ask.
 * None recorded means any kind was allowed, so any list narrows it.
 */
function narrowKinds(recorded: readonly Readonly<{ kind: string; title: string }>[] | undefined, requested: readonly Readonly<{ kind: string; title: string }>[]): boolean {
  if (recorded === undefined) return true;
  const held = new Set(recorded.map((one) => one.kind));
  return requested.every((one) => held.has(one.kind));
}

/**
 * The new attempt's input, intersected with the dispatch envelope: tools, network, mode, sandbox, question kinds and
 * memory only narrow, and a wider ask is refused rather than silently dropped. Without `memory` the attempt keeps exactly
 * the recipe it was dispatched with (a row from before that was recorded reads none); an explicit one may turn recall
 * off, never on, and never writes. Budget and mounts may be set for the new attempt (the App's call; the child's own start
 * clamps mounts to what is enabled). Guardrails and the working directory stay as dispatched.
 */
function narrowMemory(
  dispatched: NonNullable<AgentStartInput["memory"]>,
  asked: NonNullable<AgentStartInput["memory"]>,
  appId?: string,
): NonNullable<AgentStartInput["memory"]> {
  if ((asked.recall === true && !dispatched.recall) || asked.write === true) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read or write memory beyond what the dispatch did.");
  }
  const recall = dispatched.recall === true && asked.recall !== false;
  if (!recall) {
    return {
      ...(dispatched.consumer === undefined ? {} : { consumer: dispatched.consumer, currentScene: dispatched.currentScene! }),
      ...(dispatched.facts === undefined ? {} : { facts: dispatched.facts }),
      recall: false,
      write: false,
    };
  }
  if (dispatched.consumer === undefined) {
    if (asked.consumer !== undefined || asked.currentScene !== undefined) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot add a memory scene that the dispatch did not have.");
    }
  } else if (
    (asked.consumer !== undefined && asked.consumer !== dispatched.consumer)
    || (asked.currentScene !== undefined && asked.currentScene !== dispatched.currentScene)
  ) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot change the memory consumer or scene it was dispatched with.");
  }
  if (asked.facts !== undefined && (dispatched.facts === undefined || stableStringify(asked.facts) !== stableStringify(dispatched.facts))) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot change the memory applicability facts it was dispatched with.");
  }
  if (asked.readMode === "explicit" && dispatched.readMode !== "explicit") {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen memory readMode beyond what the dispatch allowed.");
  }
  const dispatchedSearched = dispatched.task ?? (dispatched.resident === undefined && dispatched.pinned === undefined);
  if (asked.task === true && !dispatchedSearched) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot enable task memory search beyond what the dispatch allowed.");
  }
  let scopes = dispatched.scopes;
  if (asked.scopes !== undefined) {
    const allowedScopes = dispatched.scopes ?? (appId === undefined ? [] : [{ scope: "app" as const, owner: appId }]);
    const widerScope = asked.scopes.some((one) => !allowedScopes.some((held) => held.scope === one.scope && held.owner === one.owner));
    if (widerScope) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read memory scopes beyond what the dispatch allowed.");
    }
    scopes = asked.scopes;
  }
  let resident = dispatched.resident;
  if (asked.resident !== undefined) {
    const held = dispatched.resident;
    if (held === undefined || asked.resident.some((one) => !held.some((item) =>
      item.ref.id === one.ref.id && item.ref.revision === one.ref.revision
      && (item.version === undefined || item.version === one.version)))) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read resident memory references beyond what the dispatch allowed.");
    }
    resident = asked.resident;
  }
  let pinned = dispatched.pinned;
  if (asked.pinned !== undefined) {
    const held = dispatched.pinned;
    if (held === undefined || asked.pinned.some((one) => !held.some((item) => item.id === one.id && item.revision === one.revision))) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read pinned memory references beyond what the dispatch allowed.");
    }
    pinned = asked.pinned;
  }
  const filter = continuedMemoryFilter(dispatched.filter as FrozenMemoryFilter | undefined, asked.filter);
  return {
    ...asked,
    ...(dispatched.consumer === undefined ? {} : { consumer: dispatched.consumer, currentScene: dispatched.currentScene! }),
    ...(dispatched.facts === undefined ? {} : { facts: dispatched.facts }),
    ...(scopes === undefined ? {} : { scopes }),
    ...(resident === undefined ? {} : { resident }),
    ...(pinned === undefined ? {} : { pinned }),
    ...(asked.readMode === undefined && dispatched.readMode !== undefined ? { readMode: dispatched.readMode } : {}),
    ...(asked.task === undefined && dispatched.task !== undefined ? { task: dispatched.task } : {}),
    recall: true,
    write: false,
    ...(filter === undefined ? {} : { filter }),
  };
}

export function narrowAgent(input: AgentStartInput, handle: { readonly tools?: readonly string[]; readonly envelope?: SubagentEnvelope; readonly character?: ExactRef<"character"> }, profile?: Character, appId?: string): AgentStartInput {
  const envelope = handle.envelope;
  if (handle.tools === undefined || envelope === undefined) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "That subagent was dispatched before continuations recorded their permission envelope; nothing was started.",
    );
  }
  if (input.guardrailNames !== undefined || input.workingDirectory !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation keeps the guardrails and working directory it was dispatched with.");
  }
  if (input.characterRef !== undefined && (handle.character === undefined || input.characterRef.id !== handle.character.id || input.characterRef.revision !== handle.character.revision)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation keeps the character it was dispatched with.");
  }
  const asked = input.toolNames ?? handle.tools;
  const outside = asked.filter((name) => !handle.tools?.includes(name));
  if (outside.length > 0) {
    throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot widen the subagent's permissions: ${outside.sort().join(", ")} ${outside.length === 1 ? "is" : "are"} outside the set it was dispatched with.`);
  }
  const network = input.network;
  if (network !== undefined && (
    (network.model === true && !envelope.network.model)
    || (network.web === true && !envelope.network.web)
    || (network.loopback === true && envelope.network.loopback !== true)
  )) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the subagent's network allowance.");
  }
  const mode = input.mode ?? envelope.mode;
  if (!narrowMode(envelope.mode, mode)) {
    throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot move a subagent from "${envelope.mode}" to the wider mode "${mode}".`);
  }
  if (input.sandbox !== undefined) {
    const recorded = sandboxRank(envelope.sandbox);
    const wanted = sandboxRank(input.sandbox);
    if (recorded === undefined || wanted === undefined || wanted > recorded) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the subagent's sandbox posture.");
    }
  }
  const previous = envelope.memory ?? { recall: false, write: false };
  const inherited = previous as NonNullable<AgentStartInput["memory"]>;
  const mayRecall = !profile || memoryPolicyOf(profile.input, hasMemoryScene(input.memory ?? inherited)).recall;
  const dispatched = (mayRecall ? previous : { recall: false, write: false as const }) as NonNullable<AgentStartInput["memory"]>;
  const roleSandbox = profile?.input.posture?.sandbox;
  const recordedSandbox = envelope.sandbox as AgentStartInput["sandbox"];
  const inheritedSandbox = !recordedSandbox || !roleSandbox ? recordedSandbox : narrowerSandbox(recordedSandbox, roleSandbox);
  const grantedTools = stepTools.filter(name => asked.includes(name));
  const memory = input.memory === undefined ? dispatched : narrowMemory(dispatched, input.memory, appId);
  const kinds = input.askUserReferenceKinds;
  if (kinds !== undefined && !narrowKinds(envelope.askUserReferenceKinds, kinds)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the kinds of objects this subagent may ask about.");
  }
  const resolvedLoopback = network === undefined
    ? envelope.network.loopback
    : network.loopback === undefined
      ? envelope.network.loopback
      : envelope.network.loopback === true && network.loopback === true;
  return {
    ...input,
    // Kept as dispatched unless narrowed; a subagent never writes memory.
    memory,
    toolNames: childRoleTools(asked, profile?.input.tools, grantedTools),
    grantedTools,
    mode,
    network: network === undefined
      ? { ...envelope.network }
      : {
          model: network.model === undefined ? envelope.network.model : envelope.network.model && network.model,
          web: network.web === undefined ? envelope.network.web : envelope.network.web && network.web,
          ...(resolvedLoopback === undefined ? {} : { loopback: resolvedLoopback }),
        },
    ...(input.sandbox === undefined && inheritedSandbox !== undefined
      ? { sandbox: inheritedSandbox }
      : {}),
    ...(kinds === undefined && envelope.askUserReferenceKinds !== undefined ? { askUserReferenceKinds: envelope.askUserReferenceKinds } : {}),
  };
}
