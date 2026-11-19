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
  version: "1",
  description: "writes",
  parameters: { type: "object", properties: {}, additionalProperties: true },
  effectKind: "mutate-local",
  timeoutMs: 1000,
  idempotency: "none",
  lockOn: ["path"],
};

const CATALOG = new Map<string, ToolRegistration>([
  ["writer", BASE],
  ["reader", { ...BASE, name: "reader", effectKind: "safe-read", idempotency: "pure", lockOn: [] }],
  ["runner", { ...BASE, name: "runner", effectKind: "mutate-external", lockOn: ["*"] }],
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
 * **一个失败只取消还没派出的兄弟。**
 *
 * 已经飞出去的照常收口——它们的副作用已经发生了，装作没发生比失败更糟。
 */
describe("兄弟取消", () => {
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

  it("后面几波一个都不发，但给占位说明", async () => {
    const runtime = await ready();
    const invoker = runtime.createToolInvoker();
    const ran: string[] = [];
    const observed = await invoker.invokeAll({
      // 三个写同一个文件 → 三波。第一波挂了，后两波不该发。
      requests: [
        ask("writer", { path: "same" }),
        ask("writer", { path: "same" }),
        ask("writer", { path: "same" }),
      ],
      run: async ({ args }) => {
        ran.push(String(args.path));
        throw new Error("first wave failed");
      },
      recheck: () => true,
      now: await runtime.readClock(),
    });
    // **只跑了一次。**
    expect(ran).toHaveLength(1);
    expect(observed).toHaveLength(3);
    expect(observed[0]?.text).toContain("first wave failed");
    // 后两个有话说——不然续跑会对着两个悬空的工具请求说话。
    expect(observed[1]?.text).toContain("TOOL_NOT_DISPATCHED");
    expect(observed[2]?.text).toContain("TOOL_NOT_DISPATCHED");
    expect(observed[1]?.text).toContain("Nothing ran");
  });

  it("占位观察仍然是不可信数据", async () => {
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
    // 截断标记和不可信标记都要在——占位不是「系统消息」。
    expect(observed[1]?.untrusted).toBe(true);
    expect(observed[1]?.truncated).toBe(false);
  });

  it("都成功时一个占位都没有", async () => {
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
