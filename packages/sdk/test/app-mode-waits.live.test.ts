import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, type CheckerResult, type CheckRequest, type ConditionCheckers, type ModelEvent, type Run, type Runtime, type ScenarioPack } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

type Request = { tools?: Array<{ function: { name: string } }>; messages: unknown[] };
const waitArgs = { on: [{ kind: "external", checker: "connection@1", params: { id: "account-1" } }], reason: "本人接入后继续原任务" };
const pack: ScenarioPack = {
  id: "connection-business", version: "1.0.0", source: { kind: "app-embedded" },
  needs: { hostCapabilities: [], executors: ["lookup"] }, permissions: { tools: ["lookup"], network: [], paths: [] },
  memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: false }],
  planning: { plannedBy: "assistant", planFirst: false }, config: {},
  tools: [{ executor: "lookup", registration: { name: "lookup", version: "1", description: "Read the connected account",
    parameters: { type: "object", properties: {}, additionalProperties: false }, effectKind: "safe-read", gate: "broker", timeoutMs: 5000, idempotency: "none" } }],
};
function respond(response: ServerResponse, turn: number, args: object) {
  const delta = turn === 0 || turn === 2
    ? { tool_calls: [{ index: 0, id: `call-${turn}`, type: "function", function: { name: turn === 0 ? "board-wait" : "lookup", arguments: JSON.stringify(turn === 0 ? args : {}) } }] }
    : { content: turn === 1 ? "等待本人接入。" : "原任务已完成。" };
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.end(`data: ${JSON.stringify({ choices: [{ delta }], usage: { prompt_tokens: 7, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`);
}
async function until(check: () => boolean, why: string) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(why);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
async function terminal(run: Run) {
  const events: ModelEvent[] = [];
  const stop = run.subscribe(event => { events.push(event); });
  try {
    await until(() => events.some(event => ["completed", "failed", "cancelled"].includes(event.type)), `run ${run.ref.id} did not finish`);
    expect(events.at(-1)?.type, JSON.stringify(events)).toBe("completed");
    return events;
  } finally { stop(); }
}

async function fixture(args: object = waitArgs) {
  const home = mkdtempSync(join(tmpdir(), "prologue-app-waits-"));
  const requests: Request[] = [], workspaceCalls: string[] = [], checks: CheckRequest[] = [], signals: AbortSignal[] = [];
  const state = { allowed: true, ready: false, readOnly: true, businessCalls: 0, hold: undefined as Promise<CheckerResult> | undefined };
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw) as Request);
    respond(response, requests.length - 1, args);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("missing endpoint");
  const conditionCheckers: ConditionCheckers = {
    describe: (id, version) => id === "connection" && version === "1" ? {
      readOnly: state.readOnly,
      checkParams: value => typeof value === "object" && value !== null && !Array.isArray(value) && "id" in value && value.id === "account-1" ? undefined : "invalid account",
    } : undefined,
    check: async (request, signal) => {
      checks.push(request); signals.push(signal);
      if (!state.allowed) return { status: "unknown", refused: { code: "ACCOUNT_ACCESS_REVOKED" } };
      if (state.hold) return state.hold;
      return { status: state.ready ? "satisfied" : "pending" };
    },
  };
  const executors = { lookup: async () => { state.businessCalls++; return "account-1: original task data"; } };
  const open = () => {
    const actual = createNodeHost({ storageRoot: join(home, "store") });
    const forbidden = new Set(["authorizeRoot", "listDirectory", "searchFiles", "readFile", "readBinary", "readBytes", "writeFile", "applyPatch", "prepareCommand", "runCommand"]);
    const host = new Proxy(actual, { get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      return typeof value !== "function" ? value : (...values: unknown[]) => {
        if (forbidden.has(String(key))) workspaceCalls.push(String(key));
        return value.apply(target, values);
      };
    } });
    return createRuntime({ app: { appId: "prologue.app-waits", appVersion: "1.0.0" }, host, preset: "local-agent",
      network: { model: true, loopback: true }, conditionCheckers,
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      config: { waits: { autoContinue: false, external: { minFirstMs: 20, maxIntervalMs: 60 } } } });
  };
  let runtime: Runtime = await open();
  let session = await runtime.sessions.create({ pack, executors });
  const credential = () => runtime.credentials.write({ label: "loopback fixture", secret: { plaintext: new TextEncoder().encode("synthetic") } });
  let credentialRef = (await credential()).ref;
  const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "task", title: "original account task", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
  const start = (key: string, bound = true) => runtime.startAgentRun({ session, workspace: "app",
    ...(bound ? { collaboration: { board: board.ref.id, node: "task" } } : {}), history: "session",
    start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "m", messages: [{ role: "user", text: "用 account-1 的资料完成原任务" }] },
    agent: { idempotencyKey: key, mode: "build", toolNames: ["board-wait", "lookup"] } });
  const step = () => runtime.boards.get(board.ref).nodes[0]!;
  return { get runtime() { return runtime; }, get session() { return session; }, get credentialRef() { return credentialRef; }, board, state, checks, signals, requests, workspaceCalls, step, start,
    async park() {
      const { run } = await start("initial");
      const events = await terminal(run);
      await until(() => step().attempts.every(attempt => attempt.state === "settled"), "attempt did not settle");
      return events;
    },
    async reopen() {
      await runtime.shutdown(); runtime = await open();
      // The default Node Host credential store is volatile; the App supplies its model credential on each boot.
      credentialRef = (await credential()).ref;
      const reopened = await runtime.sessions.open(session.ref, { pack, executors });
      if (!reopened) throw new Error("session disappeared");
      session = reopened;
    },
    async close() {
      await runtime.shutdown(); server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      rmSync(home, { recursive: true, force: true });
    },
  };
}

it("ATW-01/02: an App-tools wait survives Node Host restart, checks without model calls, and continues the same Session once", async () => {
  const f = await fixture();
  try {
    await f.park();
    expect([f.step().state, f.step().continuation?.state]).toEqual(["waiting", "armed"]);
    expect(f.requests[0]?.tools?.map(tool => tool.function.name).sort()).toEqual(["board-wait", "lookup"]);
    await until(() => f.checks.length >= 2, "checker did not run twice");
    expect(f.requests).toHaveLength(2);
    const wait = f.runtime.waits.list()[0]!;
    expect(wait).toMatchObject({ by: "agent", state: "waiting", session: f.session.ref });
    expect(f.checks[0]?.scope).toEqual({ board: f.board.ref.id, node: "task", generation: 1 });

    await f.reopen();
    expect(f.runtime.waits.get(wait.ref.id)).toMatchObject({ state: "waiting", checks: { generation: 2 } });
    f.state.ready = true;
    await until(() => f.step().continuation?.state === "eligible", "reopened wait did not become eligible");
    expect(f.requests).toHaveLength(2);
    const continuation = f.step().continuation!;
    const claim = { ref: f.board.ref, nodeId: "task", revision: continuation.revision, claim: { mode: "start" as const } };
    const claims = await Promise.allSettled([f.runtime.boards.claimContinuation(claim), f.runtime.boards.claimContinuation(claim)]);
    expect(claims.map(result => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const next = await f.start(continuation.requestKey);
    // Starting under the continuation's request key consumes the existing claim in the production start path.
    await terminal(next.run);
    expect(f.state.businessCalls).toBe(1);
    expect(f.step().continuation).toMatchObject({ state: "started", run: next.run.ref });
    expect(f.runtime.waits.get(wait.ref.id)?.state).toBe("satisfied");
    expect(f.workspaceCalls).toEqual([]);
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("ATW-03: no binding hides and rejects board-wait; another Session cannot bind the owned node", async () => {
  const f = await fixture();
  try {
    await terminal((await f.start("unbound", false)).run);
    expect(f.requests[0]?.tools?.map(tool => tool.function.name)).toEqual(["lookup"]);
    expect(JSON.stringify(f.requests[1])).toContain("requested a tool not declared for that request");
    expect(f.runtime.waits.list()).toEqual([]);
    const other = await f.runtime.sessions.create({ pack, executors: { lookup: async () => "forbidden" } });
    await expect(f.runtime.startAgentRun({ session: other, workspace: "app", collaboration: { board: f.board.ref.id, node: "task" },
      start: { protocol: "openai-compatible", endpoint: "http://127.0.0.1:1/chat", credentialRef: f.credentialRef, model: "m", messages: [{ role: "user", text: "task" }] },
      agent: { idempotencyKey: "foreign", toolNames: ["board-wait"] } })).rejects.toMatchObject({ code: "TASKBOARD_NOT_ASSIGNED" });
    expect(f.requests).toHaveLength(2);
    expect([f.checks, f.workspaceCalls]).toEqual([[], []]);
  } finally { await f.close(); }
});

it.each([
  { checker: "missing@1", params: { id: "account-1" }, readOnly: true, code: "WAIT_CHECKER_UNKNOWN" },
  { checker: "connection@1", params: { id: "account-1" }, readOnly: false, code: "WAIT_CONDITION_INVALID" },
  { checker: "connection@1", params: { id: "other-account" }, readOnly: true, code: "WAIT_CONDITION_INVALID" },
])("ATW-03: an inadmissible checker creates no wait ($code, $checker, $readOnly)", async ({ checker, params, readOnly, code }) => {
  const f = await fixture({ on: [{ kind: "external", checker, params }], reason: "connect" });
  f.state.readOnly = readOnly;
  try {
    const events = await f.park();
    expect(JSON.stringify(events)).toContain(code);
    expect(f.runtime.waits.list()).toEqual([]);
    expect(f.step().continuation).toBeUndefined();
    expect([f.checks, f.workspaceCalls, f.state.businessCalls]).toEqual([[], [], 0]);
  } finally { await f.close(); }
});

it.each([
  { kind: "node", board: "foreign-board", node: "foreign-step" },
  { kind: "command", task: "foreign-command", until: "output" },
  { kind: "envelope", envelope: "foreign-envelope" },
  { kind: "pending", pending: "foreign-question" },
])("ATW-03: App-tools refuses $kind conditions without reading another execution", async condition => {
  const args = { on: [condition], reason: "read another execution" };
  const f = await fixture(args);
  try {
    if (condition.kind === "node") {
      const foreign = await f.runtime.sessions.create();
      const board = await f.runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "foreign-step", title: "private result", dependsOn: [], onFailure: "block-for-human", assignee: foreign.ref }] });
      await f.runtime.boards.transition({ ref: board.ref, nodeId: "foreign-step", to: "running" });
      await f.runtime.boards.transition({ ref: board.ref, nodeId: "foreign-step", to: "succeeded" });
      condition.board = board.ref.id;
    }
    const events = await f.park();
    expect(JSON.stringify(events)).toContain("WAIT_CONDITION_INVALID");
    expect(JSON.stringify(events)).toContain("App-tools waits use only the App's read-only external checkers");
    expect(f.runtime.waits.list()).toEqual([]);
    expect(f.step().continuation).toBeUndefined();
    expect([f.checks, f.workspaceCalls, f.state.businessCalls]).toEqual([[], [], 0]);
  } finally { await f.close(); }
});

it("ATW-04: revoked access stops an App-tools wait without running the business action", async () => {
  const f = await fixture();
  try {
    await f.park();
    await until(() => f.checks.length > 0, "no first check");
    f.state.allowed = false;
    await until(() => f.runtime.waits.list()[0]?.state === "needs-reconciliation", "revocation did not stop the wait");
    expect(f.runtime.waits.list()[0]?.observations[0]).toMatchObject({ status: "unknown", checkerError: { code: "ACCOUNT_ACCESS_REVOKED" } });
    expect(f.step().continuation?.state).toBe("needs-reconciliation");
    expect([f.requests.length, f.state.businessCalls, f.workspaceCalls]).toEqual([2, 0, []]);
  } finally { await f.close(); }
});

it("ATW-04: cancelling an in-flight check aborts it and discards a late satisfied result, including after reopen", async () => {
  const f = await fixture();
  let release!: (result: CheckerResult) => void;
  f.state.hold = new Promise(resolve => { release = resolve; });
  try {
    await f.park();
    await until(() => f.signals.length > 0, "checker did not begin");
    const wait = f.runtime.waits.list()[0]!;
    await f.runtime.waits.cancel(wait.ref.id, Date.now(), "person cancelled");
    expect(f.signals[0]?.aborted).toBe(true);
    release({ status: "satisfied" });
    await f.reopen();
    expect(f.runtime.waits.get(wait.ref.id)?.state).toBe("cancelled");
    expect(f.step().continuation?.state).toBe("cancelled");
    expect([f.requests.length, f.state.businessCalls, f.workspaceCalls]).toEqual([2, 0, []]);
  } finally { release({ status: "pending" }); await f.close(); }
});
