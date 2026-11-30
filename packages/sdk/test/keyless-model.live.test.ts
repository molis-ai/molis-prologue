import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type CreateRuntimeInput, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 113-7 R4-01：`startAgentRun` / 会话跑 / 探测的 `credentialRef` 可省。不带钥匙就按 `authScheme: "none"` 发，
 * 只有 App 放行的回环或在 Host 配置里点了名的主机收；别的在准备时就拒，出网零次。真实 Node Host、真实本机 HTTP。
 */
const APP = { appId: "prologue.keyless", appVersion: "0.1.0" };
const dirs: string[] = [];
const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) { server.closeAllConnections(); server.close(); }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 一台本机的 OpenAI 兼容模型服务：记下每次请求的头，回一句话。 */
async function localModel(): Promise<{ port: number; seen: IncomingHttpHeaders[] }> {
  const seen: IncomingHttpHeaders[] = [];
  const server = createServer(async (request, response) => {
    for await (const _chunk of request) void _chunk;
    seen.push(request.headers);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "hi from local" } }], usage: { prompt_tokens: 3, completion_tokens: 2 } })}\n\ndata: [DONE]\n\n`);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as { port: number }).port, seen };
}

async function runtimeWith(over: Partial<CreateRuntimeInput>, allowedPrivateHosts: readonly string[] = []) {
  const storageRoot = mkdtempSync(join(tmpdir(), "keyless-"));
  dirs.push(storageRoot);
  return createRuntime({ app: APP, host: createNodeHost({ storageRoot, network: { allowedPrivateHosts } }), preset: "local-agent", ...over });
}

function terminal(run: Run): Promise<ModelEvent> {
  return new Promise((resolve) => run.subscribe((event) => {
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
  }));
}

const start = (endpoint: string) => ({ protocol: "openai-compatible" as const, endpoint, model: "local", messages: [{ role: "user" as const, text: "hello" }] });

describe("不带钥匙的模型调用（Agent 跑、会话跑、探测）", () => {
  it("App 放行了回环：不带钥匙的 Agent 跑与会话跑都到得了本机模型，请求上没有认证头", async () => {
    const model = await localModel();
    const runtime = await runtimeWith({ network: { model: true, loopback: true } });
    try {
      const endpoint = `http://127.0.0.1:${model.port}/v1/chat/completions`;
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), start: start(endpoint), agent: { idempotencyKey: "keyless", toolNames: [] } });
      expect((await terminal(run)).type).toBe("completed");
      const session = await runtime.sessions.create();
      const plain = await session.startRun(start(endpoint));
      expect((await terminal(plain)).type).toBe("completed");
      expect(model.seen).toHaveLength(2);
      for (const headers of model.seen) {
        expect(headers.authorization).toBeUndefined();
        expect(headers["x-api-key"]).toBeUndefined();
      }
    } finally {
      await runtime.shutdown();
    }
  });

  it("没放行回环、也没点名：不带钥匙在准备时就拒，本机服务一次请求都没收到；公网地址同样拒", async () => {
    const model = await localModel();
    const runtime = await runtimeWith({ network: { model: true } });
    try {
      for (const endpoint of [`http://127.0.0.1:${model.port}/v1/chat/completions`, "https://api.example.com/v1/chat/completions"]) {
        const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), start: start(endpoint), agent: { toolNames: [] } });
        const ended = await terminal(run);
        expect(ended.type, endpoint).toBe("failed");
        expect(ended.type === "failed" ? ended.error.code : undefined, endpoint).toMatch(/^(MODEL_NETWORK_FAILED|NETWORK_TARGET_DENIED)$/);
      }
      expect(model.seen).toHaveLength(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("App 在 Host 配置里连同端口点名了本机服务：回环开关关着也收不带钥匙的调用；探测同一条", async () => {
    const model = await localModel();
    const runtime = await runtimeWith({ network: { model: true } }, [`127.0.0.1:${model.port}`]);
    try {
      const endpoint = `http://127.0.0.1:${model.port}/v1/chat/completions`;
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), start: start(endpoint), agent: { toolNames: [] } });
      expect((await terminal(run)).type).toBe("completed");
      const entry = runtime.models.register({ name: "local", protocol: "openai-compatible", endpoint, model: "local", purposes: ["coding"], capabilities: { structuredOutput: false, promptCache: false, tools: true } });
      expect((await runtime.probeModel({ ref: entry.ref })).reachable).toBe(true);
      expect(model.seen.length).toBe(2);
      expect(model.seen.every((headers) => headers.authorization === undefined)).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });
});
