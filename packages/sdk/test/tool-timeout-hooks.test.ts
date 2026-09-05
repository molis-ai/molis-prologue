import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError, type ToolRegistration } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const BASE: ToolRegistration = {
  name: "t",
  version: "1",
  description: "does a thing",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "mutate-local",
  timeoutMs: 40,
  idempotency: "none",
};

async function ready(over: Partial<ToolRegistration> = {}) {
  const runtime = await createRuntime({
    app: { appId: "prologue.harness", appVersion: "0.1.0" },
    host: createMemoryHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  runtime.tools.register({ ...BASE, ...over });
  return runtime;
}

/**
 * **登记的超时要真正掐死这一次调用。**
 *
 * 之前它只当审批的存活时间用——于是一个卡住的工具能把整个 Run 拖到
 * 天荒地老，而登记里那个数字看起来是生效的。
 */
describe("工具超时", () => {
  it("卡住的工具被掐掉，报 `TOOL_TIMEOUT`", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    let failure: PrologueError | undefined;
    const started = Date.now();
    try {
      await invoker.invoke({
        request: { name: "t", args: {} },
        // 永远不返回。
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      });
    } catch (caught) {
      failure = caught as PrologueError;
    }
    expect(failure?.code).toBe("TOOL_TIMEOUT");
    expect(failure?.safeMessage).toContain("40ms");
    // 真的按那个数掐的，不是等到别处某个更长的表。
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("超时算失败，不算它成功——不给模型一段空观察", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const observed = await invoker
      .invoke({
        request: { name: "t", args: {} },
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    // 当成成功会让模型收到一段空观察还以为做完了。
    expect(observed).toBeUndefined();
  });

  it("按时跑完的不受影响", async () => {
    const runtime = await ready({ timeoutMs: 1000 });
    const invoker = runtime.createToolInvoker();
    const observed = await invoker.invoke({
      request: { name: "t", args: {} },
      run: async () => "finished in time",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.text).toBe("finished in time");
  });
});

/**
 * **工具成功或失败之后钩子必响。**
 *
 * 只在成功那条路上响，等于让「记一笔审计」这类钩子在出错时静默丢掉
 * ——而出错那一次恰恰是最需要记下来的。
 */
describe("派出后钩子", () => {
  async function withHook(over: Partial<ToolRegistration> = {}) {
    const runtime = await ready(over);
    const fired: { event: string; ok: unknown }[] = [];
    runtime.hooks.register({
      id: "watch",
      event: "tool-after",
      timeoutMs: 100,
      handler: async (context) => {
        fired.push({ event: context.event, ok: (context.input as { ok?: unknown }).ok });
        return { kind: "allow" as const };
      },
    });
    return { runtime, fired };
  }

  it("成功之后响，而且标着成了", async () => {
    const { runtime, fired } = await withHook({ timeoutMs: 1000 });
    await runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => "fine",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(fired).toEqual([{ event: "tool-after", ok: true }]);
  });

  it("失败之后也响，标着没成", async () => {
    const { runtime, fired } = await withHook({ timeoutMs: 1000 });
    await runtime
      .createToolInvoker()
      .invoke({
        request: { name: "t", args: {} },
        run: async () => {
          throw new Error("it blew up");
        },
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    // **出错那一次恰恰是最需要记下来的。**
    expect(fired).toEqual([{ event: "tool-after", ok: false }]);
  });

  it("超时之后也响", async () => {
    const { runtime, fired } = await withHook();
    await runtime
      .createToolInvoker()
      .invoke({
        request: { name: "t", args: {} },
        run: () => new Promise<string>(() => {}),
        recheck: () => true,
        now: await runtime.readClock(),
      })
      .catch(() => undefined);
    expect(fired).toEqual([{ event: "tool-after", ok: false }]);
  });

  it("钩子自己挂了不改这一下的结果——它已经做完了", async () => {
    const runtime = await ready({ timeoutMs: 1000 });
    runtime.hooks.register({
      id: "broken",
      event: "tool-after",
      timeoutMs: 100,
      handler: async () => {
        throw new Error("hook is broken");
      },
    });
    const observed = await runtime.createToolInvoker().invoke({
      request: { name: "t", args: {} },
      run: async () => "already done",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    // 这一下已经做完了，钩子这时候说什么都收不回来。
    expect(observed.text).toBe("already done");
  });
});
