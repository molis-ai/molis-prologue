import { describe, expect, it } from "vitest";
import { createRuntime, type PrologueError } from "../src/index.js";
import { createMemoryHost, createVirtualClock } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

describe("握手：协议版本", () => {
  it("major 对不上就失败，且不再发任何 Host 命令", async () => {
    // 上一代线协议：结构不一样，不能当「先用着」。2.x 的壳会悄悄丢掉 `stdin` / `envWithoutUserinfo`。
    for (const major of [1, 2, 3, 4]) {
      const host = createMemoryHost({ protocol: { major, minor: 0 } });
      const error = await failure(() => createRuntime({ app: APP, host }));
      expect(error.code).toBe("HOST_PROTOCOL_MISMATCH");
      expect(host.commandCount()).toBe(0);
    }
  });

  it("minor 往前走仍然可用——那正是 minor 的用处", async () => {
    const host = createMemoryHost({ protocol: { major: 5, minor: 7 } });
    const runtime = await createRuntime({ app: APP, host });
    expect(runtime.state).toBe("ready");
  });
});

describe("握手：能力表求交", () => {
  it("缺 App 要的能力就创建失败，且不再发任何 Host 命令", async () => {
    const host = createMemoryHost();
    const error = await failure(() => createRuntime({ app: APP, host, require: ["sandbox"] }));
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error.safeMessage).toContain("sandbox is absent");
    expect(host.commandCount()).toBe(0);
  });

  it("undetermined 按缺处理——探不出来的隔离不能当成已有", async () => {
    const host = createMemoryHost({ capabilities: { sandbox: "undetermined" } });
    const error = await failure(() => createRuntime({ app: APP, host, require: ["sandbox"] }));
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error.safeMessage).toContain("sandbox is undetermined");
  });

  it("unavailable 也按缺处理，且错误说清是哪一种状态", async () => {
    const host = createMemoryHost({ capabilities: { secrets: "unavailable" } });
    const error = await failure(() => createRuntime({ app: APP, host, require: ["secrets"] }));
    expect(error.safeMessage).toContain("secrets is unavailable");
  });

  it("时钟永远是必需的，App 不写也要核", async () => {
    const host = createMemoryHost({ capabilities: { clock: "absent" } });
    const error = await failure(() => createRuntime({ app: APP, host }));
    expect(error.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error.safeMessage).toContain("clock is absent");
  });

  it("要的能力都在就 ready，能力表原样可读", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host, require: ["secrets", "workspace.read"] });
    expect(runtime.state).toBe("ready");
    expect(runtime.capabilities.sandbox).toBe("absent");
    expect(runtime.capabilities["workspace.write"]).toBe("absent");
  });
});

describe("时钟", () => {
  it("拨快之后读数看到新值", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host });
    const before = await runtime.readClock();
    host.clock.advance(600_000);
    const after = await runtime.readClock();
    expect(after.monotonicMs - before.monotonicMs).toBe(600_000);
    expect(after.wallTimeMs - before.wallTimeMs).toBe(600_000);
  });

  it("单调钟只增不减", () => {
    const clock = createVirtualClock();
    const first = clock.read();
    clock.advance(1);
    expect(clock.read().monotonicMs).toBeGreaterThan(first.monotonicMs);
    expect(() => clock.advance(-1)).toThrow();
  });

  it("shutdown 之后不再放行时钟读数", async () => {
    const host = createMemoryHost();
    const runtime = await createRuntime({ app: APP, host });
    await runtime.shutdown();
    const error = await failure(() => runtime.readClock());
    expect(error.code).toBe("RUNTIME_NOT_READY");
  });
});
