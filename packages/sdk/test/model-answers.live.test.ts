import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { createPrologueError, createRuntime, type ModelAnswerFields, type ModelAnswerReader, type ModelEvent, type PrologueHost } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { checkedAnswerFields } from "../src/host/core/index.js";
import { bound } from "./support/bound.js";

/** The App's own gateway says in its headers and error codes whether a request may be sent again; real Node Host, real HTTP. */
type Path = "single" | "agent";
type Read = Parameters<ModelAnswerReader["read"]>[0];
const FIELDS = { headers: ["X-Gateway-Max-Output"], rejection: ["code", "retryable", "error.kind"] };

const reject = (status: number, body: object, headers: Record<string, string> = {}) => (response: ServerResponse) => {
  response.writeHead(status, { "content-type": "application/json", "set-cookie": "session=private", ...headers });
  response.end(JSON.stringify(body));
};
const answer = (response: ServerResponse) => {
  response.writeHead(200, { "content-type": "text/event-stream", "x-gateway-max-output": "4096", "x-gateway-trace": "private-trace" });
  response.end('data: {"choices":[{"index":0,"delta":{"content":"done"}}],"usage":{"prompt_tokens":11,"completion_tokens":4}}\n\ndata: [DONE]\n\n');
};

async function call(path: Path, replies: readonly ((response: ServerResponse) => void)[], options: {
  read?: ModelAnswerReader["read"]; idleTimeoutMs?: number; timeoutMs?: number; key?: string; approve?: () => Promise<void>; fallback?: true;
  fields?: ModelAnswerFields | null; host?: (host: PrologueHost) => PrologueHost } = {}) {
  const storageRoot = await mkdtemp(join(tmpdir(), "prologue-model-answers-"));
  onTestFinished(() => rm(storageRoot, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () => { (replies[requests++] ?? answer)(response); });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const endpoint = `http://127.0.0.1:${String((server.address() as { port: number }).port)}/chat`;
  const reads: Read[] = [];
  const node = createNodeHost({ storageRoot, ...(options.approve && { beforeModelDispatch: options.approve }) });
  const runtime = await createRuntime({
    app: { appId: "prologue.model-answers", appVersion: "1.0.0" }, host: options.host?.(node) ?? node, preset: "local-agent",
    network: { model: true, loopback: true }, posture: { sandbox: "workspace-write" },
    defaults: { retry: { maxAttempts: 3, baseDelayMs: 5, maxDelayMs: 10 } },
    modelAnswers: { fieldsFor: () => options.fields === null ? undefined : options.fields ?? FIELDS, read(one) { reads.push(one); return options.read?.(one); } },
  });
  onTestFinished(async () => { await runtime.shutdown(); });
  const credentialRef = options.key === undefined ? undefined
    : (await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode(options.key) } })).ref;
  const start = { protocol: "openai-compatible" as const, endpoint, model: "gateway-model", messages: [{ role: "user" as const, text: "hello" }],
    ...(credentialRef && { credentialRef }), ...(options.fallback && { fallback: [{ protocol: "openai-compatible" as const, endpoint, model: "spare" }] }),
    ...(options.idleTimeoutMs !== undefined && { idleTimeoutMs: options.idleTimeoutMs }), ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }) };
  const run = path === "single" ? await (await runtime.sessions.create()).startRun(start)
    : (await runtime.startAgentRun({ ...(await bound(runtime)), start, agent: { idempotencyKey: "answers", mode: "build", toolNames: [] } })).run;
  const events: ModelEvent[] = [];
  const end = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
    events.push(event);
    if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve(event);
  }));
  return { end, events, reads, requests: () => requests, endpoint };
}

describe.each(["single", "agent"] as const)("the App reads its gateway's answer (%s)", path => {
  it("says a rejection may be sent again: the SDK waits as told, shows it, and counts both sends", async () => {
    const got = await call(path, [reject(400, { code: "upstream_busy", retryable: true, detail: "private words" })],
      { read: one => one.status < 400 ? undefined : { sendAgain: one.rejection["retryable"] === true, afterMs: 30 } });
    expect(got.end.type).toBe("completed");
    expect(got.requests()).toBe(2);
    expect(got.events.filter(event => event.type === "retry-waiting")).toMatchObject([{ attempt: 1, waitMs: 30, status: 400 }]);
    expect(got.events.filter(event => event.type === "usage-recorded")).toHaveLength(2);
  });

  it("says it may not: a status that is usually sent again is not", async () => {
    const got = await call(path, [reject(503, { code: "charged", retryable: false }, { "retry-after": "0" })],
      { read: one => ({ sendAgain: one.rejection["retryable"] === true }) });
    expect(got.end).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR", status: 503 } });
    expect(got.requests()).toBe(1);
  });

  it("says nothing: the status code decides, as without a reader", async () => {
    const got = await call(path, [reject(503, {}, { "retry-after": "0" })]);
    expect([got.end.type, got.requests()]).toEqual(["completed", 2]);
  });

  it("fails while reading: the request is not sent again", async () => {
    const got = await call(path, [reject(503, {}, { "retry-after": "0" })], { read: () => { throw new Error("the App broke"); } });
    expect(got.end).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR", status: 503 } });
    expect(got.requests()).toBe(1);
  });

  it("gets the fields it named and nothing else, of a rejection and of an accepted answer", async () => {
    const got = await call(path, [reject(429, { code: "upstream_busy", retryable: true, detail: "private words", error: { kind: "limit", message: "private" } },
      { "x-gateway-max-output": "1".repeat(300) })], { read: one => one.status < 400 ? undefined : { sendAgain: true, afterMs: 0 } });
    const target = { protocol: "openai-compatible", endpoint: got.endpoint, model: "gateway-model" };
    expect(got.reads).toEqual([
      { status: 429, headers: {}, rejection: { code: "upstream_busy", retryable: true, "error.kind": "limit" }, callId: expect.any(String), target },
      { status: 200, headers: { "x-gateway-max-output": "4096" }, rejection: {}, callId: expect.any(String), target },
    ]);
    expect(JSON.stringify([got.reads, got.events])).not.toMatch(/private/);
  });

  it("says it may, but not when: the provider's own Retry-After still holds", async () => {
    const got = await call(path, [reject(429, {}, { "retry-after": "1" })], { read: one => one.status < 400 ? undefined : { sendAgain: true } });
    expect(got.end.type).toBe("completed");
    expect(got.events.filter(event => event.type === "retry-waiting")).toMatchObject([{ waitMs: 1000, status: 429 }]);
  }, 15_000);

  it("says it may not: the spare model is not sent the same request either", async () => {
    const got = await call(path, [reject(503, { code: "charged" })], { fallback: true, read: () => ({ sendAgain: false }) });
    expect(got.end).toMatchObject({ type: "failed", error: { status: 503 } });
    expect(got.requests()).toBe(1);
  });

  it.each(["", "\n", "  "])("a value that repeats the key it was sent with never reaches the App (pasted with %j after it)", async after => {
    const key = "9f8a7b6c5d4e3f2a1b0c";
    const got = await call(path, [reject(401, { code: "bad_key", error: { kind: `Incorrect key provided: ${key}` } }, { "x-gateway-max-output": `for ${key}` })], { key: key + after });
    expect(got.reads).toMatchObject([{ status: 401, headers: {}, rejection: { code: "bad_key" } }]);
    expect(JSON.stringify([got.reads, got.events])).not.toContain(key);
  });

  it.each(["hangs", "breaks"] as const)("a rejection whose body %s is still that rejection, with what had come of it", async how => {
    const started = Date.now();
    const got = await call(path, [response => {
      response.writeHead(503, { "content-type": "application/json", "content-length": "500" });
      response.write('{"code":"charged"}');
      if (how === "breaks") setTimeout(() => response.socket?.resetAndDestroy(), 50);
    }], { idleTimeoutMs: 300, read: one => ({ sendAgain: one.rejection["code"] !== "charged" }) });
    expect(got.end).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR", status: 503 } });
    expect(got.requests()).toBe(1);
    expect(Date.now() - started).toBeLessThan(8_000);
  }, 15_000);

  it("the App's own approval taking longer than the quiet limit is not the provider's silence", async () => {
    const got = await call(path, [], { idleTimeoutMs: 100, approve: () => new Promise(resolve => { setTimeout(resolve, 400); }) });
    expect(got.end.type).toBe("completed");
    expect(got.requests()).toBe(1);
  });

  it("nor on a second hop: an answered redirect has ended the first one's silence", async () => {
    let asked = 0;
    const got = await call(path, [response => { response.writeHead(307, { location: "/elsewhere" }); response.end(); }],
      { idleTimeoutMs: 100, approve: () => new Promise(resolve => { setTimeout(resolve, ++asked === 2 ? 400 : 0); }) });
    expect(got.end.type).toBe("completed");
    expect([asked, got.requests()]).toEqual([2, 2]);
  });

  it("a stream that goes quiet after its first bytes says so, also on a Host whose error does not", async () => {
    const got = await call(path, [], { host: node => ({ ...node,
      async executeModelNetwork(input) { input.onDispatched?.(); input.onFrame('data: {"choices":[{"index":0,"delta":{"content":"half"}}]}\n\n'); throw createPrologueError("MODEL_NETWORK_FAILED", "The model stream went quiet."); },
      async inspectModelNetwork() { return { status: "failed", dispatched: true, retryable: false, retryAfterMs: undefined, idleTimedOut: true }; } }), fields: null });
    expect(got.end).toMatchObject({ type: "failed", error: { code: "MODEL_NETWORK_FAILED", reason: "idle-timeout" } });
  });

  it("a Host that cannot hand the fields over: the App was not asked, so nothing is sent again", async () => {
    const got = await call(path, [reject(503, {}, { "retry-after": "0" })], { read: () => ({ sendAgain: true }), host: node => ({ ...node,
      async inspectModelNetwork(handle) { const { answer: _unknown, ...known } = await node.inspectModelNetwork(handle); return known; } }) });
    expect(got.end).toMatchObject({ type: "failed", error: { status: 503 } });
    expect([got.requests(), got.reads.length]).toEqual([1, 0]);
  });

  it("a provider that takes the request and never answers is given up after the quiet limit, not after the whole call's", async () => {
    const started = Date.now();
    const got = await call(path, [() => undefined], { idleTimeoutMs: 200, timeoutMs: 60_000 });
    expect(got.end).toMatchObject({ type: "failed", error: { code: "MODEL_NETWORK_FAILED", reason: "idle-timeout" } });
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(got.requests()).toBe(1);
  }, 15_000);
});

it("only a model call's answer is read by name", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "prologue-model-answers-"));
  onTestFinished(() => rm(storageRoot, { recursive: true, force: true }));
  const host = createNodeHost({ storageRoot });
  host.allowNetwork({ mcp: true, loopback: true });
  await expect(host.prepareModelNetwork({ channel: "mcp", endpoint: "http://127.0.0.1:1/mcp", body: new Uint8Array(), timeoutMs: 1000, authScheme: "none",
    answerFields: { rejection: ["code"] } })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
});

it("names that carry a key or a session, or are no field, are refused", () => {
  for (const asked of [{ headers: ["Authorization"] }, { headers: ["set-cookie"] }, { headers: ["proxy-authenticate"] }, { headers: ["X-Goog-Api-Key"] }, { headers: ["two words"] },
    { headers: Array.from({ length: 17 }, (_, index) => `x-${String(index)}`) }, { rejection: ["a.b.c.d"] }, { rejection: ["a..b"] }, { rejection: "code" as never }]) {
    expect(() => checkedAnswerFields(asked)).toThrow(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));
  }
  expect(checkedAnswerFields({ headers: ["X-One", "x-one"], rejection: ["error.code"] })).toEqual({ headers: ["x-one"], rejection: ["error.code"] });
});
