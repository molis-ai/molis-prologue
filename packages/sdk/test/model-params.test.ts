import { describe, expect, it } from "vitest";
import { ALL_KNOBS, createAdapterRegistry, createRuntime, listBuiltInProtocols, prepareWire, type ModelEvent, type ModelParams, type PrologueError, type ProtocolAdapter } from "../src/index.js";
import { assertParamsSupported } from "../src/model/core/index.js";
import { createAnthropicCompatibleParser } from "../src/model/plugin/anthropic-compatible.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const waitEnd = (run: { subscribe: (fn: (event: ModelEvent) => void) => () => void }) =>
  new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
    });
  });

async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await run();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected this to fail.");
}

async function startWith(params: ModelParams, protocol: "anthropic-compatible" | "openai-compatible") {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({ network: { model: true } }, probe);
  const runtime = await createRuntime({ app: APP, host, network: { model: true } });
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
    params,
  };
  return { runtime, session, start, probe };
}

describe("不支持的参数不会被默默丢掉", () => {
  it("Anthropic 拒绝 Chat 专用的推理回传，零出网", async () => {
    const { runtime, session, start, probe } = await startWith({ reasoningReplay: true }, "anthropic-compatible");
    try {
      const error = await failure(() => session.startRun(start));
      expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
      expect(probe.prepareCount ?? 0).toBe(0);
      expect(error.message).toContain("reasoningReplay");
    } finally { await runtime.shutdown(); }
  });

  it("openai 支持的采样与输出上限真的写进请求体", async () => {
    const { session, start, probe } = await startWith(
      { parallelToolCalls: false, temperature: 0.1, maxOutputTokens: 64 },
      "openai-compatible",
    );
    const run = await session.startRun(start);
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    expect(probe.prepareCount).toBe(1);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    // 拧了就得在线上看得见。收下不用等于骗人。
    expect(body.temperature).toBe(0.1);
    expect(body.max_tokens).toBe(64);
  });

  it("anthropic 线支持的旋钮照样写进请求体", async () => {
    const { session, start, probe } = await startWith(
      { temperature: 0.3, maxOutputTokens: 128 },
      "anthropic-compatible",
    );
    const run = await session.startRun(start);
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.temperature).toBe(0.3);
    expect(body.max_tokens).toBe(128);
  });

  it("没拧的旋钮不出现在请求体里——「没给」不是「给了个默认值」", async () => {
    const { session, start, probe } = await startWith({}, "openai-compatible");
    const run = await session.startRun(start);
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect("temperature" in body).toBe(false);
    expect("parallel_tool_calls" in body).toBe(false);
  });
});

describe("协议名单", () => {
  const fake = (protocol: string): ProtocolAdapter =>
    ({
      protocol,
      authScheme: "bearer",
      supports: [],
      extraHeaders: () => ({}),
      buildBody: () => new Uint8Array(0),
      createParser: () => ({ push: () => {}, close: () => {} }),
    }) as unknown as ProtocolAdapter;

  it("两份实现抢同一个协议名就失败——取到哪份不能看装配顺序", () => {
    expect(() => createAdapterRegistry([fake("openai-compatible"), fake("openai-compatible")])).toThrow(
      /both claim the protocol/,
    );
  });

  it("没装配的协议名失败，不回落到「差不多的」那个", () => {
    const select = createAdapterRegistry([fake("openai-compatible")]);
    let code: string | undefined;
    try {
      select("anthropic-compatible");
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("MODEL_PROTOCOL_UNSUPPORTED");
  });

  it("旋钮是闭集：adapter 声明不出名单以外的东西", () => {
    // 这条守的是「加旋钮必须改闭集」，不是运行时行为。
    expect([...ALL_KNOBS].sort()).toEqual([
      "compactThresholdTokens",
      "dynamicSystem",
      "includeUsage",
      "maxOutputTokens",
      "parallelToolCalls",
      "reasoningEffort",
      "reasoningReplay",
      "reasoningSummary",
      "structuredOutput",
      "temperature",
      // 显式思考档。**没声明就是不支持**，不按模型名或地址自动开。
      "thinking",
      "thinkingOff",
      "toolChoice",
    ]);
  });
});

describe("OpenAI 兼容线 opt-in stream_options.include_usage", () => {
  it("默认不发 stream_options 也不发 prompt_cache_key，supportsPromptCache 保持 false", async () => {
    const { runtime, session, start, probe } = await startWith({}, "openai-compatible");
    try {
      const run = await session.startRun(start);
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed") resolve();
        });
      });
      const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
      expect("stream_options" in body).toBe(false);
      expect("prompt_cache_key" in body).toBe(false);
      expect(listBuiltInProtocols().find((p) => p.protocol === "openai-compatible")?.supportsPromptCache).toBe(
        false,
      );
    } finally {
      await runtime.shutdown();
    }
  });

  it("显式传入 includeUsage: true 时仅写 stream_options.include_usage，不发 prompt_cache_key", async () => {
    const { runtime, session, start, probe } = await startWith({ includeUsage: true }, "openai-compatible");
    try {
      const run = await session.startRun(start);
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed") resolve();
        });
      });
      const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
      expect(body.stream_options).toEqual({ include_usage: true });
      expect("prompt_cache_key" in body).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("anthropic 线显式传入 includeUsage 时发出前失败且出网次数为零", async () => {
    const { runtime, session, start, probe } = await startWith({ includeUsage: true }, "anthropic-compatible");
    try {
      const error = await failure(() => session.startRun(start));
      expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
      expect(error.message).toContain("includeUsage");
      expect(probe.prepareCount ?? 0).toBe(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("Runtime 级 config.model.includeUsage 仅对支持该旋钮的协议生效，不阻断同实例的 anthropic 调用", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true } }, probe),
      network: { model: true },
      config: { model: { includeUsage: true } },
    });
    try {
      const written = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("secret-value") },
      });
      const session = await runtime.sessions.create();
      const openRun = await session.startRun({
        protocol: "openai-compatible",
        endpoint: "https://example.com/v1",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "hi" }],
      });
      await new Promise<void>((resolve) => {
        openRun.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed") resolve();
        });
      });
      const openBody = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
      expect(openBody.stream_options).toEqual({ include_usage: true });
      expect("prompt_cache_key" in openBody).toBe(false);

      const anthropicRun = await session.startRun({
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "m",
        credentialRef: written.ref,
        messages: [{ role: "user", text: "hi" }],
      });
      await new Promise<void>((resolve) => {
        anthropicRun.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed") resolve();
        });
      });
      const anthropicBody = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
      expect("stream_options" in anthropicBody).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("非布尔 config.model.includeUsage 在 createRuntime 时即以 RUNTIME_OPTIONS_INVALID 拒绝", async () => {
    const err = await failure(() =>
      createRuntime({
        app: APP,
        host: createMemoryHost({ network: { model: true } }),
        network: { model: true },
        config: { model: { includeUsage: "yes" as unknown as boolean } },
      }),
    );
    expect(err.code).toBe("RUNTIME_OPTIONS_INVALID");
  });

  it("Agent 循环跨协议 fallback（OpenAI↔Anthropic）与 control.switchModel 按目标协议实时应用 config.model.includeUsage", async () => {
    // 1) OpenAI 主目标失败 → fallback 到 Anthropic：OpenAI 带 stream_options，Anthropic 不带且不报 MODEL_PARAM_UNSUPPORTED。
    {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost(
        {
          script: {
            fail: { code: "MODEL_HTTP_ERROR", message: "503", status: 503 },
            failTimes: 1,
            failSignal: { dispatched: true, retryable: true },
            turns: [{ frames: ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"fb-ant"}}\n', 'data: {"type":"message_stop"}\n'] }],
          },
        },
        probe,
      );
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        config: { model: { includeUsage: true } },
        defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://api.openai.com/v1/chat/completions",
            model: "gpt-primary",
            credentialRef: cred.ref,
            fallback: [{ protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "claude-fb", credentialRef: cred.ref }],
            messages: [{ role: "user", text: "hi" }],
          },
          agent: { idempotencyKey: "fb-oai-to-ant", mode: "plan", toolNames: ["read"] },
        });
        expect((await waitEnd(run)).type).toBe("completed");
        expect(probe.bodies).toHaveLength(2);
        expect(JSON.parse(probe.bodies![0]!).stream_options).toEqual({ include_usage: true });
        expect("stream_options" in JSON.parse(probe.bodies![1]!)).toBe(false);
      } finally {
        await runtime.shutdown();
      }
    }

    // 2) Anthropic 主目标失败 → fallback 到 OpenAI：Anthropic 不带，OpenAI fallback 自动带上 stream_options.include_usage。
    {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost(
        {
          script: {
            fail: { code: "MODEL_HTTP_ERROR", message: "503", status: 503 },
            failTimes: 1,
            failSignal: { dispatched: true, retryable: true },
            turns: [{ frames: ['data: {"choices":[{"index":0,"delta":{"content":"fb-oai"}}]}\n', "data: [DONE]\n"] }],
          },
        },
        probe,
      );
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        config: { model: { includeUsage: true } },
        defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: {
            protocol: "anthropic-compatible",
            endpoint: "https://api.anthropic.com/v1/messages",
            model: "claude-primary",
            credentialRef: cred.ref,
            fallback: [{ protocol: "openai-compatible", endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-fb", credentialRef: cred.ref }],
            messages: [{ role: "user", text: "hi" }],
          },
          agent: { idempotencyKey: "fb-ant-to-oai", mode: "plan", toolNames: ["read"] },
        });
        expect((await waitEnd(run)).type).toBe("completed");
        expect(probe.bodies).toHaveLength(2);
        expect("stream_options" in JSON.parse(probe.bodies![0]!)).toBe(false);
        expect(JSON.parse(probe.bodies![1]!).stream_options).toEqual({ include_usage: true });
      } finally {
        await runtime.shutdown();
      }
    }

    // 3) 运行中 control.switchModel 从 Anthropic 切到 OpenAI：切后的 OpenAI 轮带上 stream_options.include_usage。
    {
      const probe: MemoryHostPrepareProbe = {};
      const host = createMemoryHost(
        {
          script: {
            turns: [
              {
                frames: [
                  'data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c1","name":"read"}}\n',
                  'data: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts\\"}"}}\n',
                  'data: {"type":"content_block_stop"}\n',
                  'data: {"type":"message_stop"}\n',
                ],
              },
              { frames: ['data: {"choices":[{"index":0,"delta":{"content":"after-switch"}}]}\n', "data: [DONE]\n"] },
            ],
          },
          files: { "a.ts": "export const a = 1;\n" },
        },
        probe,
      );
      const runtime = await createRuntime({
        app: APP,
        host,
        preset: "local-agent",
        network: { model: true },
        config: { model: { includeUsage: true } },
      });
      try {
        const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
        const root = await runtime.workspace.authorize({ path: "/project" });
        const { run, control } = await runtime.startAgentRun({
          session: await runtime.sessions.create(),
          rootRef: root.ref,
          start: {
            protocol: "anthropic-compatible",
            endpoint: "https://api.anthropic.com/v1/messages",
            model: "claude-primary",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "read a.ts" }],
          },
          agent: { idempotencyKey: "switch-ant-to-oai", mode: "plan", toolNames: ["read"] },
        });
        let switched = false;
        run.subscribe((event) => {
          if (!switched && event.type === "tool-result") {
            switched = true;
            control.switchModel({
              protocol: "openai-compatible",
              endpoint: "https://api.openai.com/v1/chat/completions",
              model: "gpt-switched",
              // 另一个来源：开始时那把钥匙不送过去（C-02），给它自己的。
              credentialRef: cred.ref,
            });
          }
        });
        expect((await waitEnd(run)).type).toBe("completed");
        expect(probe.bodies).toHaveLength(2);
        expect("stream_options" in JSON.parse(probe.bodies![0]!)).toBe(false);
        expect(JSON.parse(probe.bodies![1]!).stream_options).toEqual({ include_usage: true });
      } finally {
        await runtime.shutdown();
      }
    }
  });
});

describe("Anthropic max_tokens 截断工具参数 JSON 护栏", () => {
  it.each([
    ["未收到 content_block_stop", false],
    ["收到 content_block_stop 但 JSON 未闭合", true],
  ] as const)("stop_reason=max_tokens 且 tool_use 参数截断（%s）：报 MODEL_OUTPUT_TRUNCATED 且发出零次 tool-call", (_label, withStop) => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"read"}}\n');
    parser.push('data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a.ts"}}\n');
    if (withStop) {
      parser.push('data: {"type":"content_block_stop","index":0}\n');
    }
    parser.push('data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n');
    parser.push('data: {"type":"message_stop"}\n');
    parser.finish("completed");

    expect(events.filter((e) => e.type === "tool-call")).toHaveLength(0);
    const terminal = events.at(-1);
    expect(terminal?.type).toBe("failed");
    expect(terminal?.type === "failed" && terminal.error.code).toBe("MODEL_OUTPUT_TRUNCATED");
  });

  it.each([
    ["无 delta + content_block_stop", false],
    ["空 partial_json delta + content_block_stop", true],
  ] as const)("收完整的零参数 tool_use（%s）在 content_block_stop 就按 {} 发出，max_tokens 收尾也不判截断", (_label, withEmptyDelta) => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t-empty","name":"list_roots","input":{}}}\n');
    if (withEmptyDelta) {
      parser.push('data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}}\n');
    }
    parser.push('data: {"type":"content_block_stop","index":0}\n');
    // 流还没结束就已发出：后面的读可以并发开跑。
    expect(events.filter((e) => e.type === "tool-call")).toEqual([
      { type: "tool-call", call: { id: "t-empty", name: "list_roots", input: {} } },
    ]);
    parser.push('data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n');
    parser.push('data: {"type":"message_stop"}\n');
    parser.finish("completed");

    expect(events.filter((e) => e.type === "tool-call")).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: "completed", stopReason: "max-tokens" });
  });

  it("没收到 content_block_stop 的空参数 tool_use 在 max_tokens 收尾仍判截断", () => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t-open","name":"write","input":{}}}\n');
    parser.push('data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n');
    parser.push('data: {"type":"message_stop"}\n');
    parser.finish("completed");

    expect(events.filter((e) => e.type === "tool-call")).toHaveLength(0);
    const terminal = events.at(-1);
    expect(terminal?.type === "failed" && terminal.error.code).toBe("MODEL_OUTPUT_TRUNCATED");
  });

  it.each([
    ["无 delta", false],
    ["空 partial_json delta", true],
  ] as const)("正常零参数 tool_use（stop_reason=tool_use，%s）仍发出 input: {} 并完成", (_label, withEmptyDelta) => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t-zero","name":"list_roots","input":{}}}\n');
    if (withEmptyDelta) {
      parser.push('data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}}\n');
    }
    parser.push('data: {"type":"content_block_stop","index":0}\n');
    parser.push('data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n');
    parser.push('data: {"type":"message_stop"}\n');
    parser.finish("completed");

    const calls = events.filter((e): e is Extract<ModelEvent, { type: "tool-call" }> => e.type === "tool-call");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.call).toEqual({ id: "t-zero", name: "list_roots", input: {} });
    expect(events.at(-1)).toEqual({ type: "completed", stopReason: "tool-use" });
  });

  it.each([
    ["尾随逗号", '{"path":"a.ts",}', { path: "a.ts" }],
    ["Markdown 围栏 JSON", '```json\n{"path":"b.ts"}\n```', { path: "b.ts" }],
    ["二次字符串包裹", '"{\\"path\\":\\"c.ts\\"}"', { path: "c.ts" }],
  ] as const)("可修复工具参数 JSON（%s）经 repairArguments 发出修复后的参数而非空对象", (_label, partialJson, expectedInput) => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"read"}}\n');
    parser.push(`data: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: partialJson } })}\n`);
    parser.push('data: {"type":"content_block_stop","index":0}\n');
    parser.push('data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n');
    parser.push('data: {"type":"message_stop"}\n');
    parser.finish("completed");

    const calls = events.filter((e): e is Extract<ModelEvent, { type: "tool-call" }> => e.type === "tool-call");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.call).toEqual({ id: "t1", name: "read", input: expectedInput });
    expect(events.at(-1)).toEqual({ type: "completed", stopReason: "tool-use" });
  });

  it("端到端 Agent 运行：Anthropic max_tokens 截断工具参数时不执行工具并落 MODEL_OUTPUT_TRUNCATED", async () => {
    let executed = 0;
    const host = createMemoryHost({
      script: {
        turns: [
          {
            frames: [
              'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"read"}}\n',
              'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a."}}\n',
              'data: {"type":"content_block_stop","index":0}\n',
              'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
      },
      files: { "a.ts": "export const a = 1;\n" },
    });
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true } });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } });
      const root = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session: await runtime.sessions.create(),
        rootRef: root.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "claude",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "read a.ts" }],
        },
        agent: { idempotencyKey: "ant-trunc-tool", mode: "plan", toolNames: ["read"] },
        runTool: async () => { executed += 1; return "should-not-run"; },
      });
      const events: ModelEvent[] = [];
      const terminal = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          events.push(event);
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
        });
      });
      expect(executed).toBe(0);
      expect(events.filter((e) => e.type === "tool-call")).toHaveLength(0);
      expect(terminal.type).toBe("failed");
      expect(terminal.type === "failed" && terminal.error.code).toBe("MODEL_OUTPUT_TRUNCATED");
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("体积在发出前就核", () => {
  it("核旋钮排在组体之前——不支持时连体都不组", () => {
    let built = 0;
    const adapter: ProtocolAdapter = {
      protocol: "anthropic-compatible",
      authScheme: "x-api-key",
      supports: ["temperature"],
      supportsPromptCache: false,
      extraHeaders: () => ({}),
      buildBody: () => {
        built += 1;
        return new Uint8Array(1);
      },
      createParser: () => ({ push: () => {}, close: () => {} }) as never,
    };
    expect(() => assertParamsSupported(adapter, { toolChoice: "auto" })).toThrow();
    expect(() =>
      prepareWire(adapter, { model: "m", messages: [], params: { toolChoice: "auto" } }, () => {}),
    ).toThrow();
    expect(built).toBe(0);
  });
});

describe("Private reasoning on same-target calls", () => {
  const pieces = (id: string, text: string) => [
    'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: text.slice(0, 2) } }] }) + '\n',
    'data: ' + JSON.stringify({ choices: [{ delta: { reasoning_content: text.slice(2), tool_calls: [
      { index: 0, id, function: { name: "read", arguments: JSON.stringify({ path: id + ".ts" }) } },
    ] }, finish_reason: "tool_calls" }] }) + '\n', 'data: [DONE]\n',
  ];
  it.each(["same", "switch-back", "switch-protocol"])("binds raw reasoning to the originating model (%s)", async mode => {
    const probe: MemoryHostPrepareProbe = {};
    const last = mode === "switch-protocol"
      ? ['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"done"}}\n', 'data: {"type":"message_stop"}\n']
      : ['data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n', 'data: [DONE]\n'];
    const turns = mode === "switch-back" ? [{ frames: pieces("a", "hidden-first") }, { frames: pieces("b", "hidden-other") }, { frames: last }]
      : [{ frames: pieces("a", "hidden-first") }, { frames: last }];
    const observed: string[] = [];
    const runtime = await createRuntime({ app: APP, preset: "local-agent", network: { model: true },
      host: createMemoryHost({ files: { "a.ts": "ok", "b.ts": "ok" }, script: { turns } }, probe),
      onModelRequest: request => observed.push(new TextDecoder().decode(request.body)) });
    try {
      const session = await runtime.sessions.create();
      const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("k") } })).ref;
      const target = { protocol: "openai-compatible", model: "a", endpoint: "https://example.com/v1/chat/completions", credentialRef };
      const { control, run } = await runtime.startAgentRun({ session, rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
        start: { ...target, params: { reasoningReplay: true }, messages: [{ role: "user", text: "read" }] },
        agent: { idempotencyKey: "test-reasoning", mode: "plan", toolNames: ["read"] } });
      let count = 0;
      const switches: Promise<void>[] = [];
      run.subscribe(e => {
        if (e.type !== "tool-result") return;
        count += 1;
        if (mode === "switch-back") switches.push(control.switchModel({ ...target, model: count === 1 ? "b" : "a" }));
        if (mode === "switch-protocol") switches.push(control.switchModel({ ...target, protocol: "anthropic-compatible", endpoint: "https://example.com/v1/messages" }));
      });
      expect((await waitEnd(run)).type).toBe("completed");
      await Promise.all(switches);
      expect(count).toBe(turns.length - 1);
      expect(probe.bodies).toHaveLength(turns.length);
      if (mode === "same") {
        expect(JSON.parse(probe.bodies![1]!).messages).toContainEqual(expect.objectContaining({
          role: "assistant", reasoning_content: "hidden-first", tool_calls: [expect.objectContaining({ id: "a" })],
        }));
      } else {
        expect(probe.bodies!.join("")).not.toContain("hidden-");
        expect(probe.bodies![1]).toContain("read");
      }
      expect(observed.join("")).not.toContain("hidden-");
      const history = await session.replay(run.ref);
      expect(history.filter(e => e.type === "reasoning-delta")).toEqual([]);
      expect(JSON.stringify(history)).not.toContain("hidden-");
    } finally { await runtime.shutdown(); }
  });
});
