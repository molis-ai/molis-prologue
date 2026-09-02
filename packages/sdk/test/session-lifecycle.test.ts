import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError, type Run } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const OTHER = { appId: "someone.else", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function ready(host = createMemoryHost(), app = APP) {
  const runtime = await createRuntime({ app, host, network: { model: true } });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  return { host, runtime, credentialRef: written.ref };
}

function start(credentialRef: { kind: "credential"; id: string; revision: number }) {
  return {
    protocol: "openai-compatible" as const,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: "m",
    credentialRef,
    messages: [{ role: "user" as const, text: "hi" }],
  };
}

function terminal(run: Run): Promise<void> {
  return new Promise((resolve) => {
    const stop = run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        stop();
        resolve();
      }
    });
  });
}

describe("Session 生命周期", () => {
  it("默认落盘且加密——记录挂着加密体", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    expect(session.state).toBe("active");
    expect(session.ephemeral).toBe(false);
    const record = await runtime.store.get({ kind: "sessions", id: session.ref.id });
    expect(record?.hasSecureBody).toBe(true);
  });

  it("临时 Session 要显式声明，且不落盘", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create({ ephemeral: true });
    expect(session.ephemeral).toBe(true);
    expect(await runtime.store.get({ kind: "sessions", id: session.ref.id })).toBeUndefined();
  });

  it("没有落盘能力时，持久 Session 创建失败，临时的仍可用", async () => {
    const host = createMemoryHost({ capabilities: { storage: "absent" } });
    const runtime = await createRuntime({ app: APP, host });
    const error = await failure(() => runtime.sessions.create());
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    await expect(runtime.sessions.create({ ephemeral: true })).resolves.toBeDefined();
  });

  it("归档之后能按引用再打开，状态就是归档", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.archive();
    expect(session.state).toBe("archived");

    const reopened = await runtime.sessions.open(session.ref);
    expect(reopened?.state).toBe("archived");
    // 归档不是删除——能恢复成活跃。
    await reopened?.restore();
    expect((await runtime.sessions.open(session.ref))?.state).toBe("active");
  });

  it("归档的 Session 不能开 Run", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    await session.archive();
    const error = await failure(() => session.startRun(start(credentialRef)));
    expect(error.code).toBe("SESSION_NOT_ACTIVE");
  });

  it("清除之后不可读，也打不开", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    const preview = await session.previewPurge();
    await session.purge(preview);
    expect(session.state).toBe("purged");

    // 按密钥作废：记录物理清掉了，加密体读不出来。
    expect(await runtime.sessions.open(session.ref)).toBeUndefined();
    expect(await runtime.store.get({ kind: "sessions", id: session.ref.id })).toBeUndefined();
  });

  it("过期预览不能拿来真删", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    const stale = await session.previewPurge();
    // 预览之后状态又变过——那份预览就作废了。
    await session.archive();
    const error = await failure(() => session.purge(stale));
    expect(error.code).toBe("SESSION_PURGE_PREVIEW_STALE");
    // 没删掉。
    expect(await runtime.sessions.open(session.ref)).toBeDefined();
  });

  it("别的 Session 的预览不能用来删这一个", async () => {
    const { runtime } = await ready();
    const mine = await runtime.sessions.create();
    const other = await runtime.sessions.create();
    const error = await failure(async () => mine.purge(await other.previewPurge()));
    expect(error.code).toBe("SESSION_NOT_ACTIVE");
  });

  it("清除之后不能归档也不能恢复", async () => {
    const { runtime } = await ready();
    const session = await runtime.sessions.create();
    await session.purge(await session.previewPurge());
    expect((await failure(() => session.archive())).code).toBe("SESSION_NOT_ACTIVE");
    expect((await failure(() => session.restore())).code).toBe("SESSION_NOT_ACTIVE");
  });

  it("异应用打不开——看到的是「没有」", async () => {
    // 共用一个 Host，隔离只能来自应用身份。
    const host = createMemoryHost();
    const mine = await ready(host, APP);
    const theirs = await ready(host, OTHER);
    const session = await mine.runtime.sessions.create();

    expect(await theirs.runtime.sessions.open(session.ref)).toBeUndefined();
    expect(await mine.runtime.sessions.open(session.ref)).toBeDefined();
  });
});

describe("Run 终态回放", () => {
  it("已终态的 Run 按精确引用回放，Provider 调用次数为零", async () => {
    const { host, runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await terminal(run);
    expect(run.state).toBe("completed");

    const afterRun = host.commandCount();
    const replayed = await session.replay(run.ref);

    // 回放读的是事件账——一条 Host 命令都没多发。
    expect(host.commandCount()).toBe(afterRun);
    expect(replayed.some((event) => event.type === "completed")).toBe(true);
    expect(replayed.some((event) => event.type === "text-delta")).toBe(true);
  });

  it("回放两次给出同一份账", async () => {
    const { runtime, credentialRef } = await ready();
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await terminal(run);
    expect(await session.replay(run.ref)).toEqual(await session.replay(run.ref));
  });

  it("没到终态的引用不可回放，也不会悄悄再打一次模型", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const before = host.commandCount();
    const error = await failure(() => session.replay(run.ref));
    expect(error.code).toBe("RUN_NOT_REPLAYABLE");
    expect(host.commandCount()).toBe(before);
    await run.cancel();
  });

  it("不是本 Session 的 Run 引用不可回放", async () => {
    const { runtime, credentialRef } = await ready();
    const a = await runtime.sessions.create();
    const b = await runtime.sessions.create();
    const run = await a.startRun(start(credentialRef));
    await terminal(run);
    expect((await failure(() => b.replay(run.ref))).code).toBe("RUN_NOT_REPLAYABLE");
  });

  it("取消的 Run 也是终态，回放读到取消", async () => {
    const host = createMemoryHost({ script: { hang: true } });
    const { runtime, credentialRef } = await ready(host);
    const session = await runtime.sessions.create();
    const run = await session.startRun(start(credentialRef));
    await new Promise((resolve) => setTimeout(resolve, 10));
    await run.cancel();
    expect(run.state).toBe("cancelled");
    expect((await session.replay(run.ref)).some((event) => event.type === "cancelled")).toBe(true);
  });
});
