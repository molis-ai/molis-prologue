import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { contextItem, createPrologueError, createRuntime, projectMemoryItems, type ModelEvent } from "../src/index.js";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { memoryAccessTarget } from "../src/memory/core/access.js";
import { createRunMemoryContext } from "../src/composition/core/agent-memory-context.js";
import { createAgentNetworkBoundary } from "../src/composition/core/agent-network-boundary.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-handles", appVersion: "1.0.0" };
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

/** Exercises the production per-handle gate directly with real disk and HTTP, without a custom Agent loop. */
async function fixture(dispatch: Pick<NodeHostOptions, "beforeModelDispatch" | "beforeNetworkDispatch"> = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-context-handles-"));
  const requests: string[] = [];
  const arrived = gate(), response = gate();
  const server = createServer(async (request, reply) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    requests.push(text);
    arrived.release();
    if (request.url === "/wait") await response.promise;
    if (request.url === "/redirect") { reply.writeHead(307, { location: "/chat" }); reply.end(); return; }
    reply.writeHead(200, { "content-type": "text/plain" });
    reply.end("observed local response");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("missing endpoint");
  const configured = memoryFixture(APP.appId, [{ scope: "app", owner: APP.appId }], ["save", "read", "manage-read"]);
  const denied = new Set<string>();
  const host = createNodeHost({ storageRoot: join(home, "store"), ...dispatch });
  const runtime = await createRuntime({ app: APP, host, network: { model: true, loopback: true },
    config: configured.config, memoryAuthority: { ...configured.memoryAuthority,
      authorize: async (requests) => requests.every((request) => !denied.has(request.target.ref.id)) && configured.memoryAuthority.authorize(requests),
    },
  });
  const entries = await Promise.all(["alpha saved convention", "bravo saved preference"].map((text) =>
    runtime.memory.write({ scope: "app", owner: APP.appId, text, origin: "person" })));
  const canonical = entries.map((entry) => contextItem({ source: "memory-recall", origin: entry.origin, text: entry.text,
    memory: { receiptId: "selection-1", ref: entry.ref, version: entry.version } }));
  const fences: string[][] = [];
  const memory = createRunMemoryContext({ refreshReads: undefined, checkReads: async (carried) => {
      const current = await runtime.memory.getMany(carried.map((one) => one.ref), { readMode: "explicit" });
      expect(current.map((one) => [one.ref.id, one.version])).toEqual(carried.map((one) => [one.ref.id, one.version]));
      return () => {
        if (carried.some(one => denied.has(one.ref.id))) throw createPrologueError("MEMORY_SCOPE_DENIED", "The fixture revoked this exact memory.");
      };
    },
    selected: { items: canonical, budgetTokens: 2000,
      reads: canonical.map((one, index) => ({ reference: one.memory!, snapshot: { target: memoryAccessTarget(entries[index]!), readMode: "explicit" } })),
      choices: [{ receiptId: "selection-1", choice: { method: "pinned", segmentation: "given", injected: entries.map((one) => ({ id: one.ref.id, version: one.version })), omitted: [], unavailable: [] } }] },
    counter: { basis: "conservative-estimate", count: (text) => ({ tokens: text.length, basis: "conservative-estimate" }) },
    assertVersions: (current) => fences.push(current.map((one) => one.id)),
  });
  memory.admission.initialize(canonical);
  const events: Extract<ModelEvent, { type: "memory-context" }>[] = [];
  const boundary = createAgentNetworkBoundary({ host, memory, deadlineMs: undefined, now: () => runtime.readClock(), emit: (event) => events.push(event) });
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const requestFor = (index: number, path = "/chat") => {
    const messages = projectMemoryItems([canonical[index]!], canonical);
    return { messages, request: { channel: "model" as const, endpoint: `http://127.0.0.1:${address.port}${path}`,
      credentialRef, body: new TextEncoder().encode(JSON.stringify({ messages: messages.map(({ text }) => ({ role: "user", content: text })) })),
      timeoutMs: 5000, authScheme: "bearer" as const } };
  };
  return { boundary, memory, host, entries, denied, events, requests, fences, arrived, response, requestFor,
    async close() {
      boundary.close(); response.release(); await runtime.shutdown(); server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true });
    },
  };
}

it("concurrently prepared handles retain separate refs: revoking the first never blocks the second or authorizes the first", async () => {
  const f = await fixture();
  try {
    const a = f.requestFor(0), b = f.requestFor(1);
    const [first, second] = await Promise.all([
      f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages }),
      f.boundary.port.prepareModelNetwork(b.request, { messages: b.messages }),
    ]);
    f.denied.add(f.entries[0]!.ref.id);
    await expect(f.boundary.port.executeModelNetwork({ handle: second, onFrame() {} })).resolves.toBe("completed");
    await expect(f.boundary.port.executeModelNetwork({ handle: first, onFrame() {} })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]).toContain("bravo saved preference");
    expect(f.requests[0]).not.toContain("alpha saved convention");
    expect(f.fences.length).toBeGreaterThanOrEqual(1);
    expect(f.fences.every((ids) => ids.length === 1 && ids[0] === f.entries[1]!.ref.id)).toBe(true);
    expect(f.events.filter((event) => event.callId === first.id).map((event) => event.status)).toEqual(["prepared", "not-dispatched"]);
    expect(f.events.filter((event) => event.callId === second.id).map((event) => event.status)).toEqual(["prepared", "response-observed"]);
    expect(f.events.filter((event) => event.callId === first.id).every((event) => event.references[0]?.id === f.entries[0]!.ref.id)).toBe(true);
  } finally { await f.close(); }
}, 20_000);

// S3-B final-use authorization must survive the real Host's asynchronous dispatch guard
// (network-dispatch-authority.md). This exercises the production boundary directly, not a whole Agent/App journey.
it.each(["beforeModelDispatch", "beforeNetworkDispatch"] as const)(
  "memory revoked while %s waits at the final Host dispatch guard never leaves the machine",
  async (dispatchGuard) => {
    const entered = gate(), release = gate();
    const f = await fixture({ [dispatchGuard]: async () => { entered.release(); await release.promise; } });
    try {
      const a = f.requestFor(0);
      const handle = await f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages });
      const executing = f.boundary.port.executeModelNetwork({ handle, onFrame() {} }).then(
        (value) => ({ status: "fulfilled" as const, value }),
        (error: unknown) => ({ status: "rejected" as const, error }),
      );
      await entered.promise;
      expect(f.events.map((event) => event.status)).toEqual(["prepared"]);
      expect(f.requests).toEqual([]);
      expect((await f.host.inspectModelNetwork(handle)).dispatched).toBe(false);
      f.denied.add(f.entries[0]!.ref.id);
      release.release();
      const outcome = await executing;
      expect.soft(outcome.status).toBe("rejected");
      expect.soft(f.requests).toEqual([]);
      expect.soft(f.events.filter((event) => event.callId === handle.id).map((event) => event.status))
        .toEqual(["prepared", "not-dispatched"]);
      expect.soft((await f.host.inspectModelNetwork(handle)).dispatched).toBe(false);
    } finally { release.release(); await f.close(); }
  }, 20_000,
);

it("memory revoked at a redirect guard prevents the next hop without erasing the first dispatch", async () => {
  const entered = gate(), release = gate(); let guards = 0;
  const f = await fixture({ beforeModelDispatch: async () => {
    if (++guards === 2) { entered.release(); await release.promise; }
  } });
  try {
    const a = f.requestFor(0, "/redirect");
    const handle = await f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages });
    const executing = f.boundary.port.executeModelNetwork({ handle, onFrame() {} });
    const rejected = expect(executing).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await entered.promise;
    expect(f.requests).toHaveLength(1);
    f.denied.add(f.entries[0]!.ref.id); release.release(); await rejected;
    expect(f.requests).toHaveLength(1);
    expect(await f.host.inspectModelNetwork(handle)).toMatchObject({ dispatched: true, status: "failed" });
    expect(f.events.map((event) => event.status)).toEqual(["prepared", "dispatched-or-unknown"]);
  } finally { release.release(); await f.close(); }
});

it("closing a prepared call reports unused and late execute changes neither network nor receipt", async () => {
  const f = await fixture();
  try {
    const a = f.requestFor(0);
    const handle = await f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages });
    f.boundary.close();
    expect(f.events.map((event) => event.status)).toEqual(["prepared", "not-dispatched"]);
    await expect(f.boundary.port.executeModelNetwork({ handle, onFrame() {} })).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    expect(f.events).toHaveLength(2);
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("a late prepared handle is cancelled after closure and never emits a new use receipt", async () => {
  const f = await fixture();
  const prepared = gate(), release = gate();
  try {
    const original = f.host.prepareModelNetwork.bind(f.host);
    f.host.prepareModelNetwork = async (request) => { const handle = await original(request); prepared.release(); await release.promise; return handle; };
    const a = f.requestFor(0);
    const pending = f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages });
    await prepared.promise;
    f.boundary.close(); release.release();
    await expect(pending).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    expect(f.events).toEqual([]);
    expect(f.requests).toEqual([]);
  } finally { release.release(); await f.close(); }
}, 20_000);

it("cancelling after HTTP dispatch without response keeps unknown instead of unused, and ignores late results", async () => {
  const f = await fixture();
  try {
    const a = f.requestFor(0, "/wait");
    const handle = await f.boundary.port.prepareModelNetwork(a.request, { messages: a.messages });
    let frames = 0;
    const executing = f.boundary.port.executeModelNetwork({ handle, onFrame() { frames++; } });
    await f.arrived.promise;
    f.boundary.close();
    expect(f.events.map((event) => event.status)).toEqual(["prepared", "dispatched-or-unknown"]);
    f.response.release();
    await executing.catch(() => undefined);
    expect(f.events).toHaveLength(2);
    expect(f.requests).toHaveLength(1);
    expect(frames).toBe(0);
  } finally { await f.close(); }
}, 20_000);


it("the compactor may reduce an over-budget memory summary while network preparation still rejects that same wrapper", async () => {
  const f = await fixture();
  try {
    const original = f.requestFor(0);
    const sources = original.messages[0]!.memory!.sources;
    const messages = [{ text: "S".repeat(f.memory.budgetTokens + 1), memory: { sources, form: "summary" as const } }];
    await expect(f.memory.checkBeforeCompaction(messages)).resolves.toBeUndefined();
    await expect(f.boundary.port.prepareModelNetwork({ ...original.request,
      body: new TextEncoder().encode(JSON.stringify({ messages: messages.map(({ text }) => ({ role: "user", content: text })) })),
    }, { messages })).rejects.toMatchObject({ code: "CONTEXT_BUDGET_EXCEEDED" });
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("an unknown summary association cannot be retired as if its original memory were deleted", async () => {
  const f = await fixture();
  try {
    const source = f.memory.canonical[0]!.memory!;
    await expect(f.memory.refresh([{ text: "summary", memory: { form: "summary", sources: [{ ...source, receiptId: "not-this-run" }] } }]))
      .rejects.toMatchObject({ code: "CONTEXT_SOURCE_MISSING" });
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
});
