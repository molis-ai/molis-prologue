import { describe, expect, it } from "vitest";
import {
  createRuntime,
  createToolCatalog,
  intoWaves,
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
  lockOn: ["path"],
};

const CATALOG = new Map<string, ToolRegistration>([
  ["writer", BASE],
  ["reader", { ...BASE, name: "reader", effectKind: "read", idempotent: true, lockOn: [] }],
  ["runner", { ...BASE, name: "runner", effectKind: "external_send", lockOn: ["*"] }],
]);
const lookup = (name: string) => CATALOG.get(name);

const ask = (name: string, args: Record<string, unknown> = {}): ToolCallRequest => ({ name, args });

function shape(waves: readonly (readonly ToolCallRequest[])[]): readonly string[][] {
  return waves.map((wave) => wave.map((one) => `${one.name}:${String(one.args.path ?? "")}`));
}

/**
 * 同一把锁的两个调用**不能同波**。
 *
 * 单一写主人是笼子，不是调度器的偏好——写同一个文件的两个调用一起
 * 飞出去，谁后写谁赢就成了运气。
 */
describe("按锁键切波", () => {
  it("写不同文件可以同波", () => {
    const waves = intoWaves([ask("writer", { path: "a" }), ask("writer", { path: "b" })], lookup);
    expect(shape(waves)).toEqual([["writer:a", "writer:b"]]);
  });

  it("写同一个文件必须分波", () => {
    const waves = intoWaves([ask("writer", { path: "a" }), ask("writer", { path: "a" })], lookup);
    expect(shape(waves)).toEqual([["writer:a"], ["writer:a"]]);
  });

  it("不锁的一律进第一波", () => {
    const waves = intoWaves(
      [ask("writer", { path: "a" }), ask("reader", { path: "a" }), ask("writer", { path: "a" })],
      lookup,
    );
    // 读不锁，所以它和第一个写同波；第二个写撞锁，排到第二波。
    expect(shape(waves)).toEqual([["writer:a", "reader:a"], ["writer:a"]]);
  });

  it("锁整个工作区的不和别的锁同波", () => {
    const waves = intoWaves(
      [ask("runner"), ask("writer", { path: "a" }), ask("runner")],
      lookup,
    );
    // `*` 锁整个工作区，不与任何其他锁同波。
    expect(waves).toHaveLength(3);
    expect(waves[0]?.map((one) => one.name)).toEqual(["runner"]);
    expect(waves[1]?.map((one) => one.name)).toEqual(["writer"]);
    expect(waves[2]?.map((one) => one.name)).toEqual(["runner"]);
  });

  it("排开的顺序是模型请求的顺序，不是我们挑的", () => {
    const waves = intoWaves(
      [ask("writer", { path: "x" }), ask("writer", { path: "x" }), ask("writer", { path: "x" })],
      lookup,
    );
    expect(waves.map((w) => w.length)).toEqual([1, 1, 1]);
  });

  it("目录里没有的按不锁算——**不猜它锁什么**", () => {
    const waves = intoWaves([ask("unknown"), ask("unknown")], lookup);
    expect(waves).toHaveLength(1);
  });
});

/**
 * **`invokeAll` 一条失败不连坐**（113-7 `T-04`）。
 *
 * 写是独占的屏障、按原序一个个跑；一条普通失败只是那一条的失败观察，后面的照跑。
 * 结果未知（要对账）之后才不再开新的写——见 `tool-concurrency.test.ts`。
 */
describe("一条失败不连坐", () => {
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

  it("同波里一个挂了，另一个的结果照样带回来", async () => {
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

  it("一条失败不连坐：同一把锁的写按原序一个个跑完，各自交回自己的结果", async () => {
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
