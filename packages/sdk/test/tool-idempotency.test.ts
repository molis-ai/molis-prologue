import { effectOwner, openForInspection, resourceOwner } from "./support/storage-inspection.js";
import { describe, expect, it } from "vitest";
import { type ToolRegistration } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { createToolInvoker } from "../src/tool/core/index.js";

const BASE: ToolRegistration = {
  name: "t",
  description: "does a thing",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "local_write",
  timeoutMs: 1000,
};

async function ready(idempotent?: boolean) {
  const runtime = await openForInspection({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: createMemoryHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  runtime.tools.register({ ...BASE, ...(idempotent === undefined ? {} : { idempotent }) });
  const invoker = runtime.createToolInvoker();
  const ran: string[] = [];
  const now = await runtime.readClock();
  const call = (args: Record<string, unknown> = {}, idempotencyKey?: string, callId?: string) =>
    invoker.invoke({
      request: {
        name: "t",
        args,
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
        ...(callId === undefined ? {} : { callId, modelCallId: "m-1" }),
      },
      run: async () => {
        ran.push("ran");
        return `result ${ran.length}`;
      },
      recheck: () => true,
      now,
    });
  return { call, ran, invoker, runtime, now };
}

/**
 * 幂等只有一个开关：`idempotent: true` 按参数回放；其余按钥匙（调用方给的，或这次调用的编号）回放。
 * 只按参数认的话，非幂等的工具连第二次都调不了：两次参数一样就算出同一个指纹，第二次撞派出栅栏。
 */
describe("幂等回放", () => {
  it("`idempotent: true`：同参数再来只回原回执，不重跑", async () => {
    const { call, ran } = await ready(true);
    const first = await call({ x: 1 });
    const again = await call({ x: 1 });
    expect(again.text).toBe(first.text);
    // **只跑了一次。**
    expect(ran).toHaveLength(1);
  });

  it("`idempotent: true`：换了参数就是另一笔", async () => {
    const { call, ran } = await ready(true);
    await call({ x: 1 });
    await call({ x: 2 });
    expect(ran).toHaveLength(2);
  });

  it("非幂等：同一把钥匙回原回执", async () => {
    const { call, ran } = await ready();
    const first = await call({ x: 1 }, "k1");
    const again = await call({ x: 1 }, "k1");
    expect(again.text).toBe(first.text);
    expect(ran).toHaveLength(1);
  });

  it("非幂等：换钥匙就是另一笔，哪怕参数一样", async () => {
    const { call, ran } = await ready(false);
    await call({ x: 1 }, "k1");
    await call({ x: 1 }, "k2");
    expect(ran).toHaveLength(2);
  });

  it("一次 Run 之外的调用器（没有归属）不按调用编号推钥匙：同一个编号来两次也是两笔", async () => {
    const { call, ran } = await ready();
    await call({ x: 1 }, undefined, "call-1");
    await call({ x: 1 }, undefined, "call-1");
    expect(ran).toHaveLength(2);
  });

  it("一次 Run 里没给钥匙就按这次工具调用的编号认：同一次调用重来回原回执，另一次调用照跑", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register(BASE);
    let n = 0;
    const invoker = createToolInvoker({
      catalog: runtime.tools.freeze(),
      effects: effectOwner(runtime),
      resources: resourceOwner(runtime),
      allowed: [],
      observation: { maxLines: 50, maxBytes: 2_000 },
      newNonce: () => `n-${(n += 1)}`,
      origin: () => ({ session: "s-1", run: "run-1" }),
    });
    const ran: string[] = [];
    const now = await runtime.readClock();
    const call = (callId: string) =>
      invoker.invoke({
        request: { name: "t", args: { x: 1 }, callId, modelCallId: "m-1" },
        run: async () => {
          ran.push(callId);
          return `result ${ran.length}`;
        },
        recheck: () => true,
        now,
      });
    const first = await call("call-1");
    expect((await call("call-1")).text).toBe(first.text);
    expect(ran).toEqual(["call-1"]);
    await call("call-2");
    expect(ran).toEqual(["call-1", "call-2"]);
  });

  it("复核失败后条件恢复，同键仍不可派发，新键才重新复核", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register(BASE);
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    let rechecks = 0, ran = 0, allowed = false;
    const call = (idempotencyKey = "k1") =>
      invoker.invoke({
        request: { name: "t", args: {}, idempotencyKey },
        run: async () => { ran++; return "ran"; },
        // 派出前复核拒掉：执行器一次都没叫到。
        recheck: () => {
          rechecks += 1;
          return allowed;
        },
        now,
      });
    await expect(call()).rejects.toMatchObject({ code: "POLICY_DENIED" });
    allowed = true;
    // 记成回执的话，第二次会直接拿到一条缓存的失败观察（resolve）。现在它回到链上，由链照实说这一笔的状态。
    await expect(call()).rejects.toThrow();
    expect(rechecks).toBe(1);
    expect(ran).toBe(0);
    expect((await call("k2")).text).toBe("ran");
    expect(rechecks).toBe(2);
    expect(ran).toBe(1);
    await runtime.shutdown();
  });

  it("非幂等：钥匙和调用编号都没有，每次都是新的一笔", async () => {
    const { call, ran } = await ready();
    await call({ x: 1 });
    await call({ x: 1 });
    await call({ x: 1 });
    // **三次都跑了。** 只按参数认的话第二次就撞派出栅栏了。
    expect(ran).toHaveLength(3);
  });

  it("`idempotent: true`：派出之前被拒不记成回执——同参数再来回到副作用链上，不回放一条缓存的失败", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register({ ...BASE, idempotent: true });
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    const call = () =>
      invoker.invoke({
        request: { name: "t", args: { x: 1 } },
        run: async () => "ran",
        recheck: () => false,
        now,
      });
    await expect(call()).rejects.toThrow();
    // 缓存的失败会以一条观察 resolve；现在是链照实说这一笔的状态（同一笔已失败），由链决定能不能再来。
    await expect(call()).rejects.toMatchObject({ code: expect.stringMatching(/^EFFECT_|POLICY_/) });
  });

  it("失败也是终态，也回原回执——不重跑", async () => {
    const runtime = await openForInspection({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register({ ...BASE, idempotent: true });
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    let ran = 0;
    const call = () =>
      invoker.invoke({
        request: { name: "t", args: { x: 1 } },
        run: async () => {
          ran += 1;
          throw new Error("it blew up");
        },
        recheck: () => true,
        now,
      });

    await expect(call()).rejects.toThrow();
    // 第二次回的是那条失败回执，**不是再跑一遍**。
    const replayed = await call();
    expect(replayed.text).toContain("blew up");
    expect(ran).toBe(1);
  });
});

it("reports capacity separately and remembers a returned write even when the pool is full", async () => {
  const runtime = await openForInspection({ app: { appId: "prologue.pool", appVersion: "1.0.0" }, host: createMemoryHost(),
    preset: "local-agent", posture: { sandbox: "workspace-write" },
    config: { resource: { publish: { maxTotalBytes: 32 } }, tool: { observation: { maxBytes: 12 } } },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }] });
  try {
    runtime.tools.register(BASE);
    let writes = 0;
    const invoker = runtime.createToolInvoker();
    const now = await runtime.readClock();
    const issue = () => invoker.invoke({ request: { name: "t", args: {}, idempotencyKey: "only-write" },
      now, recheck: () => true, run: async () => { writes++; return "ok" + "x".repeat(128) + "end"; } });
    const first = await issue();
    expect(first).toMatchObject({ storageError: "RESOURCE_CAPACITY_FULL", truncated: true, resourceRef: undefined });
    expect(first.text).toContain("Do not repeat");
    expect(first.text).toContain("end");
    expect(await issue()).toEqual(first);
    expect(writes).toBe(1);
  } finally { await runtime.shutdown(); }
});

it.each([true, false])("嵌套参数只换字段次序时同键不重复执行 (%s)", async idempotent => {
  const { call, ran } = await ready(idempotent);
  const a = await call({ x: [{ a: 1, b: 2 }, "last"] }, "k");
  expect((await call({ x: [{ b: 2, a: 1 }, "last"] }, "k")).text).toBe(a.text);
  expect(ran).toHaveLength(1);
  await call({ x: ["last", { a: 1, b: 2 }] }, "second");
  expect(ran).toHaveLength(2);
});

it("单次调用传入的表单在异步授权复核期间被编辑，实际执行仍取原内容", async () => {
  const { invoker, now, call } = await ready();
  const payload = { title: "original" };
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const work = invoker.invoke({ request: { name: "t", idempotencyKey: "form", args: { payload } }, now,
    recheck: async () => { entered.resolve(); await release.promise; return true; },
    run: async ({ args }) => (args.payload as typeof payload).title });
  await entered.promise;
  payload.title = "next";
  release.resolve();
  expect((await work).text).toBe("original");
  expect((await call({ payload: { title: "original" } }, "form")).text).toBe("original");
});

it("App 参数与调用的重发键独立", async () => {
  const { runtime, now } = await ready();
  runtime.tools.register({ ...BASE, name: "form", effectKind: "read",
    parameters: { type: "object", properties: { idempotencyKey: { type: "string" } } } });
  const key = "order:" + "项目/".repeat(100);
  const found = await runtime.createToolInvoker().invoke({
    request: { name: "form", args: { idempotencyKey: key } }, now, recheck: () => true,
    run: async ({ args }) => String(args.idempotencyKey),
  });
  expect(found.text).toBe(key);
});

it("同一重发键不会因为 Hook 逐次改写而执行第二笔", async () => {
  const { runtime, call, ran } = await ready(false);
  let version = 0;
  try {
    runtime.hooks.register({ id: "edit", event: "tool-before", handler: () => ({
      kind: "rewrite", input: { sequence: ++version },
    }) });
    expect((await call({}, "one")).text).toBe("result 1");
    await expect(call({}, "one")).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    expect(ran).toHaveLength(1);
    expect((await call({}, "another")).text).toBe("result 2");
  } finally { await runtime.shutdown(); }
});

it("写调用交错时只派一次，取消等待者不取消原写", async () => {
  const { runtime, invoker, now } = await ready();
  let runs = 0;
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const invoke = (n: number, signal?: AbortSignal) => invoker.invoke({
    request: { name: "t", args: { n }, idempotencyKey: "shared" },
    now, ...(signal && { signal }), recheck: () => true,
    async run() {
      runs++;
      entered.resolve();
      await gate.promise;
      return "applied";
    },
  });
  try {
    const first = invoke(1);
    await entered.promise;
    const second = invoke(1);
    const controller = new AbortController();
    const waiting = invoke(1, controller.signal);
    await expect(invoke(2)).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ code: "CANCELLED" });
    gate.resolve();
    expect((await Promise.all([first, second])).map(one => one.text)).toEqual(["applied", "applied"]);
    expect((await invoke(1)).text).toBe("applied");
    expect(runs).toBe(1);
  } finally { gate.resolve(); await runtime.shutdown(); }
});
