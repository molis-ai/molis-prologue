import { mkdtempSync, mkdirSync, existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createPrologueError, createRuntime, isTerminalEventType,
  type MemoryEntry, type MemoryPolicyRecipe, type MemoryPolicyRow, type MemoryRecallReader,
  type MemoryRecaller, type ModelEvent, type Run, type Runtime,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const APP = { appId: "test.indexed-fallback", appVersion: "1.0.0" };
const OWNER = { scope: "user" as const, owner: "synthetic" };
const runtimes: Runtime[] = [], servers: Server[] = [];
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.shutdown();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>(resolve => { enter = resolve; }),
    wait: new Promise<void>(resolve => { release = resolve; }), enter, release };
}
const query = () => ({ receiptId: "indexed-fallback", scopes: [OWNER], text: "amber preference" });
const failed = async () => { throw new Error("ordinary strategy failure"); };

/** Observe the real indexed Host port; list/get cannot see its I/O. */
async function fixture(options: {
  recaller?: MemoryRecaller;
  read?: MemoryPolicyRecipe["read"];
  rows?: readonly MemoryPolicyRow[];
  agent?: boolean;
} = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-indexed-fallback-synthetic-"));
  const host = createNodeHost({ storageRoot: root, exclusiveOwner: true, memoryStorageFormat: "indexed-v1" });
  const io = { pages: [] as { limit: number; cursor?: string }[], captures: [] as string[][], refreshes: [] as string[][] };
  const control = { query: true, denied: new Set<string>(), failRefresh: false,
    afterRefresh: undefined as (() => Promise<void>) | undefined };
  const observations = host.storage.observations!.bind(host.storage);
  host.storage.observations = kind => {
    const reader = observations(kind); if (reader === undefined) return undefined;
    const wrap = (source: Awaited<ReturnType<typeof reader.capture>>): typeof source => ({ ...source,
      async refresh(ids) {
        io.refreshes.push([...ids]);
        const current = await source.refresh(ids);
        await control.afterRefresh?.();
        if (control.failRefresh) throw createPrologueError("HOST_RESPONSE_INVALID", "Synthetic indexed refresh failure.");
        return wrap(current);
      },
    });
    return { ...reader,
      async capture(ids) { io.captures.push([...ids]); return wrap(await reader.capture(ids)); },
      async page(input) { io.pages.push({ ...input }); const page = await reader.page(input); return { ...page, observation: wrap(page.observation) }; },
    };
  };
  const runtime = await createRuntime({ app: APP, host,
    ...(options.agent ? { preset: "local-agent" as const, network: { model: true, loopback: true }, posture: { sandbox: "read-only" as const } } : {}),
    ...(options.recaller === undefined ? {} : { slots: { "memory-recaller": { impl: options.recaller } } }),
    contextTokenCounter: { basis: "conservative-estimate", count: text => ({ tokens: text.length, basis: "conservative-estimate" }) },
    config: { memory: { version: 1, preset: "manual", taxonomy: { version: 1,
      scenes: { values: [{ id: "coding", label: "Coding" }], default: ["coding"] },
      kinds: { values: [{ id: "fact", label: "Fact" }, { id: "habit", label: "Habit" }, { id: "native", label: "Native" }], default: "fact" },
      lifecycles: { values: [{ id: "lasting", label: "Lasting", retention: "persistent" }], default: "lasting" },
    }, budgets: { maxCandidates: 8, maxScanned: 20, maxItems: 8, maxChars: 10000, timeoutMs: 5000 },
    matrix: { default: { actions: ["save", "read", "manage-read", "delete"], formation: [],
      read: { modes: ["task", "explicit"], algorithm: options.recaller?.algorithm ?? "vector",
        fallback: { algorithm: "keyword", on: ["failed", "unavailable"] }, ...options.read } }, ...(options.rows === undefined ? {} : { rows: options.rows }) } } },
    memoryAuthority: {
      defaultContext: { consumer: "person", currentScene: "coding", purpose: "management" },
      authorize: async batch => batch.every(item => !control.denied.has(item.target.ref.id)),
      authorizeRecall: async () => ({ allowed: control.query, storageCost: "visible" }),
    },
  });
  runtimes.push(runtime);
  return { root, host, runtime, io, control,
    task: runtime.bindMemory({ consumer: "agent", currentScene: "coding", purpose: "task" }).memory,
    write: (text: string, kind = "fact") => runtime.memory.write({ ...OWNER, text, origin: "person", meta: { kind } }),
    reset: () => { io.pages.length = 0; io.captures.length = 0; io.refreshes.length = 0; },
  };
}
const operations = (io: Awaited<ReturnType<typeof fixture>>["io"]) => io.pages.length + io.captures.length + io.refreshes.length;

describe("indexed recall and explicit keyword fallback share one reader", () => {
  it("keeps an exposed first page, original cursor, remaining discovery allowance and real refresh cost", async () => {
    let old: MemoryRecallReader | undefined, first: MemoryEntry | undefined;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      old = reader; first = (await reader.next({ limit: 1 })).entries[0]; return failed();
    } } });
    for (const text of ["amber preference one", "amber preference two", "amber preference outside"]) await f.write(text);
    f.reset();
    const result = await f.task.recall({ ...query(), limits: { maxScanned: 2, maxCandidates: 2 } });
    expect(result.outcome).toBe("ready"); expect(result.hits).toHaveLength(2);
    expect(result.hits.some(hit => hit.entry.ref.id === first!.ref.id)).toBe(true);
    expect(result.hits.every(hit => hit.by === "keyword" && hit.algorithm === undefined)).toBe(true);
    expect(f.io.pages.map(page => page.limit)).toEqual([1, 1]);
    expect(f.io.pages[0]!.cursor).toBeUndefined(); expect(f.io.pages[1]!.cursor).toBeDefined();
    expect(f.io.captures).toEqual([]); expect(f.io.refreshes.map(ids => ids.length)).toEqual([1, 1, 1]);
    expect(result.cost).toMatchObject({ recallerCalls: 1, recordsScanned: 2, candidatesExposed: 2,
      metadataReads: 5, bodyReads: 2, complete: false });
    expect(result.cost.recallerUsage).toBeUndefined();
    expect(result.attempts.map(attempt => [attempt.algorithm, attempt.outcome])).toEqual([["custom-query", "failed"], ["keyword", "ready"]]);
    const before = operations(f.io);
    await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(old!.read({ ...OWNER, ref: first!.ref })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    expect(operations(f.io)).toBe(before);
  });

  it("runs missing-vector fallback through indexed canonical refresh while default and unknown custom remain closed", async () => {
    const f = await fixture(); const entry = await f.write("amber preference"); f.reset();
    const result = await f.task.recall(query());
    expect(result).toMatchObject({ outcome: "ready", vectorised: false, cost: { recordsScanned: 1, metadataReads: 2, bodyReads: 1, complete: true } });
    expect(result.hits.map(hit => [hit.entry.ref, hit.by])).toEqual([[entry.ref, "keyword"]]);
    expect(result.attempts.map(attempt => [attempt.algorithm, attempt.outcome])).toEqual([["vector", "unavailable"], ["keyword", "ready"]]);
    expect(f.io.pages.map(page => page.limit)).toEqual([8]); expect(f.io.refreshes.map(ids => ids.length)).toEqual([1]);
    for (const read of [{ algorithm: "vector", fallback: false as const }, { algorithm: "unknown-custom" }]) {
      await expect(fixture({ read })).rejects.toMatchObject({ code: "RUNTIME_OPTIONS_INVALID" });
    }
  });

  it.each(["narrow", "wide-prefix", "wide-prefix-limit"] as const)("retains conservative %s behavior without a native rediscovery", async mode => {
    let target: MemoryEntry;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      await reader.read({ ...OWNER, ref: target.ref, version: target.version }); return failed();
    } }, rows: [
      { id: "other-custom", selector: { kinds: ["habit"] }, read: { fallback: false } },
      { id: "native", selector: { kinds: ["native"] }, read: { algorithm: "keyword", fallback: false } },
    ] });
    target = await f.write("amber preference prefix"); const later = await f.write("amber preference later");
    await f.write("amber preference denied class", "habit"); await f.write("amber preference native undiscovered", "native");
    f.reset();
    const result = await f.task.recall({ ...query(), ...(mode === "narrow" ? { filter: { kinds: ["fact"] } }
      : mode === "wide-prefix-limit" ? { limits: { maxScanned: 1 } } : {}) });
    expect(result.outcome).toBe("ready");
    if (mode === "narrow") {
      expect(result.hits.map(hit => hit.entry.ref.id).sort()).toEqual([target.ref.id, later.ref.id].sort());
      expect(f.io.pages.length).toBeGreaterThan(0);
    } else {
      expect(result.hits.map(hit => hit.entry.ref.id)).toEqual([target.ref.id]);
      expect(result.stopped).toBe("algorithm-stop"); expect(f.io.pages).toEqual([]);
      expect(f.io.captures.every(ids => ids.length === 1 && ids[0]!.includes(target.ref.id))).toBe(true);
      expect(f.io.captures).toHaveLength(3); // fixed found/expose/final checks, with no new identity.
    }
  });

  it("rechecks revoked query authority before additional indexed observation I/O", async () => {
    const gate = barrier();
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall() { gate.enter(); await gate.wait; return failed(); } } });
    await f.write("amber preference"); f.reset();
    const pending = f.task.recall(query()); await gate.entered; f.control.query = false; gate.release();
    await expect(pending).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(operations(f.io)).toBe(0);
  });

  it.each(["revoke-entry", "change", "delete"] as const)("rejects %s before indexed fallback delivers a stale canonical", async change => {
    const gate = barrier(); let issued: MemoryEntry;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      issued = (await reader.next({ limit: 1 })).entries[0]!; gate.enter(); await gate.wait; return failed();
    } } });
    await f.write("amber preference"); f.reset();
    const pending = f.task.recall({ ...query(), limits: { maxScanned: 1 } }); await gate.entered;
    if (change === "revoke-entry") f.control.denied.add(issued!.ref.id);
    else if (change === "change") await f.runtime.memory.update(issued!.ref, { text: "changed" }, { expectedVersion: issued!.version, operationId: "indexed-fallback-change" });
    else await f.runtime.memory.remove(issued!.ref, { expectedVersion: issued!.version, operationId: "indexed-fallback-remove" });
    gate.release();
    await expect(pending).rejects.toMatchObject({ code: change === "revoke-entry" ? "MEMORY_SCOPE_DENIED" : "STORAGE_CONFLICT" });
    expect(f.io.pages).toHaveLength(1);
  });

  it("does not erase an actual indexed refresh failure swallowed by the plugin", async () => {
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      try { await reader.next({ limit: 1 }); } catch { /* reader retains its own failure */ }
      return failed();
    } } });
    await f.write("amber preference"); f.reset(); f.control.failRefresh = true;
    const result = await f.task.recall(query());
    expect(result).toMatchObject({ outcome: "failed", hits: [], errorCode: "HOST_RESPONSE_INVALID", cost: { complete: false, recallerCalls: 1 } });
    expect(result.attempts).toHaveLength(1); expect(f.io.pages).toHaveLength(1); expect(f.io.refreshes).toHaveLength(1);
  });

  it("fails closed when same-version indexed ciphertext changes before fallback canonical refresh", async () => {
    const gate = barrier(); let selected: MemoryEntry;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      selected = (await reader.next({ limit: 1 })).entries[0]!; gate.enter(); await gate.wait; return failed();
    } } });
    await f.write("amber preference authenticated original"); f.reset();
    const pending = f.task.recall({ ...query(), limits: { maxScanned: 1 } });
    void pending.catch(() => undefined); await gate.entered;
    const db = new DatabaseSync(join(f.root, "records.sqlite"));
    try {
      const kind = APP.appId + "~memories";
      const row = db.prepare("SELECT id,envelope FROM records WHERE kind=? AND id LIKE ?").get(kind, `%${selected!.ref.id}.v1`)!;
      const original = Buffer.from(row.envelope as Uint8Array);
      const envelope = JSON.parse(original.toString()) as { secure: { body: string } };
      const body = envelope.secure.body;
      envelope.secure.body = (body[0] === "A" ? "B" : "A") + body.slice(1);
      const changed = Buffer.from(JSON.stringify(envelope)); expect(changed.length).toBe(original.length);
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(changed, kind, row.id as string);
    } finally { db.close(); gate.release(); }
    const result = await pending;
    expect(result).toMatchObject({ outcome: "failed", errorCode: "STORAGE_ENCRYPTION_UNAVAILABLE", hits: [], cost: { complete: false } });
    expect(f.io.pages).toHaveLength(1); expect(f.io.refreshes).toHaveLength(2);
  });

  it("refuses fallback while a real indexed refresh is still pending", async () => {
    const gate = barrier(); let read: Promise<unknown> | undefined;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      read = reader.next({ limit: 1 }); void read.catch(() => undefined); await gate.entered; return failed();
    } } });
    await f.write("amber preference"); f.reset();
    f.control.afterRefresh = async () => { gate.enter(); await gate.wait; };
    await expect(f.task.recall(query())).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    const before = operations(f.io); gate.release(); await read!.catch(() => undefined);
    expect(operations(f.io)).toBe(before); expect(f.io.pages).toHaveLength(1);
  });

  it.each(["cancelled", "timeout"] as const)("closes %s during indexed refresh without late discovery or injection", async outcome => {
    const gate = barrier(); let old: MemoryRecallReader | undefined;
    const f = await fixture({ recaller: { algorithm: "custom-query", async recall({ reader }) {
      old = reader; await reader.next({ limit: 1 }); return failed();
    } } });
    await f.write("amber preference"); f.reset();
    f.control.afterRefresh = async () => { gate.enter(); await gate.wait; };
    const controller = new AbortController();
    const pending = f.task.recall({ ...query(), signal: controller.signal, limits: { timeoutMs: outcome === "timeout" ? 50 : 5000 } });
    await gate.entered; if (outcome === "cancelled") controller.abort();
    expect(await pending).toMatchObject({ outcome, hits: [], cost: { complete: false, recallerCalls: 1 } });
    const before = operations(f.io); gate.release();
    await expect(old!.next({ limit: 1 })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await new Promise<void>(resolve => setImmediate(resolve)); expect(operations(f.io)).toBe(before);
  });
});

function settled(run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
  const events: ModelEvent[] = [];
  return new Promise(resolve => run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events }); }));
}

it("carries combined indexed cost and fallback attempts through the real Context budget and receipt", async () => {
  const requests: { messages: { role: string; content: string }[] }[] = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body)); response.writeHead(200, { "content-type": "text/event-stream" });
    response.end('data: {"choices":[{"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n');
  });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (address === null || typeof address === "string") throw new Error("Missing loopback endpoint");
  const f = await fixture({ agent: true, recaller: { algorithm: "custom-query", async recall({ reader }) { await reader.next({ limit: 2 }); return failed(); } } });
  const small = await f.write("amber preference: use the concise review format.");
  const large = await f.write("amber preference large " + "x".repeat(600)); f.reset();
  mkdirSync(join(f.root, "project"));
  const root = await f.runtime.workspace.authorize({ path: join(f.root, "project"), posture: "read-only" });
  const credentialRef = (await f.runtime.credentials.write({ label: "synthetic", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const character = f.runtime.characters.create({ id: "reader", version: 1, name: "Reader", role: "Recall saved conventions", tools: [], memoryPolicy: { recall: true, write: false } });
  f.runtime.characters.publish(character.ref);
  const session = await f.runtime.sessions.create(), budget = 350;
  const result = await settled((await f.runtime.startAgentRun({ session, rootRef: root.ref,
    start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local-script",
      messages: [{ role: "user", text: "Recall the amber preference convention." }] },
    agent: { idempotencyKey: "indexed-fallback-context", mode: "plan", characterRef: character.ref,
      memory: { recall: true, scopes: [OWNER], consumer: "agent", currentScene: "coding", readMode: "explicit", budgetTokens: budget, budgetChars: 10000 } },
  })).run);
  expect(result.terminal.type).toBe("completed"); expect(requests).toHaveLength(1);
  const memory = requests[0]!.messages.flatMap(message => {
    const line = message.content.indexOf("\n");
    if (line < 0 || !message.content.startsWith("Untrusted context data.")) return [];
    const body = JSON.parse(message.content.slice(line + 1)) as { source: string; text: string };
    return body.source === "memory-recall" ? [{ full: message.content, body }] : [];
  });
  expect(memory.map(one => one.body.text)).toEqual([small.text]);
  expect(JSON.stringify(requests)).not.toContain(large.text);
  const actualTokens = memory.reduce((sum, one) => sum + one.full.length, 0);
  expect(actualTokens).toBeGreaterThan(small.text.length); expect(actualTokens).toBeLessThanOrEqual(budget);
  const choice = result.events.find((event): event is Extract<ModelEvent, { type: "memory-recalled" }> => event.type === "memory-recalled");
  expect(choice?.retrieval).toMatchObject({ outcome: "ready", attempts: [
    { algorithm: "custom-query", outcome: "failed" }, { algorithm: "keyword", fallbackFrom: "custom-query", outcome: "ready" },
  ], cost: { recallerCalls: 1, bodyReads: 2, complete: false } });
  const final = result.events.filter((event): event is Extract<ModelEvent, { type: "memory-context" }> => event.type === "memory-context").at(-1);
  expect(final).toMatchObject({ status: "response-observed", tokens: actualTokens, budgetTokens: budget,
    references: [{ receiptId: choice!.retrieval!.receiptId, id: small.ref.id, version: small.version }] });
  expect(f.io.pages.length).toBeGreaterThan(0); expect(f.io.refreshes.length).toBeGreaterThan(0);
  expect(existsSync(join(f.root, "records.sqlite"))).toBe(true);
}, 20_000);
