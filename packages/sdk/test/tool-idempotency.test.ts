import { describe, expect, it } from "vitest";
import { createRuntime, type ToolRegistration } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const BASE: ToolRegistration = {
  name: "t",
  version: "1",
  description: "does a thing",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "mutate-local",
  timeoutMs: 1000,
  idempotency: "none",
};

async function ready(idempotency: ToolRegistration["idempotency"]) {
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: createMemoryHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  runtime.tools.register({ ...BASE, idempotency });
  const invoker = runtime.createToolInvoker();
  const ran: string[] = [];
  const now = await runtime.readClock();
  const call = (args: Record<string, unknown> = {}, idempotencyKey?: string) =>
    invoker.invoke({
      request: { name: "t", args, ...(idempotencyKey === undefined ? {} : { idempotencyKey }) },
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
 * 幂等**按声明的档位**分。三档混成一个的话，`none` 的工具连第二次
 * 都调不了：两次参数一样就算出同一个指纹，第二次撞派出栅栏。
 */
describe("幂等回放", () => {
  it("`pure`：同参数再来只回原回执，不重跑", async () => {
    const { call, ran } = await ready("pure");
    const first = await call({ x: 1 });
    const again = await call({ x: 1 });
    expect(again.text).toBe(first.text);
    // **只跑了一次。**
    expect(ran).toHaveLength(1);
  });

  it("`pure`：换了参数就是另一笔", async () => {
    const { call, ran } = await ready("pure");
    await call({ x: 1 });
    await call({ x: 2 });
    expect(ran).toHaveLength(2);
  });

  it("`caller-key`：同一把钥匙回原回执", async () => {
    const { call, ran } = await ready("caller-key");
    const first = await call({ x: 1 }, "k1");
    const again = await call({ x: 1 }, "k1");
    expect(again.text).toBe(first.text);
    expect(ran).toHaveLength(1);
  });

  it("`caller-key`：换钥匙就是另一笔，哪怕参数一样", async () => {
    const { call, ran } = await ready("caller-key");
    await call({ x: 1 }, "k1");
    await call({ x: 1 }, "k2");
    expect(ran).toHaveLength(2);
  });

  it("`caller-key`：没给钥匙就没有回放——**不拿参数替他编一把**", async () => {
    const { call, ran } = await ready("caller-key");
    await call({ x: 1 });
    await call({ x: 1 });
    expect(ran).toHaveLength(2);
  });

  it("`none`：每次都是新的一笔，参数一样也照跑", async () => {
    const { call, ran } = await ready("none");
    await call({ x: 1 });
    await call({ x: 1 });
    await call({ x: 1 });
    // **三次都跑了。** 混成一档的话第二次就撞派出栅栏了。
    expect(ran).toHaveLength(3);
  });

  it("失败也是终态，也回原回执——不重跑", async () => {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    runtime.tools.register({ ...BASE, idempotency: "pure" });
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
