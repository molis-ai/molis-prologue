import { describe, expect, it } from "vitest";
import {
  createRuntime,
  prepareWire,
  REASONING_EFFORTS,
  type ModelParams,
  type PrologueError,
  type ProtocolAdapter,
  type ScenarioPack,
} from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

function waitDone(run: { subscribe: (fn: (event: { type: string }) => void) => void }): Promise<void> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
}

const ANTHROPIC_FRAMES = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
  'data: {"type":"message_stop"}\n',
];

async function startWith(
  params: ModelParams | undefined,
  protocol: "anthropic-compatible" | "openai-compatible",
  config?: { readonly model?: { readonly reasoningEffort?: (typeof REASONING_EFFORTS)[number] } },
) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true } }, probe);
  const runtime = await createRuntime({
    app: APP,
    host,
    network: { model: true },
    ...(config === undefined ? {} : { config }),
  });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("secret-value") },
  });
  const session = await runtime.sessions.create();
  const start = {
    protocol,
    endpoint: "https://example.com/v1",
    model: "m",
    credentialRef: written.ref,
    messages: [{ role: "user" as const, text: "hi" }],
    ...(params === undefined ? {} : { params }),
  };
  return { runtime, session, start, probe };
}

async function bodyOf(
  params: ModelParams | undefined,
  protocol: "anthropic-compatible" | "openai-compatible",
  config?: { readonly model?: { readonly reasoningEffort?: (typeof REASONING_EFFORTS)[number] } },
): Promise<Record<string, unknown>> {
  const { runtime, session, start, probe } = await startWith(params, protocol, config);
  const run = await session.startRun(start);
  await waitDone(run);
  expect(probe.prepareCount).toBe(1);
  await runtime.shutdown();
  return JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
}

describe("推理力度：一次调用的旋钮", () => {
  it("anthropic：档位进 output_config.effort，省略则不出现", async () => {
    const set = await bodyOf({ reasoningEffort: "xhigh" }, "anthropic-compatible");
    expect(set.output_config).toEqual({ effort: "xhigh" });
    const omitted = await bodyOf({}, "anthropic-compatible");
    expect("output_config" in omitted).toBe(false);
  });

  it("openai：档位是顶层 reasoning_effort，省略则不出现", async () => {
    const set = await bodyOf({ reasoningEffort: "low" }, "openai-compatible");
    expect(set.reasoning_effort).toBe("low");
    const omitted = await bodyOf(undefined, "openai-compatible");
    expect("reasoning_effort" in omitted).toBe(false);
  });

  it("和 thinking 是两个旋钮：同时给，两样都在请求体里", async () => {
    const body = await bodyOf({ thinking: "adaptive", reasoningEffort: "max" }, "anthropic-compatible");
    expect(body.thinking).toEqual({ type: "adaptive" });
    expect(body.output_config).toEqual({ effort: "max" });
  });

  it("闭集外的档位：发出前失败，出网次数为零，错误说得出是哪个旋钮", async () => {
    const { runtime, session, start, probe } = await startWith(
      { reasoningEffort: "ultra" as never },
      "openai-compatible",
    );
    const error = await failure(() => session.startRun(start));
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    expect(error.message).toContain("reasoningEffort");
    expect(probe.prepareCount ?? 0).toBe(0);
    await runtime.shutdown();
  });

  it("未声明支持的自带 adapter：设置后失败且不组体", () => {
    let built = 0;
    const adapter: ProtocolAdapter = {
      protocol: "gemmy-native",
      authScheme: "bearer",
      supports: ["temperature"],
      supportsPromptCache: false,
      extraHeaders: () => ({}),
      buildBody: () => {
        built += 1;
        return new Uint8Array(1);
      },
      createParser: (emit) => ({
        push: () => undefined,
        finish: () => emit({ type: "completed", stopReason: "end" }),
        fail: (error) => emit({ type: "failed", error }),
      }),
    };
    expect(() =>
      prepareWire(adapter, { model: "m", messages: [], params: { reasoningEffort: "high" } }, () => {}),
    ).toThrow(/reasoningEffort/);
    expect(built).toBe(0);
  });

  it("闭集公开出去，五档和两条线上的交集一致", () => {
    expect([...REASONING_EFFORTS]).toEqual(["low", "medium", "high", "xhigh", "max"]);
  });
});

describe("推理力度：默认档在 config.model，显式盖默认", () => {
  it("Runtime 配了默认档，没显式给的调用就带上它", async () => {
    const body = await bodyOf(undefined, "openai-compatible", { model: { reasoningEffort: "medium" } });
    expect(body.reasoning_effort).toBe("medium");
  });

  it("显式给的盖过默认档", async () => {
    const body = await bodyOf({ reasoningEffort: "high" }, "openai-compatible", {
      model: { reasoningEffort: "medium" },
    });
    expect(body.reasoning_effort).toBe("high");
  });

  it("默认档只补力度，不碰调用方自己拧的别的旋钮", async () => {
    const body = await bodyOf({ temperature: 0.2 }, "openai-compatible", {
      model: { reasoningEffort: "low" },
    });
    expect(body.temperature).toBe(0.2);
    expect(body.reasoning_effort).toBe("low");
  });

  it("配了默认档而装的 adapter 不支持：第一次调用就失败，不静默丢掉", async () => {
    const adapter: ProtocolAdapter = {
      protocol: "gemmy-native",
      authScheme: "bearer",
      supports: ["temperature"],
      supportsPromptCache: false,
      extraHeaders: () => ({}),
      buildBody: () => new Uint8Array(1),
      createParser: (emit) => ({
        push: () => undefined,
        finish: () => emit({ type: "completed", stopReason: "end" }),
        fail: (error) => emit({ type: "failed", error }),
      }),
    };
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost({ network: { model: true } }, probe);
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      config: { model: { reasoningEffort: "high" } },
      slots: { "model-protocol": { implementation: "gemmy", version: "1", impl: [adapter] } },
    });
    const written = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("secret-value") },
    });
    const session = await runtime.sessions.create();
    const error = await failure(() =>
      session.startRun({
        protocol: "gemmy-native",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "hi" }],
      }),
    );
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    expect(error.message).toContain("reasoningEffort");
    expect(probe.prepareCount ?? 0).toBe(0);
    await runtime.shutdown();
  });
});

function effortPack(effort: (typeof REASONING_EFFORTS)[number]): ScenarioPack {
  return {
    id: "acme.effort",
    version: "1.0.0",
    source: { kind: "app-embedded" },
    permissions: { tools: [], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [], executors: [] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: { model: { reasoningEffort: effort } },
    tools: [],
  };
}

async function agentRuntime(config?: {
  readonly model?: { readonly reasoningEffort?: (typeof REASONING_EFFORTS)[number] };
}) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      script: { frames: ANTHROPIC_FRAMES },
      files: { "a.ts": "export const a = 1;\n" },
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    ...(config === undefined ? {} : { config }),
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const start = (params?: ModelParams) => ({
    protocol: "anthropic-compatible" as const,
    endpoint: "https://api.anthropic.com/v1/messages",
    model: "m",
    credentialRef: cred.ref,
    messages: [{ role: "user" as const, text: "hi" }],
    ...(params === undefined ? {} : { params }),
  });
  return { runtime, probe, rootRef: grant.ref, start };
}

describe("推理力度：Agent 那条路与场景包那一层", () => {
  it("Agent 公开入口接受 reasoningEffort，且写进实际请求体", async () => {
    const { runtime, probe, rootRef, start } = await agentRuntime();
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start: start({ reasoningEffort: "xhigh" }),
      agent: { idempotencyKey: "effort-agent-1", mode: "plan" },
    });
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.output_config).toEqual({ effort: "xhigh" });
    await runtime.shutdown();
  });

  it("场景包的 config.model.reasoningEffort 作为一层：Agent 那条路拿到它", async () => {
    const { runtime, probe, rootRef, start } = await agentRuntime();
    const session = await runtime.sessions.create({ pack: effortPack("low"), executors: {} });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start: start(),
      agent: { idempotencyKey: "effort-pack-1", mode: "plan" },
    });
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.output_config).toEqual({ effort: "low" });
    await runtime.shutdown();
  });

  it("场景包那一层同样管纯模型调用：装了包的会话直接 startRun 也带默认档", async () => {
    const { runtime, probe, start } = await agentRuntime();
    const session = await runtime.sessions.create({ pack: effortPack("low"), executors: {} });
    const run = await session.startRun(start());
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.output_config).toEqual({ effort: "low" });
    await runtime.shutdown();
  });

  it("App 显式 config 压得住包，包压得住模块默认", async () => {
    const { runtime, probe, rootRef, start } = await agentRuntime({ model: { reasoningEffort: "high" } });
    const session = await runtime.sessions.create({ pack: effortPack("low"), executors: {} });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start: start(),
      agent: { idempotencyKey: "effort-pack-2", mode: "plan" },
    });
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.output_config).toEqual({ effort: "high" });
    await runtime.shutdown();
  });

  it("这一次显式给的，盖过包和 App 两层", async () => {
    const { runtime, probe, rootRef, start } = await agentRuntime({ model: { reasoningEffort: "high" } });
    const session = await runtime.sessions.create({ pack: effortPack("low"), executors: {} });
    const { run } = await runtime.startAgentRun({
      session,
      rootRef,
      start: start({ reasoningEffort: "medium" }),
      agent: { idempotencyKey: "effort-pack-3", mode: "plan" },
    });
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.output_config).toEqual({ effort: "medium" });
    await runtime.shutdown();
  });
});
