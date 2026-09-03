import { createNodeHost } from "../src/node.js";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type PrologueError,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

// 真实 Host 证据：真实进程、真实单调钟、真实能力表。
// 内存假 Host 只能证明状态机；这里证明的是「这台机器上真的如此」。
describe("真实 Node Host 的握手与时钟", () => {
  it("能力表诚实：有的报 present，没有的报 absent", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost() });
    // 没有 OS 级隔离——这是真的没有，而且我们不会假称有。
    expect(runtime.capabilities.sandbox).toBe("absent");
    // 落盘、写文件、跑命令现在都真的有了：能力表跟着实现走，不是写死的。
    for (const capability of ["storage", "workspace.write", "workspace.command"] as const) {
      expect(runtime.capabilities[capability], capability).toBe("present");
    }
    expect(runtime.capabilities["workspace.read"]).toBe("present");
    expect(runtime.capabilities.clock).toBe("present");
    await runtime.shutdown();
  });

  it("要沙箱就创建失败——这台 Host 真的没有 OS 隔离", async () => {
    let error: PrologueError | undefined;
    try {
      await createRuntime({ app: APP, host: createNodeHost(), require: ["sandbox"] });
    } catch (caught) {
      error = caught as PrologueError;
    }
    expect(error?.code).toBe("HOST_CAPABILITY_MISSING");
    expect(error?.safeMessage).toContain("sandbox is absent");
  });

  it("单调钟真的在走，且不是墙钟的复制品", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost() });
    const first = await runtime.readClock();
    await new Promise((resolve) => setTimeout(resolve, 25));
    const second = await runtime.readClock();

    // 单调钟必须真的前进；0 那种硬编码到这里就会被抓住。
    expect(second.monotonicMs).toBeGreaterThan(first.monotonicMs);
    expect(second.monotonicMs - first.monotonicMs).toBeGreaterThanOrEqual(20);

    // 墙钟要对得上真实时间，单调钟是进程内计时，两者不能互相冒充。
    expect(first.wallTimeMs).toBeGreaterThan(1_700_000_000_000);
    expect(first.monotonicMs).toBeLessThan(first.wallTimeMs);
    await runtime.shutdown();
  });

  it("身份由握手派生，App 传不进来", async () => {
    const runtime = await createRuntime({ app: APP, host: createNodeHost() });
    expect(runtime.identity.ownerSubjectId.length).toBeGreaterThan(0);
    expect(runtime.identity.runtimeInstanceId).toContain(String(process.pid));
    expect(runtime.identity.app).toEqual(APP);
    await runtime.shutdown();
  });
});
