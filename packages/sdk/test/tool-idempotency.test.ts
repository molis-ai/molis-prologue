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
  return { call, ran };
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

  it("非幂等：派出之前的结局（被拒）不记成回执——同一把钥匙再来是重新问副作用链，不是回放一个缓存的失败", async () => {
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
    let rechecks = 0;
    const call = () =>
      invoker.invoke({
        request: { name: "t", args: {}, idempotencyKey: "k1" },
        run: async () => "ran",
        // 派出前复核拒掉：执行器一次都没叫到。
        recheck: () => {
          rechecks += 1;
          return false;
        },
        now,
      });
    await expect(call()).rejects.toThrow();
    // 记成回执的话，第二次会直接拿到一条缓存的失败观察（resolve）。现在它回到链上，由链照实说这一笔的状态。
    await expect(call()).rejects.toThrow();
    expect(rechecks).toBe(1);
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
