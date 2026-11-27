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
import { isToolAllowed } from "../../agent/core/index.js";
import { settleCollaborationAttempt } from "../../orchestration/core/index.js";
/** A child holding a step reads and reports on it; the names themselves are the board tools' own. */
import { BOARD_TOOL_NAMES } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import {
  assertCacheSafeForkTools,
  intersectPermissions,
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

/** 孩子落在哪：父根、这个名字的授权根，或（App 模式）没有根。 */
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
    throw createPrologueError("SUBAGENT_ESCALATION", "This App-tools run holds no workspace; a subagent workspace cannot be chosen for it.");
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

/**
 * 孩子能拿到的工具：父亲的冻结名单（系统工具，App 模式再加上这个 App 自己的包工具）
 * 与请求、Host、策略求交，只收窄。
 */
export function childEnvelope(input: {
  readonly systemTools: readonly SystemToolAvailability[];
  readonly catalogTools?: readonly { readonly name: string; readonly effectKind: string }[];
  readonly frozen: FrozenStart;
  readonly appTools: readonly string[];
  readonly appToolEffects?: ReadonlyMap<string, string>;
  readonly request: SubagentRequest;
  readonly roleTools: readonly string[];
  readonly hasPlacement: boolean;
}): { readonly request: SubagentRequest; readonly effective: EffectivePermissions; readonly childBoardTools: readonly string[] } {
  let request = input.request;
  const parentTools = [
    ...input.systemTools.filter((tool) => tool.available && isToolAllowed(input.frozen, tool.name)).map((tool) => tool.name),
    ...input.appTools.filter((name) => isToolAllowed(input.frozen, name)),
  ];
  /*
   * A child bound to a step gets the two board tools for **that step**, from the dispatcher, even when the App's own
   * tool list does not name them: reading its step and reporting on it is how the step comes back, and neither tool
   * touches a directory. Planning and revising stay with the dispatcher (`BOARD_TOOL_NAMES` minus these two).
   */
  const stepBoardTools = input.hasPlacement && input.request.cacheSafeFork !== true
    ? BOARD_TOOL_NAMES.filter((name) => name === "board-read" || name === "board-report")
      .filter((name) => input.systemTools.some((tool) => tool.name === name && tool.available))
    : [];
  const childBoardTools = stepBoardTools;
  if (stepBoardTools.length > 0) {
    request = { ...request, tools: [...new Set([...request.tools, ...stepBoardTools])] as typeof request.tools };
  }
  const roleTools = input.roleTools.filter((name) => (parentTools as readonly string[]).includes(name));
  if (roleTools.some((name) => !(request.tools as readonly string[]).includes(name))) {
    request = { ...request, tools: [...new Set([...request.tools, ...roleTools])] as typeof request.tools };
  }
  if (request.cacheSafeFork === true) {
    const effectByName = new Map<string, string>(input.systemTools.map((tool) => [tool.name, tool.registration.effectKind]));
    for (const tool of input.catalogTools ?? []) {
      if (!effectByName.has(tool.name)) effectByName.set(tool.name, tool.effectKind);
    }
    if (input.appToolEffects !== undefined) {
      for (const [name, effectKind] of input.appToolEffects) {
        if (!effectByName.has(name)) effectByName.set(name, effectKind);
      }
    }
    assertCacheSafeForkTools(
      request.tools.map((name) => ({ name, effectKind: effectByName.get(name) ?? "unknown" })),
    );
  }
  const rawEffective = intersectPermissions({
    parent: {
      // 父亲的有效名单 = 本 Run **真正开着**的那些：装配了、而且没被开始输入收窄掉。不是闭集全体。
      // 孩子自己那一步的两件 board 工具由派发者给：父名单里没有也照样进孩子的交（见上）。
      tools: [...new Set([...parentTools, ...stepBoardTools])],
      network: { model: input.frozen.network.model === true, web: input.frozen.network.web === true },
    },
    requested: request,
    host: [
      ...input.systemTools.filter((tool) => tool.available).map((tool) => tool.name),
      // The App's own pack tools came through this Session's binding, which only holds when every executor is wired.
      ...input.appTools,
    ],
    policyAllowed: [...input.systemTools.map((tool) => tool.name), ...input.appTools],
  });
  const effective: EffectivePermissions = request.cacheSafeFork === true
    ? {
        tools: [...rawEffective.tools].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
        network: { model: rawEffective.network.model, web: false },
      }
    : rawEffective;
  return { request, effective, childBoardTools };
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
