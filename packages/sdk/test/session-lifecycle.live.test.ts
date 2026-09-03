import { createNodeHost } from "../src/node.js";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRuntime,
} from "../src/index.js";

const MINE = { appId: "prologue.harness", appVersion: "0.1.0" };
const THEIRS = { appId: "someone.else", appVersion: "0.1.0" };

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-session-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function allBytes(dir: string): string {
  let text = "";
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    text += entry.isDirectory() ? allBytes(path) : readFileSync(path, "latin1");
  }
  return text;
}

// 真实 Host 证据：真实磁盘、真实加密、真实跨实例。
describe("真实 Node Host 上的 Session 生命周期", () => {
  it("加密 Session 的正文在磁盘上是密文", async () => {
    const runtime = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await runtime.sessions.create();
    // sessionId 是这份加密体的内容——它不该以明文出现在盘上。
    expect(allBytes(root)).not.toContain(session.ref.id);
    // 但元数据里的状态是明文的，那是设计如此（只有正文加密）。
    const record = await runtime.store.get({ kind: "sessions", id: session.ref.id });
    expect(record?.hasSecureBody).toBe(true);
    await runtime.shutdown();
  });

  it("归档后换一个 Host 实例仍能按引用打开——这才叫跨重启", async () => {
    const first = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.archive();
    await first.shutdown();

    // 新实例 = 新进程的等价物，不共享任何内存状态。
    const second = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const reopened = await second.sessions.open(session.ref);
    expect(reopened?.state).toBe("archived");
    await reopened?.restore();
    expect((await second.sessions.open(session.ref))?.state).toBe("active");
    await second.shutdown();
  });

  it("清除之后磁盘上再也读不到，换实例也打不开", async () => {
    const first = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    const session = await first.sessions.create();
    await session.purge(await session.previewPurge());
    await first.shutdown();

    const second = await createRuntime({
      app: MINE,
      host: createNodeHost({ storageRoot: root }),
      require: ["storage"],
    });
    expect(await second.sessions.open(session.ref)).toBeUndefined();
    await second.shutdown();
  });

  it("同一个存储根，异应用打不开——看到的是「没有」", async () => {
    const host = createNodeHost({ storageRoot: root });
    const mine = await createRuntime({ app: MINE, host, require: ["storage"] });
    const theirs = await createRuntime({ app: THEIRS, host, require: ["storage"] });
    const session = await mine.sessions.create();

    expect(await theirs.sessions.open(session.ref)).toBeUndefined();
    expect(await mine.sessions.open(session.ref)).toBeDefined();
    await mine.shutdown();
    await theirs.shutdown();
  });
});
