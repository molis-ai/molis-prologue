import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  createPrologueError, createRuntime, isTerminalEventType,
  type AgentStartInput, type AuditSink, type MemoryEntry, type MemoryPhaseEntry,
  type ModelEvent, type Run, type Session,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-phase", appVersion: "1.0.0" };
const OWNER = { scope: "app", owner: APP.appId } as const;
const TEXT = "amber remembered convention";
const reference = (entry: MemoryEntry) => ({ ...OWNER, ref: entry.ref, version: entry.version });
const settled = (run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> => {
  const events: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => {
    events.push(event);
    if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
  }));
};
function barrier() {
  let enter!: () => void, release!: () => void;
  return {
    entered: new Promise<void>((resolve) => { enter = resolve; }),
    wait: new Promise<void>((resolve) => { release = resolve; }), enter, release,
  };
}

/** Real Node storage and loopback HTTP; faults enter only through public Host/authority/sink ports. */
async function fixture(options: {
  queryFailure?: Error;
  readFailure?: Error;
  recallTimeoutMs?: number;
  observe?: (entry: MemoryPhaseEntry) => unknown;
} = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-phase-"));
  mkdirSync(join(home, "project"));
  const requests: string[] = [], phases: MemoryPhaseEntry[] = [], trace: string[] = [];
  const queries: string[] = [], reads: string[] = [];
  const heldQueries = new Map<string, ReturnType<typeof barrier>>(), blocked = new Set<string>();
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push(body); trace.push("request");
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "finished" } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No local endpoint");
  const configured = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read"]);
  const host = createNodeHost({ storageRoot: join(home, "store") });
  const get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
  const readSecure = host.storage.readSecure.bind(host.storage), observations = host.storage.readObservations;
  const note = (method: string, kind: string) => { if (kind.endsWith("~memories")) reads.push(method); };
  host.storage.get = async (input) => { note("get", input.kind); return get(input); };
  host.storage.list = async (input) => { note("list", input.kind); return list(input); };
  host.storage.readSecure = async (input) => { note("body", input.kind); return readSecure(input); };
  if (observations !== undefined) host.storage.readObservations = {
    read: async (input) => { note("observed-read", input.kind); return observations.read(input); },
    list: async (input) => { note("observed-list", input.kind); return observations.list(input); },
  };
  const audit: AuditSink = {
    record() {},
    memoryPhase(entry) {
      phases.push(entry); trace.push(`${entry.phase}:${entry.boundary}`);
      // Deliberately permits foreign JavaScript return values in the isolation test.
      return options.observe?.(entry) as undefined;
    },
  };
  const runtime = await createRuntime({
    app: APP, host, preset: "local-agent", network: { model: true, loopback: true }, audit,
    posture: { sandbox: "read-only" },
    config: { memory: { ...configured.config.memory,
      ...(options.recallTimeoutMs === undefined ? {} : { budgets: { timeoutMs: options.recallTimeoutMs } }),
      matrix: { default: { ...configured.config.memory.matrix.default,
        read: { modes: ["resident", "task", "explicit"] } } } } },
    memoryAuthority: { ...configured.memoryAuthority,
      async authorizeRecall(request) {
        queries.push(request.readMode);
        const id = request.context.sessionRef?.id;
        const held = id === undefined ? undefined : heldQueries.get(id);
        if (held !== undefined && !blocked.has(id!)) {
          blocked.add(id!); held.enter(); await held.wait;
        }
        if (options.queryFailure !== undefined) throw options.queryFailure;
        return configured.memoryAuthority.authorizeRecall!(request);
      },
      async authorize(batch) {
        if (options.readFailure !== undefined && batch.some((one) => one.context.purpose === "task" && one.action === "read")) {
          throw options.readFailure;
        }
        return configured.memoryAuthority.authorize(batch);
      },
    },
  });
  const entry = await runtime.memory.write({ ...OWNER, text: TEXT, origin: "person" });
  const character = runtime.characters.create({ id: "reader", version: 1, name: "Reader", role: "Read conventions", tools: [],
    memoryPolicy: { recall: true, write: false } });
  runtime.characters.publish(character.ref);
  const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create();
  reads.length = 0;
  let next = 0;
  return {
    runtime, session, entry, phases, requests, queries, reads, trace, heldQueries,
    start: (memory: AgentStartInput["memory"] = { task: true }, target: Session = session) => runtime.startAgentRun({
      session: target, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
        model: "local-script", messages: [{ role: "user", text: "amber conventions" }] },
      agent: { idempotencyKey: `phase-private-start-${++next}`, mode: "plan", characterRef: character.ref,
        memory: { recall: true, consumer: "test-agent", currentScene: "coding", scopes: [OWNER], ...memory } },
    }),
    async close() {
      for (const held of heldQueries.values()) held.release();
      await runtime.shutdown(); server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(home, { recursive: true, force: true });
    },
  };
}

function expectTaskPair(phases: readonly MemoryPhaseEntry[], session: Session) {
  expect(phases.map((entry) => `${entry.phase}:${entry.boundary}`)).toEqual([
    "openingMemoryPreparation:begin", "taskRecall:begin", "taskRecall:end", "openingMemoryPreparation:end",
  ]);
  const openingReceiptId = phases[0]!.openingReceiptId;
  expect(phases.every((entry) => entry.openingReceiptId === openingReceiptId)).toBe(true);
  expect(phases.every((entry) => JSON.stringify(entry.sessionRef) === JSON.stringify(session.ref))).toBe(true);
  expect(phases.every((entry) => Object.isFrozen(entry) && Object.isFrozen(entry.sessionRef))).toBe(true);
  expect(phases.every((entry) => !("seq" in entry) && !("runId" in entry) && !("elapsedMs" in entry))).toBe(true);
  return openingReceiptId;
}

it("pairs actual task and opening boundaries before dispatch, preserving the original retrieval receipt", async () => {
  const f = await fixture();
  try {
    const result = await settled((await f.start()).run);
    expect(result.terminal.type).toBe("completed");
    const root = expectTaskPair(f.phases, f.session), receiptId = `${root}:task`;
    expect(f.phases[1]).toMatchObject({ receiptId });
    expect(f.phases[2]).toMatchObject({ receiptId, settlement: "resolved", outcome: "ready" });
    expect(f.phases[3]).toMatchObject({ settlement: "resolved" });
    expect(f.trace).toEqual([
      "openingMemoryPreparation:begin", "taskRecall:begin", "taskRecall:end", "openingMemoryPreparation:end", "request",
    ]);
    expect(result.events.find((entry) => entry.type === "memory-recalled")).toMatchObject({
      retrieval: { receiptId, outcome: "ready" }, injected: [{ id: f.entry.ref.id, version: f.entry.version }],
    });
    expect(f.requests).toHaveLength(1); expect(f.requests[0]).toContain(TEXT);
    const observed = JSON.stringify(f.phases);
    for (const privateValue of [TEXT, "amber conventions", "phase-private-start-", "synthetic", "storageRoot", "/tmp/"]) {
      expect(observed).not.toContain(privateValue);
    }
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("observes legacy default task recall with its unsuffixed receipt", async () => {
  const f = await fixture();
  try {
    const result = await settled((await f.start({})).run);
    expect(result.terminal.type).toBe("completed");
    const root = expectTaskPair(f.phases, f.session);
    expect(f.phases[1]).toMatchObject({ receiptId: root });
    expect(f.phases[2]).toMatchObject({ receiptId: root, settlement: "resolved", outcome: "ready" });
    expect(result.events.find((entry) => entry.type === "memory-recalled")).toMatchObject({ retrieval: { receiptId: root } });
    expect(f.requests[0]).toContain(TEXT);
  } finally { await f.close(); }
}, 20_000);

it("keeps a failed RecallResult resolved and lets the task continue without leaking the authority diagnostic", async () => {
  const failure = createPrologueError("HOST_RESPONSE_INVALID", "/tmp/private-recall sk-private-diagnostic123");
  const f = await fixture({ queryFailure: failure });
  try {
    const result = await settled((await f.start()).run);
    expect(result.terminal.type).toBe("completed"); expectTaskPair(f.phases, f.session);
    expect(f.phases[2]).toMatchObject({ settlement: "resolved", outcome: "failed", errorCode: "HOST_RESPONSE_INVALID" });
    expect(f.phases[3]).toMatchObject({ settlement: "resolved" });
    expect(result.events.find((entry) => entry.type === "memory-recalled")).toMatchObject({
      retrieval: { outcome: "failed", errorCode: "HOST_RESPONSE_INVALID" }, injected: [],
    });
    expect(f.requests).toHaveLength(1); expect(f.requests[0]).not.toContain(TEXT);
    expect(JSON.stringify(f.phases)).not.toContain(failure.message);
  } finally { await f.close(); }
}, 20_000);

it("reports a real recall deadline as resolved timeout and ignores a late authority result", async () => {
  const f = await fixture({ recallTimeoutMs: 100 }), held = barrier();
  try {
    f.heldQueries.set(f.session.ref.id, held);
    const starting = f.start();
    await held.entered;
    const result = await settled((await starting).run);
    expect(result.terminal.type).toBe("completed"); expectTaskPair(f.phases, f.session);
    expect(f.phases[2]).toMatchObject({ settlement: "resolved", outcome: "timeout" });
    expect(f.phases[3]).toMatchObject({ settlement: "resolved" });
    expect(result.events.find((entry) => entry.type === "memory-recalled")).toMatchObject({
      retrieval: { outcome: "timeout" }, injected: [],
    });
    expect(f.requests).toHaveLength(1); expect(f.requests[0]).not.toContain(TEXT);
    expect(f.reads).toEqual([]); expect(f.queries).toEqual(["task"]);
    held.release();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(f.phases).toHaveLength(4); expect(f.reads).toEqual([]); expect(f.requests).toHaveLength(1);
  } finally { held.release(); await f.close(); }
}, 20_000);

it.each(["task", "pinned"] as const)("reports %s preparation rejection without a Run, preserving the original exception even if the sink throws", async (recipe) => {
  const failure = createPrologueError("MEMORY_SCOPE_DENIED", "/tmp/private-preparation");
  const f = await fixture({ ...(recipe === "task" ? { queryFailure: failure } : { readFailure: failure }),
    observe() { throw new Error("observer failed"); } });
  try {
    await expect(f.start(recipe === "task" ? { task: true } : { pinned: [f.entry.ref], readMode: "explicit" })).rejects.toBe(failure);
    if (recipe === "task") {
      expectTaskPair(f.phases, f.session);
      expect(f.phases[2]).toMatchObject({ settlement: "rejected", errorCode: "MEMORY_SCOPE_DENIED" });
      expect(f.phases[2]).not.toHaveProperty("outcome");
    } else {
      expect(f.phases.map((entry) => `${entry.phase}:${entry.boundary}`)).toEqual([
        "openingMemoryPreparation:begin", "taskRecall:not-run", "openingMemoryPreparation:end",
      ]);
      expect(f.phases[1]).toMatchObject({ reason: "recipe" });
      expect(f.queries).toEqual([]);
    }
    expect(f.phases.at(-1)).toMatchObject({ settlement: "rejected", errorCode: "MEMORY_SCOPE_DENIED" });
    expect(f.phases.every((entry) => entry.openingReceiptId === f.phases[0]!.openingReceiptId && entry.sessionRef.id === f.session.ref.id)).toBe(true);
    expect(f.requests).toEqual([]);
    expect(f.runtime.ledgerFailures).toEqual([]);
    // A failure before reaching the existing decision point is absent, not a fabricated not-run.
    f.phases.length = 0;
    await expect(f.start({ skip: true, readMode: "explicit" })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(f.phases).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it.each(["skip", "resident", "pinned", "disabled"] as const)("does not add task reads for the existing %s recipe", async (recipe) => {
  const f = await fixture();
  try {
    const memory: AgentStartInput["memory"] = recipe === "skip" ? { task: true, skip: true }
      : recipe === "resident" ? { resident: [reference(f.entry)] }
        : recipe === "pinned" ? { pinned: [f.entry.ref], readMode: "explicit" }
          : { recall: false };
    const result = await settled((await f.start(memory)).run);
    expect(result.terminal.type).toBe("completed");
    expect(f.phases.filter((entry) => entry.phase === "taskRecall")).toEqual([
      expect.objectContaining({ boundary: "not-run", reason: recipe === "disabled" ? "disabled" : "recipe", sessionRef: f.session.ref }),
    ]);
    expect(f.queries).not.toContain("task");
    expect(f.reads.filter((method) => method === "list" || method === "observed-list")).toEqual([]);
    if (recipe === "skip" || recipe === "disabled") {
      expect(f.queries).toEqual([]); expect(f.reads).toEqual([]); expect(f.requests[0]).not.toContain(TEXT);
    } else {
      expect(f.reads.length).toBeGreaterThan(0); expect(f.requests[0]).toContain(TEXT);
      if (recipe === "pinned") expect(f.queries).toEqual([]);
      else expect(f.queries.every((mode) => mode === "resident")).toBe(true);
    }
    const opening = f.phases.filter((entry) => entry.phase === "openingMemoryPreparation");
    if (recipe === "disabled") expect(opening).toEqual([expect.objectContaining({ boundary: "not-run", reason: "disabled" })]);
    else expect(opening.map((entry) => entry.boundary)).toEqual(["begin", "end"]);
  } finally { await f.close(); }
}, 20_000);

it("isolates synchronous throws and foreign rejected, pending and throwing thenables without awaiting the observer", async () => {
  let calls = 0;
  const f = await fixture({ observe() {
    calls += 1;
    if (calls === 1) return Promise.reject(new Error("foreign async observer"));
    if (calls === 2) return new Promise(() => {});
    if (calls === 3) throw new Error("synchronous observer");
    return Object.defineProperty({}, "then", { get() { throw new Error("foreign then getter"); } });
  } });
  try {
    const result = await settled((await f.start()).run);
    expect(result.terminal.type).toBe("completed"); expect(calls).toBe(4);
    expectTaskPair(f.phases, f.session);
    expect(f.requests).toHaveLength(1); expect(f.requests[0]).toContain(TEXT);
    expect(f.runtime.ledgerFailures).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("keeps concurrent Session observations separate when a later start finishes first", async () => {
  const f = await fixture(), held = barrier();
  try {
    const second = await f.runtime.sessions.create();
    f.heldQueries.set(f.session.ref.id, held);
    const firstStarted = f.start();
    await held.entered;
    const secondResult = await settled((await f.start({ task: true }, second)).run);
    expect(secondResult.terminal.type).toBe("completed");
    const firstPending = f.phases.filter((entry) => entry.sessionRef.id === f.session.ref.id);
    expect(firstPending.map((entry) => entry.boundary)).toEqual(["begin", "begin"]);
    const secondPhases = f.phases.filter((entry) => entry.sessionRef.id === second.ref.id);
    const secondReceipt = expectTaskPair(secondPhases, second);
    held.release();
    const firstResult = await settled((await firstStarted).run);
    expect(firstResult.terminal.type).toBe("completed");
    const firstPhases = f.phases.filter((entry) => entry.sessionRef.id === f.session.ref.id);
    const firstReceipt = expectTaskPair(firstPhases, f.session);
    expect(firstReceipt).not.toBe(secondReceipt);
    for (const [result, root] of [[firstResult, firstReceipt], [secondResult, secondReceipt]] as const) {
      expect(result.events.find((entry) => entry.type === "memory-recalled")).toMatchObject({ retrieval: { receiptId: `${root}:task` } });
    }
    expect(f.requests).toHaveLength(2);
  } finally { held.release(); await f.close(); }
}, 20_000);
