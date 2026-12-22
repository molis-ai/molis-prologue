import { describe, expect, it } from "vitest";
import {
  createRuntime,
  prepareWire,
  type ModelParams,
  type PrologueError,
  type ProtocolAdapter,
} from "../src/index.js";
import { paramsForTarget } from "../src/model/core/index.js";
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

async function startWith(
  params: ModelParams,
  protocol: "anthropic-compatible" | "openai-compatible",
) {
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

function waitDone(run: { subscribe: (fn: (event: { type: string }) => void) => void }): Promise<void> {
  return new Promise((resolve) => {
    run.subscribe((event) => {
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
}

describe("显式思考旋钮", () => {
  it("anthropic：adaptive / disabled 写进公开请求体，省略则不出现", async () => {
    const adaptive = await startWith({ thinking: "adaptive" }, "anthropic-compatible");
    const adaptiveRun = await adaptive.session.startRun(adaptive.start);
    await waitDone(adaptiveRun);
    expect(adaptive.probe.prepareCount).toBe(1);
    const adaptiveBody = JSON.parse(adaptive.probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(adaptiveBody.thinking).toEqual({ type: "adaptive" });
    await adaptive.runtime.shutdown();

    const disabled = await startWith({ thinking: "disabled" }, "anthropic-compatible");
    const disabledRun = await disabled.session.startRun(disabled.start);
    await waitDone(disabledRun);
    const disabledBody = JSON.parse(disabled.probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(disabledBody.thinking).toEqual({ type: "disabled" });
    await disabled.runtime.shutdown();

    const omitted = await startWith({}, "anthropic-compatible");
    const omittedRun = await omitted.session.startRun(omitted.start);
    await waitDone(omittedRun);
    const omittedBody = JSON.parse(omitted.probe.bodyText ?? "{}") as Record<string, unknown>;
    expect("thinking" in omittedBody).toBe(false);
    await omitted.runtime.shutdown();
  });

  it("openai：disabled 写进请求体，省略则请求体不变", async () => {
    const bodies: Record<string, unknown>[] = [];
    for (const params of [{ thinking: "disabled" as const }, {}]) {
      const { session, start, probe, runtime } = await startWith(params, "openai-compatible");
      await waitDone(await session.startRun(start));
      expect(probe.prepareCount).toBe(1);
      bodies.push(JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>);
      await runtime.shutdown();
    }
    const [off, omitted] = bodies;
    expect(off).toEqual({ ...omitted, thinking: { type: "disabled" } });
    expect("thinking" in omitted!).toBe(false);
  });

  it.each(["adaptive", { type: "enabled", budgetTokens: 2048 }] as const)(
    "openai：开思考（%j）发出前失败，出网次数为零", async (thinking) => {
      const { session, start, probe, runtime } = await startWith({ thinking }, "openai-compatible");
      const error = await failure(() => session.startRun(start));
      expect(error.code).toBe("MODEL_PARAM_UNSUPPORTED");
      expect(error.message).toMatch(/support: thinking\./);
      expect(probe.prepareCount ?? 0).toBe(0);
      await runtime.shutdown();
    });

  it("换目标时不带 disabled，开的那两档照旧带", () => {
    const start = { protocol: "openai-compatible", endpoint: "https://a.example/v1", model: "a" } as const;
    const other = { ...start, model: "b" };
    const off = { ...start, params: { thinking: "disabled", temperature: 0.2 } } as const;
    expect(paramsForTarget(off, start)).toEqual({ thinking: "disabled", temperature: 0.2 });
    expect(paramsForTarget(off, other)).toEqual({ temperature: 0.2 });
    expect(paramsForTarget({ ...start, params: { thinking: "adaptive" } }, other)).toEqual({ thinking: "adaptive" });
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
      prepareWire(adapter, { model: "m", messages: [], params: { thinking: "disabled" } }, () => {}),
    ).toThrow(/thinking/);
    expect(built).toBe(0);
  });

  it("Agent 公开入口同样接受 thinking，且写进实际请求体", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const host = createMemoryHost(
      {
        script: {
          frames: [
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
            'data: {"type":"message_stop"}\n',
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
      posture: { sandbox: "workspace-write" },
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const session = await runtime.sessions.create();
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
        params: { thinking: "adaptive" },
      },
      agent: { idempotencyKey: "thinking-agent-1", mode: "plan" },
    });
    await waitDone(run);
    const body = JSON.parse(probe.bodyText ?? "{}") as Record<string, unknown>;
    expect(body.thinking).toEqual({ type: "adaptive" });
    await runtime.shutdown();
  });

});
