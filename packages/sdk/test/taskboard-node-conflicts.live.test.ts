import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const NODE = { dependsOn: [] as string[], onFailure: "block-for-human" as const };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "board-node-conflicts-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("P2k 每一步最后被改时的版本落盘，重开后照样按节点判冲突（真实 Node Host）", () => {
  it("重开之后：拿着旧版本，那一步没变就落下，被改过就冲突、说出是哪一步", async () => {
    const one = mintRef("session", "s-1"), two = mintRef("session", "s-2");
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await first.boards.admit({ standing: { keepFinished: 10 }, nodes: [
      { id: "project", title: "project", ...NODE },
      { id: "a", title: "a", ...NODE, parent: "project", assignee: one },
      { id: "b", title: "b", ...NODE, parent: "project", assignee: two },
    ] });
    const seen = board.version;
    const moved = await first.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "b 动了", atMs: 1 });
    const written = first.boards.get(board.ref);
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      expect(back.nodes.map((node) => [node.id, node.changedAt])).toEqual(written.nodes.map((node) => [node.id, node.changedAt]));
      expect(back.nodes.find((node) => node.id === "b")!.changedAt).toBe(moved.version);
      // a did not move since `seen`: its holder reports from that version and it lands, after the reopen too.
      await second.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "a", by: undefined, session: one, note: "a 接着做", atMs: 2 });
      // b moved after `seen`: refused, naming it; nothing written.
      const before = second.boards.get(board.ref);
      await expect(second.boards.report({ ref: board.ref, expectedVersion: seen, nodeId: "b", by: undefined, session: two, note: "旧版本", atMs: 3 }))
        .rejects.toMatchObject({ code: "TASKBOARD_CONFLICT", message: expect.stringMatching(/Step "b" changed after version/) });
      expect(second.boards.get(board.ref)).toEqual(before);
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});
