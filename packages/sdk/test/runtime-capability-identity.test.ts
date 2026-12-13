import { describe, expect, it } from "vitest";
import { createRuntime, createSeededRandom, type PrologueError } from "../src/index.js";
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

/** 内存 Host 默认就有落盘原语（证明不了机密性和持久性，但语义在）。 */
function storageHost() {
  return createMemoryHost();
}

describe("能力：请求 vs 实际都进回执", () => {
  it("回执同时记下要的和实际有的", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({
      app: APP,
      host,
      require: ["secrets", "workspace.read"],
    });
    expect(runtime.capabilityReport.requested).toEqual(["secrets", "workspace.read"]);
    expect(runtime.capabilityReport.effective).toContain("secrets");
    // 没有的东西不会出现在 effective 里，也不会被悄悄换成别的。
    expect(runtime.capabilityReport.effective).not.toContain("sandbox");
    expect(runtime.capabilityReport.actual.sandbox).toBe("absent");
  });

  it("未装的能力入口返回不可用，且外部副作用为零", async () => {
    // 显式把落盘报成没有——这条测的就是「未装配的入口不可用」。
    const host = createMemoryHost({ capabilities: { storage: "absent" } });
    const runtime = await createRuntime({ app: APP, host });
    const before = host.commandCount();
    const error = await failure(async () => runtime.collections);
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error.safeMessage).toContain("storage");
    expect(host.commandCount()).toBe(before);
  });

  it("undetermined 按缺处理——探不出来的不能当有", async () => {
    const host = createMemoryHost({ capabilities: { storage: "undetermined" } });
    const runtime = await createRuntime({ app: APP, host });
    const error = await failure(async () => runtime.collections);
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error.safeMessage).toContain("undetermined");
  });
});

describe("身份：两个应用彼此读不到", () => {
  it("异应用读不到邻域数据，且形状是「没有」而不是「不许」", async () => {
    // 关键：两个 Runtime 共用同一个 Host 存储，靠身份隔离而不是靠分库。
    const host = storageHost();
    const mine = await createRuntime({ app: APP, host, require: ["storage"] });
    mine.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const mineNotes = mine.collections.open("notes");
    const theirs = await createRuntime({ app: OTHER, host, require: ["storage"] });
    theirs.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const theirsNotes = theirs.collections.open("notes");

    await mineNotes.update({ id: "secret", expectedVersion: 0, header: { n: 1 } });

    // 邻域看不到这条记录——而且不是报「拒绝」，是报「没有」。
    // 报拒绝会泄漏「那边确实有这么一条」。
    expect(await theirsNotes.get("secret")).toBeUndefined();
    expect((await theirsNotes.list()).rows).toEqual([]);

    // 自己那边照常看得到。
    expect((await mineNotes.get("secret"))?.header).toEqual({ n: 1 });
  });

  it("同名记录两边各自独立，互不覆盖", async () => {
    const host = storageHost();
    const mine = await createRuntime({ app: APP, host, require: ["storage"] });
    mine.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const mineNotes = mine.collections.open("notes");
    const theirs = await createRuntime({ app: OTHER, host, require: ["storage"] });
    theirs.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const theirsNotes = theirs.collections.open("notes");

    await mineNotes.update({ id: "a", expectedVersion: 0, header: { who: "mine" } });
    // 同一个 kind + id，邻域用 expectedVersion 0 也能建——因为那是另一条记录。
    await theirsNotes.update({ id: "a", expectedVersion: 0, header: { who: "theirs" } });

    expect((await mineNotes.get("a"))?.header).toEqual({ who: "mine" });
    expect((await theirsNotes.get("a"))?.header).toEqual({ who: "theirs" });
  });

  it("集合和回执里只给回调用方自己的标识，不漏内部前缀", async () => {
    const host = storageHost();
    const runtime = await createRuntime({ app: APP, host, require: ["storage"] });
    runtime.collections.register({ id: "notes", shapeVersion: 1, sensitivity: "header-only" });
    const runtimeNotes = runtime.collections.open("notes");
    const record = await runtimeNotes.update({
      id: "a",
      expectedVersion: 0,
      header: {},
    });
    expect(runtimeNotes.info.id).toBe("notes");
    expect(record.id).toBe("a");
    expect(record).not.toHaveProperty("kind");
    expect(JSON.stringify(record)).not.toContain(APP.appId);
  });

  it("身份由握手派生，App 传不进来", async () => {
    const host = createMemoryHost({ ownerSubjectId: "proved-by-handshake" });
    const runtime = await createRuntime({ app: APP, host });
    expect(runtime.identity.ownerSubjectId).toBe("proved-by-handshake");
    expect(runtime.identity.app).toEqual(APP);
  });
});

describe("幂等：同键同内容回放，同键不同内容冲突", () => {
  it("同键同内容不新长一份，回上次结果", async () => {
    const host = storageHost();
    const runtime = await createRuntime({ app: APP, host, require: ["storage"] });
    let ran = 0;
    const args = { command: "createSession", key: "k1", fingerprint: "fp-a" };

    const first = await runtime.idempotent(args, async () => {
      ran += 1;
      return { id: "session-1" };
    });
    expect(first.replayed).toBe(false);
    expect(ran).toBe(1);

    const second = await runtime.idempotent(args, async () => {
      ran += 1;
      return { id: "session-2" };
    });
    // 没再跑，回的是上次那份。
    expect(second.replayed).toBe(true);
    expect(second.value).toEqual({ id: "session-1" });
    expect(ran).toBe(1);
  });

  it("同键不同内容冲突，不覆盖", async () => {
    const host = storageHost();
    const runtime = await createRuntime({ app: APP, host, require: ["storage"] });
    await runtime.idempotent({ command: "createSession", key: "k1", fingerprint: "fp-a" }, async () => 1);
    const error = await failure(() =>
      runtime.idempotent({ command: "createSession", key: "k1", fingerprint: "fp-b" }, async () => 2),
    );
    expect(error.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
    // 原来那份还在。
    const again = await runtime.idempotent(
      { command: "createSession", key: "k1", fingerprint: "fp-a" },
      async () => 99,
    );
    expect(again.value).toBe(1);
  });

  it("碰撞范围含命令种类：不同命令用同一个键互不干扰", async () => {
    const host = storageHost();
    const runtime = await createRuntime({ app: APP, host, require: ["storage"] });
    const a = await runtime.idempotent({ command: "createSession", key: "k", fingerprint: "f" }, async () => "s");
    const b = await runtime.idempotent({ command: "startRun", key: "k", fingerprint: "f" }, async () => "r");
    expect(a.value).toBe("s");
    expect(b.value).toBe("r");
    expect(b.replayed).toBe(false);
  });

  it("碰撞范围含应用身份：邻域用同一个键不会撞上", async () => {
    const host = storageHost();
    const mine = await createRuntime({ app: APP, host, require: ["storage"] });
    const theirs = await createRuntime({ app: OTHER, host, require: ["storage"] });
    await mine.idempotent({ command: "createSession", key: "k", fingerprint: "mine" }, async () => "m");
    // 同键但指纹不同——如果没有身份隔离，这里会冲突。
    const other = await theirs.idempotent(
      { command: "createSession", key: "k", fingerprint: "theirs" },
      async () => "t",
    );
    expect(other.value).toBe("t");
    expect(other.replayed).toBe(false);
  });
});

describe("随机：同一颗种子可复现", () => {
  it("同种子给出同一串数", () => {
    const a = createSeededRandom(1234);
    const b = createSeededRandom(1234);
    const drawA = [a.next(), a.next(), a.nextBelow(100)];
    const drawB = [b.next(), b.next(), b.nextBelow(100)];
    expect(drawA).toEqual(drawB);
  });

  it("不同种子给出不同串", () => {
    expect(createSeededRandom(1).next()).not.toBe(createSeededRandom(2).next());
  });

  it("Runtime 可以注入种子，抖动因此可复现", async () => {
    const first = await createRuntime({ app: APP, host: createMemoryHost(), randomSeed: 7 });
    const second = await createRuntime({ app: APP, host: createMemoryHost(), randomSeed: 7 });
    expect([first.random.next(), first.random.nextBelow(1000)]).toEqual([
      second.random.next(),
      second.random.nextBelow(1000),
    ]);
  });

  it("上界必须是正整数", () => {
    expect(() => createSeededRandom(1).nextBelow(0)).toThrow();
    expect(() => createSeededRandom(1).nextBelow(1.5)).toThrow();
  });
});
