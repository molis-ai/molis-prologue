import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import type { InputOriginal } from "../../model/core/index.js";
import type { SubagentHandle, SubagentLink, SubagentRegistry } from "./subagent.js";
import type { RunBoard } from "./taskboard.js";

/** Issued by dispatch or its natural handback, never inferred from the current assignee. */
export interface SubagentAuthority {
  readonly board: ExactRef<"task-board">;
  readonly node: string;
  readonly generation: number;
  /**
   * Dispatched by a run bound to this board and holding no step: the board is the root of this authority. Without it the
   * root is the dispatching run's attempt on its step (`parentNode` / `parentGeneration`, or `attemptOf` for legacy rows).
   */
  readonly fromBoard?: true;
  /**
   * The parent step and generation the dispatching run held when this child was dispatched, so a parent that later
   * finishes that step and takes up another via `board-open` does not re-root earlier subagents onto the new step.
   */
  readonly parentNode?: string;
  readonly parentGeneration?: number;
}
export interface SubagentTarget {
  readonly child: ExactRef<"subagent">;
  readonly parent: { readonly session: ExactRef<"session">; readonly run: ExactRef<"run"> };
  readonly expectedRun: ExactRef<"run">;
}
export interface SubagentUserMessage {
  readonly text: string;
  readonly key: string;
  /** App-attested original; when present the transport is app, never a peer impersonating a person. */
  readonly original?: InputOriginal;
}
export interface SubagentInputReceipt {
  readonly inputId: string;
  readonly replayed: boolean;
}
const same = (a: ExactRef<string>, b: ExactRef<string>) => a.kind === b.kind && a.id === b.id && a.revision === b.revision;

function legacyParentAttempt(
  boards: Pick<RunBoard, "get">,
  handle: SubagentLink,
): { readonly board: ExactRef<"task-board">; readonly node: string; readonly generation: number } | undefined {
  const authority = handle.authority;
  if (authority === undefined) return undefined;
  const nodes = boards.get(authority.board).nodes;
  const seen = new Set<string>([authority.node]);
  for (let parentId = nodes.find((one) => one.id === authority.node)?.parent; parentId !== undefined && !seen.has(parentId); ) {
    seen.add(parentId);
    const ancestor = nodes.find((one) => one.id === parentId);
    if (ancestor === undefined) break;
    for (let index = ancestor.attempts.length - 1; index >= 0; index -= 1) {
      const attempt = ancestor.attempts[index];
      if (attempt?.run?.id === handle.parentRun.id) {
        return { board: authority.board, node: ancestor.id, generation: attempt.generation };
      }
    }
    parentId = ancestor.parent;
  }
  return undefined;
}

export function assertSubagentAuthority(boards: Pick<RunBoard, "assertScope" | "get" | "attemptOf">, handle: SubagentLink, registry: Pick<SubagentRegistry, "linkForSession">): void {
  const seen = new Set<string>();
  for (;;) {
    if (seen.has(handle.ref.id)) throw createPrologueError("SUBAGENT_ESCALATION", "This child's ancestry cannot be verified.");
    seen.add(handle.ref.id);
    assertOwnAuthority(boards, handle);
    const parent = registry.linkForSession(handle.parentSession.id);
    if (parent && same(parent.session, handle.parentSession) &&
        (same(parent.run, handle.parentRun) || parent.attempts?.some(run => same(run, handle.parentRun)))) {
      if (
        handle.authority?.parentNode !== undefined
        && handle.authority.parentGeneration !== undefined
        && handle.authority.parentNode !== parent.authority?.node
      ) {
        boards.assertScope(handle.authority.board, { node: handle.authority.parentNode, generation: handle.authority.parentGeneration });
      }
      handle = parent;
      continue;
    }
    // The board itself: it is there and this child's step on it has not changed hands (`assertOwnAuthority` just checked).
    if (handle.authority?.fromBoard === true) return;
    if (handle.authority?.parentNode !== undefined && handle.authority.parentGeneration !== undefined) {
      boards.assertScope(handle.authority.board, { node: handle.authority.parentNode, generation: handle.authority.parentGeneration });
      return;
    }
    const root = legacyParentAttempt(boards, handle) ?? boards.attemptOf(handle.parentRun);
    if (root === undefined) throw createPrologueError("TASKBOARD_NOT_BOUND", "The parent has no retained task authority.");
    boards.assertScope(root.board, root);
    return;
  }
}

function assertOwnAuthority(boards: Pick<RunBoard, "assertScope" | "get">, handle: SubagentLink): void {
  const authority = handle.authority;
  if (authority === undefined) throw createPrologueError("SUBAGENT_ESCALATION", "This child has no retained task authority; nothing was sent or started.");
  boards.assertScope(authority.board, authority);
  const owner = boards.get(authority.board).nodes.find(one => one.id === authority.node)?.assignee;
  if (owner?.kind !== "session" || (owner.id !== handle.session.id && owner.id !== handle.parentSession.id)) {
    throw createPrologueError("TASKBOARD_NOT_ASSIGNED", "This child no longer holds its original task authority.");
  }
}

/** Registry-owned references and permission ceilings never alias caller-owned objects. */
export function snapshotSubagentHandle(handle: SubagentHandle): SubagentHandle {
  const ref = <K extends string>(value: ExactRef<K>) => Object.freeze({ ...value });
  return Object.freeze({ ...handle,
    ...(handle.runSession && { runSession: ref(handle.runSession) }),
    ref: ref(handle.ref), parentSession: ref(handle.parentSession), parentRun: ref(handle.parentRun), session: ref(handle.session), run: ref(handle.run),
    ...(handle.packRole && { packRole: Object.freeze({ ...handle.packRole }) }),
    ...(handle.character === undefined ? {} : { character: ref(handle.character) }),
    ...(handle.root === undefined ? {} : { root: ref(handle.root) }),
    ...(handle.workspace === undefined ? {} : { workspace: Object.freeze({ ...handle.workspace, rootRef: ref(handle.workspace.rootRef) }) }),
    ...(handle.authority === undefined ? {} : { authority: Object.freeze({ ...handle.authority, board: ref(handle.authority.board) }) }),
    ...(handle.attempts === undefined ? {} : { attempts: Object.freeze(handle.attempts.map(ref)) }),
    ...(handle.tools === undefined ? {} : { tools: Object.freeze([...handle.tools]) }),
    ...(handle.envelope === undefined ? {} : { envelope: Object.freeze({ ...handle.envelope, network: Object.freeze({ ...handle.envelope.network }),
      ...(handle.envelope.askUserReferenceKinds === undefined ? {} : { askUserReferenceKinds: Object.freeze(handle.envelope.askUserReferenceKinds.map(one => Object.freeze({ ...one }))) }),
    }) }),
  });
}

/** Trusted explicit reopen after cancelBoard. An intervening reassignment is never a cancellation. */
export function reopenCancelledAuthority(boards: Pick<RunBoard, "get">, child: SubagentHandle): SubagentAuthority | undefined {
  const step = child.authority;
  if (!step) return;
  const nodes = boards.get(step.board).nodes;
  const own = nodes.find(node => node.id === step.node);
  if (!own || own.state !== "cancelled" || own.generation !== step.generation + 1) return step;
  const parent = step.parentNode && nodes.find(node => node.id === step.parentNode);
  return { ...step, generation: own.generation,
    ...(parent && parent.state === "cancelled" && step.parentGeneration !== undefined && parent.generation === step.parentGeneration + 1 &&
        parent.assignee?.kind === "session" && parent.assignee.id === child.parentSession.id && { parentGeneration: parent.generation }) };
}

/** Only a transfer of the exact held generation renews authority. Reassignment stays final. */
export function withSuccessor(handle: SubagentHandle, from: string, to: ExactRef<"session">,
  moved: readonly { readonly board: string; readonly node: string; readonly generation: number; readonly nextGeneration: number }[]): SubagentHandle {
  const link = handle.authority;
  const next = handle.session.id === from ? { ...handle, session: to, runSession: handle.runSession ?? handle.session }
    : { ...handle, parentSession: to };
  if (!link) return snapshotSubagentHandle(next);
  const generationOf = (node: string, generation: number) =>
    moved.find(one => one.board === link.board.id && one.node === node && one.generation === generation)?.nextGeneration ?? generation;
  return snapshotSubagentHandle({ ...next, authority: {
    ...link, generation: generationOf(link.node, link.generation),
    ...(link.parentNode !== undefined && link.parentGeneration !== undefined &&
      { parentGeneration: generationOf(link.parentNode, link.parentGeneration) }),
  } });
}

export function requireSubagentTarget(registry: Pick<SubagentRegistry, "get">, target: SubagentTarget): SubagentHandle {
  const child = registry.get(target.child);
  if (child === undefined || !same(child.ref, target.child) || !same(child.parentSession, target.parent.session) || !same(child.parentRun, target.parent.run)) {
    throw createPrologueError("SUBAGENT_NOT_FOUND", "There is no child under that exact parent.");
  }
  if (!same(child.run, target.expectedRun)) throw createPrologueError("SUBAGENT_NOT_RUNNING", "That child attempt is no longer current.");
  return child;
}

/** Exact identity only; recovery preserves all other facts from the current handle. */
export function sameSubagentAttempt(a: SubagentHandle, b: SubagentHandle): boolean {
  const original = [a.ref, a.session, a.run, a.parentSession, a.parentRun], current = [b.ref, b.session, b.run, b.parentSession, b.parentRun];
  return original.every((ref, index) => ref.kind === current[index]!.kind && ref.id === current[index]!.id && ref.revision === current[index]!.revision);
}
