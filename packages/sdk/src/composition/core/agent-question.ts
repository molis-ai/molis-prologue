import type { RunBoard } from "../../orchestration/core/index.js";

/** Use the same live assignment when describing a question and when opening it. */
export function questionParentOf(boards: RunBoard, run: string) {
  const at = boards.attemptOf({ kind: "run", id: run, revision: 1 });
  if (!at) return;
  const nodes = boards.get(at.board).nodes;
  const child = nodes.find(one => one.id === at.node && one.generation === at.generation);
  const parent = child?.parent && nodes.find(one => one.id === child.parent);
  return parent && parent.assignee?.kind === "session"
    ? { session: parent.assignee.id, generation: parent.generation } : undefined;
}
