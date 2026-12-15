import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  createPrologueError, createRuntime, isTerminalEventType,
  type ModelDispatchAttempt, type ModelEvent, type Run, type StartRunInput,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";

type Path = "single" | "agent";
type Reply = 401 | 403 | 429 | 503 | "before-headers" | "empty-drop" | "partial" | "hold" | "wait" | "tool" | "answer" | "redirect" | "anthropic";
const frame = (delta: object) => `data: ${JSON.stringify({
  model: "reported-model", choices: [{ index: 0, delta }], usage: { prompt_tokens: 11, completion_tokens: 4 },
})}\n\n`;

function respond(response: ServerResponse, reply: Reply) {
  if (reply === "before-headers") {
    response.socket?.destroy();
    return;
  }
  if (typeof reply === "number" || reply === "wait") {
    response.writeHead(reply === "wait" ? 429 : reply, { "retry-after": reply === "wait" ? "60" : "0" });
    response.end('{"error":"provider-private-body"}');
    return;
  }
  if (reply === "redirect") {
    response.writeHead(307, { location: "/destination?tenant=private-query" });
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": "text/event-stream" });
  if (reply === "partial" || reply === "empty-drop" || reply === "hold") {
    response.flushHeaders();
    if (reply !== "empty-drop") response.write(frame({ content: "partial" }));
    if (reply !== "hold") setTimeout(() => response.socket?.resetAndDestroy(), 35);
    return;
  }
  if (reply === "anthropic") {
    response.end([
      { type: "message_start", message: { model: "other-provider" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "new protocol" } },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 8 } },
      { type: "message_stop" },
    ].map(message => `data: ${JSON.stringify(message)}\n\n`).join(""));
    return;
  }
  const delta = reply === "tool"
    ? { tool_calls: [{ index: 0, id: "lookup-1", type: "function", function: { name: "lookup", arguments: "{}" } }] }
    : { content: "done" };
  response.end(frame(delta) + "data: [DONE]\n\n");
}

const receipts = (events: readonly ModelEvent[]) => events.filter(e => e.type === "usage-recorded");
const protocol = "openai-compatible";
const app = { appId: "prologue.model-attempts", appVersion: "1.0.0" };

async function start(path: Path, replies: readonly Reply[], options: {
  deny?: ModelDispatchAttempt["kind"];
  guard?: (attempt: ModelDispatchAttempt) => Promise<void>;
  prepareFailure?: "MODEL_NOT_FOUND" | "NETWORK_RESOLVE_FAILED";
  fallback?: "none" | "cross-origin" | "anthropic";
  defaults?: boolean;
  retryUnanswered?: boolean;
  noHook?: boolean;
  cancelOn?: "text-delta" | "retry-waiting";
} = {}) {
  const storageRoot = await mkdtemp(join(tmpdir(), "prologue-model-attempts-"));
  onTestFinished(() => rm(storageRoot, { recursive: true, force: true }));
  const requests: { model: string; authenticated: boolean; tools: string[]; origin: string; anthropic: boolean }[] = [];
  const approvals: ModelDispatchAttempt[] = [];
  const executed: string[] = [];
  async function listen() {
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw) as { model: string; tools?: { function?: { name: string }; name?: string }[] };
      requests.push({ model: body.model, authenticated: !!request.headers.authorization,
        anthropic: !!request.headers["x-api-key"] && !!request.headers["anthropic-version"],
        tools: (body.tools ?? []).map(tool => tool.function?.name ?? tool.name!), origin: request.headers.host! });
      respond(response, replies[requests.length - 1] ?? "answer");
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(async () => {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No local server");
    return `http://127.0.0.1:${address.port}/chat`;
  }
  const endpoint = await listen();
  const backup = options.fallback === "cross-origin" ? await listen() : endpoint;
  const base = createNodeHost({ storageRoot,
    ...(options.retryUnanswered && { retryUnansweredModelCalls: true }),
    ...(!options.noHook && {
    beforeModelDispatch: async (attempt?: ModelDispatchAttempt) => {
      if (!attempt) throw new Error("Missing model dispatch facts");
      approvals.push(attempt);
      if (attempt.kind === options.deny) throw new Error("App denied this send");
      await options.guard?.(attempt);
    },
  }) });
  let prepares = 0;
  const runtime = await createRuntime({
    app, host: { ...base, async prepareModelNetwork(request) {
      // Inject only the preparation error. All actual sends use Node and real HTTP.
      if (++prepares === 1 && options.prepareFailure) throw createPrologueError(options.prepareFailure, "Preparation failed");
      return base.prepareModelNetwork(request);
    } },
    preset: "local-agent", network: { model: true, loopback: true },
    ...(options.defaults !== false && { defaults: { retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 2 } } }),
  });
  onTestFinished(async () => { await runtime.shutdown(); });
  const credentialRef = (await runtime.credentials.write({
    label: "fixture", secret: { plaintext: new TextEncoder().encode("synthetic-key") },
  })).ref;
  const session = await runtime.sessions.create();
  const backupProtocol = options.fallback === "anthropic" ? "anthropic-compatible" : protocol;
  const input: StartRunInput = {
    protocol, endpoint: endpoint + "?tenant=private-query", model: "primary", credentialRef,
    messages: [{ role: "user", text: "look up a value" }],
    ...(options.fallback !== "none" && { fallback: [{ protocol: backupProtocol, endpoint: backup, model: "backup" }] }),
  };
  const run: Run = path === "single" ? await session.startRun(input) : (await runtime.startAgentRun({
    session, start: input, agent: { toolNames: ["lookup"] },
    tools: [{ registration: { name: "lookup", description: "Look up a value", effectKind: "read",
      parameters: { type: "object", properties: {} }, timeoutMs: 1000 },
      run: async () => { executed.push("lookup"); return "found"; } }],
  })).run;
  const events: ModelEvent[] = [];
  const ended = new Promise<ModelEvent[]>(resolve => run.subscribe(event => {
    events.push(event);
    if (event.type === options.cancelOn) void run.cancel();
    if (isTerminalEventType(event.type)) resolve(events);
  }));
  async function replayAfterRestart() {
    await runtime.shutdown();
    const other = await createRuntime({ app, host: createNodeHost({ storageRoot }), preset: "local-agent" });
    try {
      const reopened = await other.sessions.open(session.ref);
      return await reopened!.replay(run.ref);
    } finally { await other.shutdown(); }
  }
  return { requests, approvals, executed, run, ended, runtime, replayAfterRestart };
}

describe.each(["single", "agent"] as const)("%s model dispatch and settlement", path => {
  it.each([429, 503, "empty-drop"] as const)("retries %s once, switches once and pairs every actual send with its receipt", async reply => {
    const f = await start(path, [reply, reply, "answer"]);
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("completed");
    expect(f.requests.map(r => r.model)).toEqual(["primary", "primary", "backup"]);
    if (path === "agent") for (const request of f.requests) expect(request.tools).toContain("lookup");
    expect(f.requests.map(r => r.authenticated)).toEqual([true, true, true]);
    const failure = { dispatched: true, retryable: true, unanswered: reply === "empty-drop",
      ...(reply === "empty-drop" ? { code: "MODEL_NETWORK_FAILED" } : { code: "MODEL_HTTP_ERROR", status: reply }) };
    const records = receipts(events);
    expect(records.map(r => r.callId)).toEqual(f.approvals.map(a => a.callId));
    expect(new Set(records.map(r => r.callId)).size).toBe(3);
    expect(records.map(r => r.attempt)).toEqual([
      { sequence: 1, kind: "first", model: "primary", protocol, outcome: "failed", failure },
      { sequence: 2, kind: "retry", model: "primary", protocol, outcome: "failed", failure },
      { sequence: 3, kind: "fallback", model: "backup", protocol, reportedModel: "reported-model", outcome: "completed" },
    ]);
    expect(f.approvals.map(a => a.previousFailure)).toEqual([undefined, failure, failure]);
    expect(f.approvals.map(a => [a.sequence, a.kind])).toEqual([[1, "first"], [2, "retry"], [3, "fallback"]]);
    expect(f.approvals.map(a => a.target)).toEqual(f.requests.map(r => ({
      protocol, model: r.model, endpoint: `http://${r.origin}/chat`,
    })));
    expect(f.runtime.usageEntries().map(e => e.receipt)).toEqual(records.map(r => r.receipt));
    expect(records.map(r => r.receipt.output)).toEqual([{ source: "unknown" }, { source: "unknown" }, { source: "reported", tokens: 4 }]);
    expect(events.filter(e => e.type === "retry-waiting")).toHaveLength(1);
    expect(events.filter(e => e.type === "fallback")).toMatchObject([{ from: "primary", to: "backup", callId: records[2]!.callId }]);
    expect(events.filter(e => e.type === "model-reported")).toEqual([{ type: "model-reported", model: "reported-model", callId: records[2]!.callId }]);
    expect(JSON.stringify([events, f.approvals])).not.toMatch(/private-query|credentialRef|synthetic-key|provider-private-body/);
    expect(JSON.stringify(records)).not.toContain("127.0.0.1");
    const recovered = await f.replayAfterRestart();
    expect(receipts(recovered)).toEqual(records);
    expect(recovered.filter(e => e.type === "fallback" || e.type === "model-reported"))
      .toEqual(events.filter(e => e.type === "fallback" || e.type === "model-reported"));
    expect(f.requests).toHaveLength(3);
  });

  it.each([false, true])("retries a pre-header drop only with Host opt-in (%s)", async retryUnanswered => {
    const f = await start(path, ["before-headers", "before-headers", "answer"], { retryUnanswered, defaults: false });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe(retryUnanswered ? "completed" : "failed");
    expect(f.requests.map(r => r.model)).toEqual(retryUnanswered ? ["primary", "primary", "backup"] : ["primary"]);
    expect(receipts(events).map(r => r.callId)).toEqual(f.approvals.map(a => a.callId));
    expect(receipts(events)[0]?.attempt).toMatchObject({ outcome: "failed",
      failure: { dispatched: true, retryable: retryUnanswered, unanswered: retryUnanswered } });
    if (retryUnanswered) expect(f.approvals[1]?.previousFailure).toMatchObject({ unanswered: true, retryable: true });
  });

  it("uses the Runtime default retry count with an explicit backup, then restarts that count on the backup", async () => {
    const f = await start(path, [429, 503, 429, 503, "answer"], { defaults: false, noHook: true });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("completed");
    expect(f.requests.map(r => r.model)).toEqual(["primary", "primary", "primary", "backup", "backup"]);
    expect(receipts(events).map(r => [r.attempt?.sequence, r.attempt?.kind]))
      .toEqual([[1, "first"], [2, "retry"], [3, "retry"], [4, "fallback"], [5, "retry"]]);
    expect(events.filter(e => e.type === "retry-waiting").map(e => e.attempt)).toEqual([1, 2, 1]);
  });

  it.each(["first", "retry", "fallback"] as const)("stops before an App-denied %s without charging or changing targets", async deny => {
    const f = await start(path, [429, 503], { deny });
    const events = await f.ended;
    const sent = deny === "first" ? 0 : deny === "retry" ? 1 : 2;
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_NOT_AUTHORIZED" } });
    expect(f.approvals.at(-1)?.kind).toBe(deny);
    expect(f.requests.map(r => r.model)).toEqual(Array(sent).fill("primary"));
    expect(f.approvals).toHaveLength(sent + 1);
    expect(receipts(events).map(e => e.callId)).toEqual(f.approvals.slice(0, sent).map(a => a.callId));
    expect(f.runtime.usageEntries()).toHaveLength(sent);
    expect(events.some(e => e.type === "fallback")).toBe(false);
  });

  it.each([401, 403] as const)("reports %i to the subscriber without another approval, retry or switch", async status => {
    const f = await start(path, [status]);
    const events = await f.ended;
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "MODEL_HTTP_ERROR", status } });
    expect(f.requests).toHaveLength(1);
    expect(f.approvals).toHaveLength(1);
    expect(receipts(events)).toMatchObject([{ callId: f.approvals[0]!.callId, attempt: { outcome: "failed",
      failure: { code: "MODEL_HTTP_ERROR", status, dispatched: true, retryable: false, unanswered: false } } }]);
    expect(events.some(e => e.type === "retry-waiting" || e.type === "fallback")).toBe(false);
  });

  it.each(["allow", "deny", "no-hook"] as const)("MODEL_NOT_FOUND in preparation only proposes the backup (%s)", async permission => {
    const deny = permission === "deny";
    const f = await start(path, ["answer"], { prepareFailure: "MODEL_NOT_FOUND", ...(deny && { deny: "fallback" }), noHook: permission === "no-hook" });
    const events = await f.ended;
    if (permission !== "no-hook") expect(f.approvals).toMatchObject([{ sequence: 2, kind: "fallback", target: { model: "backup" },
      previousFailure: { code: "MODEL_NOT_FOUND", dispatched: false, retryable: false, unanswered: false } }]);
    expect(f.requests.map(r => r.model)).toEqual(deny ? [] : ["backup"]);
    expect(receipts(events)).toHaveLength(deny ? 0 : 1);
    expect(events.filter(e => e.type === "fallback")).toHaveLength(deny ? 0 : 1);
    expect(events.at(-1)).toMatchObject(deny ? { type: "failed", error: { code: "EFFECT_NOT_AUTHORIZED" } } : { type: "completed" });
  });

  it("hands the original, undispatched preparation failure to the next authorization check", async () => {
    const f = await start(path, ["answer"], { prepareFailure: "NETWORK_RESOLVE_FAILED" });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("completed");
    expect(f.approvals).toMatchObject([{ sequence: 2, kind: "retry", target: { model: "primary" },
      previousFailure: { code: "NETWORK_RESOLVE_FAILED", dispatched: false, retryable: false, unanswered: false } }]);
    expect(f.requests.map(r => r.model)).toEqual(["primary"]);
    expect(receipts(events)).toMatchObject([{ callId: f.approvals[0]?.callId, attempt: { sequence: 2, outcome: "completed" } }]);
  });

  it("retains partial output and never resends it", async () => {
    const f = await start(path, ["partial"]);
    const events = await f.ended;
    expect(events.filter(e => e.type === "text-delta")).toMatchObject([{ text: "partial" }]);
    expect(events.at(-1)?.type).toBe("failed");
    expect(receipts(events)).toMatchObject([{ attempt: { outcome: "failed", reportedModel: "reported-model",
      failure: { dispatched: true, retryable: false, unanswered: false } } }]);
    expect(f.requests).toHaveLength(1);
    expect(f.approvals).toHaveLength(1);
  });

  it("cancels the dispatched stream and settles it once", async () => {
    const f = await start(path, ["hold"], { cancelOn: "text-delta" });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(receipts(events)).toMatchObject([{ callId: f.approvals[0]!.callId, attempt: { outcome: "cancelled" } }]);
    expect(f.requests).toHaveLength(1);
    expect(f.approvals).toHaveLength(1);
  });

  it("wakes on cancellation during Retry-After without approving another send", async () => {
    const f = await start(path, ["wait"], { cancelOn: "retry-waiting" });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("cancelled");
    expect(events.find(e => e.type === "retry-waiting")).toMatchObject({ waitMs: 60_000 });
    expect(f.requests).toHaveLength(1);
    expect(f.approvals).toHaveLength(1);
    expect(receipts(events)).toMatchObject([{ attempt: { outcome: "failed" } }]);
  });

  it("cancels during backup authorization without sending it or counting it", async () => {
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const f = await start(path, [503, 503], { guard: async attempt => {
      if (attempt.kind === "fallback") { entered.resolve(); await release.promise; }
    } });
    try {
      await entered.promise;
      await f.run.cancel();
      const events = await f.ended;
      expect(events.at(-1)?.type).toBe("cancelled");
      expect(f.requests.map(r => r.model)).toEqual(["primary", "primary"]);
      expect(receipts(events)).toHaveLength(2);
      expect(events.some(e => e.type === "fallback")).toBe(false);
    } finally { release.resolve(); }
  });

  it("obeys explicit retry limits without a backup", async () => {
    const f = await start(path, [503, 429], { fallback: "none" });
    const events = await f.ended;
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { status: 429 } });
    expect(f.requests.map(r => r.model)).toEqual(["primary", "primary"]);
    expect(receipts(events).map(e => e.attempt?.kind)).toEqual(["first", "retry"]);
    expect(events.some(e => e.type === "fallback")).toBe(false);
  });

  it("keeps the original default without a hook, explicit retry policy or backup", async () => {
    const f = await start(path, [429, "answer"], { fallback: "none", defaults: false, noHook: true });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe(path === "single" ? "failed" : "completed");
    expect(f.requests).toHaveLength(path === "single" ? 1 : 2);
    expect(events.some(e => e.type === "fallback")).toBe(false);
  });

  it("rebuilds the wire and parses the new protocol on fallback", async () => {
    const f = await start(path, [429, 503, "anthropic"], { fallback: "anthropic" });
    const events = await f.ended;
    expect(events.at(-1)?.type).toBe("completed");
    expect(events.filter(e => e.type === "text-delta")).toMatchObject([{ text: "new protocol" }]);
    expect(f.requests.map(r => [r.authenticated, r.anthropic])).toEqual([[true, false], [true, false], [false, true]]);
    if (path === "agent") expect(f.requests[2]?.tools).toContain("lookup");
    expect(f.approvals[2]?.target.protocol).toBe("anthropic-compatible");
    expect(receipts(events)[2]).toMatchObject({ callId: f.approvals[2]?.callId,
      attempt: { protocol: "anthropic-compatible", model: "backup", reportedModel: "other-provider", outcome: "completed" },
      receipt: { output: { source: "reported", tokens: 8 } } });
  });

  it("checks the actual redirect destination and retains the outgoing hop when denied", async () => {
    const f = await start(path, ["redirect"], { guard: async attempt => {
      if (attempt.target.endpoint.endsWith("/destination")) throw new Error("Redirect denied");
    } });
    const events = await f.ended;
    expect(events.at(-1)).toMatchObject({ type: "failed", error: { code: "EFFECT_NOT_AUTHORIZED" } });
    expect(f.requests).toHaveLength(1);
    expect(f.approvals.map(a => a.target.endpoint)).toEqual(["/chat", "/destination"].map(p => `http://${f.requests[0]!.origin}${p}`));
    expect(f.approvals[1]?.callId).toBe(f.approvals[0]?.callId);
    expect(receipts(events)).toMatchObject([{ callId: f.approvals[0]?.callId,
      attempt: { outcome: "failed", failure: { code: "EFFECT_NOT_AUTHORIZED", dispatched: true } } }]);
  });

  it("withholds the starting key at a different origin", async () => {
    const f = await start(path, [429, 503, "answer"], { fallback: "cross-origin" });
    expect((await f.ended).at(-1)?.type).toBe("completed");
    expect(f.requests.map(r => r.authenticated)).toEqual([true, true, false]);
    expect(f.requests[2]!.origin).not.toBe(f.requests[0]!.origin);
    expect(f.approvals[2]!.target.endpoint).toBe(`http://${f.requests[2]!.origin}/chat`);
  });
});

it("a real Agent tool result starts a fresh logical model call with its own approval and receipt", async () => {
  const f = await start("agent", [503, 503, "tool", "answer"]);
  const events = await f.ended;
  expect(events.at(-1)?.type).toBe("completed");
  expect(f.executed).toEqual(["lookup"]);
  expect(events.filter(e => e.type === "tool-result")).toMatchObject([{ callId: "lookup-1", name: "lookup", text: "found" }]);
  expect(f.approvals.map(a => [a.kind, a.sequence])).toEqual([["first", 1], ["retry", 2], ["fallback", 3], ["first", 1]]);
  expect(f.approvals[3]?.previousFailure).toBeUndefined();
  expect(f.requests.map(r => r.model)).toEqual(["primary", "primary", "backup", "primary"]);
  expect(receipts(events).map(e => e.callId)).toEqual(f.approvals.map(a => a.callId));
});
