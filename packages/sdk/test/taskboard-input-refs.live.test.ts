import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type InputRef } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ref = (n: number): InputRef => ({ session: "s-1", input: `steer-${String(n)}` });

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "board-input-refs-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("节点的 origins 与进展的 inputs 落盘，重开后原样读回（真实 Node Host）", () => {
  it("origins、report.inputs 在新 Runtime 打开同一块盘后一模一样；被拒的 9 条没有留下任何东西", async () => {
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const session = mintRef("session", "s-1");
    let board = await first.boards.admit({ standing: { keepFinished: 4 }, nodes: [
      { id: "plan", title: "plan", dependsOn: [], onFailure: "block-for-human", assignee: session, origins: [ref(1), ref(2)] },
      { id: "plain", title: "plain", dependsOn: [], onFailure: "block-for-human" },
    ] });
    board = await first.boards.report({ ref: board.ref, expectedVersion: board.version, nodeId: "plan", by: undefined, session,
      note: "按补充 #2 改了范围", atMs: 5, to: "running", inputs: [ref(2)] });
    board = await first.boards.addNode({ ref: board.ref, expectedVersion: board.version,
      node: { id: "later", title: "later", dependsOn: ["plan"], onFailure: "fail-dependents", origins: [ref(3)] } });
    // 被拒的：9 条。
    await expect(first.boards.addNode({ ref: board.ref, expectedVersion: board.version,
      node: { id: "too-many", title: "x", dependsOn: [], onFailure: "fail-dependents", origins: Array.from({ length: 9 }, (_, at) => ref(at + 1)) } }))
      .rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    const written = first.boards.get(board.ref);
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      expect(back.version).toBe(written.version);
      const byId = new Map(back.nodes.map((node) => [node.id, node]));
      expect(byId.get("plan")?.origins).toEqual([ref(1), ref(2)]);
      expect(byId.get("plan")?.reports.at(-1)?.inputs).toEqual([ref(2)]);
      expect(byId.get("later")?.origins).toEqual([ref(3)]);
      expect("origins" in (byId.get("plain") ?? {})).toBe(false);
      expect(byId.has("too-many")).toBe(false);
      // 重开之后继续累计：4 条已有 + ... 仍受同一个上限约束。
      const more = await second.boards.reassign({ ref: back.ref, expectedVersion: back.version, nodeId: "later", assignee: session,
        origins: [ref(4), ref(5), ref(6), ref(7), ref(8)] });
      expect(more.nodes.find((node) => node.id === "later")?.origins).toHaveLength(6);
      await expect(second.boards.reassign({ ref: more.ref, expectedVersion: more.version, nodeId: "later", assignee: undefined,
        origins: [ref(9), ref(10), ref(11)] })).rejects.toMatchObject({ code: "TASKBOARD_PROPOSAL_INVALID" });
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});
