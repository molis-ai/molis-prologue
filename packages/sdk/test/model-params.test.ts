import { describe, expect, it } from "vitest";
import {
  ALL_KNOBS,
  assertParamsSupported,
  createAdapterRegistry,
  createRuntime,
  listBuiltInProtocols,
  MAX_REQUEST_BYTES,
  prepareWire,
  type ModelParams,
  type PrologueError,
  type ProtocolAdapter,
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
  it("anthropic 线收到 parallelToolCalls：发出前失败，出网次数为零", async () => {
    const { session, start, probe } = await startWith(
      { parallelToolCalls: true },
      "anthropic-compatible",
    );
    const error = await failure(() => session.startRun(start));
    expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
    // 关键的一半：不只是报错，而且**一次都没出网**。
    expect(probe.prepareCount ?? 0).toBe(0);
    // 另一半：错误说得出是哪个旋钮，不是笼统的「参数错误」。
    expect(error.message).toContain("parallelToolCalls");
  });

  it("同一个旋钮在 openai 线上是支持的，而且真的写进了请求体", async () => {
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
      "includeUsage",
      "maxOutputTokens",
      "parallelToolCalls",
      "reasoningEffort",
      "structuredOutput",
      "temperature",
      // 显式思考档。**没声明就是不支持**，不按模型名或地址自动开。
      "thinking",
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
});

describe("体积在发出前就核", () => {
  it("序列化后超限则失败，不截断消息再发", () => {
    const huge: ProtocolAdapter = {
      protocol: "openai-compatible",
      authScheme: "bearer",
      supports: [...ALL_KNOBS],
      supportsPromptCache: false,
      extraHeaders: () => ({}),
      buildBody: () => new Uint8Array(MAX_REQUEST_BYTES + 1),
      createParser: () => ({ push: () => {}, close: () => {} }) as never,
    };
    let code: string | undefined;
    try {
      prepareWire(huge, { model: "m", messages: [], params: {} }, () => {});
    } catch (error) {
      code = (error as PrologueError).code;
    }
    expect(code).toBe("MODEL_REQUEST_TOO_LARGE");
  });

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
