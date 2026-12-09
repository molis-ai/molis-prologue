import { createPrologueError, isPrologueError, mintRef, type ExactRef } from '../../kernel/core/index.js';
import type { RunBinding } from "./taskboard.js";
import { assertBoardAccess, type BoardAccess } from "./board-access.js";
import type { SubagentRequest } from './subagent.js';
import { describeAssignee, type BoardAssignee, type BoardLimits, type BoardScope, type NodeProposal, type RunBoard, type TaskNode } from './taskboard.js';
interface PlacementBoards { readonly store: RunBoard; readonly limits: BoardLimits; readonly now: () => Promise<number> }
export function finishedStep(state: TaskNode["state"]): boolean {
  return state === "succeeded" || state === "failed" || state === "cancelled";
}
function stepTitle(instruction: string): string {
  const first = instruction.split("\n").find((line) => line.trim().length > 0)?.trim() ?? "subagent task";
  return first.length > 80 ? `${first.slice(0, 77)}...` : first;
}
export const passSteps = async (input: {
  readonly boards: PlacementBoards;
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
          limits: input.boards.limits,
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
          if (current === undefined || finishedStep(current.state)) return;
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
          mayPass: (node) => !finishedStep(node.state)
            && node.assignee?.kind === "session"
            && node.assignee.id === childRef.id
            && (generation === undefined || node.generation === generation),
          ...(generation === undefined ? {} : { scope: { node: named.id, generation } }),
        }).catch(() => undefined);
      },
    };
  };
}
