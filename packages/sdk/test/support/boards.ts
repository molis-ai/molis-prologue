import { randomUUID } from "node:crypto";
import type { BoardLimits, NodeProposal, TaskBoard, TaskBoardStore } from "../../src/index.js";

/**
 * 测试里备一块板：按键开（不给键就是一块新板），再整组加上这些步骤（没有步骤就只开板）。走的就是 App 的两个公开入口。
 */
export async function boardOf(
  boards: Pick<TaskBoardStore, "open" | "add">,
  input: { readonly nodes: readonly NodeProposal[]; readonly key?: string; readonly keepFinished?: number },
  limits?: BoardLimits,
): Promise<TaskBoard> {
  const opened = await boards.open(
    { key: input.key ?? `test-${randomUUID()}`, ...(input.keepFinished === undefined ? {} : { keepFinished: input.keepFinished }) },
    limits,
  );
  if (input.nodes.length === 0) return opened;
  return boards.add({ ref: opened.ref, expectedVersion: opened.version, nodes: input.nodes, ...(limits === undefined ? {} : { limits }) });
}
