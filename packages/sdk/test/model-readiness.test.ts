import { describe, expect, it } from "vitest";
import { DEFAULT_PROBE_MAX_TOKENS, createRuntime, type CreateRuntimeInput, type ExactRef, type ModelParams, type ProtocolAdapter } from "../src/index.js";
import { PROBE_PROMPT } from "../src/model/core/index.js";

/** 一个格式对、但目录里没有的引用。 */
const STRANGER = { kind: "model", id: "never-registered" } as ExactRef<"model">;
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const CAPS = { structuredOutput: false, promptCache: false, tools: true } as const;

async function ready(config?: { readonly model?: { readonly probeMaxTokens?: number } }) {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost({}, probe);
  const runtime = await createRuntime({ app: APP, host, network: { model: true }, randomSeed: 5, ...(config === undefined ? {} : { config }) });
  const written = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-secret-value-here") },
  });
  return { probe, runtime, credentialRef: written.ref };
}

function register(
  runtime: Awaited<ReturnType<typeof ready>>["runtime"],
  name: string,
  purposes: readonly string[],
  protocol = "openai-compatible" as const,
) {
  return runtime.models.register({
    name,
    protocol,
    endpoint: "https://api.example.com/v1/chat/completions",
    model: name,
    purposes,
    capabilities: CAPS,
  });
}

describe("model readiness", () => {
  it("answers all five states without sending anything", async () => {
    const { probe, runtime } = await ready();

    const live = register(runtime, "live", ["coding"]);
    const off = register(runtime, "off", ["coding"]);
    const broken = register(runtime, "broken", ["coding"]);
    runtime.models.setDisabled(off.ref, true);
    runtime.models.noteFailure(broken.ref, "The provider returned 500.");

    expect(runtime.models.readinessOf(live.ref).readiness).toBe("ready");
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("error");
    expect(runtime.models.readinessOf(STRANGER).readiness).toBe("missing");

    // 从磁盘恢复的一行，写着这个构建说不了的协议。
    const alien = runtime.models.register({
      name: "alien",
      protocol: "gemini-native" as never,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "alien",
      purposes: ["coding"],
      capabilities: CAPS,
    });
    expect(runtime.models.readinessOf(alien.ref).readiness).toBe("unknown");

    // 一次都没发网——五个答案全是从目录里读出来的。
    expect(probe.prepareCount).toBeUndefined();
  });

  it("keeps `missing` and `disabled` apart", async () => {
    const { runtime } = await ready();
    const off = register(runtime, "off", ["coding"]);
    runtime.models.setDisabled(off.ref, true);

    // 一个该去打开，一个该去登记——报同一个状态就分不出该做哪件事。
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
    expect(runtime.models.readinessOf(STRANGER).readiness).toBe("missing");

    runtime.models.setDisabled(off.ref, false);
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("ready");
  });

  it("suggests same-purpose alternatives after a failure, and does not re-run it", async () => {
    const { probe, runtime } = await ready();
    const broken = register(runtime, "broken", ["coding"]);
    const sibling = register(runtime, "sibling", ["coding", "writing"]);
    const unrelated = register(runtime, "unrelated", ["writing"]);
    const alsoOff = register(runtime, "also-off", ["coding"]);
    runtime.models.setDisabled(alsoOff.ref, true);
    const alsoBroken = register(runtime, "also-broken", ["coding"]);
    runtime.models.noteFailure(alsoBroken.ref, "That one is down too.");

    // 没失败之前不给备选：那会变成一份没人问的推荐列表。
    expect(runtime.models.readinessOf(broken.ref).alternatives).toEqual([]);

    runtime.models.noteFailure(broken.ref, "The provider returned 500.");
    const report = runtime.models.readinessOf(broken.ref);
    expect(report.readiness).toBe("error");
    expect(report.why).toBe("The provider returned 500.");
    const suggested = report.alternatives.map((one) => one.id);
    expect(suggested).toEqual([sibling.ref.id]);
    // 用途不沾边的不推荐；停用的也不推荐——推过去还是用不了。
    expect(suggested).not.toContain(unrelated.ref.id);
    expect(suggested).not.toContain(alsoOff.ref.id);
    // 刚刚也挂了的那个更不能推——推过去就是第二次同样的失败。
    expect(suggested).not.toContain(alsoBroken.ref.id);
    // 只是建议：**没有**替 Run 重开失败的那一次。
    expect(probe.prepareCount).toBeUndefined();

    // 人确认换掉了，才回到按登记算。
    runtime.models.clearFailure(broken.ref);
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("ready");
  });

  it("reports the failure first when a model is both failed and turned off", async () => {
    const { runtime } = await ready();
    const both = register(runtime, "both", ["coding"]);
    runtime.models.noteFailure(both.ref, "The provider returned 500.");
    runtime.models.setDisabled(both.ref, true);

    /*
     * 停用往往正是**因为**它挂了。先报 `disabled` 只会让人去把它打开，
     * 然后再挂一次；先报 `error` 才把人引到真正的原因和可换目标上。
     */
    const report = runtime.models.readinessOf(both.ref);
    expect(report.readiness).toBe("error");
    expect(report.why).toBe("The provider returned 500.");

    // 确认换掉之后，剩下的才是「它还被关着」。
    runtime.models.clearFailure(both.ref);
    expect(runtime.models.readinessOf(both.ref).readiness).toBe("disabled");
  });

  it("probes with one fixed minimal request built by the protocol's adapter", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const live = register(runtime, "live", ["coding"]);

    const result = await runtime.probeModel({ ref: live.ref, credentialRef });
    expect(result.reachable).toBe(true);
    expect(probe.prepareCount).toBe(1);

    const body = JSON.parse(probe.bodyText ?? "{}");
    expect(body.messages).toEqual([{ role: "user", content: PROBE_PROMPT }]);
    // 默认 16：给 1 会击穿推理模型。
    expect(body.max_tokens).toBe(DEFAULT_PROBE_MAX_TOKENS);
    expect(DEFAULT_PROBE_MAX_TOKENS).toBe(16);
  });

  it("probe output cap comes from config.model.probeMaxTokens; reasoning models get max_completion_tokens", async () => {
    const { probe, runtime, credentialRef } = await ready({ model: { probeMaxTokens: 64 } });
    const reasoning = register(runtime, "o4-mini", ["coding"]);
    expect((await runtime.probeModel({ ref: reasoning.ref, credentialRef })).reachable).toBe(true);
    const body = JSON.parse(probe.bodyText ?? "{}");
    expect(body.max_completion_tokens).toBe(64);
    expect(body).not.toHaveProperty("max_tokens");
  });

  it("a reachable probe clears a noted failure", async () => {
    const { runtime, credentialRef } = await ready();
    const broken = register(runtime, "broken", ["coding"]);
    runtime.models.noteFailure(broken.ref, "The provider returned 500.");
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("error");
    expect((await runtime.probeModel({ ref: broken.ref, credentialRef })).reachable).toBe(true);
    expect(runtime.models.readinessOf(broken.ref).readiness).toBe("ready");
  });

  it("resolving by purpose skips disabled entries instead of calling it ambiguous", async () => {
    const { runtime } = await ready();
    const off = register(runtime, "off", ["coding"]);
    const on = register(runtime, "on", ["coding"]);
    expect(() => runtime.models.resolve({ purpose: "coding" })).toThrow(expect.objectContaining({ code: "MODEL_PURPOSE_AMBIGUOUS" }));
    runtime.models.setDisabled(off.ref, true);
    expect(runtime.models.resolve({ purpose: "coding" }).ref.id).toBe(on.ref.id);
    runtime.models.setDisabled(on.ref, true);
    expect(() => runtime.models.resolve({ purpose: "coding" })).toThrow(expect.objectContaining({ code: "MODEL_NOT_FOUND" }));
  });

  it("refuses to send for a model it cannot address", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const alien = runtime.models.register({
      name: "alien",
      protocol: "gemini-native" as never,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "alien",
      purposes: ["coding"],
      capabilities: CAPS,
    });

    const gone = await runtime.probeModel({ ref: STRANGER, credentialRef });
    expect(gone.reachable).toBe(false);
    const cannotSpeak = await runtime.probeModel({ ref: alien.ref, credentialRef });
    expect(cannotSpeak.reachable).toBe(false);
    expect(cannotSpeak.why).toContain("gemini-native");

    expect(probe.prepareCount).toBeUndefined();
  });

  it("still probes a disabled model, so you can check before turning it back on", async () => {
    const { probe, runtime, credentialRef } = await ready();
    const off = register(runtime, "off", ["coding"]);
    runtime.models.setDisabled(off.ref, true);

    const result = await runtime.probeModel({ ref: off.ref, credentialRef });
    expect(result.reachable).toBe(true);
    expect(probe.prepareCount).toBe(1);
    // 探通了也**不**自己把它打开：开不开是人的决定。
    expect(runtime.models.readinessOf(off.ref).readiness).toBe("disabled");
  });
});

/**
 * 113-7 OM-C11：探测交给这条协议装上的 adapter。App 自带的 Gemini / Ollama 那类线**探得通**：请求体、鉴权方式、
 * 额外头都是它说的；它不认的旋钮不带；等多久跟真调用同一张表（`config.model.timeoutMs`），不再写死 5 / 10 秒。
 * Memory Host，不出真网。
 */
describe("probe through an App-supplied protocol adapter", () => {
  function wireAdapter(protocol: string, authScheme: ProtocolAdapter["authScheme"], supports: ProtocolAdapter["supports"]) {
    const seen: { params?: ModelParams; model?: string } = {};
    const adapter: ProtocolAdapter = {
      protocol,
      authScheme,
      supports,
      supportsPromptCache: false,
      extraHeaders: () => ({ "x-wire": protocol }),
      buildBody: (input) => {
        seen.params = input.params;
        seen.model = input.model;
        return new TextEncoder().encode(JSON.stringify({ wire: protocol, model: input.model }));
      },
      createParser: (emit) => ({
        push: () => {},
        finish: () => emit({ type: "completed" }),
        fail: (error) => emit({ type: "failed", error }),
      }),
    };
    return { adapter, seen };
  }

  async function runtimeWith(adapter: ProtocolAdapter, extra: Partial<CreateRuntimeInput> = {}) {
    const probe: MemoryHostPrepareProbe = {};
    const memory = createMemoryHost({}, probe);
    const prepared: { timeoutMs: number | undefined; connectTimeoutMs: number | undefined }[] = [];
    const host = {
      ...memory,
      prepareModelNetwork: (request: Parameters<typeof memory.prepareModelNetwork>[0]) => {
        prepared.push({ timeoutMs: request.timeoutMs, connectTimeoutMs: request.connectTimeoutMs });
        return memory.prepareModelNetwork(request);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      slots: { "model-protocol": { implementation: "app-wire", version: "1", impl: [adapter] } },
      ...extra,
    });
    return { probe, prepared, runtime };
  }

  it("a Gemini-style keyed wire: the adapter builds the body and auth, and an unsupported output cap is not sent", async () => {
    const { adapter, seen } = wireAdapter("gemini-native", "x-goog-api-key", ["temperature"]);
    const { probe, runtime } = await runtimeWith(adapter);
    const key = await runtime.credentials.write({ label: "gemini", secret: { plaintext: new TextEncoder().encode("g-secret") } });
    const entry = runtime.models.register({
      name: "g",
      protocol: "gemini-native",
      endpoint: "https://generativelanguage.example.com/v1beta/models/g:streamGenerateContent?alt=sse",
      model: "g",
      purposes: ["coding"],
      capabilities: CAPS,
    });

    const result = await runtime.probeModel({ ref: entry.ref, credentialRef: key.ref });
    expect(result).toEqual({ ref: entry.ref, reachable: true, why: undefined });
    expect(probe.prepareCount).toBe(1);
    expect(probe.authScheme).toBe("x-goog-api-key");
    expect(probe.extraHeaders).toMatchObject({ "x-wire": "gemini-native" });
    expect(JSON.parse(probe.bodyText ?? "{}")).toEqual({ wire: "gemini-native", model: "g" });
    // 这条线不认输出上限：探测不带，和真调用一样。
    expect(seen.params).toEqual({});
    await runtime.shutdown();
  });

  it("an Ollama-style keyless loopback wire: probed without a key, with the model call timeout instead of a fixed 5 s", async () => {
    const { adapter, seen } = wireAdapter("ollama", "none", ["maxOutputTokens"]);
    const { probe, prepared, runtime } = await runtimeWith(adapter, {
      network: { model: true, loopback: true },
      config: { model: { timeoutMs: 45_000 } },
    });
    const entry = runtime.models.register({
      name: "llama",
      protocol: "ollama",
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "llama3",
      purposes: ["coding"],
      capabilities: CAPS,
    });

    expect((await runtime.probeModel({ ref: entry.ref })).reachable).toBe(true);
    expect(probe.authScheme).toBe("none");
    expect(probe.endpoint).toBe("http://127.0.0.1:11434/api/chat");
    expect(seen).toEqual({ params: { maxOutputTokens: DEFAULT_PROBE_MAX_TOKENS }, model: "llama3" });
    // 冷启动的本机模型第一帧常要十几秒：探测等多久跟真调用同一张表，没有另写一个更短的连接表。
    expect(prepared).toEqual([{ timeoutMs: 45_000, connectTimeoutMs: undefined }]);
    await runtime.shutdown();
  });
});

describe("probeModel：可取消、这一次等多久可给（113-7 R4-09）", () => {
  async function bench(script?: { readonly hang?: boolean }) {
    const probe: MemoryHostPrepareProbe = {};
    const memory = createMemoryHost(script === undefined ? {} : { script: { frames: [], ...script } }, probe);
    const prepared: (number | undefined)[] = [];
    const host = { ...memory, prepareModelNetwork: (request: Parameters<typeof memory.prepareModelNetwork>[0]) => {
      prepared.push(request.timeoutMs);
      return memory.prepareModelNetwork(request);
    } };
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, randomSeed: 5 });
    const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-secret-value-here") } })).ref;
    return { probe, prepared, runtime, credentialRef, live: register(runtime, "live", ["coding"]) };
  }

  it("给了 timeoutMs 就按它等；写坏的（不是正数）按 config.model.timeoutMs", async () => {
    const { prepared, runtime, credentialRef, live } = await bench();
    expect((await runtime.probeModel({ ref: live.ref, credentialRef, timeoutMs: 5_000.7 })).reachable).toBe(true);
    expect((await runtime.probeModel({ ref: live.ref, credentialRef, timeoutMs: -1 })).reachable).toBe(true);
    expect(prepared).toEqual([5_000, 180_000]);
    await runtime.shutdown();
  });

  it("开探之前就取消：抛 CANCELLED，一次都不准备出网", async () => {
    const { probe, runtime, credentialRef, live } = await bench();
    const controller = new AbortController();
    controller.abort();
    await expect(runtime.probeModel({ ref: live.ref, credentialRef, signal: controller.signal })).rejects.toMatchObject({ code: "CANCELLED" });
    expect(probe.prepareCount).toBeUndefined();
    await runtime.shutdown();
  });

  it("派出后对方不回：取消即撤掉那一笔、抛 CANCELLED，不等满时限", async () => {
    const { probe, runtime, credentialRef, live } = await bench({ hang: true });
    const controller = new AbortController();
    const pending = runtime.probeModel({ ref: live.ref, credentialRef, signal: controller.signal });
    await new Promise<void>((resolve) => { const tick = (): void => { if (probe.prepareCount === 1) resolve(); else setImmediate(tick); }; tick(); });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    // 探测不改目录：取消不记失败。
    expect(runtime.models.readinessOf(live.ref).readiness).toBe("ready");
    await runtime.shutdown();
  });
});

