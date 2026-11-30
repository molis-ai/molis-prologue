import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

/**
 * 这一跑自己的账——真实 Node Host、真实 HTTP 流上的三个上限。
 *
 * 轮次、token、墙钟各管各的；预算单元测试在 `loop-budget-repair.test.ts`。这里要的是
 * 「真实的一跑，真的被拦下」：超限在向模型发出**之前**判，所以拦下之后模型请求数就停在那里；
 * 墙钟挡的是一次调用挂住不动，那时轮次和 token 一个都不会涨。
 */

const APP = { appId: "prologue.budget.live", appVersion: "0.1.0" };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isTerminal = (event: ModelEvent) => event.type === "completed" || event.type === "failed" || event.type === "cancelled";

async function waitFor<T>(probe: () => T | undefined, what: string, ms = 8000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

function callRead(response: ServerResponse, n: number, usage: object): void {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(
    `data: ${JSON.stringify({
      usage,
      choices: [{ delta: { tool_calls: [{ index: 0, id: `c${String(n)}`, type: "function", function: { name: "read", arguments: JSON.stringify({ path: n % 2 === 0 ? "a.ts" : "b.ts" }) } }] } }],
    })}\n\ndata: [DONE]\n\n`,
  );
}

const closers: (() => Promise<void> | void)[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function fixture(plan: (n: number, response: ServerResponse, onClose: (fn: () => void) => void) => void, clockReplyLagMs = 0) {
  const home = mkdtempSync(join(tmpdir(), "prologue-budget-live-"));
  dirs.push(home);
  mkdirSync(join(home, "project"));
  writeFileSync(join(home, "project", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(home, "project", "b.ts"), "export const b = 2;\n");
  let requests = 0;
  let dropped = 0;
  const server: Server = createServer(async (request, response) => {
    for await (const _chunk of request) void _chunk;
    const n = requests;
    requests += 1;
    response.on("close", () => {
      if (!response.writableEnded) dropped += 1;
    });
    plan(n, response, () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the model has no address");
  closers.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const host = createNodeHost({ storageRoot: join(home, "store") });
  if (clockReplyLagMs > 0) {
    const commit = host.storage.commit.bind(host.storage);
    const readClock = host.readClock.bind(host);
    let delayNextClock = false;
    host.storage.commit = async (input) => {
      const record = await commit(input);
      if (input.kind.endsWith("~runs") && input.metadata.state === "prepared") delayNextClock = true;
      return record;
    };
    host.readClock = async () => {
      const delay = delayNextClock;
      delayNextClock = false;
      const reading = await readClock();
      if (delay) await sleep(clockReplyLagMs);
      return reading;
    };
  }
  const runtime: Runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true, loopback: true },
    posture: { sandbox: "read-only" },
  });
  closers.push(() => runtime.shutdown().then(() => undefined));
  const credentialRef = (await runtime.credentials.write({ label: "scripted", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const grant = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const run = async (budget: Record<string, unknown>, timeoutMs?: number) => {
    const started = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: grant.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "scripted", messages: [{ role: "user", text: "keep reading" }], ...(timeoutMs === undefined ? {} : { timeoutMs }) },
      agent: { idempotencyKey: `budget-${Math.random().toString(36).slice(2, 8)}`, mode: "build", toolNames: ["read"], budget },
    });
    const events: ModelEvent[] = [];
    started.run.subscribe((event) => events.push(event));
    return { ...started, events };
  };
  return { run, requests: () => requests, dropped: () => dropped };
}

const failedWith = (events: ModelEvent[]) => {
  const end = events.find(isTerminal);
  return end?.type === "failed" ? end.error.code : end?.type;
};

describe("✅ 这一跑自己的账：真实 Host 上被真的拦下", () => {
  it("Run 开始读钟的回执迟到，也由 Agent 裁决墙钟耗尽，不误报网络超时", async () => {
    const f = await fixture(() => undefined, 25);
    const r = await f.run({ maxWallClockMs: 150 });
    await waitFor(() => r.events.find(isTerminal), "delayed clock budget", 1500);
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    await waitFor(() => f.dropped() === 1 ? true : undefined, "network cancelled after delayed clock");
    expect(f.requests()).toBe(1);
  });

  it("App 的更短超时仍生效，不被墙钟预算延长", async () => {
    const f = await fixture(() => undefined);
    const r = await f.run({ maxWallClockMs: 2000 }, 100);
    await waitFor(() => r.events.find(isTerminal), "App timeout", 1500);
    expect(failedWith(r.events)).toBe("MODEL_NETWORK_FAILED");
    expect(f.requests()).toBe(1);
    await waitFor(() => f.dropped() === 1 ? true : undefined, "timeout connection closure");
  });

  it("Retry-After 退避也受墙钟限制，终态后不再重试", async () => {
    const f = await fixture((_n, response) => {
      response.writeHead(503, { "retry-after": "1" });
      response.end("temporarily unavailable");
    });
    const r = await f.run({ maxWallClockMs: 250 });
    await waitFor(() => r.events.find(isTerminal), "backoff deadline", 1500);
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    await sleep(1100);
    expect(f.requests()).toBe(1);
    expect(r.events.filter(isTerminal)).toHaveLength(1);
  });

  it("费用未知且设置了费用上限：第一笔如实记账，第二次派出前失败", async () => {
    const f = await fixture((n, response) => callRead(response, n, { prompt_tokens: 1, completion_tokens: 1 }));
    const r = await f.run({ maxTurns: 5, maxCost: { amount: 0.01, currency: "USD" } });
    await waitFor(() => r.events.find(isTerminal), "cost budget termination");
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    expect(f.requests()).toBe(1);
    expect(r.events.filter((one) => one.type === "usage-recorded")).toHaveLength(1);
  });

  it("一次真实 HTTP 调用挂住：墙钟到期收口并断开服务端连接", async () => {
    const f = await fixture(() => undefined);
    const r = await f.run({ maxTurns: 5, maxWallClockMs: 300 });
    await waitFor(() => r.events.find(isTerminal), "wall clock termination", 1500);
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    await waitFor(() => f.dropped() === 1 ? true : undefined, "actual network cancellation");
    expect(f.requests()).toBe(1);
  });

  it("**轮次：到上限就停，之后零请求**", async () => {
    const f = await fixture((n, response) => callRead(response, n, { prompt_tokens: 1, completion_tokens: 1 }));
    const r = await f.run({ maxTurns: 2 });
    await waitFor(() => r.events.find(isTerminal), "the run to end");
    // 轮次用完和其余预算同一类终态（A-08）：码是 `AGENT_BUDGET_EXCEEDED`，话里说清用了几轮。
    const end = r.events.find(isTerminal);
    expect(end?.type).toBe("failed");
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    expect(end?.type === "failed" ? end.error.message : "").toMatch(/used all 2 of its turns/);
    expect(f.requests()).toBe(2);
    await sleep(200);
    expect(f.requests()).toBe(2);
  }, 30_000);

  it("**token：花够了就停，下一次发出之前判**", async () => {
    // 每次报 7 + 3 = 10 个 token，上限 10：第一次花完就够了。
    const f = await fixture((n, response) => callRead(response, n, { prompt_tokens: 7, completion_tokens: 3 }));
    const r = await f.run({ maxTurns: 20, maxTokens: 10 });
    await waitFor(() => r.events.find(isTerminal), "the run to end");
    expect(failedWith(r.events)).toBe("AGENT_BUDGET_EXCEEDED");
    expect(f.requests()).toBe(1);
  }, 30_000);

  it("墙钟到点取消正在等待的第二次请求，之后没有第三次派出", async () => {
    // 每次回复都要 300ms；墙钟 500ms：第二次等回复时就应到期。
    const f = await fixture((n, response) => {
      setTimeout(() => callRead(response, n, { prompt_tokens: 1, completion_tokens: 1 }), 300);
    });
    const r = await f.run({ maxTurns: 20, maxWallClockMs: 500 });
    await waitFor(() => r.events.find(isTerminal), "the run to end");
    const end = r.events.find(isTerminal);
    expect(end?.type).toBe("failed");
    expect(end?.type === "failed" ? end.error.code : undefined).toBe("AGENT_BUDGET_EXCEEDED");
    expect(f.requests()).toBe(2);
    await sleep(300);
    expect(f.requests()).toBe(2);
  }, 30_000);
});
