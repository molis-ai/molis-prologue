import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createToolCatalog,
  type ToolCallRequest,
  type ToolRegistration,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const BASE: ToolRegistration = {
  name: "writer",
  description: "writes",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "local_write",
  timeoutMs: 1000,
};

const CATALOG = new Map<string, ToolRegistration>([
  ["writer", BASE],
  ["reader", { ...BASE, name: "reader", effectKind: "read", idempotent: true }],
  ["runner", { ...BASE, name: "runner", effectKind: "external_send" }],
]);

const ask = (name: string, args: Record<string, unknown> = {}): ToolCallRequest => ({ name, args });

describe("批量工具按读写语义执行", () => {
  async function ready() {
    const runtime = await createRuntime({
      app: { appId: "prologue.harness", appVersion: "0.1.0" },
      host: createMemoryHost(),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    for (const one of CATALOG.values()) {
      runtime.tools.register(one);
    }
    return runtime;
  }
  it("waits for both in-flight reads before the next write, even across paths", async () => {
    const runtime = await ready();
    try {
      let release!: () => void, entered!: () => void;
      const barrier = new Promise<void>(resolve => { release = resolve; });
      const both = new Promise<void>(resolve => { entered = resolve; });
      const began: string[] = [];
      const done = runtime.createToolInvoker().invokeAll({
        requests: [ask("reader", { path: "a" }), ask("reader", { path: "b" }),
          ask("writer", { path: "c" }), ask("runner"), ask("reader", { path: "d" })],
        run: async ({ args, registration }) => {
          const name = registration.name + String(args.path ?? "");
          began.push(name);
          if (began.length === 2) entered();
          if (name === "readera" || name === "readerb") await barrier;
          return name;
        },
        recheck: () => true, now: await runtime.readClock(),
      });
      await both;
      expect([...began].sort()).toEqual(["readera", "readerb"]);
      release();
      expect((await done).map(item => item.text)).toEqual(["readera", "readerb", "writerc", "runner", "readerd"]);
      expect(began.slice(2)).toEqual(["writerc", "runner", "readerd"]);
    } finally { await runtime.shutdown(); }
  });

  it("一个调用失败，另一个的结果照样带回来", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const observed = await invoker.invokeAll({
      requests: [ask("writer", { path: "a" }), ask("writer", { path: "b" })],
      run: async ({ args }) => {
        if (args.path === "a") {
          throw new Error("this one blew up");
        }
        return "b did fine";
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed).toHaveLength(2);
    expect(observed[0]?.text).toContain("blew up");
    // **已经飞出去的照常收口。**
    expect(observed[1]?.text).toContain("b did fine");
  });

  it("一条失败不连坐：同一文件的写按原序一个个跑完，各自交回自己的结果", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const ran: string[] = [];
    let flying = 0;
    let most = 0;
    const observed = await invoker.invokeAll({
      // 三个写同一个文件：写是屏障，独占、按原序；第一个挂了，后两个照跑。
      requests: [
        ask("writer", { path: "same", n: 1 }),
        ask("writer", { path: "same", n: 2 }),
        ask("writer", { path: "same", n: 3 }),
      ],
      run: async ({ args }) => {
        flying += 1;
        most = Math.max(most, flying);
        ran.push(String(args.n));
        await new Promise((resolve) => setTimeout(resolve, 2));
        flying -= 1;
        if (args.n === 1) throw new Error("first one failed");
        return `wrote ${String(args.n)}`;
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(ran).toEqual(["1", "2", "3"]);
    // 写从不并排飞：同一把锁的两笔写不会一起落盘。
    expect(most).toBe(1);
    expect(observed.map((one) => one.text)).toEqual([expect.stringContaining("first one failed"), "wrote 2", "wrote 3"]);
    expect(observed.some((one) => one.text.includes("TOOL_NOT_DISPATCHED"))).toBe(false);
  });

  it("失败观察仍然是不可信数据，也不标截断", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const observed = await invoker.invokeAll({
      requests: [ask("writer", { path: "z" }), ask("writer", { path: "z" })],
      run: async () => {
        throw new Error("nope");
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    // 第二笔照跑、照样失败：失败观察仍带不可信标记，也不标截断——它不是「系统消息」。
    expect(observed[1]?.text).toContain("nope");
    expect(observed[1]?.untrusted).toBe(true);
    expect(observed[1]?.truncated).toBe(false);
  });

  it("都成功时各回各的结果", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const observed = await invoker.invokeAll({
      requests: [ask("writer", { path: "a" }), ask("writer", { path: "b" })],
      run: async () => "fine",
      recheck: () => true,
      now: await runtime.readClock(),
    });
    expect(observed.map((one) => one.text)).toEqual(["fine", "fine"]);
  });
});
