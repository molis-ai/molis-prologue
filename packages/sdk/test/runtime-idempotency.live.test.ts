import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type PrologueHost, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "prologue.idempotency.live", appVersion: "0.1.0" };
const args = { command: "agent-start", key: "once", fingerprint: "same" };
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
  const runtime = await createRuntime({ app: APP, host });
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

  it("旧地址存在歧义时不猜归属，也不自动执行", async () => {
    const runtime = await ready(home());
    await runtime.store.commit({ kind: "idempotency", id: "a.b.c", expectedVersion: 0, metadata: { fingerprint: "old", outcome: "ambiguous" } });
    let calls = 0;
    for (const pair of [{ command: "a.b", key: "c" }, { command: "a", key: "b.c" }]) {
      await expect(runtime.idempotent({ ...pair, fingerprint: "old" }, async () => { calls += 1; })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    }
    expect(calls).toBe(0);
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

  it("回调改变外界后失败，重开也不能默默执行第二次", async () => {
    const dir = home();
    const runtime = await ready(dir);
    const log = join(dir, "effects.txt");
    await expect(runtime.idempotent(args, async () => { appendFileSync(log, "effect\n"); throw new Error("after effect"); })).rejects.toThrow("after effect");
    const reopened = await ready(dir);
    await expect(reopened.idempotent(args, async () => { appendFileSync(log, "duplicate\n"); })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(reopened.findAgentStart(args.key)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(readFileSync(log, "utf8")).toBe("effect\n");
  });

  it("结果提交失败保留占用，重试不重复副作用", async () => {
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
    await expect(reopened.idempotent(args, run)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(readFileSync(log, "utf8")).toBe("effect\n");
  });

  it("占用提交失败时回调次数为零；旧完成记录和 undefined 结果可回放", async () => {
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
    await runtime.store.commit({ kind: "idempotency", id: "old.key", expectedVersion: 0, metadata: { fingerprint: "legacy", outcome: "old result" } });
    expect(await runtime.idempotent({ command: "old", key: "key", fingerprint: "legacy" }, async () => "new")).toEqual({ value: "old result", replayed: true });
    await runtime.idempotent(args, async () => undefined);
    expect(await runtime.idempotent(args, async () => "new")).toEqual({ value: undefined, replayed: true });
  });
});
