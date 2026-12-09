import { describe, expect, it } from "vitest";
import {
  createRuntime,
  prepareWire,
  REASONING_EFFORTS,
  type ModelEvent,
  type ModelParams,
  type PrologueError,
  type ProtocolAdapter,
  type ScenarioPack,
} from "../src/index.js";
import { buildAnthropicCompatibleBody, createAnthropicCompatibleParser } from "../src/model/plugin/anthropic-compatible.js";
import { buildOpenAICompatibleBody, createOpenAICompatibleParser } from "../src/model/plugin/openai-compatible.js";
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
  config?: { readonly model?: { readonly reasoningEffort?: (typeof REASONING_EFFORTS)[number]; readonly maxOutputTokens?: number } },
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
  config?: { readonly model?: { readonly reasoningEffort?: (typeof REASONING_EFFORTS)[number]; readonly maxOutputTokens?: number } },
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

  it("config.model.maxOutputTokens 是输出上限的默认档：Anthropic 线发它，按次显式给的盖它，写坏的当没配", async () => {
    expect((await bodyOf(undefined, "anthropic-compatible", { model: { maxOutputTokens: 8192 } })).max_tokens).toBe(8192);
    expect((await bodyOf({ maxOutputTokens: 1000 }, "anthropic-compatible", { model: { maxOutputTokens: 8192 } })).max_tokens).toBe(1000);
    expect((await bodyOf(undefined, "anthropic-compatible", { model: { maxOutputTokens: 0 } })).max_tokens).toBe(4096);
    expect((await bodyOf(undefined, "openai-compatible", { model: { maxOutputTokens: 2048 } })).max_tokens).toBe(2048);
    expect("max_tokens" in (await bodyOf(undefined, "openai-compatible"))).toBe(false);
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

  it("配了默认档而目标协议不认这个旋钮：默认档不带过去，照常发出；显式给的仍发出前失败", async () => {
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
    const target = {
      protocol: "gemmy-native",
      endpoint: "https://example.com/v1",
      model: "m",
      credentialRef: written.ref,
      messages: [{ role: "user" as const, text: "hi" }],
    };
    const run = await session.startRun(target);
    await waitDone(run);
    expect(probe.prepareCount).toBe(1);
    const error = await failure(() => session.startRun({ ...target, params: { reasoningEffort: "high" } }));
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    expect(error.message).toContain("reasoningEffort");
    expect(probe.prepareCount).toBe(1);
    await runtime.shutdown();
  });
});

function effortPack(effort: (typeof REASONING_EFFORTS)[number]): ScenarioPack {
  return {
    id: "acme.effort",
    permissions: { tools: [], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [] },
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

const decodeBody = (bytes: Uint8Array): Record<string, unknown> =>
  JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
const hi = [{ role: "user" as const, text: "hi" }];

describe("推理模型族的协议参数（BLIND-19）", () => {
  it("openai：o1/o3/o4/gpt-5 族发 max_completion_tokens，别的模型仍是 max_tokens", () => {
    for (const model of ["o1", "o3-mini", "o4-mini", "gpt-5", "gpt-5.1", "openai/o3"]) {
      const body = decodeBody(buildOpenAICompatibleBody({ model, messages: hi, params: { maxOutputTokens: 900 } }));
      expect(body.max_completion_tokens, model).toBe(900);
      expect(body.max_tokens, model).toBeUndefined();
    }
    for (const model of ["gpt-4o", "deepseek-chat", "o1x", "m"]) {
      const body = decodeBody(buildOpenAICompatibleBody({ model, messages: hi, params: { maxOutputTokens: 900 } }));
      expect(body.max_tokens, model).toBe(900);
      expect(body.max_completion_tokens, model).toBeUndefined();
    }
  });

  it("openai：推理族无论是否开力度一律剥掉 temperature；非推理族照发（CE-17）", () => {
    const strip = decodeBody(buildOpenAICompatibleBody({ model: "o3", messages: hi, params: { temperature: 0.2, reasoningEffort: "high" } }));
    expect(strip.temperature).toBeUndefined();
    expect(strip.reasoning_effort).toBe("high");
    const stripNoEffort = decodeBody(buildOpenAICompatibleBody({ model: "o3", messages: hi, params: { temperature: 0.2 } }));
    expect(stripNoEffort.temperature).toBeUndefined();
    const other = decodeBody(buildOpenAICompatibleBody({ model: "qwen3", messages: hi, params: { temperature: 0.2, reasoningEffort: "low" } }));
    expect(other.temperature).toBe(0.2);
  });

  it("openai：解析 OpenRouter 的 reasoning_details；字符串字段同时在时不读双份；只有加密推理不报 unknown", () => {
    const events: ModelEvent[] = [];
    const parser = createOpenAICompatibleParser((event) => events.push(event));
    parser.push('data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.text","text":"think "},{"type":"reasoning.summary","summary":"sum"},{"type":"reasoning.encrypted","data":"opaque"}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{"reasoning":"dup","reasoning_details":[{"type":"reasoning.text","text":"dup"}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.encrypted","data":"opaque"}]}}]}\n');
    // 空的 `reasoning` 不挡住数组里的正文。
    parser.push('data: {"choices":[{"delta":{"reasoning":"","reasoning_details":[{"type":"reasoning.text","text":"from details"}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n');
    parser.finish("completed");
    expect(events.filter((one) => one.type === "reasoning-delta")).toEqual([
      { type: "reasoning-delta", text: "think sum" },
      { type: "reasoning-delta", text: "dup" },
      { type: "reasoning-delta", text: "from details" },
    ]);
    expect(events.some((one) => one.type === "unknown")).toBe(false);
  });

  it("anthropic：{ type: enabled, budgetTokens } 发 budget_tokens，并让 max_tokens 严格大于预算", () => {
    const roomy = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: { type: "enabled", budgetTokens: 2048 }, maxOutputTokens: 8000 } }));
    expect(roomy.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });
    expect(roomy.max_tokens).toBe(8000);
    // 上限不大于预算：不越过调用方给的上限，把预算压到上限 - 1。
    const tight = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: { type: "enabled", budgetTokens: 4000 }, maxOutputTokens: 3000 } }));
    expect(tight.thinking).toEqual({ type: "enabled", budget_tokens: 2999 });
    expect(tight.max_tokens).toBe(3000);
    // 上限本身不超过下限：预算停在 1024，`max_tokens` 只提到最小合法值 1025。
    const floor = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: { type: "enabled", budgetTokens: 4000 }, maxOutputTokens: 1000 } }));
    expect(floor.thinking).toEqual({ type: "enabled", budget_tokens: 1024 });
    expect(floor.max_tokens).toBe(1025);
    // 没给上限：预算之上再加默认上限。
    const unset = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: { type: "enabled", budgetTokens: 10_000 } } }));
    expect(unset.max_tokens as number).toBeGreaterThan(10_000);
    // 低于对方下限的预算夹到 1024。
    const low = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: { type: "enabled", budgetTokens: 10 } } }));
    expect(low.thinking).toEqual({ type: "enabled", budget_tokens: 1024 });
    expect(low.max_tokens as number).toBeGreaterThan(1024);
  });

  it("anthropic：开了思考（enabled / adaptive）剥掉 temperature；disabled 照发", () => {
    for (const thinking of [{ type: "enabled" as const, budgetTokens: 2048 }, "adaptive" as const]) {
      const body = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking, temperature: 0.3 } }));
      expect(body.temperature).toBeUndefined();
    }
    const off = decodeBody(buildAnthropicCompatibleBody({ model: "claude", messages: hi, params: { thinking: "disabled", temperature: 0.3 } }));
    expect(off.temperature).toBe(0.3);
    expect(off.thinking).toEqual({ type: "disabled" });
  });

  it("anthropic 公开入口收 budgetTokens；不是正整数的预算发出前失败、出网为零", async () => {
    const body = await bodyOf({ thinking: { type: "enabled", budgetTokens: 3000 } }, "anthropic-compatible");
    expect(body.thinking).toEqual({ type: "enabled", budget_tokens: 3000 });
    const { runtime, session, start, probe } = await startWith(
      { thinking: { type: "enabled", budgetTokens: 0 } },
      "anthropic-compatible",
    );
    const error = await failure(() => session.startRun(start));
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    expect(probe.prepareCount ?? 0).toBe(0);
    await runtime.shutdown();
  });
});

describe("流里的错误帧同源归类（D-36）", () => {
  it("openai / anthropic 错误帧只交闭集 providerReason，原文不进消息", () => {
    const openai: ModelEvent[] = [];
    const parserA = createOpenAICompatibleParser((event) => openai.push(event));
    parserA.push(`data: ${JSON.stringify({ error: { message: "This model's maximum context length is 8192 tokens; req-PRIVATE-123", code: "context_length_exceeded" } })}\n`);
    const anthropic: ModelEvent[] = [];
    const parserB = createAnthropicCompatibleParser((event) => anthropic.push(event));
    parserB.push(`data: ${JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "prompt is too long: 210000 tokens; req-PRIVATE-456" } })}\n`);
    for (const events of [openai, anthropic]) {
      const failed = events.find((one) => one.type === "failed");
      expect(failed?.type).toBe("failed");
      const error = (failed as { error: PrologueError }).error;
      expect(error.code).toBe("MODEL_HTTP_ERROR");
      expect(error.providerReason).toBe("context-overflow");
      expect(error.safeMessage).not.toContain("PRIVATE");
      expect(error.safeMessage).not.toContain("too long");
    }
  });
});
