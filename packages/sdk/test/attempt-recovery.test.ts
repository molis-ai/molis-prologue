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
    await recoverAttempts({ boards, unfinishedRunIds: "unknown", nowMs: 5, ledgerFailures });
    expect(boards.get(ref).version).toBe(version);
    expect(boards.get(ref).nodes[0]).toMatchObject({ state: "running" });
    expect(boards.get(ref).nodes[0]?.attempts[0]?.state).toBe("running");
    expect(ledgerFailures).toHaveLength(1);
    expect(ledgerFailures[0]).toMatchObject({ kind: "collaboration-attempt-failed", code: "RECOVERY_UNKNOWN" });
  });

  it("读得出来：Run 在没有终态的集合里 → 待对账；不在 → settled；板已终态不碰", async () => {
    const interrupted = await boardWithRunningAttempt();
    await recoverAttempts({ boards: interrupted.boards, unfinishedRunIds: new Set(["r-1"]), nowMs: 5, ledgerFailures: [] });
    expect(interrupted.boards.get(interrupted.ref).nodes[0]).toMatchObject({ state: "needs-reconciliation" });
    expect(interrupted.boards.get(interrupted.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, settledAtMs: 5 });

    const ended = await boardWithRunningAttempt();
    await recoverAttempts({ boards: ended.boards, unfinishedRunIds: new Set(), nowMs: 5, ledgerFailures: [] });
    expect(ended.boards.get(ended.ref).nodes[0]).toMatchObject({ state: "running" });
    expect(ended.boards.get(ended.ref).nodes[0]?.attempts[0]).toMatchObject({ state: "settled" });
  });
});
