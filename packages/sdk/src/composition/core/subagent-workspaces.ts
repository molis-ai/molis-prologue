/**
 * 父 Run 冻结的子目录权限集合：校验、深拷贝、按 id 选择。
 *
 * 模型只看见稳定标识。rootRef、路径和授权数据不进工具参数。
 * 实际执行根在选出之后不再跟着调用方对象或后续父 Run 改动走。
 */

import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { AgentControl } from "../../agent/core/index.js";
import type { ContextPack } from "../../context/core/index.js";
import type { PolicySnapshot, SandboxPosture } from "../../effect-policy/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import type { SubagentHandle, SubagentReport, SubagentWorkspaceBinding } from "../../orchestration/core/index.js";
import type { Session, Run } from "../../session/core/index.js";
import type { AuthorizedRoot } from "../../workspace/core/index.js";

/** 模型可点的目录 id：有界、非路径、稳定。 */
const WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,63}$/;

const SANDBOX_RANK: Readonly<Record<SandboxPosture, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  "danger-full-access": 2,
};

export function narrowerSandbox(left: SandboxPosture, right: SandboxPosture): SandboxPosture {
  return SANDBOX_RANK[left] <= SANDBOX_RANK[right] ? left : right;
}

export interface SubagentWorkspaceGrant {
  readonly id: string;
  readonly rootRef: ExactRef<"authorized-root">;
}

/**
 * `startAgentRun` 上可选的子任务装配。
 *
 * 不给这一项就是原来的同根用法。给了就在开跑时深拷贝冻住。
 */
export interface SubagentRunOptions {
  readonly workspaces?: readonly SubagentWorkspaceGrant[];
  readonly requireWorkspace?: boolean;
  /**
   * The parent may read, list and search these workspaces by id — never write or run commands in them — to check
   * what its children did. Off by default: a parent sees only its own root.
   */
  readonly parentReads?: boolean;
  readonly onStarted?: SubagentStartedObserver;
  /**
   * 父亲让出之后被孩子叫醒的那一跑。**观察口，不是开关**：不给也叫醒，
   * 只是没人拿到把手（登记表把手上的 `wake.run` 仍查得到）。
   */
  readonly onWake?: SubagentWakeObserver;
  /**
   * 让出之后的续跑**归 App**：App 的开跑有它自己的授权复核、启动记录、预算和审查桥，Runtime 替它起的那一跑
   * 绕过了这些。给了这一项，让给的孩子到终态时 Runtime **不在父 Session 上自己起续跑**：报告照常写进父
   * Session 下一轮的上下文（投递 + Session 写入口，落盘），把手上记 `wake: handed`，然后把「谁回来了」交给它。
   * 起不起、什么时候起（比如等让给的几个都回来），归 App。写回失败时不调它（失败进 `ledgerFailures`）；
   * 它自己炸了只记一条，不影响写回。给了它，`onWake` 不会被调。
   */
  readonly onYieldSettled?: SubagentYieldObserver;
}

/** 让出的那个孩子回来了，报告已在父 Session 下一轮的上下文里；续跑由 App 起。 */
export type SubagentYieldObserver = (input: {
  readonly child: SubagentHandle;
  readonly report: SubagentReport;
  readonly parentSession: ExactRef<"session">;
}) => void | Promise<void>;

/** 让出之后被叫醒的那一跑到手了：同一条父 Session 上的续跑，报告是它的用户任务。 */
export type SubagentWakeObserver = (input: {
  readonly child: SubagentHandle;
  readonly report: SubagentReport;
  readonly parentSession: ExactRef<"session">;
  readonly run: Run;
  readonly control: AgentControl;
}) => void | Promise<void>;

/**
 * 开跑时冻住的一项子目录授权：精确根引用加上当时的档位。
 *
 * 派出时再和父冻结沙箱、当前 Host/根档位求交。后来变宽不能扩大
 * 旧 Run；后来收紧仍生效。公开把手仍只带 id/rootRef。
 */
export interface FrozenSubagentGrant {
  readonly id: string;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly posture: SandboxPosture;
}

export interface FrozenSubagentWorkspaces {
  readonly requireWorkspace: boolean;
  readonly parentReads: boolean;
  readonly workspaces: readonly FrozenSubagentGrant[];
}

/**
 * 受信 App 在孩子首个 Provider / 工具前接到的观察口。
 *
 * 用来接上已有的观察和审批，不是工具执行器，也不重写子配置。
 */
export type SubagentStartedObserver = (input: {
  readonly parentSession: ExactRef<"session">;
  readonly parentRun: ExactRef<"run">;
  readonly childSession: Session;
  readonly workspace?: SubagentWorkspaceBinding;
  readonly run: Run;
  readonly control: AgentControl;
  readonly pack: ContextPack;
  readonly evidence: EvidenceLedger;
  readonly policy: PolicySnapshot;
}) => void | Promise<void>;

/** 参与已有 Agent 开始指纹的那一份不可变事实。不含回调。 */
export interface SubagentWorkspaceFact {
  readonly requireWorkspace: boolean;
  /** Present only when granted, so runs started without it keep their fingerprint. */
  readonly parentReads?: true;
  readonly workspaces: readonly {
    readonly id: string;
    readonly rootId: string;
    readonly rootRevision: number;
    readonly posture: SandboxPosture;
  }[];
}

function copyRootRef(ref: ExactRef<"authorized-root">): ExactRef<"authorized-root"> {
  return Object.freeze({
    kind: "authorized-root",
    id: ref.id,
    revision: ref.revision,
  }) as ExactRef<"authorized-root">;
}

function copyGrant(
  input: SubagentWorkspaceGrant,
  posture: SandboxPosture,
): FrozenSubagentGrant {
  return Object.freeze({
    id: input.id,
    rootRef: copyRootRef(input.rootRef),
    posture,
  });
}

function sameRoot(
  left: ExactRef<"authorized-root">,
  right: ExactRef<"authorized-root">,
): boolean {
  return left.id === right.id;
}

function sameExactRoot(
  left: ExactRef<"authorized-root">,
  right: ExactRef<"authorized-root">,
): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

/** 登记表和观察回调只要身份，不把冻结档位当成另一套权限主人。 */
export function publicWorkspaceBinding(grant: FrozenSubagentGrant): SubagentWorkspaceBinding {
  return Object.freeze({
    id: grant.id,
    rootRef: copyRootRef(grant.rootRef),
  });
}

export function subagentWorkspaceFact(
  frozen: FrozenSubagentWorkspaces,
): SubagentWorkspaceFact {
  return Object.freeze({
    requireWorkspace: frozen.requireWorkspace,
    ...(frozen.parentReads ? { parentReads: true as const } : {}),
    workspaces: Object.freeze(
      frozen.workspaces
        .map((one) =>
          Object.freeze({
            id: one.id,
            rootId: one.rootRef.id,
            rootRevision: one.rootRef.revision,
            posture: one.posture,
          }),
        )
        .slice()
        .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)),
    ),
  });
}

export function freezeSubagentWorkspaces(input: {
  readonly workspaces: readonly SubagentWorkspaceGrant[];
  readonly requireWorkspace: boolean;
  readonly parentReads?: boolean;
  readonly parentRootRef: ExactRef<"authorized-root">;
  readonly lookup: (ref: ExactRef<"authorized-root">) => AuthorizedRoot | undefined;
}): FrozenSubagentWorkspaces {
  const seenIds = new Set<string>();
  const seenRoots = new Set<string>();
  const copied: FrozenSubagentGrant[] = [];

  for (const raw of input.workspaces) {
    if (typeof raw?.id !== "string" || !WORKSPACE_ID.test(raw.id)) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        "A subagent workspace id must be a bounded, non-path identifier.",
      );
    }
    if (seenIds.has(raw.id)) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        `Subagent workspace id "${raw.id}" was listed twice.`,
      );
    }
    seenIds.add(raw.id);
    if (raw.rootRef === undefined || raw.rootRef.kind !== "authorized-root") {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        "A subagent workspace root must be an authorized root on this Runtime.",
      );
    }
    const held = input.lookup(raw.rootRef);
    // 精确引用必须 kind/id/revision 全中。按 id 找到当前根再换上
    // 它的 revision，等于接受一份伪造版本。
    if (held === undefined || !sameExactRoot(held.ref, raw.rootRef)) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        "A subagent workspace root must already exist and be Host-authorized on this Runtime.",
      );
    }
    if (seenRoots.has(held.ref.id)) {
      throw createPrologueError(
        "AGENT_START_INVALID",
        "The same authorized root cannot be granted under two subagent workspace ids.",
      );
    }
    seenRoots.add(held.ref.id);
    if (input.requireWorkspace && sameRoot(held.ref, input.parentRootRef)) {
      throw createPrologueError(
        "AGENT_START_WIDENS_ACCESS",
        "requireWorkspace does not allow the parent root to be granted as a child workspace.",
      );
    }
    copied.push(copyGrant({ id: raw.id, rootRef: held.ref }, held.posture));
  }

  return Object.freeze({
    requireWorkspace: input.requireWorkspace,
    parentReads: input.parentReads === true,
    workspaces: Object.freeze(copied),
  });
}

/**
 * 按模型给的 id 选出冻结集合里的那一项。
 *
 * 未配置集合且未点名目录：沿用父根。点了不存在的 id，或 required
 * 却没给目录，在 fork 之前失败。
 */
export function selectSubagentWorkspace(input: {
  readonly frozen: FrozenSubagentWorkspaces | undefined;
  readonly requested: string | undefined;
  readonly parentRootRef: ExactRef<"authorized-root">;
}): FrozenSubagentGrant | undefined {
  if (input.requested !== undefined) {
    if (typeof input.requested !== "string" || !WORKSPACE_ID.test(input.requested)) {
      throw createPrologueError(
        "SUBAGENT_ESCALATION",
        "A subagent workspace id must be a bounded, non-path identifier from this run's grant.",
      );
    }
    if (input.frozen === undefined) {
      throw createPrologueError(
        "SUBAGENT_ESCALATION",
        "This run was not granted any subagent workspaces; a workspace id cannot be invented.",
      );
    }
    const found = input.frozen.workspaces.find((one) => one.id === input.requested);
    if (found === undefined) {
      throw createPrologueError(
        "SUBAGENT_ESCALATION",
        `Workspace "${input.requested}" is not in this run's granted subagent set.`,
      );
    }
    if (input.frozen.requireWorkspace && sameRoot(found.rootRef, input.parentRootRef)) {
      throw createPrologueError(
        "SUBAGENT_ESCALATION",
        "requireWorkspace does not allow the parent root to be used as a child root.",
      );
    }
    return found;
  }
  if (input.frozen?.requireWorkspace === true) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "This run requires a granted workspace id; dispatching without one was rejected.",
    );
  }
  return undefined;
}
