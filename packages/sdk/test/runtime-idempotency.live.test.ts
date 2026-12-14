import { hostRows, openForInspection } from "./support/storage-inspection.js";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError, outcomeUnknown, type PrologueHost, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.idempotency.live", appVersion: "0.1.0" };
const args = { command: "app-command", key: "once", fingerprint: "same" };
const dirs: string[] = [];
const runtimes: Runtime[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function home() {
  const dir = mkdtempSync(join(tmpdir(), "prologue-idempotency-"));
  dirs.push(dir);
  return dir;
}
async function ready(dir: string, host: PrologueHost = createNodeHost({ storageRoot: join(dir, "store") })) {
  const runtime = await openForInspection({ app: APP, host });
  runtimes.push(runtime);
  return runtime;
}

describe("执行前占用幂等键：真实磁盘", () => {
  it("SAI-04/10: original command inspection distinguishes absent, pending and a completed undefined result", async () => {
    const dir = home();
    const runtime = await ready(dir);
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "absent" });
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    let calls = 0;
    const work = runtime.idempotent(args, async () => { calls += 1; entered(); await barrier; });
    await started;
    const reopened = await ready(dir);
    expect(await reopened.inspectIdempotent(args)).toEqual({ state: "pending" });
    await expect(reopened.idempotent(args, async () => { calls += 1; })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    release();
    await work;
    expect(await reopened.inspectIdempotent(args)).toEqual({ state: "completed", value: undefined });
    expect(await reopened.idempotent(args, async () => { calls += 1; })).toEqual({ replayed: true, value: undefined });
    expect(calls).toBe(1);
  });

  it("点号不能让不同命令与键串成同一身份", async () => {
    const runtime = await ready(home());
    expect(await runtime.idempotent({ command: "a.b", key: "c", fingerprint: "same" }, async () => "first")).toEqual({ value: "first", replayed: false });
    expect(await runtime.idempotent({ command: "a", key: "b.c", fingerprint: "same" }, async () => "second")).toEqual({ value: "second", replayed: false });
  });

  it("两个 Runtime 同键并发只有一个回调执行，重开回放原结果", async () => {
    const dir = home();
    const first = await ready(dir);
    const second = await ready(dir);
    const log = join(dir, "effects.txt");
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const callback = async () => {
      calls += 1;
      appendFileSync(log, "effect\n");
      await barrier;
      return { value: "original" };
    };
    // 同一拍开始，两个读取都能先看到空键；结果立即接住，避免未处理拒绝。
    const results = Promise.allSettled([first.idempotent(args, callback), second.idempotent(args, callback)]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    const settled = await results;
    expect(calls).toBe(1);
    expect(readFileSync(log, "utf8")).toBe("effect\n");
    expect(settled.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    const conflict = settled.find((one) => one.status === "rejected");
    expect(conflict?.status === "rejected" ? conflict.reason.code : undefined).toBe("STORAGE_CONFLICT");
    const reopened = await ready(dir);
    expect(await reopened.idempotent(args, async () => { calls += 1; return { value: "duplicate" }; })).toEqual({ replayed: true, value: { value: "original" } });
    expect(calls).toBe(1);
    await expect(reopened.idempotent({ ...args, fingerprint: "different" }, callback)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  });

  it("回调抛错就放开键：原错照样交回，下一次（含重开后）照常执行", async () => {
    const dir = home();
    const runtime = await ready(dir);
    let calls = 0;
    await expect(runtime.idempotent(args, async () => { calls += 1; throw new Error("callback failed"); })).rejects.toThrow("callback failed");
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "absent" });
    await expect(runtime.idempotent(args, async () => { calls += 1; throw new Error("again"); })).rejects.toThrow("again");
    const reopened = await ready(dir);
    expect(await reopened.idempotent(args, async () => { calls += 1; return "done"; })).toEqual({ value: "done", replayed: false });
    expect(await reopened.idempotent(args, async () => { calls += 1; return "other"; })).toEqual({ value: "done", replayed: true });
    expect(calls).toBe(3);
  });

  it("结果提交失败保留占用，重试不重复副作用；App 放开键之后才再执行", async () => {
    const dir = home();
    const node = createNodeHost({ storageRoot: join(dir, "store") });
    let failed = false;
    const commit = node.storage.commit.bind(node.storage);
    node.storage.commit = async (input) => {
      if (!failed && input.kind.endsWith("~idempotency") && input.expectedVersion > 0) {
        failed = true;
        throw new Error("result commit failed");
      }
      return commit(input);
    };
    const runtime = await ready(dir, node);
    const log = join(dir, "effects.txt");
    const run = async () => { appendFileSync(log, "effect\n"); return "result"; };
    await expect(runtime.idempotent(args, run)).rejects.toThrow("result commit failed");
    const reopened = await ready(dir);
    expect(await reopened.inspectIdempotent(args)).toEqual({ state: "pending" });
    await expect(reopened.idempotent(args, run)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(readFileSync(log, "utf8")).toBe("effect\n");
    // 出口：App 确认上一次已经结束后放开键。放开是幂等的。
    await reopened.releaseIdempotent(args);
    await reopened.releaseIdempotent(args);
    expect(await reopened.inspectIdempotent(args)).toEqual({ state: "absent" });
    expect(await reopened.idempotent(args, run)).toEqual({ value: "result", replayed: false });
    expect(readFileSync(log, "utf8")).toBe("effect\neffect\n");
  });

  it("回调报「需对账」时不放开键，留在 pending", async () => {
    const runtime = await ready(home());
    await expect(runtime.idempotent(args, async () => {
      throw createPrologueError("EFFECT_RECONCILE_REQUIRED", "outcome unknown");
    })).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "pending" });
    await expect(runtime.idempotent(args, async () => "again")).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await runtime.releaseIdempotent(args);
    expect(await runtime.idempotent(args, async () => "again")).toEqual({ value: "again", replayed: false });
  });

  it("回调抛 outcomeUnknown（App 的具名出口）时键留在 pending；App 自己的同名 code 不算", async () => {
    const runtime = await ready(home());
    const unknown = outcomeUnknown("the reply was lost after sending");
    expect(unknown).toMatchObject({ name: "PrologueError", code: "EFFECT_RECONCILE_REQUIRED", safeMessage: "the reply was lost after sending" });
    await expect(runtime.idempotent(args, async () => { throw unknown; })).rejects.toBe(unknown);
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "pending" });
    await expect(runtime.idempotent(args, async () => "again")).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await runtime.releaseIdempotent(args);
    const own = { ...args, key: "app-shaped" };
    await expect(runtime.idempotent(own, async () => { throw Object.assign(new Error("app"), { code: "APP_RECONCILE_REQUIRED" }); })).rejects.toThrow("app");
    expect(await runtime.inspectIdempotent(own)).toEqual({ state: "absent" });
  });

  it("本 Runtime 里还在跑的键放不开；跑完之后才能放", async () => {
    const runtime = await ready(home());
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const work = runtime.idempotent(args, async () => { entered(); await barrier; return "done"; });
    await started;
    await expect(runtime.releaseIdempotent(args)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "pending" });
    release();
    expect(await work).toEqual({ value: "done", replayed: false });
    await runtime.releaseIdempotent(args);
    expect(await runtime.inspectIdempotent(args)).toEqual({ state: "absent" });
  });

  it("占位提交还没落下时就算在跑：那一刻放不开", async () => {
    const dir = home();
    const node = createNodeHost({ storageRoot: join(dir, "store") });
    let entered!: () => void;
    let release!: () => void;
    const holding = new Promise<void>(resolve => { entered = resolve; });
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const commit = node.storage.commit.bind(node.storage);
    node.storage.commit = async (input) => {
      if (input.kind.endsWith("~idempotency") && input.expectedVersion === 0) { entered(); await barrier; }
      return commit(input);
    };
    const runtime = await ready(dir, node);
    const work = runtime.idempotent(args, async () => "done");
    await holding;
    await expect(runtime.releaseIdempotent(args)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    release();
    expect(await work).toEqual({ value: "done", replayed: false });
  });

  it("SDK 自己的 agent-start 命令账：App 不能写；已完成的不能放", async () => {
    const runtime = await ready(home());
    const reserved = { command: "agent-start", key: "k", fingerprint: "f" };
    let calls = 0;
    await expect(runtime.idempotent(reserved, async () => { calls += 1; })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    expect(calls).toBe(0);
    // 键不在：放开幂等，照常成功。
    await runtime.releaseIdempotent(reserved);
  });

  it("读不出的坏条目也能放开", async () => {
    const dir = home();
    const runtime = await ready(dir);
    await runtime.idempotent(args, async () => "first");
    const [record] = (await hostRows(runtime).list({ kind: "idempotency" })).records;
    await hostRows(runtime).commit({ kind: "idempotency", id: record!.id, expectedVersion: record!.version, metadata: { junk: true } });
    await expect(runtime.idempotent(args, async () => "second")).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await runtime.releaseIdempotent(args);
    expect(await runtime.idempotent(args, async () => "second")).toEqual({ value: "second", replayed: false });
  });

  it("占用提交失败时回调次数为零；undefined 结果可回放", async () => {
    const dir = home();
    const node = createNodeHost({ storageRoot: join(dir, "store") });
    let failed = false;
    const commit = node.storage.commit.bind(node.storage);
    node.storage.commit = async (input) => {
      if (!failed && input.kind.endsWith("~idempotency")) { failed = true; throw new Error("claim failed"); }
      return commit(input);
    };
    const runtime = await ready(dir, node);
    let calls = 0;
    await expect(runtime.idempotent(args, async () => { calls += 1; })).rejects.toThrow("claim failed");
    expect(calls).toBe(0);
    await runtime.idempotent(args, async () => undefined);
    expect(await runtime.idempotent(args, async () => "new")).toEqual({ value: undefined, replayed: true });
  });
});

it("同一输入对象复用后，完成值仍对应占位时的指纹", async () => {
  const dir = home(), runtime = await ready(dir);
  const mutable = { ...args };
  const running = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const done = runtime.idempotent(mutable, async () => {
    running.resolve();
    await release.promise;
    return "first";
  });
  await running.promise;
  mutable.fingerprint = "changed";
  release.resolve();
  expect((await done).value).toBe("first");
  await runtime.shutdown();
  const again = await ready(dir);
  await expect(again.idempotent(mutable, async () => "wrong")).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
  expect(await again.idempotent(args, async () => "wrong")).toEqual({ value: "first", replayed: true });
});

it("放开操作读取期间开始的同键执行仍受保护", async () => {
  const dir = home(), node = createNodeHost({ storageRoot: join(dir, "store") });
  const reading = Promise.withResolvers<void>(), proceed = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const get = node.storage.get.bind(node.storage);
  let once = true;
  node.storage.get = async input => {
    if (once && input.kind.endsWith("~idempotency")) {
      once = false;
      reading.resolve();
      await proceed.promise;
    }
    return get(input);
  };
  const runtime = await ready(dir, node);
  const releasing = runtime.releaseIdempotent(args);
  await reading.promise;
  let calls = 0;
  const work = runtime.idempotent(args, async () => {
    calls++;
    entered.resolve();
    await resume.promise;
    return "done";
  });
  await entered.promise;
  proceed.resolve();
  try {
    await expect(releasing).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    await expect(runtime.idempotent(args, async () => ++calls)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  } finally {
    resume.resolve();
    await work;
  }
  expect(calls).toBe(1);
});

it("应用幂等键可跨重启使用业务原文，查验与释放地址一致", async () => {
  const dir = home(), input = { ...args, key: "order~" + "发票".repeat(500) };
  const runtime = await ready(dir);
  expect((await runtime.idempotent(input, async () => "yes")).replayed).toBe(false);
  await runtime.shutdown();
  const next = await ready(dir);
  expect(await next.inspectIdempotent(input)).toEqual({ state: "completed", value: "yes" });
  await next.releaseIdempotent(input);
  expect(await next.inspectIdempotent(input)).toEqual({ state: "absent" });
});
