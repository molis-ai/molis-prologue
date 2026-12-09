import { assertSubagentAuthority } from "./subagent-input.js";
import type { BoardEvent, RunBinding, RunBoard, TaskNode } from "./taskboard.js";
import { mintRef } from "../../kernel/core/index.js";
import type { SubagentRegistry } from "./subagent.js";
import { isTerminalRunState, type Run } from "../../session/core/index.js";

/** Last synchronous fence after receipt preparation, before recording any direct/peer input. */
export function assertChildInputAuthority(boards: RunBoard, registry: SubagentRegistry, session: string, run: string | undefined, assertCurrent?: () => void): void {
  assertCurrent?.();
  const child = registry.list().find(one => one.session.id === session && one.run.id === run);
  if (child !== undefined) assertSubagentAuthority(boards, child, registry);
}

/**
 * Whether a board change can touch the authority of a run bound to `binding`: the step itself, a step above it (its
 * dispatchers' steps sit there on the same board), or the whole board being cancelled or removed. Anything else is skipped, so a busy
 * board does not re-check every watched child on every change.
 *
 * Two sources describe the same chain: `assertSubagentAuthority` walks the dispatch chain in the registry, this walks the
 * board's `parent` links. They agree because of an invariant held at dispatch (`SubagentPlacement.planStep`): a child's step
 * is always strictly under its dispatcher's bound step on the same board (a new `<step>.<key>`, or a named step whose
 * `parent` chain reaches it). Placing a child's step anywhere else would have to change this filter too.
 */
function touchesAuthority(boards: RunBoard, binding: Pick<RunBinding, "board" | "node">, event: BoardEvent): boolean {
  if (event.board !== binding.board) return false;
  if (event.type === "board-cancelled" || event.type === "board-removed") return true;
  let nodes: readonly TaskNode[];
  try {
    nodes = boards.get(mintRef("task-board", binding.board)).nodes;
  } catch {
    return true;
  }
  const seen = new Set<string>();
  for (let at: string | undefined = binding.node; at !== undefined && !seen.has(at); ) {
    if (at === event.nodeId) return true;
    seen.add(at);
    const found = nodes.find((one) => one.id === at);
    if (found === undefined) return true;
    at = found.parent;
  }
  return false;
}

/**
 * Cancel the original Run as soon as its frozen graph authority changes; never acquire the new holder's scope. With the
 * run's `binding` only changes on its own board, to its step or a step above it, are looked at (113-7 `OM-O07`); without
 * one every change is.
 */
export async function watchSubagentAuthority(boards: RunBoard, run: Run, assertCurrent?: () => void, binding?: Pick<RunBinding, "board" | "node">): Promise<void> {
  if (assertCurrent === undefined) return;
  if (isTerminalRunState(run.state)) {
    assertCurrent();
    return;
  }
  let stopped = false;
  let unsubBoard: (() => void) | undefined;
  let unsubRun: (() => void) | undefined;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    unsubBoard?.();
    unsubBoard = undefined;
    unsubRun?.();
    unsubRun = undefined;
  };
  unsubBoard = boards.subscribe((event) => {
    if (binding !== undefined && !touchesAuthority(boards, binding, event)) return;
    try {
      assertCurrent();
    } catch {
      stop();
      void run.cancel().catch(() => undefined);
    }
  });
  if (stopped) {
    unsubBoard();
    unsubBoard = undefined;
    return;
  }
  unsubRun = run.subscribe(() => {
    if (isTerminalRunState(run.state)) stop();
  });
  if (stopped) {
    unsubRun();
    unsubRun = undefined;
    return;
  }
  if (isTerminalRunState(run.state)) {
    stop();
  }
  try {
    assertCurrent();
  } catch (error) {
    stop();
    await run.cancel().catch(() => undefined);
    throw error;
  }
}
