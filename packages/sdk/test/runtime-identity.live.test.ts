import { createNodeHost } from "../src/node.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };
const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-identity-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

// 真实 Host 证据：真实磁盘、同一个存储根、两个应用身份。
describe("真实 Node Host 上的应用身份隔离", () => {
  it("同一台机器同一个存储根，两个应用读不到彼此", async () => {
    // 关键：**共用一个 Host 和一个磁盘目录**，隔离只能来自身份。
    const host = createNodeHost({ storageRoot: root });
    const mine = await createRuntime({ app: MINE, host, require: ["storage"] });
    mine.collections.register({ id: "sessions", shapeVersion: 1, sensitivity: "header-only" });
    const mineNotes = mine.collections.open("sessions");
    const theirs = await createRuntime({ app: THEIRS, host, require: ["storage"] });
    theirs.collections.register({ id: "sessions", shapeVersion: 1, sensitivity: "header-only" });
    const theirsNotes = theirs.collections.open("sessions");

    await mineNotes.update({
      id: "s1",
      expectedVersion: 0,
      header: { title: "my private session" },
    });

    // 邻域看到的是「没有」，不是「不许」——报不许会泄漏存在性。
    expect(await theirsNotes.get("s1")).toBeUndefined();
    expect((await theirsNotes.list()).rows).toEqual([]);
    expect((await mineNotes.list()).rows).toHaveLength(1);

    await mine.shutdown();
    await theirs.shutdown();
  });

  it("同名记录在磁盘上是两条，互不覆盖", async () => {
    const host = createNodeHost({ storageRoot: root });
    const mine = await createRuntime({ app: MINE, host, require: ["storage"] });
    mine.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const mineNotes = mine.collections.open("notes");
    const theirs = await createRuntime({ app: THEIRS, host, require: ["storage"] });
    theirs.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const theirsNotes = theirs.collections.open("notes");

    await mineNotes.update({ id: "a", expectedVersion: 0, header: { who: "mine" } });
    await theirsNotes.update({ id: "a", expectedVersion: 0, header: { who: "theirs" } });

    expect((await mineNotes.get("a"))?.header).toEqual({ who: "mine" });
    expect((await theirsNotes.get("a"))?.header).toEqual({ who: "theirs" });
    await mine.shutdown();
    await theirs.shutdown();
  });

  it("调用方拼不出别人的前缀", async () => {
    const host = createNodeHost({ storageRoot: root });
    const runtime = await createRuntime({ app: MINE, host, require: ["storage"] });
    // 想用保留分隔符伪造成邻域的 kind——被挡住。
    const error = await failure(() =>
      Promise.resolve(runtime.collections.register({ id: "someone.else~notes", shapeVersion: 1, sensitivity: "header-only" })),
    );
    expect(error.code).toBe("STORAGE_KEY_INVALID");
    await runtime.shutdown();
  });

  it("幂等账跨重启仍然有效——同键同内容不重跑", async () => {
    const first = createNodeHost({ storageRoot: root });
    const before = await createRuntime({ app: MINE, host: first, require: ["storage"] });
    let ran = 0;
    const args = { command: "createSession", key: "boot-1", fingerprint: "fp" };
    await before.idempotent(args, async () => {
      ran += 1;
      return { id: "session-1" };
    });
    expect(ran).toBe(1);

    // 新实例 = 新进程的等价物。账在磁盘上，所以这次应该回放而不是重跑。
    const second = createNodeHost({ storageRoot: root });
    const after = await createRuntime({ app: MINE, host: second, require: ["storage"] });
    const replay = await after.idempotent(args, async () => {
      ran += 1;
      return { id: "session-2" };
    });
    expect(replay.replayed).toBe(true);
    expect(replay.value).toEqual({ id: "session-1" });
    expect(ran).toBe(1);

    await before.shutdown();
    await after.shutdown();
  });
});
