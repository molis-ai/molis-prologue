import { testNodeHost } from "./support/node-host.js";
import { describe, expect, it } from "vitest";
import {
  createRuntime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

// 真实 Host 证据：真实进程、真实单调钟、真实能力表。
// 内存假 Host 只能证明状态机；这里证明的是「这台机器上真的如此」。
describe("真实 Node Host 的握手与时钟", () => {
  it("能力表诚实：有的报 present，没有的报 absent", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost() });
    expect(["present", "absent"]).toContain(runtime.capabilities.sandbox);
    // 落盘、写文件、跑命令现在都真的有了：能力表跟着实现走，不是写死的。
    for (const capability of ["storage", "workspace.write", "workspace.command"] as const) {
      expect(runtime.capabilities[capability], capability).toBe("present");
    }
    expect(runtime.capabilities["workspace.read"]).toBe("present");
    expect(runtime.capabilities.clock).toBe("present");
    await runtime.shutdown();
  });

  it("硬要求跟随本机探测，缺失放行不能伪造隔离能力", async () => {
    const host = testNodeHost({ sandboxUnavailable: "user-approved" });
    const actual = (await host.handshake({ app: APP })).manifest.capabilities.sandbox;
    const opening = createRuntime({ app: APP, host, require: ["sandbox"] });
    if (actual === "present") {
      const runtime = await opening;
      expect(runtime.capabilityReport.effective).toContain("sandbox");
      await runtime.shutdown();
    } else {
      await expect(opening).rejects.toMatchObject({ code: "HOST_CAPABILITY_MISSING", safeMessage: expect.stringContaining("sandbox is absent") });
    }
  });

  it("单调钟真的在走，且不是墙钟的复制品", async () => {
    const runtime = await createRuntime({ app: APP, host: testNodeHost() });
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
    const runtime = await createRuntime({ app: APP, host: testNodeHost() });
    expect(runtime.identity.ownerSubjectId.length).toBeGreaterThan(0);
    expect(runtime.identity.runtimeInstanceId).toContain(String(process.pid));
    expect(runtime.identity.app).toEqual(APP);
    await runtime.shutdown();
  });
});
