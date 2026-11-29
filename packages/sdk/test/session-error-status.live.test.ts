import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type ModelEvent, type Runtime } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { deserializeEvents, serializeEvents } from "../src/session/core/index.js";

it.each([401, 429, 503])("HTTP %i survives a real Node Session restart without another request", async status => {
  const storageRoot = await mkdtemp(join(tmpdir(), "prologue-error-replay-"));
  let calls = 0;
  const server = createServer(async (request, response) => {
    for await (const _ of request) { /* Drain the synthetic request. */ }
    calls++;
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "private-provider-response" }));
  });
  const runtimes: Runtime[] = [];
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const bound = server.address();
    if (!bound || typeof bound === "string") throw new Error("Missing loopback address");
    const boot = async () => {
      const runtime = await createRuntime({ app: { appId: "prologue.error-replay", appVersion: "1.0.0" },
        host: createNodeHost({ storageRoot }), network: { model: true, loopback: true } });
      runtimes.push(runtime);
      return runtime;
    };
    const first = await boot();
    const session = await first.sessions.create();
    const credentialRef = (await first.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const run = await session.startRun({ protocol: "openai-compatible", endpoint: `http://127.0.0.1:${bound.port}/v1/chat/completions`,
      model: "fixture", credentialRef, messages: [{ role: "user", text: "public fixture" }] });
    await new Promise<void>(resolve => run.subscribe(event => {
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve();
    }));
    const before = await session.replay(run.ref);
    expect(before.find(event => event.type === "failed")).toMatchObject({ error: { code: "MODEL_HTTP_ERROR", status } });
    expect(serializeEvents(before)).not.toContain("private-provider-response");
    await first.shutdown();
    const second = await boot();
    const reopened = await second.sessions.open(session.ref);
    expect(reopened).toBeDefined();
    const after = await reopened!.replay(run.ref);
    expect(after).toEqual(before);
    expect(after.find(event => event.type === "failed")).toMatchObject({ error: { code: "MODEL_HTTP_ERROR", status } });
    expect(calls).toBe(1);
  } finally {
    await Promise.all(runtimes.map(runtime => runtime.shutdown()));
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(storageRoot, { recursive: true, force: true });
  }
});

it("error ledgers without HTTP status remain readable", () => {
  const events = deserializeEvents(JSON.stringify({ formatVersion: 2, events: [{ type: "failed", error: {
    __error: true, name: "PrologueError", message: "safe failure", code: "MODEL_HTTP_ERROR", safeMessage: "safe failure",
  } }] }));
  const event = events[0];
  expect(event?.type).toBe("failed");
  if (event?.type !== "failed") throw new Error("Missing failure");
  expect(event.error).toBeInstanceOf(Error);
  expect(event.error.code).toBe("MODEL_HTTP_ERROR");
  expect(event.error.status).toBeUndefined();
});

it("error projection keeps only safe integer HTTP statuses and no arbitrary properties", () => {
  for (const status of [400, 599, 200, 600, 429.5, "429", null]) {
    const error = Object.assign(new Error("safe failure"), { code: "MODEL_HTTP_ERROR", safeMessage: "safe failure",
      status, response: "private-provider-response" });
    const encoded = serializeEvents([{ type: "failed", error } as ModelEvent]);
    expect(encoded).not.toContain("private-provider-response");
    const decoded = JSON.parse(encoded) as { formatVersion: number; events: { error: { status?: unknown } }[] };
    expect(decoded.events[0]!.error.status).toBe(status === 400 || status === 599 ? status : undefined);
    // A malformed status in a stored ledger is not promoted to a safe error field either.
    const restored = deserializeEvents(JSON.stringify({ formatVersion: 2, events: [{ type: "failed", error: {
      __error: true, name: "PrologueError", message: "safe", code: "MODEL_HTTP_ERROR", safeMessage: "safe", status,
    } }] }))[0];
    if (restored?.type !== "failed") throw new Error("Missing failure");
    expect(restored.error.status).toBe(status === 400 || status === 599 ? status : undefined);
  }
});

it.each(["overflow", "dropped"] as const)("providerReason / retryable on a live %s failure survive replay and a Session restart", async (kind) => {
  const storageRoot = await mkdtemp(join(tmpdir(), "prologue-error-flags-"));
  const server = createServer(async (request, response) => {
    for await (const _ of request) { /* Drain the synthetic request. */ }
    if (kind === "overflow") {
      response.writeHead(400, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "maximum context length is 8192 tokens; private-provider-response" } }));
      return;
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.flushHeaders();
    setTimeout(() => response.socket?.resetAndDestroy(), 30);
  });
  const runtimes: Runtime[] = [];
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const bound = server.address();
    if (!bound || typeof bound === "string") throw new Error("Missing loopback address");
    const boot = async () => {
      const runtime = await createRuntime({ app: { appId: "prologue.error-flags", appVersion: "1.0.0" },
        host: createNodeHost({ storageRoot }), network: { model: true, loopback: true } });
      runtimes.push(runtime);
      return runtime;
    };
    const first = await boot();
    const session = await first.sessions.create();
    const credentialRef = (await first.credentials.write({ label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const run = await session.startRun({ protocol: "openai-compatible", endpoint: `http://127.0.0.1:${bound.port}/v1/chat/completions`,
      model: "fixture", credentialRef, messages: [{ role: "user", text: "public fixture" }] });
    const live = await new Promise<ModelEvent>(resolve => run.subscribe(event => {
      if (["completed", "failed", "cancelled"].includes(event.type)) resolve(event);
    }));
    if (live.type !== "failed") throw new Error("Expected a failure");
    const flags = kind === "overflow" ? { providerReason: "context-overflow" } : { retryable: true };
    expect(live.error).toMatchObject(flags);
    const replayed = (await session.replay(run.ref)).find(event => event.type === "failed");
    expect(replayed).toMatchObject({ error: flags });
    expect(serializeEvents(await session.replay(run.ref))).not.toContain("private-provider-response");
    await first.shutdown();
    const reopened = await (await boot()).sessions.open(session.ref);
    const after = (await reopened!.replay(run.ref)).find(event => event.type === "failed");
    expect(after).toMatchObject({ error: flags });
  } finally {
    await Promise.all(runtimes.map(runtime => runtime.shutdown()));
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(storageRoot, { recursive: true, force: true });
  }
});

it("stored ledgers: old errors without the flags still load; unknown flag values are not promoted", () => {
  const [old, odd] = deserializeEvents(JSON.stringify({ formatVersion: 2, events: [
    { type: "failed", error: { __error: true, name: "PrologueError", message: "safe", code: "MODEL_HTTP_ERROR", safeMessage: "safe" } },
    { type: "failed", error: { __error: true, name: "PrologueError", message: "safe", code: "MODEL_HTTP_ERROR", safeMessage: "safe",
      providerReason: "raw provider text", retryable: "yes" } },
  ] }));
  for (const event of [old, odd]) {
    if (event?.type !== "failed") throw new Error("Missing failure");
    expect((event.error as { providerReason?: unknown }).providerReason).toBeUndefined();
    expect((event.error as { retryable?: unknown }).retryable).toBeUndefined();
  }
});
