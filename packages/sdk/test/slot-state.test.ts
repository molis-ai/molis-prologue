import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntime, type Guardrail, type ModelEvent } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const RAIL: Guardrail = {
  name: "always-trips",
  check: async () => ({ tripped: true, why: "this rail ran" }),
};

async function run(slot: Record<string, unknown>) {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({ script: { turns: [says("hi")] }, files: {} } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    slots: slot as never,
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "go" }],
    },
    agent: { idempotencyKey: `s-${Math.random()}`.replace(".", "-"), mode: "plan" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((e) => {
      seen.push(e);
      if (e.type === "completed" || e.type === "failed" || e.type === "cancelled" || e.type === "tripped") resolve();
    });
  });
  return { runtime, seen };
}

describe("槽状态和真正跑的东西对得上吗", () => {
  it("装了就跑（对照组）", async () => {
    const { seen } = await run({ guardrail: { implementation: "t", version: "1", impl: [RAIL] } });
    expect(seen.some((e) => e.type === "tripped")).toBe(true);
  }, 20_000);

  it("**App 明确关掉的槽，不该还在跑**", async () => {
    const { runtime, seen } = await run({
      guardrail: { implementation: "t", version: "1", disabled: true, impl: [RAIL] },
    });
    expect(runtime.assembly.slots.guardrail.state).toBe("disabled");
    expect(seen.some((e) => e.type === "tripped")).toBe(false);
  }, 20_000);

  it("**Host 能力不在、槽报 unavailable 时，不该还在跑**", async () => {
    const { runtime, seen } = await run({
      guardrail: { implementation: "t", version: "1", requires: ["no-such-capability"], impl: [RAIL] },
    });
    expect(runtime.assembly.slots.guardrail.state).toBe("unavailable");
    expect(seen.some((e) => e.type === "tripped")).toBe(false);
  }, 20_000);

  it("**退到回退时，跑的是回退那一份**，不是主实现", async () => {
    /*
     * 回执报的是回退的名字和版本。这时还去跑主实现，就成了「挂着回退
     * 的牌子跑主实现」——事后按回执追，根本追不到真正跑的那一段。
     */
    const { runtime, seen } = await run({
      guardrail: {
        implementation: "primary",
        version: "1",
        requires: ["no-such-capability"],
        impl: [RAIL],
        fallback: { implementation: "backup", version: "1", impl: [] },
      },
    });
    expect(runtime.assembly.slots.guardrail.state).toBe("ready");
    expect(runtime.assembly.slots.guardrail.implementation).toBe("backup");
    expect(runtime.assembly.slots.guardrail.usedFallback).toBe(true);
    // 回退那一份是空名单，所以不该有任何绊停。
    expect(seen.some((e) => e.type === "tripped")).toBe(false);
  }, 20_000);
});

/*
 * App 显式关掉一槽：挂着的实现一次都不调，用到它的那一步照实报不可用，不回落到内置。
 */
describe("显式关掉的槽：零调用，照实报不可用", () => {
  const boot = (slots: Record<string, unknown>, host?: ReturnType<typeof createNodeHost>) =>
    createRuntime({
      app: APP,
      host: host ?? createMemoryHost({ script: { turns: [says("hi")] }, files: {} } as never),
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
      slots: slots as never,
    });

  it("tool-executor：带工作区开跑在入口失败，执行器零调用", async () => {
    let calls = 0;
    const runtime = await boot({
      "tool-executor": { implementation: "mine", version: "1", disabled: true, impl: async () => { calls += 1; return "x"; } },
    });
    expect(runtime.assembly.slots["tool-executor"].state).toBe("disabled");
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    await expect(
      runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: grant.ref,
        start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "go" }] },
        agent: { idempotencyKey: "disabled-executor", mode: "build" },
      }),
    ).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect(calls).toBe(0);
    await runtime.shutdown();
  });

  it("document-parser：解析报不可用，解析器零调用", async () => {
    // 真读得到文件的 Host：不然没走到解析器那一步，零调用就不说明什么。
    const project = mkdtempSync(join(tmpdir(), "slot-parse-"));
    const store = mkdtempSync(join(tmpdir(), "slot-parse-store-"));
    writeFileSync(join(project, "report.pdf"), "%PDF-1.4\n");
    let calls = 0;
    const runtime = await boot({
      "document-parser": {
        implementation: "mine",
        version: "1",
        disabled: true,
        impl: [{ mediaTypes: ["application/pdf"], parse: async () => { calls += 1; return { text: "x" }; } }],
      },
    }, createNodeHost({ storageRoot: store }));
    expect(runtime.assembly.slots["document-parser"].state).toBe("disabled");
    const grant = await runtime.workspace.authorize({ path: project });
    await expect(runtime.parseDocument({ rootRef: grant.ref, path: "report.pdf" })).rejects.toMatchObject({
      code: "RESOURCE_PARSER_UNAVAILABLE",
    });
    expect(calls).toBe(0);
    await runtime.shutdown();
    for (const dir of [project, store]) rmSync(dir, { recursive: true, force: true });
  });

  it("exporter：一跑完整走完，导出器零调用", async () => {
    let calls = 0;
    const runtime = await boot({
      exporter: { implementation: "mine", version: "1", disabled: true, impl: { export: () => { calls += 1; } } },
    });
    expect(runtime.assembly.slots.exporter.state).toBe("disabled");
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run: started } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: "https://api.example.com/v1/chat/completions", model: "m", credentialRef: cred.ref, messages: [{ role: "user", text: "go" }] },
      agent: { idempotencyKey: "disabled-exporter", mode: "build" },
    });
    const end = await new Promise<ModelEvent>((resolve) => {
      started.subscribe((e) => {
        if (e.type === "completed" || e.type === "failed" || e.type === "cancelled") resolve(e);
      });
    });
    expect(end.type).toBe("completed");
    await runtime.shutdown();
    expect(calls).toBe(0);
  });
});

describe("App 填不了的那几槽", () => {
  it("**声明 `host` 当场失败**，而不是给一个关不掉的开关", async () => {
    /*
     * Host 是 `createRuntime({ host })` 传进来的，不从槽里取。放它进来
     * 就多了一个「配了没反应」的开关：App 写下 `disabled: true`，回执
     * 照实报「已关闭」，而每一次读盘、每一次出网仍然走那个 Host。
     *
     * TypeScript 那一侧 `SlotInput` 已经没有 `host` 这个位子（编译期
     * 就红）；这条测的是**运行期那道门**——JS 调用方绕得过类型。
     */
    await expect(
      run({ host: { implementation: "x", version: "1", disabled: true } }),
    ).rejects.toThrow(/filled in by assembly/);
  }, 20_000);

  it("装配根自己填的那一行还在——回执要说清现在装了什么", async () => {
    const { runtime } = await run({});
    expect(runtime.assembly.slots.host.state).toBe("ready");
  }, 20_000);
});
