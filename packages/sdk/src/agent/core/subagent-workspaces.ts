/**
 * 父 Run 冻结的子目录权限集合：校验、深拷贝、按 id 选择。
 *
 * 模型只看见稳定标识。rootRef、路径和授权数据不进工具参数。
 * 实际执行根在选出之后不再跟着调用方对象或后续父 Run 改动走。
 */

import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { AgentControl } from "./control.js";
import type { ContextPack } from "../../context/core/index.js";
import type { PolicySnapshot, SandboxPosture } from "../../effect-policy/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";
import type { SubagentHandle, SubagentWorkspaceBinding } from "../../orchestration/core/index.js";
import type { Session, Run } from "../../session/core/index.js";
import { unobserved, type AuthorizedRoot, type Workspace, type WorkspaceOwner } from "../../workspace/core/index.js";

/** 模型可点的目录 id：有界、非路径、稳定。字母和数字可以是任何文字的（中文目录名照样能当 id）。 */
const WORKSPACE_ID = /^[\p{L}\p{N}][\p{L}\p{N}._~-]{0,63}$/u;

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
   * what its children did. On by default (the parent handed that work out); `false` keeps the parent to its own root.
   */
  readonly parentReads?: boolean;
  /** A trusted App supplies its shared dispatch limit through onStarted. Depth and authority checks remain in the SDK. */
  readonly admission?: "app";
  /** Present native dispatch inside one model-facing tool, as { subagent: { ... } }.
   * A same-named run-local write tool retains its own arguments. Does not grant either capability. */
  readonly dispatchAs?: string;
  /** Establish the App's async context for the child. Call enter synchronously once. It conveys no extra grants. */
  readonly childScope?: (enter: () => void) => void;
  readonly onStarted?: SubagentStartedObserver;
}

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
  /** Return the existing child to its caller without waiting. While deferred the driver cannot use a provider or a tool.
   * The App supplies a non-secret reservation reference and a final synchronous authorization check. */
  readonly defer: (reservation: string, ready: Promise<() => void>) => void;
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

export type RenewedRoot = { readonly previous: ExactRef<"authorized-root">; readonly current: ExactRef<"authorized-root"> };
export function sandboxRank(value: string | undefined): number | undefined {
  return value !== undefined && Object.hasOwn(SANDBOX_RANK, value) ? SANDBOX_RANK[value as SandboxPosture] : undefined;
}

/** 孩子落在哪：父根、这个名字的授权根，或（父亲没有根时）没有根。 */
export function childPlacement(input: {
  readonly rootRef: ExactRef<"authorized-root"> | undefined;
  readonly requested: string | undefined;
  readonly workspaces: FrozenSubagentWorkspaces | undefined;
  readonly workspace: Pick<Workspace, "get">;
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
  const selectedRoot = childRootRef === undefined ? undefined : input.workspace.get(childRootRef);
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

/** The Host owns paths. The App proves directory continuity, while this gate binds the exact grant and its ceiling. */
export function requireRenewedRoot(workspace: Pick<WorkspaceOwner, "get" | "observedOn">, handle: SubagentHandle, renewal: RenewedRoot, sandbox?: SandboxPosture) {
  const { previous, current } = renewal;
  if (handle.root?.id !== previous.id || handle.root.revision !== previous.revision
      || current.id === previous.id || workspace.get(previous) !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "Only the current attempt's unavailable workspace grant can be renewed.");
  }
  const root = workspace.get(current);
  if (root === undefined || root.ref.kind !== current.kind || root.ref.id !== current.id || root.ref.revision !== current.revision) {
    throw createPrologueError("ROOT_NOT_FOUND", "The renewed workspace needs a current authorized root.");
  }
  if (root.trusted || !unobserved(workspace.observedOn(root.ref))) {
    throw createPrologueError("SUBAGENT_ESCALATION", "Use a fresh untrusted workspace grant with no existing file observations.");
  }
  const ceiling = sandboxRank(handle.envelope?.sandbox ?? "read-only");
  const granted = sandboxRank(root.posture);
  const requested = sandboxRank(sandbox ?? root.posture);
  if (root.workingDirectory !== "." || ceiling === undefined || granted === undefined || requested === undefined
      || granted > ceiling || requested > granted) {
    throw createPrologueError("SUBAGENT_ESCALATION", "The new workspace grant must start at its root and stay within the dispatch's sandbox ceiling.");
  }
  return root;
}
