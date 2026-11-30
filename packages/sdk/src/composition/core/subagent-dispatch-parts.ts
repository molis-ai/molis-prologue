/**
 * 派出之前那两算：孩子落在哪个目录，以及它能拿到哪些工具。
 *
 * 从 `subagent-dispatch.ts` 拆出来是因为那一个函数已经贴着质量棘轮的线；
 * 这里只做纯计算，不登记、不起跑。
 */

import { createPrologueError, isPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { FrozenStart } from "../../agent/core/index.js";
import type { SandboxPosture } from "../../effect-policy/core/index.js";
import type { SystemToolAvailability } from "../../tool/core/index.js";
import { settleCollaborationAttempt } from "../../orchestration/core/index.js";
/** A child holding a step reads and reports on it; the names themselves are the board tools' own. */
import { BOARD_TOOL_NAMES } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import {
  intersectPermissions,
  readOnlyForkTools,
  type EffectivePermissions,
  type SubagentRequest,
} from "../../orchestration/core/index.js";
import { openCollaborationAttempt, type CollaborationCell } from "../../orchestration/core/index.js";
import {
  MAX_DISPATCH_REFUSAL_CODE_CHARS,
  MAX_DISPATCH_REFUSAL_NOTE_CHARS,
  MAX_DISPATCH_RESERVATION_CHARS,
  type DispatchVerdict,
} from "../../orchestration/core/index.js";
import type { CollaborationHost, TaskBoardStore } from "../../orchestration/core/index.js";
import {
  narrowerSandbox,
  publicWorkspaceBinding,
  selectSubagentWorkspace,
  type FrozenSubagentGrant,
  type FrozenSubagentWorkspaces,
} from "../../agent/core/index.js";
import type { SubagentWorkspaceBinding } from "../../orchestration/core/index.js";

/** 孩子落在哪：父根、这个名字的授权根，或（父亲没有根时）没有根。 */
export function childPlacement(input: {
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly requested: string | undefined;
  readonly workspaces: FrozenSubagentWorkspaces | undefined;
  readonly runtime: Runtime;
  readonly parentSandbox: SandboxPosture | undefined;
}): {
  readonly selected: FrozenSubagentGrant | undefined;
  readonly childRootRef: ExactRef<"authorized-root"> | undefined;
  readonly claimedWorkspace: SubagentWorkspaceBinding | undefined;
  readonly childSandbox: SandboxPosture | undefined;
} {
  /*
   * A rootless parent has no directory to hand down. Asking for one is an escalation, not a silent fallback: the
   * child would have to work in a directory this run was never granted.
   */
  if (input.rootRef === undefined && input.requested !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "This run holds no workspace root; a subagent workspace cannot be chosen for it.");
  }
  const selected = input.rootRef === undefined
    ? undefined
    : selectSubagentWorkspace({ frozen: input.workspaces, requested: input.requested, parentRootRef: input.rootRef });
  const childRootRef = selected?.rootRef ?? input.rootRef;
  const selectedRoot = childRootRef === undefined ? undefined : input.runtime.workspace.get(childRootRef);
  const rootCeiling = selected?.posture ?? selectedRoot?.posture;
  return {
    selected,
    childRootRef,
    claimedWorkspace: selected === undefined ? undefined : publicWorkspaceBinding(selected),
    childSandbox: rootCeiling === undefined || input.parentSandbox === undefined
      ? undefined
      : narrowerSandbox(narrowerSandbox(input.parentSandbox, rootCeiling), selectedRoot?.posture ?? rootCeiling),
  };
}

/** Planning and revising the board stay with the dispatcher: no child gets these two. */
const DISPATCHER_ONLY_TOOLS: readonly string[] = ["board-plan", "board-revise"];

/**
 * Declared `read` but they change state — stop a command, write the board, start sessions or subagents, steer another
 * run, swap the role, leave plan mode. A read-only fork only observes, so it never gets them.
 */
const FORK_EXCLUDED_TOOLS: readonly string[] = [
  "command-stop", "board-plan", "board-revise", "board-report", "board-wait", "session-create", "session-fork",
  "steer-subagent", "dispatch-subagent", "hand-off", "leave-plan",
];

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
  readonly roleTools: readonly string[];
  readonly hasPlacement: boolean;
}): { readonly request: SubagentRequest; readonly effective: EffectivePermissions; readonly childBoardTools: readonly string[] } {
  let request = input.request;
  const parentTools = input.parentTools.filter((name) => !DISPATCHER_ONLY_TOOLS.includes(name));
  /*
   * A child bound to a step gets the two board tools for **that step**, from the dispatcher, even when the App's own
   * tool list does not name them: reading its step and reporting on it is how the step comes back, and neither tool
   * touches a directory. Planning and revising stay with the dispatcher (`BOARD_TOOL_NAMES` minus these two).
   */
  const childBoardTools = input.hasPlacement && request.cacheSafeFork !== true
    ? BOARD_TOOL_NAMES.filter((name) => name === "board-read" || name === "board-report")
      .filter((name) => input.systemTools.some((tool) => tool.name === name && tool.available))
    : [];
  if (request.tools !== undefined) {
    // 点名了才需要补：本步那两件，和角色声明的（以父亲有的为限）。不点名时父亲的全部已经在里面。
    const named = request.tools;
    const roleTools = input.roleTools.filter((name) => parentTools.includes(name));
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
    parent: { tools: ceiling, network: { model: input.frozen.network.model === true, web: input.frozen.network.web === true } },
    requested: request,
    host: ceiling,
    policyAllowed: ceiling,
  });
  return {
    request,
    effective: request.cacheSafeFork === true
      ? { tools: [...effective.tools].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), network: effective.network }
      : effective,
    childBoardTools,
  };
}

/** 点名角色的工具名单；解析不了就当它没点（和新角色的语义一致：只收窄，不因一个坏引用整次派出失败）。 */
export function roleToolNames(runtime: Runtime, character: ExactRef<"character"> | undefined): readonly string[] {
  if (character === undefined) return [];
  try {
    return runtime.characters.resolve(character).input.tools ?? [];
  } catch {
    return [];
  }
}

/**
 * 派出的前两步：意图上板（一次 `dispatching` 尝试），再问 App 放不放行。
 *
 * 拒绝或失败时尝试被标成 refused、步骤交回，由调用方统一 `abandon`——
 * 这里只管开，不管撤。
 */
export async function openDispatchIntent(input: {
  readonly store: TaskBoardStore;
  readonly now: () => Promise<number>;
  readonly plan: { readonly ref: ExactRef<"task-board">; readonly scope: { readonly node: string } };
  readonly step: { readonly node: string };
  readonly child: ExactRef<"session">;
  readonly character?: ExactRef<"character">;
  readonly parentSession: ExactRef<"session">;
  readonly parentRun: ExactRef<"run">;
  readonly requestKey: string;
  readonly requestedWorkspace?: string;
  readonly tools: readonly string[];
  readonly model: string;
  readonly startKey: string;
  readonly collaborationHost?: CollaborationHost;
}): Promise<CollaborationCell> {
  const cell = await openCollaborationAttempt(
    input.store,
    { board: input.plan.ref.id, node: input.step.node },
    { session: input.child, ...(input.character === undefined ? {} : { character: input.character }) },
    input.startKey,
    await input.now(),
    { session: input.parentSession, run: input.parentRun },
  );
  try {
  if (input.collaborationHost !== undefined) {
    const verdict = await input.collaborationHost
      .admitDispatch({
        board: input.plan.ref.id,
        node: input.step.node,
        parent: { board: input.plan.ref.id, node: input.plan.scope.node, session: input.parentSession, run: input.parentRun },
        child: { session: input.child },
        key: input.requestKey,
        ...(input.character === undefined ? {} : { character: input.character }),
        tools: input.tools,
        ...(input.requestedWorkspace === undefined ? {} : { workspace: input.requestedWorkspace }),
        model: input.model,
      })
      .then(readDispatchVerdict, (): DispatchVerdict => ({ admit: false, code: "HOST_FAILED" }));
    if (!verdict.admit) {
      throw createPrologueError(
        "TASKBOARD_DISPATCH_REFUSED",
        `The host did not admit this dispatch (${verdict.code}${verdict.note === undefined ? "" : `: ${verdict.note}`}); nothing was dispatched.`,
      );
    }
    if (verdict.reservation !== undefined) {
      await input.store.reserveAttempt({
        ref: input.plan.ref,
        nodeId: input.step.node,
        attemptId: cell.attempt,
        reservation: verdict.reservation,
      });
    }
  }
  return cell;
  } catch (error) {
    /*
     * The attempt is already on the board, so a refusal or a failure here must settle it as refused rather than leave
     * it `dispatching` (which would block a retry of the named step).
     */
    await settleCollaborationAttempt(input.store, cell, { refused: isPrologueError(error) ? error.code : "DISPATCH_FAILED" }, await input.now())
      .catch(() => undefined);
    throw error;
  }
}

export function readDispatchVerdict(answer: unknown): DispatchVerdict {
  const refused = (code: string): DispatchVerdict => ({ admit: false, code });
  if (typeof answer !== "object" || answer === null) return refused("HOST_FAILED");
  const held = answer as { readonly admit?: unknown; readonly reservation?: unknown; readonly code?: unknown; readonly note?: unknown };
  if (held.admit === true) {
    if (held.reservation === undefined) return { admit: true };
    return typeof held.reservation === "string" && held.reservation.length >= 1 && held.reservation.length <= MAX_DISPATCH_RESERVATION_CHARS
      ? { admit: true, reservation: held.reservation }
      : refused("HOST_FAILED");
  }
  if (held.admit !== false) return refused("HOST_FAILED");
  if (typeof held.code !== "string" || held.code.length < 1 || held.code.length > MAX_DISPATCH_REFUSAL_CODE_CHARS) return refused("HOST_FAILED");
  if (held.note !== undefined && (typeof held.note !== "string" || held.note.length > MAX_DISPATCH_REFUSAL_NOTE_CHARS)) return refused("HOST_FAILED");
  return { admit: false, code: held.code, ...(held.note === undefined ? {} : { note: held.note }) };
}
