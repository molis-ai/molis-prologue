import { createPrologueError, fingerprintText, isPrologueError, mintRef, type ExactRef } from '../../kernel/core/index.js';
import { isTerminal, type NodeAttempt, type RunBinding } from "./taskboard-contract.js";
import { assertBoardAccess, type BoardAccess } from "./board-access.js";
import type { SubagentLink, SubagentRegistry, SubagentRequest } from './subagent.js';
import { describeAssignee, type BoardAssignee, type BoardLimits, type BoardScope, type NodeProposal, type RunBoard, type TaskNode } from './taskboard.js';
import { openCollaborationAttempt, type CollaborationCell } from "./run-collaboration.js";
import { readDispatchVerdict, type DispatchVerdict, type CollaborationHost } from "./collaboration-host.js";

interface PlacementBoards { readonly store: RunBoard; readonly limits: BoardLimits; readonly now: () => Promise<number> }
function stepTitle(instruction: string): string {
  const first = instruction.split("\n").find((line) => line.trim().length > 0)?.trim() ?? "subagent task";
  return first.length > 80 ? `${first.slice(0, 77)}...` : first;
}
export const passSteps = async (input: {
  readonly boards: Pick<PlacementBoards, "store" | "now"> & { readonly limits?: BoardLimits };
  readonly ref: ExactRef<"task-board">;
  readonly ids: readonly string[];
  readonly to: (from: BoardAssignee | undefined) => BoardAssignee | undefined;
  readonly note: string;
  readonly mayPass: (node: TaskNode) => boolean;
  readonly passed?: (id: string, from: BoardAssignee | undefined, committed: TaskNode) => void;
  /** The position the passing run carries: a run that no longer holds its step passes nothing. */
  readonly scope?: BoardScope;
}): Promise<void> => {
  for (const id of input.ids) {
    for (let attempt = 0;;attempt += 1) {
      const node = input.boards.store.get(input.ref).nodes.find((one) => one.id === id);
      if (node === undefined || !input.mayPass(node)) break;
      const atMs = await input.boards.now();
      try {
        const committed = await input.boards.store.handOver({
          ref: input.ref,
          nodeId: id,
          from: node.assignee,
          to: input.to(node.assignee),
          note: input.note,
          atMs,
          ...(input.boards.limits && { limits: input.boards.limits }),
          ...(input.scope === undefined ? {} : { scope: input.scope }),
        });
        input.passed?.(id, node.assignee, committed.nodes.find(one => one.id === id)!);
        break;
      } catch (error) {
        const conflict = isPrologueError(error) &&
          (error.code === "TASKBOARD_CONFLICT" || error.code === "TASKBOARD_NOT_ASSIGNED");
        if (!conflict || attempt >= 4) throw error;
      }
    }
  }
};
export class SubagentPlacement {
  constructor(private readonly deps: {
    readonly session: ExactRef<'session'>;
    readonly parentCharacter?: () => ExactRef<'character'> | undefined;
    /** The step this run holds now, if any. */
    readonly collaboration?: () => RunBinding | undefined;
    /** The board this run is bound to (fixed for the run), holding a step or not. */
    readonly board?: string;
    readonly boards?: PlacementBoards;
    /** The App's board rule: dispatching writes a step on the board (`TASKBOARD_ACCESS_DENIED`). Not given: allowed. */
    readonly access?: BoardAccess;
  }) { }
  private parentHolds = (assignee: BoardAssignee | undefined): boolean =>
    assignee === undefined ||
    (assignee.kind === "session" && assignee.id === this.deps.session.id) ||
    (assignee.kind === "character" && assignee.id === this.deps.parentCharacter?.()?.id);
  /**
   * The child's step, checked in full before anything is written. A run holding a step gives one below it: a new one under
   * it, or a named one in its subtree. A run bound to the board and holding none gives one on the board's top level: a new
   * one there, or a named top-level one. Either way a named step must be ready and the run's or no one's.
   */
  planStep = (request: SubagentRequest) => {
    const bound = this.deps.collaboration?.();
    const board = bound?.board ?? this.deps.board;
    if (board === undefined) {
      throw createPrologueError("TASKBOARD_NOT_BOUND", "Dispatching a subagent needs a run bound to a task board; nothing was dispatched.");
    }
    const boards = this.deps.boards;
    if (boards === undefined) {
      throw createPrologueError("TOOL_UNAVAILABLE", "This Runtime has no task boards; a subagent cannot be given a step.");
    }
    const character = this.deps.parentCharacter?.();
    assertBoardAccess(this.deps.access, { session: this.deps.session, ...(character === undefined ? {} : { character }) }, board, "write");
    const ref = mintRef("task-board", board);
    const held = boards.store.get(ref);
    const scope: BoardScope | undefined = bound === undefined ? undefined : { node: bound.node, generation: bound.generation };
    if (request.node === undefined) {
      const id = bound === undefined ? request.idempotencyKey : `${bound.node}.${request.idempotencyKey}`;
      if (held.nodes.some((one) => one.id === id)) {
        throw createPrologueError(
          "TASKBOARD_CONFLICT",
          `Step "${id}" already exists; name it with "node" to hand it to a new subagent, or use a new idempotencyKey.`,
        );
      }
      return { boards, ref, scope, created: id, node: undefined as TaskNode | undefined };
    }
    const node = held.nodes.find((one) => one.id === request.node);
    if (node === undefined) {
      throw createPrologueError("TASKBOARD_NOT_FOUND", `This board has no step "${request.node}".`);
    }
    const under = (id: string | undefined, hops = 0): boolean => {
      if (id === undefined || hops > held.nodes.length || bound === undefined) return false;
      if (id === bound.node) return true;
      return under(held.nodes.find((one) => one.id === id)?.parent, hops + 1);
    };
    if (bound === undefined ? node.parent !== undefined : node.id === bound.node || !under(node.parent)) {
      throw createPrologueError("TASKBOARD_NOT_ASSIGNED", bound === undefined
        ? `"${node.id}" sits under "${node.parent}"; holding no step, a run hands a subagent only a top-level step.`
        : `"${node.id}" is not under the step this run is bound to; a subagent only takes on steps below yours.`);
    }
    if (node.state !== "ready") {
      throw createPrologueError("TASKBOARD_CONFLICT", `"${node.id}" is ${node.state}; a subagent takes on a ready step.`);
    }
    if (!this.parentHolds(node.assignee)) {
      throw createPrologueError(
        "TASKBOARD_NOT_ASSIGNED",
        `"${node.id}" belongs to ${describeAssignee(node.assignee)}; only steps that are yours or no one's can be handed to a subagent.`,
      );
    }
    return { boards, ref, scope, created: undefined as string | undefined, node };
  };
  /**
   * The child's step. Nothing is written here: a new one (`add`), or the named one handed to the child (`take`), goes on
   * the board in the same write as the child's attempt (`openCollaborationAttempt`'s `placing`), so a dispatch that does
   * not open leaves nothing behind. `undo` gives back what that write placed, once it has.
   */
  giveStep = async (plan: ReturnType<SubagentPlacement["planStep"]>, childRef: ExactRef<"session">, key: string, instruction: string): Promise<{
    readonly node: string;
    readonly title: string;
    readonly add?: NodeProposal;
    readonly take?: { readonly from: BoardAssignee | undefined; readonly note: string };
    readonly undo: (generation?: number) => Promise<void>;
  }> => {
    if (plan.created !== undefined) {
      const id = plan.created;
      const title = stepTitle(instruction);
      /*
       * 新步骤的失败策略跟着派出方那一步走：那一步进图时谁（App、人或计划）定的，孩子那一小步照样用，不另写死一种。
       * 派出方那一步已经不在（读不到）时退到最保守的「卡住等人」。
       */
      const above = plan.scope?.node;
      const onFailure = (above === undefined ? undefined : plan.boards.store.get(plan.ref).nodes.find((one) => one.id === above)?.onFailure) ?? "block-for-human";
      return {
        node: id,
        title,
        add: { id, title, dependsOn: [], onFailure, ...(above === undefined ? {} : { parent: above }), assignee: childRef },
        // Once its attempt opened: the new step is cancelled, so no one is left holding a step nothing runs.
        undo: async (generation?: number) => {
          const current = plan.boards.store.get(plan.ref).nodes.find((one) => one.id === id);
          if (current === undefined || isTerminal(current.state)) return;
          if (current.assignee?.kind !== "session" || current.assignee.id !== childRef.id) return;
          if (generation !== undefined && current.generation !== generation) return;
          await plan.boards.store.transition({
            ref: plan.ref,
            nodeId: id,
            to: "cancelled",
            scope: { node: id, generation: generation ?? current.generation },
          }).catch(() => undefined);
        },
      };
    }
    const named = plan.node as TaskNode;
    const from = named.assignee;
    return {
      node: named.id,
      title: named.title,
      take: { from, note: `taken on by subagent "${key}"` },
      undo: async (generation?: number) => {
        await passSteps({
          boards: plan.boards,
          ref: plan.ref,
          ids: [named.id],
          to: () => from,
          note: `subagent "${key}" was not dispatched`,
          mayPass: (node) => !isTerminal(node.state)
            && node.assignee?.kind === "session"
            && node.assignee.id === childRef.id
            && (generation === undefined || node.generation === generation),
          ...(generation === undefined ? {} : { scope: { node: named.id, generation } }),
        }).catch(() => undefined);
      },
    };
  };
}

/** Opening another step settles the assigned attempt without a reason. Only this exact
 * Run's cancellation can return the assignment, never the settlement of an answered question. */
export function cancelledChildAttempt(registry: Pick<SubagentRegistry, "reportOf">, child: SubagentLink, attempt: NodeAttempt | undefined): boolean {
  return attempt?.run?.id === child.run.id &&
    (attempt.reason?.code === "RUN_CANCELLED" || registry.reportOf(child.ref)?.state === "cancelled");
}

/**
 * What a child's attempt leaves unfinished goes back to whoever holds the dispatching step now (the dispatching session, unless
 * that step has since changed hands); a step the child finished stays as it reported it. Dispatch, continuation and restart share it.
 */
export async function handBackStep(input: {
  readonly boards: Parameters<typeof passSteps>[0]["boards"]; readonly ref: ExactRef<"task-board">;
  readonly step: { readonly node: string; readonly generation: number }; readonly above: string | undefined;
  readonly child: ExactRef<"session">; readonly parentSession: ExactRef<"session"> | undefined;
  readonly outcome?: { readonly childKey: string; readonly state: string };
  readonly onHandback: (generation: number) => void;
}): Promise<void> {
  const { boards, ref, step, child, parentSession } = input;
  const owner = (() => {
    const holder = input.above === undefined ? undefined : boards.store.get(ref).nodes.find((one) => one.id === input.above)?.assignee;
    return holder?.kind === "session" ? mintRef("session", holder.id) : parentSession;
  })();
  if (owner === undefined || owner.id === child.id) return;
  return passSteps({
    boards,
    ref,
    ids: [step.node],
    scope: { node: step.node, generation: step.generation },
    to: () => owner,
    note: input.outcome === undefined
      ? "the run holding this step did not survive a restart; it is back with the one that dispatched it"
      : `subagent "${input.outcome.childKey}" ended (${input.outcome.state}) without finishing this step; it is back with the one that dispatched it`,
    mayPass: (node) => !isTerminal(node.state) && node.assignee?.kind === "session" && node.assignee.id === child.id,
    passed: (_id, _from, committed) => {
      if (owner.id === parentSession?.id) input.onHandback(committed.generation);
    },
  });
}

export function childStartKey(board: string, step: string): string {
  const plain = `${board}.${step}`;
  return plain.length <= 120 ? plain : `${board}.~${fingerprintText(step)}${step.length.toString(16)}`;
}

/**
 * 派出的前两步：意图上板（一次 `dispatching` 尝试；新步骤和它同一次写入），再问 App 放不放行。
 *
 * 拒绝或失败时尝试被标成 refused、步骤交回，由调用方统一 `abandon`——
 * 这里只管开，不管撤。
 */
export async function openDispatchIntent(input: {
  readonly store: RunBoard;
  readonly now: () => Promise<number>;
  readonly plan: { readonly ref: ExactRef<"task-board">; readonly scope: BoardScope | undefined };
  /** `add`: a new step; `take`: the named step, handed to the child. Either goes on the board in the same write as the attempt. */
  readonly step: { readonly node: string; readonly add?: NodeProposal; readonly take?: { readonly from: BoardAssignee | undefined; readonly note: string } };
  readonly limits?: BoardLimits;
  readonly child: ExactRef<"session">;
  readonly character?: ExactRef<"character">;
  readonly parentSession: ExactRef<"session">;
  readonly parentRun: ExactRef<"run">;
  readonly requestKey: string;
  readonly requestedWorkspace?: string;
  readonly tools: readonly string[];
  readonly model: string;
  readonly startKey: string;
  readonly assertParent: () => void;
  readonly onOpened: (cell: CollaborationCell) => void;
  readonly collaborationHost?: CollaborationHost;
}): Promise<CollaborationCell> {
  const now = await input.now();
  input.assertParent();
  const cell = await openCollaborationAttempt(
    input.store,
    { board: input.plan.ref.id, node: input.step.node },
    { session: input.child, ...(input.character === undefined ? {} : { character: input.character }) },
    input.startKey,
    now,
    {
      assertCurrent: input.assertParent,
      origin: { session: input.parentSession, run: input.parentRun },
      placing: {
        ...(input.step.add === undefined ? {} : { add: input.step.add }),
        ...(input.step.take === undefined ? {} : { take: input.step.take }),
        ...(input.plan.scope === undefined ? {} : { scope: input.plan.scope }),
        ...(input.limits === undefined ? {} : { limits: input.limits }),
      },
    },
  );
  // From here on the caller owns settlement, including refusal during admission.
  input.onOpened(cell);
  input.assertParent();
  if (input.collaborationHost !== undefined) {
    const verdict = await input.collaborationHost
      .admitDispatch({
        board: input.plan.ref.id,
        node: input.step.node,
        parent: { board: input.plan.ref.id, ...(input.plan.scope === undefined ? {} : { node: input.plan.scope.node }), session: input.parentSession, run: input.parentRun },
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
  input.assertParent();
  return cell;
}
