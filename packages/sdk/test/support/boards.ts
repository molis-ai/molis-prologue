import { randomUUID } from "node:crypto";
import type { BoardLimits, NodeProposal, TaskBoard, TaskBoardStore } from "../../src/index.js";
import type { BoardRowStore, StoredBoardRow } from "../../src/orchestration/core/taskboard-contract.js";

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

/**
 * 板存储的落盘口在内存里的一份（`createRunBoard` 的第二个参数）：和 Host 存储一样按每行的存储版本 CAS，一批全成或全不成。
 * `writes` 记每一批写了哪几行，`purged` 记删掉的行。`delayMs` 让每一批晚一点落；`fail(n)` 为真时第 n 批落盘失败、一行都不写。
 */
export function memoryRows(options: { readonly delayMs?: number; readonly fail?: (batch: number) => boolean } = {}) {
  const rows = new Map<string, { at: number; version: number; value: StoredBoardRow }>();
  const writes: string[][] = [];
  const purged: string[] = [];
  let batches = 0;
  const store: BoardRowStore = {
    async putBatch(input) {
      batches += 1;
      if (options.delayMs !== undefined) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      if (options.fail?.(batches) === true) throw new Error("disk full");
      for (const row of input) {
        if ((rows.get(row.id)?.at ?? 0) !== row.expectedAt) throw new Error(`row ${row.id} changed under the writer`);
      }
      writes.push(input.map((row) => row.id));
      return input.map((row) => {
        const at = (rows.get(row.id)?.at ?? 0) + 1;
        rows.set(row.id, { at, version: row.version, value: structuredClone(row.value) });
        return { at };
      });
    },
    async list() {
      return [...rows].map(([id, row]) => ({ id, version: row.version, at: row.at, value: structuredClone(row.value) }));
    },
    async purge(_scope, id, _version, { expectedAt }) {
      const row = rows.get(id);
      if (row === undefined) return;
      if (row.at !== expectedAt) throw new Error(`row ${id} changed before it could be purged`);
      rows.delete(id);
      purged.push(id);
    },
  };
  return { store, rows, writes, purged };
}
