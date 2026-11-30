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

/** 一台本机的 OpenAI 兼容模型服务：记下每次请求的头（和点的模型名），回一句话；`refuse` 里的模型名回 503。 */
async function localModel(refuse: readonly string[] = []): Promise<{ port: number; seen: IncomingHttpHeaders[]; models: string[] }> {
  const seen: IncomingHttpHeaders[] = [];
  const models: string[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    seen.push(request.headers);
    const model = (JSON.parse(raw) as { model?: string }).model ?? "";
    models.push(model);
    if (refuse.includes(model)) {
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "overloaded" } }));
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "hi from local" } }], usage: { prompt_tokens: 3, completion_tokens: 2 } })}\n\ndata: [DONE]\n\n`);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { port: (server.address() as { port: number }).port, seen, models };
}

async function runtimeWith(over: Partial<CreateRuntimeInput>, allowedPrivateHosts: readonly string[] = [],
  resolveHost?: (hostname: string) => Promise<readonly string[]>) {
  const storageRoot = mkdtempSync(join(tmpdir(), "keyless-"));
  dirs.push(storageRoot);
  return createRuntime({ app: APP, host: createNodeHost({ storageRoot, network: { allowedPrivateHosts }, ...(resolveHost === undefined ? {} : { resolveHost }) }),
    preset: "local-agent", ...over });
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

  it("C-02：备选目标没给钥匙、来源不同——开始时那把钥匙一次都不送过去：本机放行的照不带钥匙发，别的在准备时拒并说清原因", async () => {
    const primary = await localModel(["primary"]);
    const other = await localModel();
    const runtime = await runtimeWith({ network: { model: true, loopback: true }, defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-primary-only") } })).ref;
      const begin = (fallbackEndpoint: string) => ({ ...start(`http://127.0.0.1:${primary.port}/v1/chat/completions`), model: "primary", credentialRef,
        fallback: [{ protocol: "openai-compatible" as const, endpoint: fallbackEndpoint, model: "backup" }] });
      // 来源不同、是放行的回环：不带钥匙发过去，第二个来源收不到任何认证头。
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(), start: begin(`http://127.0.0.1:${other.port}/v1/chat/completions`), agent: { toolNames: [] } });
      expect((await terminal(run)).type).toBe("completed");
      expect(primary.seen.every((headers) => headers.authorization === "Bearer sk-primary-only")).toBe(true);
      expect(other.seen).toHaveLength(1);
      expect(other.seen[0]?.authorization).toBeUndefined();
      // 来源不同、不收不带钥匙的调用：准备时拒，跑失败时说清是钥匙没送过去。
      const refused = await runtime.startAgentRun({ session: await runtime.sessions.create(), start: begin("https://fallback.example.com/v1/chat/completions"), agent: { toolNames: [] } });
      const ended = await terminal(refused.run);
      expect(ended.type).toBe("failed");
      expect(ended.type === "failed" ? ended.error.safeMessage : "").toContain("this run's key is only sent to the endpoint it started with");
    } finally {
      await runtime.shutdown();
    }
  });

  it("C-02：带钥匙开跑、备选在另一个来源又不收不带钥匙的调用——那个来源零请求、零认证头，跑说清原因，不重试", async () => {
    const primary = await localModel(["primary"]);
    const other = await localModel();
    // 主目标是 App 连同端口点名的本机服务（回环开关关着）；备选那个端口没点名。
    const runtime = await runtimeWith({ network: { model: true }, defaults: { retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2 } } }, [`127.0.0.1:${primary.port}`]);
    try {
      const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-primary-only") } })).ref;
      const session = await runtime.sessions.create();
      const { run } = await runtime.startAgentRun({ session,
        start: { ...start(`http://127.0.0.1:${primary.port}/v1/chat/completions`), model: "primary", credentialRef,
          fallback: [{ protocol: "openai-compatible", endpoint: `http://127.0.0.1:${other.port}/v1/chat/completions`, model: "backup" }] },
        agent: { toolNames: [] } });
      const ended = await terminal(run);
      expect(ended.type).toBe("failed");
      expect(ended.type === "failed" ? ended.error.safeMessage : "").toContain("this run's key is only sent to the endpoint it started with");
      expect(other.seen).toHaveLength(0);
      // 按账看（不靠订阅时机）：主目标的 503 等过重试，那一次拒绝不会变、没有为它等待重试。
      const ledger = await session.replay(run.ref);
      const waits = ledger.filter((event) => event.type === "retry-waiting") as unknown as { model?: string }[];
      expect(waits.some((one) => one.model === "primary")).toBe(true);
      expect(waits.filter((one) => one.model === "backup")).toHaveLength(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("同一个来源换个模型名：照旧用开始时那把钥匙", async () => {
    const server = await localModel(["primary"]);
    const runtime = await runtimeWith({ network: { model: true, loopback: true }, defaults: { retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2 } } });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-same-origin") } })).ref;
      const endpoint = `http://127.0.0.1:${server.port}/v1/chat/completions`;
      const { run } = await runtime.startAgentRun({ session: await runtime.sessions.create(),
        start: { ...start(endpoint), model: "primary", credentialRef, fallback: [{ protocol: "openai-compatible", endpoint, model: "backup" }] }, agent: { toolNames: [] } });
      expect((await terminal(run)).type).toBe("completed");
      expect(server.models).toEqual(["primary", "backup"]);
      expect(server.seen.every((headers) => headers.authorization === "Bearer sk-same-origin")).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });

  it("解析一时失败是可以再试的（NETWORK_RESOLVE_FAILED，照常等待重试）；地址闸的拒绝不会变，不重试", async () => {
    let lookups = 0;
    const runtime = await runtimeWith({ network: { model: true }, defaults: { retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2 } } }, [],
      async () => { lookups += 1; throw new Error("temporary resolver failure"); });
    try {
      const credentialRef = (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-dns") } })).ref;
      const session = await runtime.sessions.create();
      const flaky = await runtime.startAgentRun({ session, start: { ...start("https://model.example/v1/chat/completions"), credentialRef }, agent: { toolNames: [] } });
      const flakyEnd = await terminal(flaky.run);
      // 跑的终态照旧归成出网失败（`MODEL_NETWORK_FAILED`），原因写着解析不出来。
      expect(flakyEnd.type === "failed" ? flakyEnd.error.safeMessage : "").toContain("could not be resolved");
      expect(lookups).toBe(3);
      expect((await session.replay(flaky.run.ref)).filter((event) => event.type === "retry-waiting")).toHaveLength(2);
      const policySession = await runtime.sessions.create();
      const policy = await runtime.startAgentRun({ session: policySession, start: { ...start("https://10.0.0.5/v1/chat/completions"), credentialRef }, agent: { toolNames: [] } });
      const policyEnd = await terminal(policy.run);
      expect(policyEnd.type === "failed" ? policyEnd.error.safeMessage : "").toContain("private or link-local");
      expect((await policySession.replay(policy.run.ref)).filter((event) => event.type === "retry-waiting")).toHaveLength(0);
    } finally {
      await runtime.shutdown();
    }
  });
});
