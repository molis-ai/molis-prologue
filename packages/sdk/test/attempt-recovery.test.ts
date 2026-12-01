import { describe, expect, it } from "vitest";
import { recoverAttempts } from "../src/orchestration/core/attempt-recovery.js";
import { createTaskBoardStore } from "../src/orchestration/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import type { AuditEntry } from "../src/observability/core/index.js";

const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

async function boardWithRunningAttempt() {
  let n = 0;
  const boards = createTaskBoardStore(() => `b${String(++n)}`);
  const me = mintRef("session", "s-1");
  let board = await boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "a", title: "a", ...NODE, assignee: me }] });
  board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
    attempt: { session: me, requestKey: "k", run: mintRef("run", "r-1") }, atMs: 1 });
  board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "a", to: "running" });
  return { boards, ref: board.ref, version: board.version };
}

describe("RECOVER-03 重启对账：查不清哪些 Run 没有终态时什么都不动，记一条让人看得见", () => {
  it("unfinishedRunIds 读不出来 → 尝试仍是 running、节点不动、版本不变，ledgerFailures 多一条 RECOVERY_UNKNOWN", async () => {
    const { boards, ref, version } = await boardWithRunningAttempt();
    const ledgerFailures: AuditEntry[] = [];
    await recoverAttempts({ boards, unfinishedRunIds: "unknown", unknownWriteRunIds: new Set(), nowMs: 5, ledgerFailures });
    expect(boards.get(ref).version).toBe(version);
    expect(boards.get(ref).nodes[0]).toMatchObject({ state: "running" });
    expect(boards.get(ref).nodes[0]?.attempts[0]?.state).toBe("running");
    expect(ledgerFailures).toHaveLength(1);
    expect(ledgerFailures[0]).toMatchObject({ kind: "collaboration-attempt-failed", code: "RECOVERY_UNKNOWN" });
  });

  it("读得出来：被截断的 Run 带着结果未知的写（或效果账读不全）→ 待对账；不在没终态的集合里 → settled", async () => {
    for (const unknownWriteRunIds of [new Set(["r-1"]), "unknown" as const]) {
      const interrupted = await boardWithRunningAttempt();
      await recoverAttempts({ boards: interrupted.boards, unfinishedRunIds: new Set(["r-1"]), unknownWriteRunIds, nowMs: 5, ledgerFailures: [] });
      expect(interrupted.boards.get(interrupted.ref).nodes[0]).toMatchObject({ state: "needs-reconciliation" });
      expect(interrupted.boards.get(interrupted.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, settledAtMs: 5 });
    }

    const ended = await boardWithRunningAttempt();
    await recoverAttempts({ boards: ended.boards, unfinishedRunIds: new Set(), unknownWriteRunIds: new Set(), nowMs: 5, ledgerFailures: [] });
    expect(ended.boards.get(ended.ref).nodes[0]).toMatchObject({ state: "running" });
    expect(ended.boards.get(ended.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "settled" });
  });
});

describe("OM-O10 被截断却没有结果未知的写：不进对账，步骤回 blocked、孩子的步骤交还派出方", () => {
  it("别的 Run 的未知写不算这一跑的；尝试 settled（RUN_INTERRUPTED），节点 blocked，可直接 retry；再跑一次恢复什么都不动", async () => {
    const { boards, ref } = await boardWithRunningAttempt();
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-1"]), unknownWriteRunIds: new Set(["someone-else"]), nowMs: 5, ledgerFailures: [] });
    const node = boards.get(ref).nodes[0]!;
    expect(node.state).toBe("blocked");
    expect(node.attempts[0]).toMatchObject({ state: "settled", reason: { code: "RUN_INTERRUPTED" }, settledAtMs: 5 });
    const version = boards.get(ref).version;
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-1"]), unknownWriteRunIds: new Set(), nowMs: 6, ledgerFailures: [] });
    expect(boards.get(ref).version).toBe(version);
    const retried = await boards.retry({ ref, expectedVersion: version, nodeId: "a", note: "", atMs: 7 });
    expect(retried.nodes[0]?.state).toBe("ready");
  });

  it("孩子的步骤：blocked 之后交还派出方（父步骤的负责人）", async () => {
    let n = 0;
    const boards = createTaskBoardStore(() => `b${String(++n)}`);
    const parent = mintRef("session", "s-parent");
    const child = mintRef("session", "s-child");
    let board = await boards.admit({ standing: { keepFinished: 5 }, nodes: [
      { id: "p", title: "p", ...NODE, assignee: parent },
      { id: "k", title: "k", ...NODE, parent: "p", assignee: child },
    ] });
    board = await boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "k",
      attempt: { session: child, requestKey: "k", run: mintRef("run", "r-k") }, atMs: 1 });
    board = await boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "k", to: "running" });
    await recoverAttempts({ boards, unfinishedRunIds: new Set(["r-k"]), unknownWriteRunIds: new Set(), nowMs: 5, ledgerFailures: [] });
    const k = boards.get(board.ref).nodes.find((one) => one.id === "k")!;
    expect(k).toMatchObject({ state: "blocked", assignee: parent });
    expect(k.reports.at(-1)).toMatchObject({ handover: { from: child, to: parent } });
  });
});
