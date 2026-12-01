import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime } from "../src/index.js";
import { boardOf } from "./support/boards.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-board-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * 负责人和进展**跨进程还在**，同一个键跨进程也还是同一张板。
 *
 * 真落盘、真读回来：这两栏是这一刀新加的，而它们只在 `hydrate` 那道
 * 边界上才谈得上「回得来」——内存里那张表怎么测都还是那张表。
 */
describe("板上的负责人和进展落在真盘上", () => {
  it("**重启之后负责人和那几条进展都还在**", async () => {
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const made = first.characters.create({ id: "worker", name: "Worker", role: "does it" });
    const board = await boardOf(first.boards, {
      nodes: [
        { id: "read", title: "read it", dependsOn: [], onFailure: "fail-dependents", assignee: made.ref },
        { id: "fix", title: "fix it", dependsOn: ["read"], onFailure: "block-for-human" },
      ],
      key: "sprint-1",
    });
    const reported = await first.boards.report({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      by: made.ref,
      note: "two callers found",
      atMs: 1_700_000_000_000,
      to: "running",
    });
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      const read = back.nodes.find((one) => one.id === "read");
      /*
       * **这才是「另一个角色看得见别人干到哪」的下限。**
       *
       * 只有状态回来的话，一个跑到一半的节点在别人眼里和没开工没有
       * 区别；进展回不来，重启之后那句「找到两个调用点」就没了，接手
       * 的人得从头再查一遍。
       */
      expect(read?.state).toBe("running");
      expect(read?.assignee?.id).toBe("worker");
      expect(read?.reports).toHaveLength(1);
      expect(read?.reports[0]?.note).toBe("two callers found");
      expect(read?.reports[0]?.by?.id).toBe("worker");
      expect(read?.reports[0]?.atMs).toBe(1_700_000_000_000);
      expect(back.version).toBe(reported.version);
      // 没派人的那一个**回来还是没派人**，不是被填上了什么。
      expect(back.nodes.find((one) => one.id === "fix")?.assignee).toBeUndefined();
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**重启之后同一个键还是回原来那一张**，步骤都在", async () => {
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await boardOf(first.boards, {
      nodes: [{ id: "read", title: "read it", dependsOn: [], onFailure: "fail-dependents" }],
      key: "sprint-2",
    });
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      /*
       * 键**跟着板一起落盘**。不落的话「同键同板」只在本进程成立：
       * 崩一次之后同一个键会再长一张，而两个角色于是各拿着半份计划。
       */
      const reopened = await second.boards.open({ key: "sprint-2" });
      expect(reopened.ref.id).toBe(board.ref.id);
      expect(reopened.nodes.map((one) => one.id)).toEqual(["read"]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});
