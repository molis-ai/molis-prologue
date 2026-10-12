import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRegistryStore, createRuntime } from "../src/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "fail-dependents" as const };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "board-generation-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("代次、尝试和 Run 索引随板落盘，重开后原样读回（真实 Node Host）", () => {
  it("代次、尝试（含被裁掉之后）、Run → 尝试、重试，在新 Runtime 打开同一块盘后一模一样，并能接着往下走", async () => {
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const me = mintRef("session", "s-1");
    const other = mintRef("session", "s-2");
    let board = await first.boards.admit({ standing: { keepFinished: 5 }, nodes: [
      { id: "a", title: "a", ...NODE, assignee: me },
      { id: "b", title: "b", ...NODE },
    ] });
    board = await first.boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
      attempt: { session: me, requestKey: "dispatch-a", origin: { session: other, run: mintRef("run", "r-parent") }, reservation: "res-1" }, atMs: 10 });
    const attemptId = board.nodes[0]?.attempts[0]?.id as string;
    board = await first.boards.bindAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId, run: mintRef("run", "r-1") });
    board = await first.boards.handOver({ ref: board.ref, expectedVersion: board.version, nodeId: "a",
      from: me, to: other, note: "交给 s-2", atMs: 20 });
    board = await first.boards.settleAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "a", attemptId,
      state: "needs-reconciliation", reason: { code: "RUN_INTERRUPTED" }, atMs: 30 });
    board = await first.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "running" });
    board = await first.boards.transition({ ref: board.ref, expectedVersion: board.version, nodeId: "b", to: "failed" });
    board = await first.boards.retry({ ref: board.ref, expectedVersion: board.version, nodeId: "b", note: "再来一次", atMs: 40 });
    const written = first.boards.get(board.ref);
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      expect(back.version).toBe(written.version);
      const byId = new Map(back.nodes.map((node) => [node.id, node]));
      expect(byId.get("a")?.generation).toBe(2);
      expect(byId.get("a")?.attempts).toEqual(written.nodes[0]?.attempts);
      expect(byId.get("a")?.attempts[0]).toMatchObject({ state: "needs-reconciliation", generation: 1, reservation: "res-1",
        run: { id: "r-1" }, origin: { run: { id: "r-parent" } }, reason: { code: "RUN_INTERRUPTED" } });
      expect(byId.get("b")).toMatchObject({ state: "ready", generation: 2 });
      expect(second.boards.attemptOf(mintRef("run", "r-1"))).toMatchObject({ node: "a", attempt: attemptId, generation: 1 });
      expect(second.boards.attemptOf(mintRef("run", "r-nope"))).toBeUndefined();
      // 重开后还能接着走：旧持有者的位置已经过期，新持有者的位置有效，同一个 Run 不能再当别的尝试。
      await expect(second.boards.report({ ref: back.ref, expectedVersion: back.version, nodeId: "b", by: undefined, note: "旧的", atMs: 50,
        scope: { node: "a", generation: 1 } })).rejects.toMatchObject({ code: "TASKBOARD_STALE_GENERATION" });
      const ok = await second.boards.report({ ref: back.ref, expectedVersion: back.version, nodeId: "b", by: undefined, note: "新的", atMs: 51,
        scope: { node: "a", generation: 2 } });
      await expect(second.boards.beginAttempt({ ref: ok.ref, expectedVersion: ok.version, nodeId: "b",
        attempt: { session: other, run: mintRef("run", "r-1"), requestKey: "dispatch-b" }, atMs: 60 })).rejects.toMatchObject({ code: "TASKBOARD_CONFLICT" });
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("P2b 之前存下的板读回来：没有代次和尝试的节点是第 1 代、没有尝试，可以接着开尝试", async () => {
    const seed = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const host = createNodeHost({ storageRoot: root });
      const rows = createRegistryStore<unknown>({ store: new ScopedStorage(host.storage, seed.identity), kind: "taskboards" });
      await rows.put({ scope: { kind: "global" }, id: "old-board", version: 1, shape: 1, value: {
        id: "old-board", version: 3,
        nodes: [{ id: "x", title: "x", dependsOn: [], parent: undefined, onFailure: "block-for-human", state: "ready", assignee: undefined, reports: [] }],
      } });
    } finally {
      await seed.shutdown();
    }
    const reopened = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const board = reopened.boards.get(mintRef("task-board", "old-board"));
      expect(board.nodes[0]).toMatchObject({ id: "x", generation: 1, attempts: [] });
      const next = await reopened.boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "x",
        attempt: { session: mintRef("session", "s-1"), requestKey: "k" }, atMs: 1 });
      expect(next.nodes[0]?.attempts).toHaveLength(1);
    } finally {
      await reopened.shutdown();
    }
  }, 30_000);
});
