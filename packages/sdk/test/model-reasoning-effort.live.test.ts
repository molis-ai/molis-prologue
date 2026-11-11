import { createServer, type IncomingMessage, type Server } from "node:http";
import { describe, expect, it } from "vitest";
import { testNodeHost } from "./support/node-host.js";
import { BUILT_IN_ADAPTERS, createRuntime, prepareWire, type ModelParams } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ingress = (text: string) => ({ plaintext: new TextEncoder().encode(text) });

/**
 * 一台**把请求体原样记下来**的本机服务。
 *
 * 这一刀要证明的只有一件事：内置 adapter 组出来的那份体，**在真实 Host、
 * 真实 socket 上到了对面**时字段还在、值还对。回什么不重要，所以回一帧
 * 就收。
 */
function recorder(): Promise<{ server: Server; port: number; bodies: string[] }> {
  const bodies: string[] = [];
  const server = createServer((request: IncomingMessage, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      raw += chunk;
    });
    request.on("end", () => {
      bodies.push(raw);
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("data: [DONE]\n\n");
      response.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: (server.address() as { port: number }).port, bodies });
    });
  });
}

function adapterFor(protocol: "openai-compatible" | "anthropic-compatible") {
  const held = BUILT_IN_ADAPTERS.find((one) => one.protocol === protocol);
  if (held === undefined) throw new Error(`no built-in adapter for ${protocol}`);
  return held;
}

/** 只走公开入口：`prepareWire` 组体，Node Host 派出，本机回环显式打开。 */
async function send(
  port: number,
  protocol: "openai-compatible" | "anthropic-compatible",
  params: ModelParams,
): Promise<void> {
  const host = testNodeHost();
  await createRuntime({
    app: APP,
    host,
    require: ["network"],
    network: { model: true, loopback: true },
  });
  const cred = await host.writeCredential({ label: "k", secret: ingress("sk-x") });
  const wired = prepareWire(
    adapterFor(protocol),
    { model: "m", messages: [{ role: "user", text: "hi" }], params },
    () => undefined,
  );
  const handle = await host.prepareModelNetwork({
    channel: "model",
    endpoint: `http://127.0.0.1:${port}/v1`,
    credentialRef: cred.ref,
    body: wired.body,
    authScheme: wired.authScheme,
    timeoutMs: 10_000,
  });
  await host.executeModelNetwork({ handle, onFrame: () => undefined });
}

describe("推理力度真的到了线上（真实 Node Host + 本机 HTTP）", () => {
  it("openai 兼容线：reasoning_effort 原样到达；不给就没有这个字段", async () => {
    const { server, port, bodies } = await recorder();
    try {
      await send(port, "openai-compatible", { reasoningEffort: "low" });
      await send(port, "openai-compatible", {});
      expect(bodies).toHaveLength(2);
      const set = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
      const omitted = JSON.parse(bodies[1] ?? "{}") as Record<string, unknown>;
      expect(set.reasoning_effort).toBe("low");
      expect("reasoning_effort" in omitted).toBe(false);
    } finally {
      server.close();
    }
  }, 30_000);

  it("anthropic 兼容线：output_config.effort 原样到达，thinking 同行不互相挤掉", async () => {
    const { server, port, bodies } = await recorder();
    try {
      await send(port, "anthropic-compatible", { reasoningEffort: "xhigh", thinking: "adaptive" });
      expect(bodies).toHaveLength(1);
      const body = JSON.parse(bodies[0] ?? "{}") as Record<string, unknown>;
      expect(body.output_config).toEqual({ effort: "xhigh" });
      expect(body.thinking).toEqual({ type: "adaptive" });
    } finally {
      server.close();
    }
  }, 30_000);
});
