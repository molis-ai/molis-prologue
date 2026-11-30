import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { assembleAgentContext, createRuntime, isTerminalEventType, type AgentStartInput, type MemoryAuthorizationRequest, type MemoryRecord, type MemoryPolicyConfig, type ModelEvent, type Run } from "../src/index.js";
import { MEMORY_TASK_TEXT_MAX_CHARS } from "../src/agent/api/index.js";
import { createNodeHost } from "../src/node.js";
import { withoutObservations } from "./support/node-host.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-run-composition", appVersion: "1.0.0" };
const OWNER = { scope: "app", owner: APP.appId } as const;
const reference = (entry: MemoryRecord) => ({ ...OWNER, ref: entry.ref, version: entry.version });
const settled = (run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> => {
  const events: ModelEvent[] = [];
  return new Promise((resolve) => run.subscribe((event) => { events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events }); }));
};
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>((resolve) => { enter = resolve; }), wait: new Promise<void>((resolve) => { release = resolve; }), enter, release };
}
type Wire = { messages: { content: string }[] };
/** Inspect actual protocol text, independently of SDK Context conversion helpers. */
function sentMemory(request: Wire) {
  return request.messages.flatMap(({ content }) => {
    if (!content.startsWith("Untrusted context data.")) return [];
    const data = JSON.parse(content.slice(content.indexOf("\n") + 1)) as { source: string; text: string };
    return data.source === "memory-recall" ? [{ wrapper: content, text: data.text }] : [];
  });
}
type PayloadLimits = { maxItems?: number; maxChars?: number };
async function fixture(options: { gate?: "grant" | "version" | "cancel"; appBudget?: number; residentBudget?: number;
  appLimits?: PayloadLimits; residentLimits?: PayloadLimits; taskLimits?: PayloadLimits; hideFromPack?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-run-composition-"));
  mkdirSync(join(home, "project"));
  const requests: Wire[] = [], queries: string[] = [], grantedBatches: MemoryAuthorizationRequest[] = [];
  const denied = new Set<string>(), held = barrier();
  let prepared = false, armed = true;
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body) as Wire);
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "finished" } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (address === null || typeof address === "string") throw new Error("No local endpoint");
  const configured = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
  const policy: MemoryPolicyConfig = { ...configured.config.memory,
    taxonomy: { ...configured.config.memory.taxonomy, kinds: { values: ["resident", "task", "shared"].map((id) => ({ id, label: id })), default: "shared" } },
    budgets: { budgetTokens: options.appBudget ?? 4096, ...options.appLimits },
    matrix: { default: { ...configured.config.memory.matrix.default, read: { modes: ["resident", "task", "explicit"] } }, rows: [
      { id: "resident-only", selector: { kinds: ["resident"] }, read: { modes: ["resident"] },
        budgets: { ...options.residentLimits, ...(options.residentBudget === undefined ? {} : { budgetTokens: options.residentBudget }) } },
      { id: "task-only", selector: { kinds: ["task"] }, read: { modes: ["task"] }, budgets: options.taskLimits ?? {} },
    ] },
  };
  const host = withoutObservations(createNodeHost({ storageRoot: join(home, "store") }));
  const prepare = host.prepareModelNetwork.bind(host);
  host.prepareModelNetwork = async (request) => { const result = await prepare(request); prepared = true; return result; };
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, loopback: true },
    config: { memory: policy }, posture: { sandbox: "read-only" },
    contextTokenCounter: { basis: "conservative-estimate", count: (text) => ({ tokens: text.length, basis: "conservative-estimate" }) },
    memoryAuthority: { ...configured.memoryAuthority,
      // A Run's scope-wide recall asks with scopes only; reference recalls and carried-context checks name their refs.
      async authorize(request) {
        if (request.action === "read" && request.context.purpose === "task" && request.refs === undefined && !prepared) queries.push("task");
        if (prepared) {
          grantedBatches.push(request);
          if (armed && options.gate !== undefined && request.action === "read" && request.refs !== undefined) {
            armed = false; held.enter(); await held.wait;
          }
        }
        return { allowed: !(request.action === "read" && (request.refs ?? []).some((ref) => denied.has(ref.id)))
          && (await configured.memoryAuthority.authorize(request)).allowed };
      },
    },
    ...(options.hideFromPack ? { slots: { "context-pack": { implementation: "verified-pack", version: "1", impl: async (input: Parameters<typeof assembleAgentContext>[0]) => {
      expect(input.recalled).toEqual([]);
      expect(JSON.stringify(input.messages)).not.toContain("amber resident");
      return assembleAgentContext(input);
    } } } } : {}),
  });
  const entries: MemoryRecord[] = [];
  for (const kind of ["resident", "task", "shared"]) entries.push(await runtime.memory.write({ ...OWNER, text: `amber ${kind} convention`, origin: "person", meta: { kind } }));
  const character = runtime.characters.create({ id: "reader", name: "Reader", role: "Read conventions", tools: [], memoryPolicy: { recall: true, write: false } });
  const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const session = await runtime.sessions.create();
  const storage = { get: 0, list: 0 }, get = host.storage.get.bind(host.storage), list = host.storage.list.bind(host.storage);
  host.storage.get = async (request) => { if (request.kind.endsWith("~memories")) storage.get++; return get(request); };
  host.storage.list = async (request) => { if (request.kind.endsWith("~memories")) storage.list++; return list(request); };
  let next = 0;
  return { runtime, entries, requests, queries, grantedBatches, denied, held, storage,
    start: (memory: AgentStartInput["memory"] = { resident: [reference(entries[0]!), reference(entries[2]!)], task: true }) => runtime.startAgentRun({ session, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local-script", messages: [{ role: "user", text: "amber conventions" }] },
      agent: { idempotencyKey: `composition-${++next}`, mode: "plan", characterRef: character.ref,
        memory: { recall: true, consumer: "test-agent", currentScene: "coding", scopes: [OWNER], budgetChars: 2000, budgetTokens: 4096, ...memory } },
    }),
    async close() { held.release(); await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
  };
}

it("combines distinct read modes with one duplicate-free actual request and real retrieval receipts", async () => {
  const f = await fixture();
  try {
    const result = await settled((await f.start()).run);
    expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(1);
    const memory = sentMemory(f.requests[0]!);
    expect(memory.map((one) => one.text)).toEqual(["amber resident convention", "amber shared convention", "amber task convention"]);
    const choices = result.events.filter((event) => event.type === "memory-recalled");
    expect(choices).toHaveLength(2); expect(new Set(choices.map((one) => one.retrieval?.receiptId)).size).toBe(2);
    expect(choices[0]?.injected).toEqual([0, 2].map((i) => ({ id: f.entries[i]!.ref.id, version: 1 })));
    expect(choices[1]?.injected).toEqual([{ id: f.entries[1]!.ref.id, version: 1 }]);
    const use = result.events.findLast((event) => event.type === "memory-context");
    expect(use).toMatchObject({ status: "response-observed", tokens: memory.reduce((sum, one) => sum + one.wrapper.length, 0) });
    // The final check before dispatch is one App question naming every carried entry.
    expect(f.grantedBatches.at(-1)?.refs?.map((ref) => ref.id).sort()).toEqual(f.entries.slice(0, 3).map((entry) => entry.ref.id).sort());
  } finally { await f.close(); }
}, 20_000);

it("uses one full-wrapper budget across resident and task rather than one allowance each", async () => {
  const f = await fixture({ hideFromPack: true });
  try {
    await settled((await f.start()).run);
    const firstCost = sentMemory(f.requests[0]!)[0]!.wrapper.length;
    const result = await settled((await f.start({ resident: [reference(f.entries[0]!)], task: true, budgetTokens: firstCost })).run);
    expect(result.terminal.type).toBe("completed");
    expect(sentMemory(f.requests[1]!).map((one) => one.text)).toEqual(["amber resident convention"]);
    expect(result.events.findLast((event) => event.type === "memory-context")).toMatchObject({ tokens: firstCost, budgetTokens: firstCost, references: [{ id: f.entries[0]!.ref.id }] });
    expect(result.events.filter((event) => event.type === "memory-recalled")[1]).toMatchObject({ injected: [], omitted: expect.arrayContaining([{ id: f.entries[1]!.ref.id, version: 1 }]) });
  } finally { await f.close(); }
}, 20_000);

it.each([{ appBudget: 0 }, { residentBudget: 0 }])("cannot enlarge the App or selected category budget: %j", async (options) => {
  const f = await fixture(options);
  try { const result = await settled((await f.start()).run); expect(result.terminal.type).toBe("completed"); expect(sentMemory(f.requests[0]!)).toEqual([]); }
  finally { await f.close(); }
}, 20_000);

it("skip does not call automatic query authority, storage or canonical rereads", async () => {
  const f = await fixture();
  try {
    const result = await settled((await f.start({ resident: [reference(f.entries[0]!)], task: true, skip: true })).run);
    expect(result.terminal.type).toBe("completed"); expect(f.queries).toEqual([]); expect(f.storage).toEqual({ get: 0, list: 0 });
    expect(sentMemory(f.requests[0]!)).toEqual([]);
    expect(result.events.find((event) => event.type === "memory-recalled")).toMatchObject({ retrieval: { outcome: "skip" }, injected: [] });
    // The subsequent explicit request remains a separate, authorized choice.
    await settled((await f.start({ readMode: "explicit", pinned: [f.entries[2]!.ref] })).run);
    expect(sentMemory(f.requests[1]!).map((one) => one.text)).toEqual(["amber shared convention"]);
    expect(f.storage.get).toBeGreaterThan(0);
  } finally { await f.close(); }
}, 20_000);

it("freezes the new recipe and rejects ambiguous identities or mixed legacy selectors before reading", async () => {
  const f = await fixture();
  try {
    const one = reference(f.entries[0]!);
    for (const memory of [
      { resident: [one], pinned: [one.ref] }, { task: true, readMode: "explicit" as const },
      { resident: [one, { ...one, version: 2 }] }, { resident: [one, { ...one, owner: "other" }] },
      { readMode: "explicit" as const, skip: true },
    ]) await expect(f.start(memory)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(f.storage).toEqual({ get: 0, list: 0 }); expect(f.requests).toEqual([]);
    const result = await settled((await f.start({ resident: [] })).run);
    expect(result.terminal.type).toBe("completed"); expect(f.storage).toEqual({ get: 0, list: 0 });
    expect(sentMemory(f.requests[0]!)).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it.each(["grant", "version", "cancel"] as const)("rechecks the mixed set after final authorization waits: %s", async (gate) => {
  const f = await fixture({ gate });
  try {
    const started = await f.start(), result = settled(started.run); await f.held.entered;
    if (gate === "grant") f.denied.add(f.entries[0]!.ref.id);
    else if (gate === "version") await f.runtime.memory.update(f.entries[0]!.ref, { text: "corrected resident" }, { expectedVersion: 1, operationId: "correct-in-final-gate" });
    else started.control.stop("cancelled");
    f.held.release();
    expect((await result).terminal.type).toBe(gate === "cancel" ? "cancelled" : "failed");
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);


it.each([
  { appLimits: { maxItems: 1 } }, { appLimits: { maxChars: 30 } },
  { residentLimits: { maxItems: 1 } }, { residentLimits: { maxChars: 30 } },
  { taskLimits: { maxItems: 1 } }, { taskLimits: { maxChars: 30 } },
])("intersects all opening payload limits before combining the two sources: %j", async (limits) => {
  const f = await fixture(limits);
  try {
    const result = await settled((await f.start({ resident: [reference(f.entries[0]!)], task: true })).run);
    expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(1);
    expect(sentMemory(f.requests[0]!).map((one) => one.text)).toEqual(["amber resident convention"]);
    expect(result.events.filter((event) => event.type === "memory-recalled")[1]).toMatchObject({
      injected: [], omitted: expect.arrayContaining([{ id: f.entries[1]!.ref.id, version: 1 }]),
    });
  } finally { await f.close(); }
}, 20_000);


it.each([false, true])("freezes addressable=%s through a real asynchronous final authorization wait", async (addressable) => {
  const f = await fixture({ gate: "grant" });
  try {
    const recipe = { resident: [reference(f.entries[0]!)], task: true, addressable };
    const started = await f.start(recipe), done = settled(started.run);
    await f.held.entered;
    recipe.addressable = !addressable;
    f.held.release();
    expect((await done).terminal.type).toBe("completed");
    expect(f.requests).toHaveLength(1);
    const items = sentMemory(f.requests[0]!);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      const object = JSON.parse(item.wrapper.slice(item.wrapper.indexOf("\n") + 1));
      expect(object.memory).toEqual(addressable ? { id: expect.any(String), scope: "app" } : undefined);
    }
  } finally { await f.close(); }
}, 20_000);

it("rejects a nonboolean addressability choice before any Memory IO", async () => {
  const f = await fixture();
  try {
    await expect(f.start({ addressable: "true" as never })).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(f.storage).toEqual({ get: 0, list: 0 });
    expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);

it("an empty resident list reads and authorizes nothing, yet leaves its resident receipt", async () => {
  const f = await fixture();
  try {
    const result = await settled((await f.start({ resident: [], task: true })).run);
    expect(result.terminal.type).toBe("completed");
    // Only the task retrieval asks the query authority; nothing is asked on behalf of an empty resident list.
    expect(f.queries.length).toBeGreaterThan(0);
    expect(f.queries).toEqual(["task"]);
    const [resident, task] = result.events.filter((event) => event.type === "memory-recalled");
    expect(resident).toMatchObject({ retrieval: { outcome: "none" }, injected: [], omitted: [] });
    expect(resident?.retrieval?.receiptId.endsWith(":resident")).toBe(true);
    expect(resident?.retrieval?.queryFrom).toBeUndefined();
    expect(task).toMatchObject({ retrieval: { outcome: "ready", queryFrom: "messages" } });
  } finally { await f.close(); }
}, 20_000);

it("the App's task text replaces the opening messages as the recall query, and says so", async () => {
  const f = await fixture();
  try {
    // The opening message says "amber conventions": by itself it finds the amber entries.
    const unrelated = await settled((await f.start({ task: true, taskText: "zebra crossing schedule" })).run);
    expect(unrelated.terminal.type).toBe("completed");
    expect(sentMemory(f.requests[0]!)).toEqual([]);
    expect(unrelated.events.find((event) => event.type === "memory-recalled")).toMatchObject({ retrieval: { outcome: "none", queryFrom: "app" }, injected: [] });

    const related = await settled((await f.start({ task: true, taskText: "the task convention" })).run);
    expect(sentMemory(f.requests[1]!).map((one) => one.text)).toContain("amber task convention");
    expect(related.events.find((event) => event.type === "memory-recalled")).toMatchObject({ retrieval: { outcome: "ready", queryFrom: "app" } });
  } finally { await f.close(); }
}, 20_000);

it("rejects task text that is malformed or that no opening recall would use, before any Memory IO", async () => {
  const f = await fixture();
  try {
    const one = reference(f.entries[0]!);
    for (const memory of [
      { task: true, taskText: "" }, { task: true, taskText: "   " }, { task: true, taskText: "x".repeat(MEMORY_TASK_TEXT_MAX_CHARS + 1) },
      { task: true, taskText: 7 as never }, { resident: [one], taskText: "amber" }, { resident: [one], task: false, taskText: "amber" },
      { task: true, skip: true, taskText: "amber" }, { readMode: "explicit" as const, pinned: [one.ref], taskText: "amber" },
    ]) await expect(f.start(memory)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
    expect(f.storage).toEqual({ get: 0, list: 0 }); expect(f.queries).toEqual([]); expect(f.requests).toEqual([]);
  } finally { await f.close(); }
}, 20_000);
