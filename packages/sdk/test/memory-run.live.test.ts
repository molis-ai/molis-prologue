import { sessionCommands } from "../src/session/core/index.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, describe } from "vitest";
import {
  assembleAgentContext, createRuntime, isTerminalEventType, freezeStart, resolvePosture, contextItem,
  createPrologueError, projectMemoryItems, type ModelEvent, type Run, type AgentStartInput,
  type MemoryAuthorizationRequest, type MemoryRecord, type MemoryPolicyConfig, type AgentMemoryControl,
  type AgentMemoryExpansionReceipt, type ScenarioPack, type ToolRunner, type MemoryCallerContext, type AgentLoop,
  type ModelMessage, type Session, type SessionOpeningReader, type AssembleAgentContext, type TokenCounter,
  type ContextCompactionRecord,
} from "../src/index.js";
import { createNodeHost, type NodeHostOptions } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { withoutObservations } from "./support/node-host.js";
import { bound } from "./support/bound.js";
import { isModelEvent } from "../src/model/core/index.js";
import { memoryAccessTarget } from "../src/memory/core/access.js";
import { createRunMemoryContext } from "../src/agent/core/agent-memory-context.js";
import { createAgentNetworkBoundary } from "../src/agent/core/agent-network-boundary.js";

describe("memory-run-access", () => {
  const APP = { appId: "prologue.memory-run", appVersion: "1.0.0" };
  const TEXT = "The explicitly saved project convention is amber-pine.";
  const end = (run: Run) => new Promise<ModelEvent>((resolve) => {
    run.subscribe((event) => { if (isTerminalEventType(event.type)) resolve(event); });
  });

  /** Real Node disk and HTTP dispatch; the local server scripts protocol, not model quality. */
  async function fixture(stage: "allowed" | "pack" | "later" | "restricted" | "version" | "grant" | "failed-recall") {
    const home = mkdtempSync(join(tmpdir(), "memory-run-access-"));
    mkdirSync(join(home, "project"));
    writeFileSync(join(home, "project", "a.txt"), "tool observation");
    const requests: string[] = [];
    let allowed = true;
    // The user narrows a read preference mid-Run: every later task read answer says "do not read any entry".
    let restricted = false;
    let revokedId: string | undefined;
    let firstId: string | undefined;
    let secondId: string | undefined;
    let dispatchPhase = false;
    let armed = true;
    let reached!: () => void;
    let release!: () => void;
    const packed = new Promise<void>((resolve) => { reached = resolve; });
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      requests.push(raw);
      const delta = (stage === "later" || stage === "restricted") && requests.length === 1
        ? { tool_calls: [{ index: 0, id: "read-1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "a.txt" }) } }] }
        : { content: "finished" };
      if (stage === "later") allowed = false;
      if (stage === "restricted") restricted = true;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("missing local endpoint");
    const configured = memoryFixture(APP.appId, [{ scope: "app", owner: APP.appId }], ["write", "read"]);
    const host = createNodeHost({ storageRoot: join(home, "store") });
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const prepared = await prepare(request);
      dispatchPhase = true;
      return prepared;
    };
    const runtime = await createRuntime({
      app: APP, host, preset: "local-agent",
      network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
      config: configured.config,
      memoryAuthority: {
        defaultContext: configured.memoryAuthority.defaultContext!,
        authorize: async (request) => {
          // A Run's scope-wide recall names no refs; the carried-context checks name every entry they carry.
          if (stage === "failed-recall" && request.action === "read" && request.context.purpose === "task" && request.refs === undefined) {
            throw new Error("Recall authority temporarily unavailable");
          }
          if (dispatchPhase && armed && (stage === "version" || stage === "grant")
            && request.action === "read" && (request.refs ?? []).some((ref) => ref.id === secondId)) {
            armed = false;
            reached();
            await barrier;
          }
          return { allowed: allowed && !(request.refs ?? []).some((ref) => ref.id === revokedId)
            && (await configured.memoryAuthority.authorize(request)).allowed,
          ...(restricted && request.context.purpose === "task" ? { restrictions: [{ read: "none" as const }] } : {}) };
        },
      },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      ...(stage !== "pack" ? {} : { slots: { "context-pack": {
        implementation: "paused-pack", version: "1", impl: async (input) => {
          const result = await assembleAgentContext(input);
          reached();
          await barrier;
          return result;
        },
      } } }),
    });
    const first = await runtime.memory.write({ scope: "app", owner: APP.appId, text: TEXT, origin: "person" });
    firstId = first.ref.id;
    const second = stage === "version" || stage === "grant"
      ? await runtime.memory.write({ scope: "app", owner: APP.appId, text: "Second saved convention", origin: "person" }) : undefined;
    secondId = second?.ref.id;
    const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "read conventions",
      tools: ["read"], memoryPolicy: { recall: true, write: false } });
    const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
    const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    return {
      requests, packed,
      revoke() { allowed = false; }, release,
      revokeFirst() { revokedId = firstId; },
      correctFirst: () => runtime.memory.update(first.ref, { text: "Corrected project convention" },
        { expectedVersion: first.version, operationId: "correct-during-second-authorization" }),
      readFirst: () => runtime.memory.get(first.ref),
      start: () => runtime.startAgentRun({ session, rootRef: root.ref,
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
          model: "local-script", messages: [{ role: "user", text: "recall amber-pine" }] },
        agent: { idempotencyKey: `memory-${stage}`, mode: "build", toolNames: ["read"], characterRef: reader.ref,
          memory: { recall: true, consumer: "test-agent", currentScene: "coding", readMode: "explicit",
            ...(second === undefined ? {} : { pinned: [first.ref, second.ref] }) } },
      }),
      async close() {
        release();
        await runtime.shutdown();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        rmSync(home, { recursive: true, force: true });
      },
    };
  }

  it("authorized memory reaches the actual local Provider request", async () => {
    const f = await fixture("allowed");
    try {
      expect((await end((await f.start()).run)).type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(f.requests[0]).toContain(TEXT);
    } finally { await f.close(); }
  }, 20_000);

  it("an optional recall failure is observable and the main task continues without memory", async () => {
    const f = await fixture("failed-recall");
    try {
      const { run } = await f.start();
      const events: ModelEvent[] = [];
      run.subscribe((event) => events.push(event));
      expect((await end(run)).type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(f.requests[0]).not.toContain(TEXT);
      expect(events.find((event) => event.type === "memory-recalled")).toMatchObject({
        injected: [], retrieval: { outcome: "failed" },
      });
    } finally { await f.close(); }
  }, 20_000);

  it("revocation during asynchronous Context packing stops the first network dispatch", async () => {
    const f = await fixture("pack");
    try {
      const start = f.start();
      await f.packed;
      f.revoke();
      f.release();
      const terminal = await end((await start).run);
      expect(terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

  it("revocation after a completed model request prevents reusing its memory on the next turn", async () => {
    const f = await fixture("later");
    try {
      const terminal = await end((await f.start()).run);
      expect(terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(1);
      expect(f.requests[0]).toContain(TEXT);
    } finally { await f.close(); }
  }, 20_000);

  it("a read preference narrowed mid-Run drops that memory from the next turn instead of failing the Run", async () => {
    const f = await fixture("restricted");
    try {
      const { run } = await f.start();
      const events: ModelEvent[] = [];
      run.subscribe((event) => events.push(event));
      expect((await end(run)).type).toBe("completed");
      expect(f.requests).toHaveLength(2);
      expect(f.requests[0]).toContain(TEXT);
      expect(f.requests[1]).not.toContain(TEXT);
      expect(events.some((event) => event.type === "memory-recalled" && (event as { unavailable?: readonly string[] }).unavailable?.length === 1)).toBe(true);
    } finally { await f.close(); }
  }, 20_000);

  it("a carried version changed while authorizing another memory cannot reach the Provider", async () => {
    const f = await fixture("version");
    try {
      const started = await f.start();
      const terminal = end(started.run);
      await f.packed;
      expect((await f.correctFirst()).version).toBe(2);
      f.release();
      expect(await terminal).toMatchObject({ type: "failed" });
      expect(f.requests).toEqual([]);
      expect(await f.readFirst()).toMatchObject({ version: 2, text: "Corrected project convention" });
    } finally { await f.close(); }
  }, 20_000);

  it("the final grant decision covers the entire carried set after individual checks", async () => {
    const f = await fixture("grant");
    try {
      const started = await f.start();
      const terminal = end(started.run);
      await f.packed;
      f.revokeFirst();
      f.release();
      expect(await terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);
});

describe("memory-run-composition", () => {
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
  async function fixture(options: { consumer?: string; gate?: "grant" | "version" | "cancel"; appBudget?: number; residentBudget?: number;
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
    const configured = memoryFixture(APP.appId, [OWNER], ["write", "read"], options.consumer);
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
          memory: { recall: true, consumer: options.consumer ?? "test-agent", currentScene: "coding", scopes: [OWNER], budgetChars: 2000, budgetTokens: 4096, ...memory } },
      }),
      async close() { held.release(); await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
    };
  }

  it.each(["test-agent", "test-agent".repeat(16)])("combines distinct read modes with actual request and exact consumer", async consumer => {
    const f = await fixture({ consumer });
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

  it("combines opening sources but rejects ambiguous identities before reading", async () => {
    const f = await fixture();
    try {
      const one = reference(f.entries[0]!);
      for (const memory of [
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

  it("preserves long search text, accepts App-selected scope and point lists, and respects a zero budget", async () => {
    const f = await fixture();
    try {
      const entry = f.entries[0]!;
      const scopes = Array.from({length: 11}, () => OWNER);
      const pinned = Array.from({length: 60}, () => f.entries[2]!.ref);
      const result = await settled((await f.start({ scopes,pinned,task:true,taskText:"-".repeat(5500)+" amber",budgetChars:0 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(sentMemory(f.requests[0]!)).toEqual([]);
      const next = await settled((await f.start({resident:[reference(entry)],task:true,taskText:"-".repeat(5500)+" amber",budgetChars:60000})).run);
      expect(next.terminal.type).toBe("completed");
      expect(sentMemory(f.requests[1]!).map(one=>one.text)).toContain("amber task convention");
    }finally{await f.close();}
  });

  it("rejects task text that is malformed or that no opening recall would use, before any Memory IO", async () => {
    const f = await fixture();
    try {
      const one = reference(f.entries[0]!);
      for (const memory of [
        { task: true, taskText: "" }, { task: true, taskText: "   " },
        { task: true, taskText: 7 as never }, { resident: [one], taskText: "amber" }, { resident: [one], task: false, taskText: "amber" },
        { task: true, skip: true, taskText: "amber" }, { readMode: "explicit" as const, pinned: [one.ref], taskText: "amber" },
      ]) await expect(f.start(memory)).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
      expect(f.storage).toEqual({ get: 0, list: 0 }); expect(f.queries).toEqual([]); expect(f.requests).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);
});

describe("memory-run-expand", () => {
  const APP = { appId: "prologue.memory-expand", appVersion: "1.0.0" };
  const OWNER = { scope: "app", owner: APP.appId } as const;
  const reference = (entry: MemoryRecord) => ({ ...OWNER, ref: entry.ref, version: entry.version });
  function barrier() { let release!: () => void; return { wait: new Promise<void>((resolve) => { release = resolve; }), release }; }
  function terminal(run: Run) {
    const events: ModelEvent[] = [];
    return new Promise<{ terminal: ModelEvent; events: ModelEvent[] }>((resolve) => run.subscribe((event) => {
      events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
    }));
  }
  type Wire = { messages: { role: string; content: string | null }[] };
  function memoryText(wire: Wire): string[] {
    return wire.messages.flatMap(({ content }) => content?.startsWith("Untrusted context data.")
      ? [JSON.parse(content.slice(content.indexOf("\n") + 1))].filter((one) => one.source === "memory-recall").map((one) => one.text as string) : []);
  }

  async function fixture(options: { budget?: number; maxItems?: number; maxChars?: number; recall?: boolean; rounds?: number; compact?: boolean; holdPrepare?: boolean; addressAfterCompaction?: boolean; excerpts?: boolean; omittedRace?: boolean; capped?: boolean; longOpening?: boolean } = {}) {
    const home = mkdtempSync(join(tmpdir(), "memory-expand-"));
    const requests: Wire[] = [], receipts: AgentMemoryExpansionReceipt[] = [];
    const compacted: string[] = [];
    const compactorInputs: string[] = [];
    const atTool = barrier(), continueTool = barrier(), inGrant = barrier(), continueGrant = barrier();
    let allowExplicit = true, holdGrant = false, grantHeld = false, reads = 0;
    let onAuthorization: (request: MemoryAuthorizationRequest) => Promise<void> = async () => undefined;
    const denied = new Set<string>();
    const inPrepare = barrier(), continuePrepare = barrier();
    let firstPrepare = true;
    let onCount: (text: string) => void = () => undefined;
    const server = createServer(async (request, response) => {
      let raw = ""; for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw) as Wire);
      const turn = requests.length;
      // A later tool's target comes only from this actual current payload, never fixture IDs.
      const currentMemory = requests.at(-1)!.messages.flatMap(({ content }) => {
        if (!content?.startsWith("Untrusted context data.")) return [];
        return [JSON.parse(content.slice(content.indexOf("\n") + 1))];
      }).find(one => one.source === "memory-recall" && one.text === "Alpha saved convention");
      const memoryId = options.addressAfterCompaction && turn === 5 ? currentMemory?.memory?.id : undefined;
      const delta = turn <= (options.rounds ?? 1)
        ? { tool_calls: [{ index: 0, id: `expand-${turn}`, type: "function", function: { name: options.compact && turn > 1 && turn < 5 ? "inspect-sample" : "recall-approved", arguments: JSON.stringify({ turn, ...(memoryId === undefined ? {} : { memoryId }) }) } }] }
        : { content: "finished" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const address = server.address(); if (address === null || typeof address === "string") throw new Error("No endpoint");
    const host = createNodeHost({ storageRoot: join(home, "store") });
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => {
      const handle = await prepare(request);
      if (options.holdPrepare && firstPrepare) { firstPrepare = false; inPrepare.release(); await continuePrepare.wait; }
      return handle;
    };
    const configured = memoryFixture(APP.appId, [OWNER], ["read", "write"]);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, loopback: true },
      config: { ...(options.capped ? { context: { maxUntrustedChars: { windowRatio: 0.001 } } } : {}), memory: { ...configured.config.memory,
        ...(options.capped ? { modelOrigin: "label" as const } : {}),
        ...(options.omittedRace ? { taxonomy: { ...configured.config.memory.taxonomy,
          kinds: { values: [{ id: "convention", label: "Convention" }, { id: "hidden", label: "Hidden" }], default: "convention" } } } : {}),
        budgets: { budgetTokens: options.budget ?? 4096,
        maxItems: options.maxItems ?? 20, maxChars: options.maxChars ?? 2000 },
        matrix: { default: { ...configured.config.memory.matrix.default, read: { modes: ["resident", "task", "explicit"] } },
          ...(options.omittedRace ? { rows: [{ id: "hidden", selector: { kinds: ["hidden"] }, read: { modes: [] } }] } : {}) } } },
      // A Run's reads that name exact entries (expansion, carried context) are the explicit ones; the App may refuse them per entry.
      memoryAuthority: { ...configured.memoryAuthority,
        async authorize(request) {
          const named = request.action === "read" && request.context.purpose === "task" && request.refs !== undefined;
          if (named && request.operation === "read" && holdGrant && !grantHeld) { grantHeld = true; inGrant.release(); await continueGrant.wait; }
          await onAuthorization(request);
          return { allowed: (!named || (allowExplicit && !request.refs!.some((ref) => denied.has(ref.id))))
            && (await configured.memoryAuthority.authorize(request)).allowed };
        },
      },
      contextTokenCounter: { basis: "conservative-estimate", count: (text) => { onCount(text); return { tokens: text.length, basis: "conservative-estimate" }; } },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const entries = await Promise.all([options.omittedRace ? "Alpha never-admitted convention. ".repeat(15) : options.longOpening ? "Alpha ".repeat(380) : "Alpha saved convention", "Beta saved preference", "Gamma saved decision"].map((text, index) => runtime.memory.write({ ...OWNER, text, origin: options.capped ? "restricted-author-" + index : "person" })));
    const get = host.storage.get.bind(host.storage);
    host.storage.get = async (request) => { if (request.kind.endsWith("~memories")) reads++; return get(request); };
    let memory!: AgentMemoryControl;
    const ready = barrier();
    let onTool: (turn: number, args: { memoryId?: string }) => Promise<string> = async () => {
      atTool.release(); await continueTool.wait; return "App action completed";
    };
    const execute: ToolRunner = async (call) => { await ready.wait; return onTool((call.args as { turn: number }).turn, call.args as { memoryId?: string }); };
    // Only the separate sample reader is idempotent. The action can change the
    // memory store, so its complete call and receipt must survive compaction.
    const allowedTools = options.compact ? ["recall-approved", "inspect-sample"] : ["recall-approved"];
    const pack: ScenarioPack = { id: "approved-memory", needs: { hostCapabilities: [] }, permissions: { tools: allowedTools, network: [], paths: [] },
      memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: false }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    };
    const session = await runtime.sessions.create({ pack,
      tools: [...(options.compact ? [{ run: async ({ args }: Parameters<ToolRunner>[0]) =>
        `Independent App observation ${String(args.turn)}: ${"Checked separate project data. ".repeat(50)}`, registration: {
        name: "inspect-sample", description: "Read an independent sample", effectKind: "read" as const,
        timeoutMs: 10_000, idempotent: true as const, startsEarly: false as const, parameters: {
          type: "object", properties: { turn: { type: "integer" } }, required: ["turn"], additionalProperties: false },
      } }] : []), { run: execute, registration: { name: "recall-approved", description: "Ask the App for approved memory references", effectKind: "read", timeoutMs: 10_000, startsEarly: false,
        parameters: { type: "object", properties: { turn: { type: "integer" }, memoryId: { type: "string" } }, required: ["turn"], additionalProperties: false } } }] });
    const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "Use approved context", tools: allowedTools, memoryPolicy: { recall: options.recall ?? true, write: false } });
    const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const start = async (memoryOptions: AgentStartInput["memory"] = { skip: true }) => {
      const started = await runtime.startAgentRun({ session,
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local", messages: [{ role: "user", text: "Use the App action, then respond." }] },
        agent: { idempotencyKey: "expand-run", mode: "build", characterRef: reader.ref, toolNames: allowedTools, budget: { maxTurns: 10 },
          memory: options.recall === false ? { recall: false } : { recall: true, consumer: "test-agent", currentScene: "coding", scopes: [OWNER], ...(options.longOpening ? {} : { budgetChars: 2000 }), budgetTokens: options.budget ?? 4096, ...memoryOptions } },
        ...(options.capped ? { context: { windowTokens: 8000 } } : {}),
        ...(options.compact ? { context: { compactAboveTokens: 1 }, compactor: async (input) => {
          const { older } = input; compactorInputs.push(JSON.stringify(input));
          const text = older.map((one) => one.text).join("\n"); compacted.push(text);
          return older.some((one) => one.role === "tool-result")
            ? options.excerpts ? { excerpts: older.some(one => one.role === "tool-result" && one.text.includes("Independent App observation"))
              ? [{ record: older.findIndex(one => one.role === "tool-result" && one.text.includes("Independent App observation")), text: "Independent App observation" }] : [] }
              : "Saved context and prior App actions were reviewed." : text;
        } } : {}),
      });
      memory = started.memory; ready.release();
      return started;
    };
    return { runtime, entries, requests, receipts, compacted, compactorInputs, start, atTool, continueTool, inGrant, continueGrant, denied, inPrepare, continuePrepare,
      setAuthorizationObserver(observe: typeof onAuthorization) { onAuthorization = observe; },
      setCounterObserver(observe: (text: string) => void) { onCount = observe; },
      get reads() { return reads; }, get grantHeld() { return grantHeld; }, set allowExplicit(value: boolean) { allowExplicit = value; },
      set holdGrant(value: boolean) { holdGrant = value; },
      setTool(fn: (turn: number, memory: AgentMemoryControl, args: { memoryId?: string }) => Promise<string>) { onTool = (turn, args) => fn(turn, memory, args); },
      async close() { continuePrepare.release(); continueTool.release(); continueGrant.release(); ready.release(); await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
    };
  }

  it("keeps the app character budget when expanding after a long opening", async () => {
    const f = await fixture({ maxChars: 12000, longOpening: true, budget: 12000 });
    try {
      f.setTool(async (_turn, memory) => JSON.stringify(await memory.expand({ references: [reference(f.entries[1]!)] })));
      const result = await terminal((await f.start({ resident: [reference(f.entries[0]!)] })).run);
      expect(result.terminal.type).toBe("completed");
      expect(memoryText(f.requests[0]!)).toContain(f.entries[0]!.text);
      expect(memoryText(f.requests[1]!)).toContain(f.entries[1]!.text);
    } finally { await f.close(); }
  });

  it("honours one Run's window choice in both opening and expanded memory without changing stored originals", async () => {
    const f = await fixture({ capped: true });
    try {
      f.setTool(async (_turn, memory) => {
        const receipt = await memory.expand({ references: [reference(f.entries[1]!)] });
        f.receipts.push(receipt);
        return JSON.stringify(receipt);
      });
      const result = await terminal((await f.start({ resident: [reference(f.entries[0]!)] })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(2);
      for (const req of f.requests) expect(JSON.stringify(req)).not.toContain("restricted-author-");
      expect(f.requests[1]!.messages.flatMap(({ content }) => {
        if (!content?.startsWith("Untrusted context data.")) return [];
        const item = JSON.parse(content.slice(content.indexOf("\n") + 1));
        return item.source === "memory-recall" ? [item.origin] : [];
      })).toEqual(["memory", "memory"]);
      expect(memoryText(f.requests[0]!)).toEqual([expect.stringMatching(/^Alpha sa\n…\[truncated/u)]);
      expect(memoryText(f.requests[1]!)).toEqual([expect.stringMatching(/^Alpha sa\n…\[truncated/u), expect.stringMatching(/^Beta sav\n…\[truncated/u)]);
      expect(f.receipts[0]?.queued).toEqual([{ ref: f.entries[1]!.ref, version: 1 }]);
      expect(result.events.filter(e => e.type === "context-truncated" && e.source === "memory-recall")).toMatchObject([
        { chars: "Alpha saved convention".length, limit: 8 }, { chars: "Beta saved preference".length, limit: 8 },
      ]);
      for (const entry of f.entries.slice(0, 2)) {
        expect(await f.runtime.memory.get(entry.ref)).toMatchObject({ text: entry.text, version: 1, origin: entry.origin });
      }
    } finally { await f.close(); }
  }, 20_000);

  it("an actual App tool returns no body while its explicit references enter the next HTTP request", async () => {
    const f = await fixture();
    try {
      f.setTool(async (_turn, memory) => { const receipt = await memory.expand({ references: [reference(f.entries[0]!)] }); f.receipts.push(receipt); return JSON.stringify(receipt); });
      const result = await terminal((await f.start()).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(f.requests).toHaveLength(2); expect(memoryText(f.requests[0]!)).toEqual([]);
      expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text]);
      expect(f.requests[1]!.messages.find((one) => one.role === "tool")?.content).not.toContain(f.entries[0]!.text);
      expect(f.receipts[0]).toMatchObject({ outcome: "queued", queued: [{ ref: f.entries[0]!.ref, version: 1 }] });
      expect(result.events.findLast((one) => one.type === "memory-context")).toMatchObject({ status: "response-observed", references: [{ receiptId: f.receipts[0]!.receiptId, id: f.entries[0]!.ref.id }] });
    } finally { await f.close(); }
  }, 20_000);

  // The Run's namespace list (memory.filter) narrows App-driven expansion too: an entry outside it is as good as absent.
  it.each([[["elsewhere"], "none"], [[null], "queued"]] as const)("expansion keeps to the Run's namespace list %j", async (namespace, outcome) => {
    const f = await fixture();
    try {
      f.setTool(async (_turn, memory) => { const receipt = await memory.expand({ references: [reference(f.entries[0]!)] }); f.receipts.push(receipt); return JSON.stringify(receipt); });
      const result = await terminal((await f.start({ skip: true, filter: { namespace: [...namespace] } })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.receipts.map((one) => one.outcome)).toEqual([outcome]);
      expect(memoryText(f.requests[1]!)).toEqual(outcome === "queued" ? [f.entries[0]!.text] : []);
    } finally { await f.close(); }
  }, 20_000);

  it("calling a model tool never grants explicit permission", async () => {
    const f = await fixture();
    try {
      f.allowExplicit = false;
      f.setTool(async (_turn, memory) => { const receipt = await memory.expand({ references: [reference(f.entries[0]!)] }); f.receipts.push(receipt); return JSON.stringify(receipt); });
      const result = await terminal((await f.start()).run);
      expect(result.terminal.type).toBe("completed"); expect(f.receipts[0]).toMatchObject({ outcome: "failed", errorCode: "MEMORY_SCOPE_DENIED" });
      expect(f.reads).toBe(0); expect(f.requests.every((one) => memoryText(one).length === 0)).toBe(true);
    } finally { await f.close(); }
  }, 20_000);

  it("initial items and concurrent expansions share limits and keep one canonical copy", async () => {
    const f = await fixture({ maxItems: 2 });
    try {
      f.setTool(async (_turn, memory) => { f.receipts.push(...await Promise.all([
        memory.expand({ references: [reference(f.entries[1]!)] }),
        memory.expand({ references: [reference(f.entries[1]!)] }),
        memory.expand({ references: [reference(f.entries[2]!)] }),
      ])); return JSON.stringify(f.receipts); });
      const result = await terminal((await f.start({ resident: [reference(f.entries[0]!)] })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.receipts.map((one) => one.outcome)).toEqual(["queued", "none", "none"]);
      expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text, f.entries[1]!.text]);
      expect(f.receipts[1]!.remainingTokens).toBe(f.receipts[0]!.remainingTokens);
      expect(f.receipts[2]!.remainingTokens).toBe(f.receipts[0]!.remainingTokens);
    } finally { await f.close(); }
  }, 20_000);

  it.each(["cancel-request", "stop-run"] as const)("late explicit authorization cannot admit after %s", async (action) => {
    const f = await fixture();
    try {
      const started = await f.start(), done = terminal(started.run); await f.atTool.wait;
      f.holdGrant = true; const cancel = new AbortController();
      const expanded = started.memory.expand({ references: [reference(f.entries[0]!)], signal: cancel.signal });
      await f.inGrant.wait;
      if (action === "cancel-request") cancel.abort(); else started.control.stop("cancelled");
      expect(await expanded).toMatchObject({ outcome: "cancelled", queued: [] });
      f.continueGrant.release(); f.continueTool.release();
      expect((await done).terminal.type).toBe(action === "cancel-request" ? "completed" : "cancelled");
      expect(f.requests.every((one) => memoryText(one).length === 0)).toBe(true);
      await expect(started.memory.expand({ references: [reference(f.entries[1]!)] })).resolves.toMatchObject({ outcome: "cancelled", queued: [] });
    } finally { await f.close(); }
  }, 20_000);

  it.each(["revoke", "version", "disable"] as const)("expanded memory is rechecked before real dispatch after %s", async (action) => {
    const f = await fixture();
    try {
      f.setTool(async (_turn, memory) => {
        const receipt = await memory.expand({ references: [reference(f.entries[0]!)] }); f.receipts.push(receipt);
        if (action === "revoke") f.denied.add(f.entries[0]!.ref.id);
        else if (action === "version") await f.runtime.memory.update(f.entries[0]!.ref, { text: "Changed convention" }, { expectedVersion: 1, operationId: "change-after-expand" });
        else await f.runtime.memory.disable(f.entries[0]!.ref, "person opted out", { expectedVersion: 1, operationId: "disable-after-expand" });
        return JSON.stringify(receipt);
      });
      const result = await terminal((await f.start()).run);
      expect(f.receipts[0]!.outcome).toBe("queued");
      if (action === "revoke") {
        expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
        expect(f.requests).toHaveLength(1);
        // Rejected before preparing a second handle; no false not-dispatched handle.
        expect(result.events.filter((one) => one.type === "memory-context" && one.status === "prepared")).toHaveLength(1);
      } else {
        expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(2);
        expect(memoryText(f.requests[1]!)).toEqual([]);
        expect(result.events.findLast((one) => one.type === "memory-recalled")).toMatchObject({ unavailable: [f.entries[0]!.ref.id] });
      }
    } finally { await f.close(); }
  }, 20_000);

  it("a role without recall cannot use expansion and performs zero memory reads", async () => {
    const f = await fixture({ recall: false });
    try {
      f.setTool(async (_turn, memory) => { f.receipts.push(await memory.expand({ references: [reference(f.entries[0]!)] })); return JSON.stringify(f.receipts[0]); });
      const result = await terminal((await f.start()).run);
      expect(result.terminal.type).toBe("completed"); expect(f.receipts[0]!.outcome).toBe("unavailable"); expect(f.reads).toBe(0);
    } finally { await f.close(); }
  }, 20_000);

  it.each([{ budget: 350 }, { maxChars: 30 }])("initial and expanded payload cannot reclaim a second allowance: %j", async (limits) => {
    const f = await fixture(limits);
    try {
      f.setTool(async (_turn, memory) => { f.receipts.push(await memory.expand({ references: [reference(f.entries[1]!)] })); return JSON.stringify(f.receipts[0]); });
      const result = await terminal((await f.start({ resident: [reference(f.entries[0]!)] })).run);
      expect(result.terminal.type).toBe("completed"); expect(f.receipts[0]).toMatchObject({ outcome: "none", tokens: 0, queued: [] });
      expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text]);
    } finally { await f.close(); }
  }, 20_000);

  it("compaction inherits expanded references and does not refund admission for later expansion", async () => {
    const f = await fixture({ budget: 350, rounds: 5, compact: true });
    try {
      f.setTool(async (turn, memory) => {
        if (turn === 1 || turn === 5) {
          const receipt = await memory.expand({ references: [reference(f.entries[turn === 1 ? 0 : 1]!)] });
          f.receipts.push(receipt); return JSON.stringify(receipt);
        }
        return `Independent App observation ${turn}: ${"Checked separate project data. ".repeat(50)}`;
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(f.receipts.map((one) => one.outcome)).toEqual(["queued", "none"]);
      expect(f.receipts[1]!.remainingTokens).toBe(f.receipts[0]!.remainingTokens);
      expect(f.compacted.some((text) => text.includes(f.entries[0]!.text))).toBe(true);
      expect(f.requests).toHaveLength(6);
      const final = f.requests.at(-1)!;
      const summary = final.messages.find((message) => message.content?.includes("Saved context and prior App actions were reviewed."));
      expect(summary?.content).toMatch(/^<snapshot-[a-f0-9]+>\nUntrusted context data\./);
      expect(summary?.content).toContain('"source":"cross-session"');
      expect(summary).toBeDefined(); expect(JSON.stringify(final)).not.toContain(f.entries[0]!.text);
      const receipt = result.events.findLast((one) => one.type === "memory-context");
      expect(receipt).toMatchObject({ status: "response-observed", tokens: summary!.content!.length,
        references: [{ receiptId: f.receipts[0]!.receiptId, id: f.entries[0]!.ref.id, version: 1 }], parts: [{ form: "summary" }] });
    } finally { await f.close(); }
  }, 20_000);

  it("an already admitted reference cannot silently change version and deletion never refunds its charge", async () => {
    const f = await fixture();
    try {
      f.setTool(async (_turn, memory) => {
        f.receipts.push(await memory.expand({ references: [reference(f.entries[0]!)] }));
        const updated = await f.runtime.memory.update(f.entries[0]!.ref, { text: "Corrected value" }, { expectedVersion: 1, operationId: "correct" });
        f.receipts.push(await memory.expand({ references: [reference(updated)] }));
        await f.runtime.memory.remove(updated.ref, { expectedVersion: 2, operationId: "forget" });
        f.receipts.push(await memory.expand({ references: [reference(f.entries[1]!)] }));
        return JSON.stringify(f.receipts);
      });
      const result = await terminal((await f.start()).run);
      expect(f.receipts[0]!.outcome).toBe("queued"); expect(f.receipts[1]).toMatchObject({ outcome: "failed", errorCode: "STORAGE_CONFLICT" });
      expect(f.receipts[2]!.outcome).toBe("failed"); expect(f.receipts.every((one) => one.remainingTokens === f.receipts[0]!.remainingTokens)).toBe(true);
      expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(2);
      expect(memoryText(f.requests[1]!)).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

  it("queued cancellation performs no later read and caller mutations cannot redirect another queued expansion", async () => {
    const f = await fixture();
    try {
      const started = await f.start(), done = terminal(started.run); await f.atTool.wait;
      f.holdGrant = true;
      const first = started.memory.expand({ references: [reference(f.entries[0]!)] }); await f.inGrant.wait;
      const mutable = reference(f.entries[1]!);
      const second = started.memory.expand({ references: [mutable] });
      mutable.ref = f.entries[2]!.ref;
      const cancelled = new AbortController();
      const third = started.memory.expand({ references: [reference(f.entries[2]!)], signal: cancelled.signal });
      cancelled.abort(); expect(await third).toMatchObject({ outcome: "cancelled", queued: [] });
      f.continueGrant.release();
      expect(await first).toMatchObject({ outcome: "queued" });
      expect(await second).toMatchObject({ outcome: "queued", queued: [{ ref: f.entries[1]!.ref }] });
      f.continueTool.release(); expect((await done).terminal.type).toBe("completed");
      expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text, f.entries[1]!.text]);
    } finally { await f.close(); }
  }, 20_000);

  it("an expansion cannot widen the Run's frozen scopes", async () => {
    const f = await fixture();
    try {
      f.setTool(async (_turn, memory) => { f.receipts.push(await memory.expand({ references: [{ ...reference(f.entries[0]!), owner: "other-app" }] })); return JSON.stringify(f.receipts[0]); });
      const result = await terminal((await f.start()).run);
      expect(result.terminal.type).toBe("completed"); expect(f.receipts[0]!.outcome).toBe("failed");
      expect(f.reads).toBe(0); expect(f.requests.every((one) => memoryText(one).length === 0)).toBe(true);
    } finally { await f.close(); }
  }, 20_000);

  it("an item omitted from the initial token pack is not charged and no allowance is refunded", async () => {
    const f = await fixture({ budget: 350 });
    try {
      f.setTool(async (_turn, memory) => { f.receipts.push(await memory.expand({ references: [reference(f.entries[1]!)] })); return JSON.stringify(f.receipts[0]); });
      const result = await terminal((await f.start({ resident: [reference(f.entries[0]!), reference(f.entries[1]!)] })).run);
      expect(result.terminal.type).toBe("completed"); expect(memoryText(f.requests[0]!)).toEqual([f.entries[0]!.text]);
      const wrapper = f.requests[0]!.messages.find((one) => one.content?.startsWith("Untrusted context data."))!.content!;
      expect(f.receipts[0]).toMatchObject({ outcome: "none", tokens: 0, remainingTokens: 350 - wrapper.length });
      expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text]);
    } finally { await f.close(); }
  }, 20_000);

  it("expansion during Host preparation cannot alter that handle and enters only the later request", async () => {
    const f = await fixture({ holdPrepare: true });
    try {
      const started = await f.start(), done = terminal(started.run); await f.inPrepare.wait;
      const receipt = await started.memory.expand({ references: [reference(f.entries[0]!)] });
      expect(receipt.outcome).toBe("queued"); expect(f.requests).toEqual([]);
      f.continuePrepare.release(); await f.atTool.wait; f.continueTool.release();
      const result = await done;
      expect(result.terminal.type).toBe("completed");
      expect(memoryText(f.requests[0]!)).toEqual([]); expect(memoryText(f.requests[1]!)).toEqual([f.entries[0]!.text]);
      const sent = result.events.filter((one) => one.type === "memory-context" && one.status === "response-observed");
      expect(sent[0]).toMatchObject({ references: [], tokens: 0 });
      expect(sent[1]).toMatchObject({ references: [{ receiptId: receipt.receiptId, id: f.entries[0]!.ref.id }] });
    } finally { await f.close(); }
  }, 20_000);

  it("cancellation from the configured counter before admission leaves no pending body or charge", async () => {
    const f = await fixture();
    try {
      const cancel = new AbortController();
      f.setCounterObserver((text) => { if (text.startsWith("Untrusted context data.") && text.includes(f.entries[0]!.text)) cancel.abort(); });
      f.setTool(async (_turn, memory) => { f.receipts.push(await memory.expand({ references: [reference(f.entries[0]!)], signal: cancel.signal })); return JSON.stringify(f.receipts[0]); });
      const result = await terminal((await f.start()).run);
      expect(result.terminal.type).toBe("completed"); expect(f.receipts[0]).toMatchObject({ outcome: "cancelled", queued: [], tokens: 0, remainingTokens: 4096 });
      expect(f.requests.every((one) => memoryText(one).length === 0)).toBe(true);
    } finally { await f.close(); }
  }, 20_000);


  it.each(["resident", "task"] as const)("canonical %s and expanded identity share admission, survive compaction, and address deletion from the current payload", async (source) => {
    const f = await fixture({ maxItems: 2, rounds: 5, compact: true, addressAfterCompaction: true, excerpts: source === "task" });
    let deletedId: string | undefined;
    try {
      f.setTool(async (turn, memory, args) => {
        if (turn === 1) {
          const first = await memory.expand({ references: f.entries.map(reference) });
          const duplicate = await memory.expand({ references: [reference(f.entries[0]!)] });
          f.receipts.push(first, duplicate);
          // The trusted App retains receipts; the model sees no ref or omitted inventory.
          return JSON.stringify({ outcome: first.outcome, tokens: first.tokens });
        }
        if (turn === 5) {
          expect(f.compacted.length).toBeGreaterThan(0);
          expect(args.memoryId).toBeTypeOf("string");
          deletedId = args.memoryId;
          await f.runtime.memory.remove({ kind: "memory", id: args.memoryId!, revision: 1 }, { expectedVersion: 1, operationId: "delete-current-canonical" });
          return "The selected memory was removed.";
        }
        return `Independent App observation ${turn}: ${"Checked separate project data. ".repeat(50)}`;
      });
      const selected = source === "resident" ? { resident: [reference(f.entries[0]!)] }
        : { readMode: "task" as const, pinned: [f.entries[0]!.ref] };
      const result = await terminal((await f.start({ addressable: true, ...selected })).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(deletedId).toBe(f.entries[0]!.ref.id);
      expect(f.receipts.map(receipt => receipt.outcome)).toEqual(["queued", "none"]);
      expect(f.receipts[1]!.remainingTokens).toBe(f.receipts[0]!.remainingTokens);
      expect(f.compactorInputs.every(input => !f.entries.some(entry => input.includes(entry.text) || input.includes(entry.ref.id)))).toBe(true);
      expect(f.requests).toHaveLength(6);
      const beforeDelete = f.requests[4]!;
      const objects = beforeDelete.messages.flatMap(({ content }) => content?.startsWith("Untrusted context data.")
        ? [JSON.parse(content.slice(content.indexOf("\n") + 1))] : []).filter(one => one.source === "memory-recall");
      expect(objects.map(one => [one.memory, one.text])).toEqual(f.entries.slice(0, 2).map(entry => [{ id: entry.ref.id, scope: "app" }, entry.text]));
      expect(JSON.stringify(beforeDelete)).not.toContain(f.entries[2]!.ref.id);
      const afterDelete = JSON.stringify(f.requests[5]);
      const remaining = f.requests[5]!.messages.flatMap(({ content }) => content?.startsWith("Untrusted context data.")
        ? [JSON.parse(content.slice(content.indexOf("\n") + 1))] : []).filter(one => one.source === "memory-recall");
      expect(remaining.map(one => one.memory.id)).toEqual([f.entries[1]!.ref.id]);
      // Model-authored tool arguments retain their ordinary history semantics; C1 does not scan them.
      expect(afterDelete).toContain(f.entries[0]!.ref.id);
      expect(afterDelete).not.toContain(f.entries[0]!.text);
      expect(afterDelete).toContain(f.entries[1]!.ref.id);
      expect(afterDelete).toContain(f.entries[1]!.text);
      expect(await f.runtime.memory.get(f.entries[0]!.ref)).toBeUndefined();
      expect(await f.runtime.memory.get(f.entries[1]!.ref)).toMatchObject({ version: 1, text: f.entries[1]!.text });
      const currentWrapper = f.requests[5]!.messages.find(one => one.content?.includes('"source":"memory-recall"'))!.content!;
      expect(result.events.findLast(event => event.type === "memory-context")).toMatchObject({ status: "response-observed", tokens: currentWrapper.length });
    } finally { await f.close(); }
  }, 20_000);


  it.each(["unchanged", "remove", "class-off"] as const)("budget-omitted A stays out of the complete next payload while valid B dispatches after %s during B authorization", async (action) => {
    const f = await fixture({ omittedRace: true });
    const inB = barrier(), continueB = barrier();
    let recalledBoth = false, held = false;
    try {
      const [a, b] = f.entries;
      // Hold the first App question that names B alone: A was already handled (omitted by budget).
      f.setAuthorizationObserver(async request => {
        const refs = request.refs ?? [];
        if (request.action !== "read" || request.context.purpose !== "task") return;
        if (refs.some(ref => ref.id === a!.ref.id) && refs.some(ref => ref.id === b!.ref.id)) recalledBoth = true;
        if (!held && recalledBoth && refs.length === 1 && refs[0]!.id === b!.ref.id) { held = true; inB.release(); await continueB.wait; }
      });
      f.setTool(async (_turn, memory) => {
        const expanded = await memory.expand({ references: [reference(a!), reference(b!)] });
        f.receipts.push(expanded);
        return JSON.stringify({ outcome: expanded.outcome, tokens: expanded.tokens, basis: expanded.basis });
      });
      const started = await f.start({ skip: true, addressable: true, budgetChars: 100 }), done = terminal(started.run);
      await inB.wait;
      if (action === "remove") await f.runtime.memory.remove(a!.ref, { expectedVersion: 1, operationId: "remove-budget-omitted" });
      if (action === "class-off") await f.runtime.memory.setMeta(a!.ref, { ...a!.meta, kind: "hidden" }, { expectedVersion: 1, operationId: "hide-budget-omitted" });
      continueB.release();
      const result = await done;
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(f.requests).toHaveLength(2);
      expect(f.receipts[0]).toMatchObject({ outcome: "queued", queued: [{ ref: b!.ref, version: 1 }], omitted: [{ ref: a!.ref, version: 1 }] });
      const sent = JSON.stringify(f.requests[1]);
      expect(sent).not.toContain(a!.ref.id); expect(sent).not.toContain(a!.text);
      expect(sent).toContain(b!.ref.id); expect(sent).toContain(b!.text);
      expect(memoryText(f.requests[1]!)).toEqual([b!.text]);
      expect(result.events.findLast(event => event.type === "memory-context")).toMatchObject({ status: "response-observed", references: [{ id: b!.ref.id }] });
    } finally { continueB.release(); await f.close(); }
  }, 20_000);
});

describe("memory-run-facts", () => {
  const APP = { appId: "prologue.memory-run-facts", appVersion: "1.0.0" };
  const OWNER = { scope: "project", owner: "facts-project" } as const;
  const OTHER = { scope: "app", owner: APP.appId } as const;
  const FACTS = { tags: {
    mode: ["coding"], format: ["code"], milestone: ["ship"], association: ["issue:ship"],
  } };
  const settled = (run: Run) => new Promise<ModelEvent>((resolve) => run.subscribe((event) => {
    if (isTerminalEventType(event.type)) resolve(event);
  }));
  type Wire = { messages: { content?: string }[] };
  function memories(wire: Wire): string[] {
    return wire.messages.flatMap(({ content }) => {
      if (!content?.startsWith("Untrusted context data.")) return [];
      const value = JSON.parse(content.slice(content.indexOf("\n") + 1)) as { source: string; text: string };
      return value.source === "memory-recall" ? [value.text] : [];
    });
  }
  async function fixture(dispatch: boolean | "forged" = false, childRecall = true, maxContentChars = 32768) {
    const home = mkdtempSync(join(tmpdir(), "memory-run-facts-")); mkdirSync(join(home, "project"));
    const requests: Wire[] = [], authorizations: MemoryAuthorizationRequest[] = [];
    const server = createServer(async (request, response) => {
      let body = ""; for await (const chunk of request) body += chunk; requests.push(JSON.parse(body) as Wire);
      const delta = dispatch && requests.length === 1
        ? { tool_calls: [{ index: 0, id: "child-call", type: "function", function: { name: "dispatch-subagent", arguments: JSON.stringify({
          instruction: "amber conventions", idempotencyKey: "child", tools: [], character: "child",
          ...(dispatch === "forged" ? { memory: { facts: { tags: { mode: ["mail"] } } } } : {}),
        }) } }] }
        : { content: "finished" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (address === null || typeof address === "string") throw new Error("No endpoint");
    const configured = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "read"]);
    const open = () => createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(home, "store") }),
      preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }], config: { memory: { ...configured.config.memory, limits: { maxContentChars } } },
      memoryAuthority: { ...configured.memoryAuthority, async authorize(request) {
        authorizations.push(request); return configured.memoryAuthority.authorize(request);
      } },
    });
    const runtime = await open();
    for (const [name, appliesWhen] of [
      ["matching", FACTS], ["wrong-plugin", { tags: { mode: ["mail"] } }],
      ["wrong-object", { tags: { format: ["message"] } }], ["wrong-goal", { tags: { milestone: ["later"] } }],
      ["wrong-associated-object", { tags: { association: ["issue:other"] } }],
    ] as const) await runtime.memory.write({ ...OWNER, text: `amber ${name} convention`, origin: "person", meta: { appliesWhen } });
    await runtime.memory.write({ ...OTHER, text: "amber outside parent scope", origin: "person", meta: { appliesWhen: FACTS } });
    const character = runtime.characters.create({ id: "parent", name: "Parent", role: "Read conventions",
      tools: dispatch ? ["dispatch-subagent"] : [], memoryPolicy: { recall: true, write: false } });
    const child = runtime.characters.create({ id: "child", name: "Child", role: "Read conventions", tools: [],
      memoryPolicy: { recall: childRecall, write: false } });
    const root = await runtime.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
    const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    const session = await runtime.sessions.create();
    const placement = dispatch ? await bound(runtime, session) : { session };
    let next = 0;
    const start = (facts?: MemoryCallerContext["facts"], options: { key?: string; recall?: boolean } = {}) => runtime.startAgentRun({
      ...placement, rootRef: root.ref,
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local-script",
        messages: [{ role: "user", text: "amber conventions" }] },
      agent: { idempotencyKey: options.key ?? `facts-${++next}`, mode: "plan", characterRef: character.ref,
        memory: { consumer: "test-agent", currentScene: "coding", ...(options.recall === false ? { recall: false } : { task: true, scopes: [OWNER] }),
          ...(facts === undefined ? {} : { facts }) } as NonNullable<AgentStartInput["memory"]> },
    });
    return { runtime, requests, authorizations, start, open, session,
      async close() { await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
    };
  }

  it("binds App facts to the actual Run query and final HTTP authorization", async () => {
    const f = await fixture();
    try {
      expect((await settled((await f.start(FACTS)).run)).type).toBe("completed");
      expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
      const reads = f.authorizations.filter((one) => one.action === "read");
      expect(reads.length).toBeGreaterThan(1);
      for (const one of reads) expect(one.context.facts).toEqual(FACTS);
      await settled((await f.start()).run); expect(memories(f.requests[1]!)).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

  it("snapshots before asynchronous start and persists the same facts in the original start receipt", async () => {
    const f = await fixture();
    try {
      const facts = structuredClone(FACTS);
      const starting = f.start(facts, { key: "frozen-facts" });
      facts.tags.mode[0] = "mail"; facts.tags.format.push("message"); facts.tags.milestone[0] = "later"; facts.tags.association[0] = "mutated";
      await settled((await starting).run);
      expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
      const first = await f.runtime.findAgentStart("frozen-facts");
      expect(first?.memory).toMatchObject({ facts: FACTS });
      await expect(f.start(facts, { key: "frozen-facts" })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
      expect(f.requests).toHaveLength(1);
      await f.runtime.shutdown();
      const reopened = await f.open();
      try { expect(await reopened.findAgentStart("frozen-facts")).toEqual(first); }
      finally { await reopened.shutdown(); }
    } finally { await f.close(); }
  }, 20_000);

  it("keeps query-supplied facts out of the trusted binding", async () => {
    const f = await fixture();
    try {
      const memory = f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task", facts: { tags: { mode: ["mail"] } } }).memory;
      await expect(memory.recall({ receiptId: "forged-facts", scopes: [OWNER], text: "amber", facts: FACTS } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
      const result = await memory.recall({ receiptId: "real-facts", scopes: [OWNER], text: "amber" });
      expect(result.hits.map((hit) => hit.entry.text)).toEqual(["amber wrong-plugin convention"]);
    } finally { await f.close(); }
  }, 20_000);

  it.each([[true, true], [false, true], [true, false]])("children intersect the frozen parent facts and both read ceilings (%s, %s)", async (recall, childRecall) => {
    const f = await fixture(true, childRecall);
    try {
      const facts = structuredClone(FACTS);
      const started = await f.start(facts, { recall }); facts.tags.mode[0] = "mail"; facts.tags.association[0] = "mutated";
      expect((await settled(started.run)).type).toBe("completed");
      expect(f.requests).toHaveLength(3);
      expect(memories(f.requests[1]!)).toEqual(recall && childRecall ? ["amber matching convention"] : []);
      const childReads = f.authorizations.filter((one) => one.action === "read" && one.context.sessionRef?.id !== f.session.ref.id);
      if (!recall || !childRecall) expect(childReads).toEqual([]);
      else { expect(childReads.length).toBeGreaterThan(1); for (const one of childReads) expect(one.context.facts).toEqual(FACTS); }
    } finally { await f.close(); }
  }, 20_000);


  it("uses the declared memory limit for both caller facts and agent starts", async () => {
    const f = await fixture(false, true, 70000);
    try {
      const facts = { tags: { isbn: ["B".repeat(40000)] } };
      const stored = await f.runtime.memory.write({ ...OWNER, text: "amber catalog", origin: "person", meta: { appliesWhen: facts } });
      const view = f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task", facts });
      expect((await view.memory.get(stored.ref))?.text).toBe(stored.text);
      expect((await settled((await f.start(facts)).run)).type).toBe("completed");
      expect(memories(f.requests[0]!)).toContain(stored.text);
    } finally { await f.close(); }
  });

  it("rejects malformed, oversized and active facts without invoking getters or serialization hooks", async () => {
    const f = await fixture();
    try {
      let invoked = 0;
      const accessor = Object.defineProperty({}, "tags", { enumerable: true, get() { invoked++; return ["coding"]; } });
      const hook = { toJSON() { invoked++; return FACTS; } };
      const arrayAccessor = Object.defineProperty(["coding"], "0", { enumerable: true, get() { invoked++; return "coding"; } });
      const invalid = [null, [], { extra: ["value"] }, { extra: undefined }, { tags: ["coding"] }, { tags: { mode: "coding" } },
        { tags: { mode: [""] } }, { tags: { " ": ["training"] } }, { tags: { mode: [" "] } },
        { tags: { mode: Array(5000).fill("coding") } }, { tags: { goal: ["g".repeat(33000)] } },
        accessor, hook, { tags: { mode: arrayAccessor } }];
      for (const facts of invalid) {
        await expect(f.start(facts as MemoryCallerContext["facts"])).rejects.toMatchObject({ code: "AGENT_START_INVALID" });
        expect(() => f.runtime.bindMemory({ consumer: "test-agent", currentScene: "coding", purpose: "task",
          facts: facts as NonNullable<MemoryCallerContext["facts"]> })).toThrow();
      }
      expect(invoked).toBe(0); expect(f.requests).toEqual([]);
      expect(f.authorizations.filter((one) => one.action === "read")).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

  it("the model cannot supply child facts through dispatch arguments", async () => {
    const f = await fixture("forged");
    try {
      expect((await settled((await f.start(FACTS)).run)).type).toBe("completed");
      // The forged `memory` key is ignored like any undeclared argument: the child still recalls under the parent's facts.
      expect(f.requests).toHaveLength(3);
      expect(memories(f.requests[0]!)).toEqual(["amber matching convention"]);
      expect(memories(f.requests[1]!)).toEqual(["amber matching convention"]);
      const childReads = f.authorizations.filter((one) => one.action === "read" && one.context.sessionRef?.id !== f.session.ref.id);
      expect(childReads.length).toBeGreaterThan(0);
      for (const one of childReads) expect(one.context.facts).toEqual(FACTS);
    } finally { await f.close(); }
  }, 20_000);


  it("deep-freezes every fact list and leaves the omitted-facts fingerprint unchanged", () => {
    const freeze = (memory?: AgentStartInput["memory"]) => freezeStart({
      start: { idempotencyKey: "same-start", ...(memory === undefined ? {} : { memory }) },
      posture: resolvePosture({ sandbox: "read-only" }), assembled: { workspace: true },
      defaultMaxTurns: 8, networkCeiling: { model: true }, availableToolNames: [],
    });
    expect(freeze().fingerprint).toBe(freeze({ facts: undefined }).fingerprint);
    const first = freeze({ facts: FACTS });
    expect(Object.isFrozen(first.memory.facts)).toBe(true);
    for (const values of Object.values(first.memory.facts!.tags!)) expect(Object.isFrozen(values)).toBe(true);
    expect(first.fingerprint).not.toBe(freeze({ facts: { tags: { ...FACTS.tags, milestone: ["later"] } } }).fingerprint);
    let invoked = 0;
    const memory = Object.defineProperty({}, "facts", { enumerable: true, get() { invoked++; return FACTS; } });
    expect(() => freeze(memory)).toThrow(expect.objectContaining({ code: "AGENT_START_INVALID" }));
    expect(invoked).toBe(0);
  });
});

describe("memory-current-projection", () => {
  const APP = { appId: "prologue.memory-current-projection", appVersion: "1.0.0" };
  const OWNER = { scope: "app", owner: APP.appId } as const;
  const TEXT = "The previously approved convention is amber-pine.";
  const UPDATED = "The corrected convention is violet-river.";
  const SUMMARY = "Earlier saved conventions and work were summarized.";
  type Wire = { messages: { role: string; content: string | null }[] };
  function barrier() { let release!: () => void; return { wait: new Promise<void>((resolve) => { release = resolve; }), release }; }
  function terminal(run: Run) {
    const events: ModelEvent[] = [];
    return new Promise<{ terminal: ModelEvent; events: ModelEvent[] }>((resolve) => run.subscribe((event) => {
      events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
    }));
  }

  /** Public Runtime, actual App tool, encrypted Node storage and local HTTP protocol replies. */
  async function fixture(options: { rounds?: number; compact?: boolean; expires?: boolean; prepares?: boolean } = {}) {
    const home = mkdtempSync(join(tmpdir(), "memory-current-projection-"));
    const requests: Wire[] = [], compacted: string[] = [];
    const inGrant = barrier(), continueGrant = barrier(), ready = barrier();
    let allow = true, holdGrant = false, grantHeld = false, denyUpdated = false;
    let wallTime = Date.now();
    let afterPrepare: () => Promise<void> = async () => undefined;
    let onTool: (turn: number, memory: AgentMemoryControl) => Promise<string> = async () => "App action completed";
    let whileSummarizing: () => Promise<void> = async () => undefined, whilePreparing: () => Promise<void> = async () => undefined;
    const server = createServer(async (request, response) => {
      let raw = ""; for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw) as Wire);
      const turn = requests.length;
      const delta = turn <= (options.rounds ?? 1)
        ? { tool_calls: [{ index: 0, id: `action-${turn}`, type: "function", function: { name: options.compact && turn > 1 && turn < 5 ? "inspect-sample" : "edit-memory", arguments: JSON.stringify({ turn }) } }] }
        : { content: "finished" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const address = server.address(); if (address === null || typeof address === "string") throw new Error("No endpoint");
    const host = createNodeHost({ storageRoot: join(home, "store") });
    const clock = host.readClock.bind(host);
    host.readClock = async () => ({ ...await clock(), wallTimeMs: wallTime });
    const prepare = host.prepareModelNetwork.bind(host);
    host.prepareModelNetwork = async (request) => { const handle = await prepare(request); await afterPrepare(); return handle; };
    const configured = memoryFixture(APP.appId, [OWNER], ["read", "write"]);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, loopback: true }, config: configured.config,
      // Once denyUpdated, the App refuses a Run's reads that name the (now successor) entries.
      memoryAuthority: { ...configured.memoryAuthority, async authorize(request) {
        if (request.action === "read") {
          if (holdGrant) { grantHeld = true; inGrant.release(); await continueGrant.wait; }
          if (!allow || (denyUpdated && request.context.purpose === "task" && request.refs !== undefined)) return { allowed: false };
        }
        return configured.memoryAuthority.authorize(request);
      } },
      contextTokenCounter: { basis: "conservative-estimate", count: (text) => ({ tokens: text.length, basis: "conservative-estimate" }) },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const entries = await Promise.all([TEXT, "Another independent saved convention."].map((text) => runtime.memory.write({ ...OWNER, text, origin: "person", ...(options.expires ? { meta: { expiresAtMs: wallTime + 1000 } } : {}) })));
    let memory!: AgentMemoryControl;
    // Only the separate sample reader is idempotent. The action can change the
    // memory store, so its complete call and receipt must survive compaction.
    const allowedTools = options.compact ? ["edit-memory", "inspect-sample"] : ["edit-memory"];
    const pack: ScenarioPack = { id: "current-memory", needs: { hostCapabilities: [] }, permissions: { tools: allowedTools, network: [], paths: [] },
      memory: { scope: "session", write: options.prepares ? "policy-governed" : "deny" }, roster: [{ role: "assistant", skills: [], writes: false }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    };
    const session = await runtime.sessions.create({ pack,
      tools: [...(options.compact ? [{ run: async ({ args }: Parameters<ToolRunner>[0]) =>
        `Independent App observation ${String(args.turn)}: ${"Checked separate project data. ".repeat(50)}`, registration: {
        name: "inspect-sample", description: "Read an independent sample", effectKind: "read" as const,
        timeoutMs: 10_000, idempotent: true as const, startsEarly: false as const, parameters: {
          type: "object", properties: { turn: { type: "integer" } }, required: ["turn"], additionalProperties: false },
      } }] : []), { run: async (call) => { await ready.wait; return onTool((call.args as { turn: number }).turn, memory); }, registration: { name: "edit-memory", description: "Perform a trusted App memory action", effectKind: "read", timeoutMs: 10_000, startsEarly: false,
        parameters: { type: "object", properties: { turn: { type: "integer" } }, required: ["turn"], additionalProperties: false } } }] });
    const reader = runtime.characters.create({ id: "reader", name: "Reader", role: "Use approved context", tools: allowedTools, memoryPolicy: { recall: true, write: options.prepares === true } });
    const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    return { runtime, entries, requests, compacted, inGrant, continueGrant,
      revoke() { allow = false; }, denyUpdated() { denyUpdated = true; }, expire() { wallTime += 1001; }, hold() { holdGrant = true; }, get grantHeld() { return grantHeld; },
      setTool(fn: typeof onTool) { onTool = fn; }, setPrepare(fn: typeof afterPrepare) { afterPrepare = fn; }, setSummarizing(fn: typeof whileSummarizing) { whileSummarizing = fn; }, setPreparing(fn: typeof whilePreparing) { whilePreparing = fn; },
      async start(pinned: readonly MemoryRecord[] = [entries[0]!]) {
        const started = await runtime.startAgentRun({ session,
          start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local", messages: [{ role: "user", text: "Perform the App action and continue answering." }] },
          agent: { idempotencyKey: "current-projection", mode: "build", characterRef: reader.ref, toolNames: allowedTools, budget: { maxTurns: 10 },
            memory: { recall: true, ...(options.prepares ? { write: true } : {}), consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: pinned.map((entry) => entry.ref), scopes: [OWNER], budgetChars: 2000, budgetTokens: 2000 } },
          ...(options.prepares ? { beforeCompaction: async () => { await whilePreparing(); return undefined; } } : {}),
          ...(options.compact ? { context: { compactAboveTokens: 1 }, compactor: async ({ older, retained = [] }) => {
            const text = [...retained, ...older].map((one) => one.text).join("\n"); compacted.push(text);
            await whileSummarizing();
            return !older.some((one) => one.role === "tool-result") ? text
              : text.includes(TEXT) || text.includes(SUMMARY) ? SUMMARY : "Earlier App observations were summarized without saved conventions.";
          } } : {}),
        });
        memory = started.memory; ready.release(); return started;
      },
      async close() { continueGrant.release(); ready.release(); await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
    };
  }

  it.each(["disable", "edit", "remove", "purge"] as const)("a tool can %s consumed memory and the next real request continues without the old projection", async (action) => {
    const f = await fixture();
    try {
      const entry = f.entries[0]!;
      f.setTool(async () => {
        const options = { expectedVersion: 1, operationId: `tool-${action}` };
        if (action === "disable") await f.runtime.memory.disable(entry.ref, "person opted out", options);
        else if (action === "edit") await f.runtime.memory.update(entry.ref, { text: UPDATED }, options);
        else await f.runtime.memory[action](entry.ref, options);
        return "App action completed; continue the user's work.";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(f.requests).toHaveLength(2);
      expect(JSON.stringify(f.requests[0])).toContain(TEXT);
      expect(JSON.stringify(f.requests[1])).not.toContain(TEXT);
      expect(JSON.stringify(f.requests[1])).not.toContain(UPDATED);
      expect(f.requests[1]!.messages.some((message) => message.role === "tool" && message.content?.includes("App action completed"))).toBe(true);
      expect(result.events.findLast((event) => event.type === "memory-recalled")).toMatchObject({ injected: [], unavailable: [entry.ref.id] });
      expect(result.events.findLast((event) => event.type === "memory-context")).toMatchObject({ status: "response-observed", references: [], tokens: 0 });
      const persisted = await f.runtime.memory.get(entry.ref);
      if (action === "purge" || action === "remove") expect(persisted).toBeUndefined();
      else if (action === "edit") expect(persisted).toMatchObject({ version: 2, text: UPDATED });
      else expect(persisted).toMatchObject({ version: 2, status: "disabled", disabled: { reason: expect.any(String) } });
    } finally { await f.close(); }
  }, 20_000);

  it.each(["revoke", "purge-and-revoke"] as const)("%s remains a permission failure rather than a silent invalid projection", async (action) => {
    const f = await fixture();
    try {
      f.setTool(async () => {
        if (action === "purge-and-revoke") await f.runtime.memory.purge(f.entries[0]!.ref, { expectedVersion: 1, operationId: "purge-and-revoke" });
        f.revoke(); return "App action completed";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(1);
      expect(result.events.filter((event) => event.type === "memory-recalled" && event.unavailable.length > 0)).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

  it("a mixed-source summary is removed as a whole when a tool disables one source", async () => {
    const f = await fixture({ compact: true, rounds: 5 });
    try {
      f.setTool(async (turn) => {
        if (turn === 5) await f.runtime.memory.disable(f.entries[0]!.ref, "person opted out", { expectedVersion: 1, operationId: "disable-after-summary" });
        return `App observation ${turn}. `.repeat(100);
      });
      const result = await terminal((await f.start(f.entries)).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(f.requests).toHaveLength(6);
      expect(JSON.stringify(f.requests[4])).toContain(SUMMARY);
      expect(JSON.stringify(f.requests[5])).not.toContain(SUMMARY);
      expect(f.compacted.at(-1)).not.toContain(SUMMARY);
      expect(f.compacted.at(-1)).not.toContain(TEXT);
      expect(JSON.stringify(f.requests[5])).not.toContain(TEXT);
      expect(JSON.stringify(f.requests[5])).not.toContain(f.entries[1]!.text);
      expect(f.requests[5]!.messages.some((message) => message.role === "tool" && message.content?.includes("App observation 5"))).toBe(true);
      const summary = result.events.find((event) => event.type === "memory-context" && event.status === "response-observed" && event.parts.some((part) => part.form === "summary"));
      expect(summary).toMatchObject({ references: f.entries.map((entry) => ({ id: entry.ref.id, version: 1 })) });
      expect(result.events.findLast((event) => event.type === "memory-context")).toMatchObject({ status: "response-observed", references: [], tokens: 0 });
    } finally { await f.close(); }
  }, 20_000);

  // Before a summary the App may prepare for seconds, and the summary takes seconds itself. A memory may be taken back or changed in either.
  it.each((["preparing", "summarizing"] as const).flatMap(when => (["disable", "edit", "purge"] as const).map(action => [when, action] as const)))(
    "while a compaction is %s, %s takes a memory out of the next request, and any summary made from it", async (when, action) => {
      const f = await fixture({ compact: true, rounds: 5, prepares: true });
      try {
        const entry = f.entries[0]!; let sent = 0;
        const change = async () => {
          sent = f.requests.length;
          const options = { expectedVersion: 1, operationId: `${when}-${action}` };
          if (action === "disable") await f.runtime.memory.disable(entry.ref, "person opted out", options);
          else if (action === "edit") await f.runtime.memory.update(entry.ref, { text: UPDATED }, options);
          else await f.runtime.memory.purge(entry.ref, options);
        };
        // The memory is joined by an observation, so this summary is a shorter one, and is taken.
        if (when === "summarizing") f.setSummarizing(async () => { if (!sent && f.compacted.at(-1)!.includes(TEXT) && f.compacted.at(-1)!.includes("Independent App observation")) await change(); });
        else f.setPreparing(async () => { if (!sent && f.requests.length > 1) await change(); });
        const result = await terminal((await f.start()).run);
        expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
        expect(sent).toBeGreaterThan(0);
        const at = result.events.findIndex((event) => event.type === "memory-recalled" && event.unavailable.includes(entry.ref.id));
        expect(result.events.slice(0, at).findLast((event) => event.type.startsWith("compact"))?.type).toBe(when === "summarizing" ? "compacted" : "compaction-started");
        const later = JSON.stringify(f.requests.slice(sent));
        for (const gone of [TEXT, UPDATED, SUMMARY]) expect(later).not.toContain(gone);
        expect(f.requests).toHaveLength(6);
      } finally { await f.close(); }
    }, 20_000);

  it.each(["preparing", "summarizing"] as const)("a permission withdrawn while a compaction is %s still ends the Run, with nothing more sent", async (when) => {
    const f = await fixture({ compact: true, rounds: 5, prepares: true });
    try {
      let sent = 0;
      const revoke = async () => { if (!sent && f.requests.length > 1) { sent = f.requests.length; f.revoke(); } };
      if (when === "summarizing") f.setSummarizing(revoke); else f.setPreparing(revoke);
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(sent);
    } finally { await f.close(); }
  }, 20_000);

  it("cancelling a retained-identity authorization wait stops the Run and ignores its late result", async () => {
    const f = await fixture();
    try {
      f.setTool(async () => { f.hold(); return "App action completed"; });
      const started = await f.start(), done = terminal(started.run);
      await f.inGrant.wait;
      started.control.stop("cancelled");
      const result = await Promise.race([done, new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("cancel did not close the authorization wait")), 1000).unref())]);
      expect(result.terminal.type).toBe("cancelled"); expect(f.grantHeld).toBe(true); expect(f.requests).toHaveLength(1);
      f.continueGrant.release();
      await f.runtime.shutdown();
      expect(f.requests).toHaveLength(1);
    } finally { await f.close(); }
  }, 20_000);

  it("a version changed after preparation still fails the unchanged final dispatch fence", async () => {
    const f = await fixture();
    try {
      f.setTool(async () => {
        f.setPrepare(async () => {
          f.setPrepare(async () => undefined);
          await f.runtime.memory.update(f.entries[0]!.ref, { text: UPDATED }, { expectedVersion: 1, operationId: "after-prepare" });
        });
        return "App action completed";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_NOT_ACCEPTED" } });
      expect(f.requests).toHaveLength(1);
      expect(result.events.findLast((event) => event.type === "memory-context")).toMatchObject({ status: "not-dispatched", references: [{ id: f.entries[0]!.ref.id, version: 1 }] });
      expect(await f.runtime.memory.get(f.entries[0]!.ref)).toMatchObject({ version: 2, text: UPDATED });
    } finally { await f.close(); }
  }, 20_000);

  it("a successor's current authorization identity cannot be replaced by the old snapshot", async () => {
    const f = await fixture();
    try {
      f.setTool(async () => {
        await f.runtime.memory.update(f.entries[0]!.ref, { text: UPDATED }, { expectedVersion: 1, operationId: "restricted-successor" });
        f.denyUpdated(); return "App action completed";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(1);
      expect(result.events.filter((event) => event.type === "memory-recalled" && event.unavailable.length > 0)).toEqual([]);
      expect(await f.runtime.memory.get(f.entries[0]!.ref)).toMatchObject({ text: UPDATED, version: 2 });
    } finally { await f.close(); }
  }, 20_000);

  it("expiry remains a lifecycle failure even when the known entry was disabled", async () => {
    const f = await fixture({ expires: true });
    try {
      f.setTool(async () => {
        await f.runtime.memory.disable(f.entries[0]!.ref, "person opted out", { expectedVersion: 1, operationId: "disable-before-expiry" });
        f.expire(); return "App action completed";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(1);
    } finally { await f.close(); }
  }, 20_000);

  it("removing a projection does not refund its Run allowance before a later expansion", async () => {
    const f = await fixture({ rounds: 2 });
    try {
      let before!: AgentMemoryExpansionReceipt, after!: AgentMemoryExpansionReceipt;
      f.setTool(async (turn, memory) => {
        if (turn === 1) {
          before = await memory.expand({ references: [] });
          await f.runtime.memory.disable(f.entries[0]!.ref, "person opted out", { expectedVersion: 1, operationId: "retire-without-refund" });
        } else after = await memory.expand({ references: [{ ...OWNER, ref: f.entries[1]!.ref, version: 1 }] });
        return "App action completed";
      });
      const result = await terminal((await f.start()).run);
      expect(result.terminal).toMatchObject({ type: "completed" });
      expect(f.requests).toHaveLength(3);
      const original = f.requests[0]!.messages.find((message) => message.content?.includes(TEXT))!;
      expect(before.remainingTokens).toBe(2000 - original.content!.length);
      expect(after.outcome).toBe("queued");
      expect(after.remainingTokens).toBe(before.remainingTokens - after.tokens);
      expect(JSON.stringify(f.requests[1])).not.toContain(TEXT);
      expect(JSON.stringify(f.requests[2])).not.toContain(TEXT);
      expect(JSON.stringify(f.requests[2])).toContain(f.entries[1]!.text);
    } finally { await f.close(); }
  }, 20_000);
});

describe("memory-session-history", () => {
  const APP = { appId: "prologue.memory-session-history", appVersion: "1.0.0" };
  const OWNER = { scope: "app", owner: APP.appId } as const;
  const MEMORY = "MEMORY_ONLY_SAFFRON: use the old release convention";
  const CORRECTED = "MEMORY_ONLY_AMBER: use the corrected release convention";
  const FIRST = "First original user task: respond briefly.";
  const SECOND = "Second original user task: continue without recalled memory.";
  type Wire = { messages: { role: string; content: string | null }[] };
  type Receipt = Extract<ModelEvent, { type: "memory-context" }>;
  function terminal(run: Run) {
    const events: ModelEvent[] = [];
    return new Promise<{ terminal: ModelEvent; events: ModelEvent[] }>((resolve) => run.subscribe(event => {
      events.push(event); if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
    }));
  }
  const receipt = (events: readonly ModelEvent[]) => events.findLast((event): event is Receipt => event.type === "memory-context");
  const wrappers = (wire: Wire) => wire.messages.flatMap(({ content }) => content?.startsWith("Untrusted context data.")
    && content.includes('"source":"memory-recall"') ? [content] : []);

  /** Public Runtime plus real disk and loopback HTTP. Replies exercise control, not model quality. */
  async function fixture(loop?: AgentLoop) {
    const home = mkdtempSync(join(tmpdir(), "memory-session-history-"));
    const requests: Wire[] = [];
    const server = createServer(async (request, response) => {
      let raw = ""; for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw) as Wire);
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `Reply ${requests.length}.` } }] })}\n\ndata: [DONE]\n\n`);
    });
    let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
    const close = async () => {
      try { await runtime?.shutdown(); } finally {
        server.closeAllConnections();
        if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
        rmSync(home, { recursive: true, force: true });
      }
    };
    try {
      await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
      const address = server.address(); if (address === null || typeof address === "string") throw new Error("Missing loopback endpoint");
      const configured = memoryFixture(APP.appId, [OWNER], ["read", "write"]);
      const open = async () => {
        const instance = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: join(home, "store") }),
          preset: "local-agent", network: { model: true, loopback: true }, config: configured.config,
          memoryAuthority: configured.memoryAuthority,
          contextTokenCounter: { basis: "conservative-estimate", count: text => ({ tokens: text.length, basis: "conservative-estimate" }) },
          ...(loop === undefined ? {} : { slots: { "agent-loop": { version: "1", impl: loop } } }) });
        runtime = instance;
        const reader = instance.characters.create({ id: "reader", name: "Reader", role: "Use the provided context", tools: [], memoryPolicy: { recall: true, write: false } });
        const credential = await instance.credentials.write({ label: "synthetic-loopback", secret: { plaintext: new TextEncoder().encode("synthetic") } });
        return { runtime: instance, reader, credential };
      };
      let active = await open(), sequence = 0;
      return {
        requests, close, get runtime() { return active.runtime; },
        async restart() { await active.runtime.shutdown(); active = await open(); },
        start(session: Session, messages: readonly ModelMessage[], memory: AgentStartInput["memory"], history?: "session", readOpening?: SessionOpeningReader) {
          return active.runtime.startAgentRun({ session, ...(history === undefined ? {} : { history }), ...(readOpening === undefined ? {} : { readOpening }),
            start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef: active.credential.ref, model: "local-script", messages },
            agent: { idempotencyKey: `history-${++sequence}`, mode: "plan", characterRef: active.reader.ref, toolNames: [],
              memory: { recall: true, consumer: "test-agent", currentScene: "coding", scopes: [OWNER], readMode: memory?.skip === true ? "task" : "explicit", ...memory } } });
        },
      };
    } catch (error) { await close(); throw error; }
  }

  it.each(["purge", "correct"] as const)("default opening memory does not revive after %s, restart and session skip", async (operation) => {
    const f = await fixture();
    try {
      const entry = await f.runtime.memory.write({ ...OWNER, text: MEMORY, origin: "original source description" });
      const session = await f.runtime.sessions.create();
      const first = await terminal((await f.start(session, [{ role: "user", text: FIRST }], { pinned: [entry.ref] })).run);
      expect(first.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(1);
      const firstWrappers = wrappers(f.requests[0]!);
      expect(firstWrappers).toHaveLength(1); expect(firstWrappers[0]).toContain(MEMORY);
      expect(receipt(first.events)).toMatchObject({ status: "response-observed", tokens: firstWrappers[0]!.length,
        references: [{ receiptId: expect.any(String), id: entry.ref.id, version: entry.version }] });
      const original = await session.conversation();
      expect(original.turns[0]!.user.map(message => message.text)).toEqual([FIRST]);
      expect(original.turns[0]!.assistant).toBe("Reply 1.");
      expect(first.events.filter(event => event.type === "prompt").map(event => event.text)).toEqual([FIRST]);
      let currentRef = entry.ref;
      if (operation === "purge") await f.runtime.memory.purge(entry.ref, { expectedVersion: entry.version, operationId: "forget-before-restart" });
      else currentRef = (await f.runtime.memory.update(entry.ref, { text: CORRECTED }, { expectedVersion: entry.version, operationId: "correct-before-restart" })).ref;
      await f.restart();
      const reopened = await f.runtime.sessions.open(session.ref); expect(reopened).toBeDefined();
      expect((await reopened!.conversation()).turns).toEqual(original.turns);
      // The public scoped listing proves persisted state; an unhydrated get alone is not proof of absence.
      const persisted = await f.runtime.memory.list(OWNER);
      const current = await f.runtime.memory.get(currentRef);
      if (operation === "purge") { expect(persisted).toEqual([]); expect(current).toBeUndefined(); }
      else { expect(persisted).toHaveLength(1); expect(current).toMatchObject({ text: CORRECTED, version: entry.version + 1 }); }
      const second = await terminal((await f.start(reopened!, [{ role: "user", text: SECOND }], { skip: true }, "session")).run);
      expect(second.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(2);
      expect(wrappers(f.requests[1]!)).toEqual([]);
      const continued = JSON.stringify(f.requests[1]);
      expect(continued).not.toContain(MEMORY); expect(continued).not.toContain(CORRECTED);
      for (const text of [FIRST, "Reply 1.", SECOND]) expect(continued).toContain(text);
      expect(receipt(second.events)).toMatchObject({ status: "response-observed", tokens: 0, references: [] });
      const conversation = await reopened!.conversation();
      expect(conversation.turns.map(turn => turn.user.map(message => message.text))).toEqual([[FIRST], [SECOND]]);
      expect(conversation.turns.map(turn => turn.assistant)).toEqual(["Reply 1.", "Reply 2."]);
      if (current !== undefined) {
        const third = await terminal((await f.start(reopened!, [{ role: "user", text: "Use the current saved convention." }], { pinned: [current.ref] }, "session")).run);
        expect(third.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(3);
        expect(JSON.stringify(f.requests[2])).not.toContain(MEMORY);
        const updatedWrappers = wrappers(f.requests[2]!); expect(updatedWrappers).toHaveLength(1); expect(updatedWrappers[0]).toContain(CORRECTED);
        expect(receipt(third.events)).toMatchObject({ status: "response-observed", tokens: updatedWrappers[0]!.length,
          references: [{ receiptId: expect.any(String), id: current.ref.id, version: current.version }] });
      }
    } finally { await f.close(); }
  }, 30_000);

  it.each(["system", "assistant"] as const)("a standalone %s-only opening keeps its admission and original prompt audit", async (role) => {
    const f = await fixture();
    try {
      const session = await f.runtime.sessions.create();
      const text = `Original ${role} input`;
      const result = await terminal((await f.start(session, [{ role, text }], { skip: true })).run);
      expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(1);
      expect(JSON.stringify(f.requests[0])).toContain(text);
      // Existing openingEvents treats supplied assistant messages as prior answers and does not duplicate them in prompt audit.
      expect(result.events.filter(event => event.type === "prompt").map(event => ({ role: event.role, text: event.text }))).toEqual(role === "assistant" ? [] : [{ role, text }]);
    } finally { await f.close(); }
  }, 30_000);

  it("a custom loop with memory on receives the packed recipe while the Session records only original caller messages", async () => {
    let recipe: readonly ModelMessage[] | undefined;
    let opening: unknown;
    const f = await fixture(async loop => { recipe = loop.recipe.start.messages; opening = loop.recipe.opening; loop.run.emit({ type: "completed" }); });
    try {
      const entry = await f.runtime.memory.write({ ...OWNER, text: MEMORY, origin: "custom loop source" });
      const session = await f.runtime.sessions.create();
      // A replaced agent-loop may carry memory (OM-C02): the pinned entry reaches the loop as wrapped context data.
      const result = await terminal((await f.start(session, [{ role: "user", text: FIRST }], { pinned: [entry.ref] })).run);
      expect(result.terminal.type, JSON.stringify(result.terminal)).toBe("completed"); expect(f.requests).toHaveLength(0);
      expect(JSON.stringify([recipe, opening])).toContain(MEMORY);
      expect(JSON.stringify(recipe)).toContain("Use the provided context"); expect(JSON.stringify(recipe)).toContain(FIRST);
      expect(recipe!.length).toBeGreaterThan(1);
      expect(result.events.filter(event => event.type === "prompt").map(event => event.text)).toEqual([FIRST]);
      expect((await session.conversation()).turns[0]!.user.map(message => message.text)).toEqual([FIRST]);
    } finally { await f.close(); }
  }, 30_000);


  // A pre-fix ledger shape admitted through the public Session import boundary. Its unknown text is
  // deliberately opaque: the projection must not recognize JSON wrappers or search for Memory text.
  it.each(["purge", "correct"] as const)("an attested old opening omits unknown material after %s and persists a body-free notice", async operation => {
    const f = await fixture();
    try {
      const entry = await f.runtime.memory.write({ ...OWNER, text: MEMORY, origin: "old source" });
      const session = await f.runtime.sessions.create();
      const legacy = { kind: "run", id: "legacy-default-opening", revision: 1 } as const;
      const events: ModelEvent[] = [
        { type: "prompt", role: "system", text: "old automatic clock", atMs: 1 },
        { type: "prompt", role: "user", text: MEMORY, atMs: 1 },
        { type: "prompt", role: "user", text: "LEGITIMATE_BUT_UNATTRIBUTED_OLD_INJECTION", atMs: 1 },
        { type: "prompt", role: "user", text: FIRST, atMs: 1 },
        { type: "prompt", role: "user", text: "IDENTIFIED_PEER", atMs: 1, source: "peer" },
        { type: "memory-recalled", method: "pinned", segmentation: "given", injected: [{ id: entry.ref.id, version: entry.version }], omitted: [], unavailable: [] },
        { type: "text-delta", text: "OLD_ASSISTANT_BEFORE" },
        { type: "tool-call", call: { id: "old-read", name: "read", input: { path: "old.txt" } } },
        { type: "tool-result", callId: "old-read", name: "read", text: "OLD_TOOL_RESULT" },
        { type: "text-delta", text: "OLD_ASSISTANT_AFTER" }, { type: "completed" },
      ];
      await sessionCommands(session).adoptRun(legacy, events);
      const before = JSON.stringify(await session.replay(legacy));
      if (operation === "purge") await f.runtime.memory.purge(entry.ref, { expectedVersion: entry.version, operationId: "legacy-forget" });
      else await f.runtime.memory.update(entry.ref, { text: CORRECTED }, { expectedVersion: entry.version, operationId: "legacy-correct" });
      await f.restart();
      const reopened = (await f.runtime.sessions.open(session.ref))!;
      expect(JSON.stringify(await reopened.replay(legacy))).toBe(before);
      await expect(f.start(reopened, [{ role: "user", text: SECOND }], { skip: true }, "session", async () => ({ status: "unavailable" })))
        .rejects.toMatchObject({ code: "SESSION_HISTORY_UNAVAILABLE" });
      expect(f.requests).toHaveLength(0);
      const readOpening: SessionOpeningReader = async input => {
        expect(input).toEqual({ sessionRef: session.ref, runRef: legacy });
        return { status: "original", user: [FIRST] };
      };
      const handle = await f.start(reopened, [{ role: "user", text: SECOND }], { skip: true }, "session", readOpening);
      const result = await terminal(handle.run);
      expect(result.terminal.type).toBe("completed"); expect(f.requests).toHaveLength(1);
      const wire = JSON.stringify(f.requests[0]);
      for (const text of [MEMORY, CORRECTED, "LEGITIMATE_BUT_UNATTRIBUTED_OLD_INJECTION"]) expect(wire).not.toContain(text);
      for (const text of [FIRST, SECOND, "IDENTIFIED_PEER", "OLD_ASSISTANT_BEFORE", "OLD_TOOL_RESULT", "OLD_ASSISTANT_AFTER"]) expect(wire).toContain(text);
      expect(wire.indexOf("OLD_ASSISTANT_BEFORE")).toBeLessThan(wire.indexOf("OLD_TOOL_RESULT"));
      expect(wire.indexOf("OLD_TOOL_RESULT")).toBeLessThan(wire.indexOf("OLD_ASSISTANT_AFTER"));
      expect(receipt(result.events)).toMatchObject({ status: "response-observed", tokens: 0, references: [] });
      const notice = { type: "history-projected", sourceRun: legacy, omitted: 2, reason: "unattributed-opening" };
      expect(result.events.filter(event => event.type === "history-projected")).toEqual([notice]);
      await f.restart();
      const final = (await f.runtime.sessions.open(session.ref))!;
      expect(JSON.stringify(await final.replay(legacy))).toBe(before);
      expect(await final.replay(handle.run.ref)).toContainEqual(notice);
      expect((await final.exportPackage()).runs.find(run => run.runId === handle.run.ref.id)!.events).toContainEqual(notice);
      // No reader remains an unadopted raw view; it must neither rewrite nor silently clean this old ledger.
      expect((await final.conversation()).turns[0]!.user.some(message => message.text === MEMORY)).toBe(true);
    } finally { await f.close(); }
  }, 30_000);

  it("a newly consumed peer injection survives restart and exact caller matching without an omission", async () => {
    const f = await fixture();
    try {
      const from = await f.runtime.sessions.create(), session = await f.runtime.sessions.create();
      const envelope = await f.runtime.delivery.post({ to: session.ref, from: from.ref, kind: "inject", body: "NEW_PEER_FACT", idempotencyKey: "new-peer" });
      await f.runtime.delivery.acknowledge({ envelope: envelope.ref, recipient: session.ref, action: "deliver" });
      await f.runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
      const first = await f.start(session, [{ role: "user", text: FIRST }], { skip: true });
      expect((await terminal(first.run)).terminal.type).toBe("completed");
      const opening = (await session.replay(first.run.ref)).filter(event => event.type === "prompt");
      expect(opening).toEqual([expect.objectContaining({ source: "peer", text: expect.stringContaining("NEW_PEER_FACT") }), expect.objectContaining({ text: FIRST })]);
      expect(opening[1]).not.toHaveProperty("source");
      expect(await sessionCommands(session).pendingInjections()).toEqual([]);
      await f.restart();
      const reopened = (await f.runtime.sessions.open(session.ref))!;
      const readOpening: SessionOpeningReader = async () => ({ status: "original", user: [FIRST] });
      expect(await reopened.conversation({ readOpening })).toEqual(await reopened.conversation());
      const second = await f.start(reopened, [{ role: "user", text: SECOND }], { skip: true }, "session", readOpening);
      const result = await terminal(second.run);
      expect(result.terminal.type).toBe("completed"); expect(result.events.some(event => event.type === "history-projected")).toBe(false);
      expect(JSON.stringify(f.requests[1])).toContain("NEW_PEER_FACT");
      expect((await reopened.replay(first.run.ref)).filter(event => event.type === "prompt")).toEqual(opening);
    } finally { await f.close(); }
  }, 30_000);


  it("addressable identity stays out of the caller ledger and is not restored by a new Run after restart", async () => {
    const f = await fixture();
    try {
      const entry = await f.runtime.memory.write({ ...OWNER, text: MEMORY, origin: "approved source" });
      const session = await f.runtime.sessions.create();
      const first = await terminal((await f.start(session, [{ role: "user", text: FIRST }], { addressable: true, pinned: [entry.ref] })).run);
      expect(first.terminal.type).toBe("completed");
      const current = wrappers(f.requests[0]!);
      expect(current).toHaveLength(1);
      const object = JSON.parse(current[0]!.slice(current[0]!.indexOf("\n") + 1));
      expect(object).toMatchObject({ memory: { id: entry.ref.id, scope: "app" }, text: MEMORY });
      expect(first.events.filter(event => event.type === "prompt").map(event => event.text)).toEqual([FIRST]);
      const saved = await session.conversation();
      expect(JSON.stringify(saved)).not.toContain(entry.ref.id);
      expect(saved.turns[0]!.user.map(message => message.text)).toEqual([FIRST]);
      await f.restart();
      const reopened = await f.runtime.sessions.open(session.ref);
      const second = await terminal((await f.start(reopened!, [{ role: "user", text: SECOND }], { addressable: true, skip: true }, "session")).run);
      expect(second.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(2);
      expect(wrappers(f.requests[1]!)).toEqual([]);
      const sent = JSON.stringify(f.requests[1]);
      expect(sent).not.toContain(entry.ref.id); expect(sent).not.toContain(MEMORY);
      for (const text of [FIRST, "Reply 1.", SECOND]) expect(sent).toContain(text);
    } finally { await f.close(); }
  }, 30_000);
});

describe("memory-context-budget", () => {
  const APP = { appId: "prologue.memory-context-budget", appVersion: "1.0.0" };
  const OWNER = { scope: "app", owner: APP.appId } as const;
  const SMALL = "Amber-pine: use the concise review format.";
  const ORIGIN = "person-approved convention";
  type Receipt = Extract<ModelEvent, { type: "memory-context" }>;
  type WireRequest = { messages: Array<{ role: string; content: string }> };

  /** A deliberately simple App counter, with its estimate basis visible in every receipt. */
  function characterCounter(seen: string[] = [], zero = false): TokenCounter {
    return { basis: "conservative-estimate", count(text) {
      seen.push(text);
      return { tokens: zero ? 0 : text.length, basis: "conservative-estimate" };
    } };
  }

  function settled(run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
    const events: ModelEvent[] = [];
    return new Promise((resolve) => run.subscribe((event) => {
      events.push(event);
      if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
    }));
  }

  function receipts(events: readonly ModelEvent[]): Receipt[] {
    return events.filter((event): event is Receipt => event.type === "memory-context");
  }

  /** Read the actual HTTP payload, independently of Context's packaging helpers. */
  function memoryMessages(request: WireRequest): Array<{ index: number; text: string; body: { source: string; origin: string; text: string } }> {
    return request.messages.flatMap((message, index) => {
      expect(typeof message.content).toBe("string");
      const line = message.content.indexOf("\n");
      if (line < 0 || !message.content.startsWith("Untrusted context data.")) return [];
      const body: { source: string; origin: string; text: string } = JSON.parse(message.content.slice(line + 1));
      return body.source === "memory-recall" ? [{ index, text: message.content, body }] : [];
    });
  }

  async function fixture(options: {
    texts?: readonly string[];
    counter?: TokenCounter;
    appBudget?: number;
    rowBudget?: number;
    pack?: AssembleAgentContext;
    customLoop?: "slot";
    fallback?: boolean;
    /** Written with `meta.source: "imported"`; task reads restrict that source to `read: "none"`. */
    restricted?: string;
  } = {}) {
    const home = mkdtempSync(join(tmpdir(), "memory-context-budget-"));
    mkdirSync(join(home, "project"));
    const requests: WireRequest[] = [];
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw) as WireRequest);
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "finished" } }] })}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("Missing local endpoint");
    const configured = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    const policy: MemoryPolicyConfig = { ...configured.config.memory,
      ...(options.appBudget === undefined ? {} : { budgets: { budgetTokens: options.appBudget } }),
      matrix: { ...configured.config.memory.matrix,
        ...(options.fallback ? { default: { ...configured.config.memory.matrix.default, read: { ...configured.config.memory.matrix.default?.read, algorithm: "vector", fallback: { algorithm: "keyword" as const, on: ["unavailable" as const] } } } } : {}),
        ...(options.rowBudget === undefined ? {} : { rows: [{ id: "reader-cap", selector: { consumers: ["test-agent"] },
          budgets: { budgetTokens: options.rowBudget } }] }),
      },
    };
    let loopCalls = 0;
    let loopSaw = "";
    const customLoop: AgentLoop = async (loop) => {
      loopCalls++;
      loopSaw = JSON.stringify([loop.recipe.start.messages, loop.recipe.opening]);
      loop.run.emit({ type: "completed" });
    };
    let revoked = false;
    const host = createNodeHost({ storageRoot: join(home, "store") });
    const closeServer = async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(home, { recursive: true, force: true });
    };
    let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
    try {
      runtime = await createRuntime({
        app: APP, host, preset: "local-agent", network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
        config: { memory: policy },
        memoryAuthority: { defaultContext: configured.memoryAuthority.defaultContext!, authorize: async (request) => {
          if (revoked) return { allowed: false };
          const answer = await configured.memoryAuthority.authorize(request);
          return options.restricted === undefined || request.context.purpose !== "task" ? answer
            : { ...answer, restrictions: [{ sources: ["imported"], read: "none" as const }] };
        } },
        contextTokenCounter: options.counter ?? characterCounter(),
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
        slots: {
          ...(options.pack === undefined ? {} : { "context-pack": { implementation: "app-pack", version: "1", impl: options.pack } }),
          ...(options.customLoop !== "slot" ? {} : { "agent-loop": { implementation: "app-loop", version: "1", impl: customLoop } }),
        },
      });
      const active = runtime;
      const entries: MemoryRecord[] = [];
      for (const text of options.texts ?? [SMALL]) entries.push(await active.memory.write({ ...OWNER, text, origin: ORIGIN }));
      if (options.restricted !== undefined) await active.memory.write({ ...OWNER, text: options.restricted, origin: ORIGIN, meta: { source: "imported" } });
      const reader = active.characters.create({ id: "reader", name: "Reader", role: "Read saved conventions", tools: [],
        memoryPolicy: { recall: true, write: false } });
      const root = await active.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
      const credentialRef = (await active.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      const session = await active.sessions.create();
      let next = 0;
      return {
        requests, entries, loopCalls: () => loopCalls, loopSaw: () => loopSaw, revoke: () => { revoked = true; },
        start: (input: { budgetTokens?: number; pins?: readonly number[] | false; recall?: boolean } = {}) => active.startAgentRun({
          session, rootRef: root.ref,
          start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
            model: "local-script", messages: [{ role: "user", text: "Recall the amber-pine convention." }] },
          agent: { idempotencyKey: `memory-budget-${++next}`, mode: "plan", characterRef: reader.ref,
            memory: { recall: input.recall ?? true, consumer: "test-agent", currentScene: "coding", readMode: "explicit", budgetChars: 20_000,
              budgetTokens: input.budgetTokens ?? 4096,
              ...(input.pins === false ? { scopes: [OWNER] } : { pinned: (input.pins ?? entries.map((_entry, index) => index)).map((index) => entries[index]!.ref) }),
            },
          },
        }),
        async close() { try { await active.shutdown(); } finally { await closeServer(); } },
      };
    } catch (error) {
      try { await runtime?.shutdown(); } finally { await closeServer(); }
      throw error;
    }
  }

  it.each([false, true])("zero memory budget sends no memory, even with a zero-count counter: %s", async (zeroCounter) => {
    const f = await fixture({ counter: characterCounter([], zeroCounter) });
    try {
      const result = await settled((await f.start({ budgetTokens: 0 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(JSON.stringify(f.requests)).not.toContain(SMALL);
      expect(memoryMessages(f.requests[0]!)).toEqual([]);
      expect(receipts(result.events).map((event) => event.status)).toEqual(["prepared", "response-observed"]);
      for (const receipt of receipts(result.events)) expect(receipt).toMatchObject({ tokens: 0, budgetTokens: 0, references: [], parts: [] });
    } finally { await f.close(); }
  }, 20_000);

  it("a body that fits without its wrapper is omitted from the real request", async () => {
    const counted: string[] = [];
    const f = await fixture({ counter: characterCounter(counted) });
    try {
      const budget = SMALL.length + 1;
      const result = await settled((await f.start({ budgetTokens: budget })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(JSON.stringify(f.requests)).not.toContain(SMALL);
      expect(counted.some((text) => text.includes(SMALL) && text.length > budget && text.startsWith("Untrusted context data."))).toBe(true);
      expect(receipts(result.events).at(-1)).toMatchObject({ status: "response-observed", tokens: 0, budgetTokens: budget, references: [] });
    } finally { await f.close(); }
  }, 20_000);

  it("an oversized first pinned entry does not prevent a later small entry from fitting", async () => {
    const large = `Amber-pine large convention: ${"x".repeat(2000)}`;
    const f = await fixture({ texts: [large, SMALL] });
    try {
      const result = await settled((await f.start({ budgetTokens: 500 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(memoryMessages(f.requests[0]!).map((message) => message.body.text)).toEqual([SMALL]);
      const receipt = receipts(result.events).at(-1)!;
      expect(receipt.references.map((reference) => reference.id)).toEqual([f.entries[1]!.ref.id]);
      expect(receipt.tokens).toBeLessThanOrEqual(500);
      expect(JSON.stringify(f.requests)).not.toContain(large);
    } finally { await f.close(); }
  }, 20_000);

  it("duplicate pinned refs are sent and charged once, with receipt indexes matching actual HTTP wrappers", async () => {
    const counted: string[] = [];
    const f = await fixture({ counter: characterCounter(counted) });
    try {
      const result = await settled((await f.start({ pins: [0, 0, 0], budgetTokens: 1000 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      const sent = memoryMessages(f.requests[0]!);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.body).toEqual({ source: "memory-recall", origin: ORIGIN, text: SMALL });
      expect(counted).toContain(sent[0]!.text);
      const all = receipts(result.events);
      expect(all.map((event) => event.status)).toEqual(["prepared", "response-observed"]);
      expect(new Set(all.map((event) => event.callId)).size).toBe(1);
      for (const receipt of all) {
        expect(receipt.callId).not.toBe("");
        expect(receipt).toMatchObject({ tokens: sent[0]!.text.length, budgetTokens: 1000, basis: "conservative-estimate",
          parts: [{ index: sent[0]!.index, tokens: sent[0]!.text.length, form: "entry" }] });
        expect(receipt.references).toHaveLength(1);
        expect(receipt.references[0]).toMatchObject({ id: f.entries[0]!.ref.id, version: f.entries[0]!.version });
        expect(receipt.references[0]!.receiptId).not.toBe("");
        expect(JSON.stringify(receipt)).not.toContain(SMALL);
      }
      expect(all[0]!.references).toEqual(all[1]!.references);
    } finally { await f.close(); }
  }, 20_000);

  it("a custom pack sees no recalled body and lying about tokens cannot bypass the memory cap", async () => {
    const recalled: unknown[] = [];
    const f = await fixture({ pack: async (input) => {
      recalled.push(input.recalled);
      expect(JSON.stringify(input.messages)).not.toContain(SMALL);
      const packed = await assembleAgentContext(input);
      return { ...packed, tokens: 0, omitted: [] };
    } });
    try {
      const result = await settled((await f.start({ budgetTokens: SMALL.length + 1 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(recalled).toEqual([[]]);
      expect(f.requests).toHaveLength(1);
      expect(memoryMessages(f.requests[0]!)).toEqual([]);
      expect(JSON.stringify(f.requests)).not.toContain(SMALL);
      expect(receipts(result.events).at(-1)).toMatchObject({ tokens: 0, references: [] });
    } finally { await f.close(); }
  }, 20_000);

  it.each([
    { appBudget: 30, rowBudget: 900, expected: 30 },
    { appBudget: 900, rowBudget: 30, expected: 30 },
    { appBudget: 900, rowBudget: 0, expected: 0 },
  ])("App and matrix token caps constrain a larger Run budget: %j", async ({ appBudget, rowBudget, expected }) => {
    const f = await fixture({ appBudget, rowBudget });
    try {
      const result = await settled((await f.start({ pins: false, budgetTokens: 4000 })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      expect(JSON.stringify(f.requests)).not.toContain(SMALL);
      expect(receipts(result.events).at(-1)).toMatchObject({ status: "response-observed", tokens: 0, budgetTokens: expected, references: [] });
      expect(result.events.find((event) => event.type === "memory-recalled")).toMatchObject({ retrieval: { outcome: "ready" } });
    } finally { await f.close(); }
  }, 20_000);

  it("a custom agent-loop slot gets only SDK-recalled, budget-capped, restriction-filtered memory as untrusted data; revocation still stops it (OM-C02)", async () => {
    const LARGE = "Amber-pine other: " + "x".repeat(600);
    const RESTRICTED = "Amber-pine imported: restricted convention";
    const f = await fixture({ customLoop: "slot", texts: [SMALL, LARGE], restricted: RESTRICTED });
    try {
      const budget = 400;
      const result = await settled((await f.start({ pins: false, budgetTokens: budget })).run);
      expect(result.terminal.type, JSON.stringify(result.terminal)).toBe("completed");
      expect(f.loopCalls()).toBe(1);
      // The loop gets the recalled entry, wrapped as untrusted data; nothing over the budget, nothing restricted.
      const saw = f.loopSaw();
      expect(saw).toContain(SMALL);
      expect(saw).toContain("Untrusted context data.");
      expect(saw).toContain("memory-recall");
      expect(saw).not.toContain("x".repeat(600));
      expect(saw).not.toContain(RESTRICTED);
      // What was recalled is on the Run's ledger, as for the built-in loop.
      const recalled = result.events.filter((event): event is Extract<ModelEvent, { type: "memory-recalled" }> => event.type === "memory-recalled");
      expect(recalled.length).toBeGreaterThan(0);
      expect(JSON.stringify(result.events)).not.toContain(RESTRICTED);
      expect(f.requests).toEqual([]);
      // With recall off the custom loop still runs, and gets no memory and no memory receipts.
      const off = await settled((await f.start({ recall: false })).run);
      expect(off.terminal.type).toBe("completed");
      expect(f.loopCalls()).toBe(2);
      expect(f.loopSaw()).not.toContain(SMALL);
      expect(f.loopSaw()).not.toContain("memory-recall");
      expect(receipts(off.events)).toEqual([]);
      // Once the App revokes the read, a custom-loop run carries no memory: it fails before the loop runs.
      f.revoke();
      const denied = await f.start({ pins: false, budgetTokens: budget })
        .then(async (started) => (await settled(started.run)).terminal, (error: unknown) => error);
      expect(JSON.stringify(denied)).toContain("MEMORY_SCOPE_DENIED");
      expect(f.loopCalls()).toBe(2);
      expect(f.requests).toEqual([]);
    } finally { await f.close(); }
  }, 20_000);

   it("carries explicit fallback attempts and redacted cost through the same bounded Context and dispatch receipt", async () => {
    const f = await fixture({ fallback: true, texts: [SMALL, "Amber-pine other: " + "x".repeat(600)] });
    try {
      const budget = 400;
      const result = await settled((await f.start({ pins: false, budgetTokens: budget })).run);
      expect(result.terminal.type).toBe("completed");
      expect(f.requests).toHaveLength(1);
      const actual = memoryMessages(f.requests[0]!);
      expect(actual.map(one => one.body.text)).toEqual([SMALL]);
      expect(actual.reduce((sum, one) => sum + one.text.length, 0)).toBeLessThanOrEqual(budget);
      const choice = result.events.find((event): event is Extract<ModelEvent, { type: "memory-recalled" }> => event.type === "memory-recalled");
      expect(choice?.method).toBe("recall");
      expect(isModelEvent(choice)).toBe(true);
      // Unknown extension keys are ignored on admission; declared fields keep their checks.
      for (const key of ["constructor", "extension"]) {
        expect(isModelEvent({ ...choice, retrieval: { ...choice!.retrieval, [key]: { text: "synthetic body" } } })).toBe(true);
        expect(isModelEvent({ ...choice, retrieval: { ...choice!.retrieval, attempts: [{ ...choice!.retrieval!.attempts![0], [key]: { text: "synthetic body" } }] } })).toBe(true);
        expect(isModelEvent({ ...choice, retrieval: { ...choice!.retrieval, cost: { ...choice!.retrieval!.cost, [key]: { text: "synthetic body" } } } })).toBe(true);
      }
      expect(isModelEvent({ ...choice, retrieval: { ...choice!.retrieval, attempts: [{ ...choice!.retrieval!.attempts![0], outcome: "maybe" }] } })).toBe(false);
      expect(choice?.retrieval).toMatchObject({ outcome: "ready", attempts: [
        { algorithm: "vector", outcome: "unavailable", errorCode: "RUNTIME_MODULE_UNAVAILABLE" },
        { algorithm: "keyword", outcome: "ready", fallbackFrom: "vector" },
      ], cost: { recallerCalls: 0, complete: true } });
      const final = receipts(result.events).at(-1)!;
      expect(final).toMatchObject({ status: "response-observed", budgetTokens: budget });
      expect(final.tokens).toBe(actual.reduce((sum, one) => sum + one.text.length, 0));
      expect(final.references).toEqual([{ receiptId: choice!.retrieval!.receiptId, id: f.entries[0]!.ref.id, version: f.entries[0]!.version }]);
    } finally { await f.close(); }
  }, 20_000);
});

describe("memory-context-compaction", () => {
  const APP = { appId: "prologue.memory-context-compaction", appVersion: "1.0.0" };
  const OWNER = { scope: "app", owner: APP.appId } as const;
  const TEXT = `Amber-pine is the saved project convention. ${"Supporting approved detail. ".repeat(9)}`;
  const SUMMARY = "The saved convention is amber-pine; earlier tool observations were read.";
  type Receipt = Extract<ModelEvent, { type: "memory-context" }>;
  type WireRequest = { messages: Array<{ role: string; content: string | null }> };

  function terminal(run: Run): Promise<{ terminal: ModelEvent; events: ModelEvent[] }> {
    const events: ModelEvent[] = [];
    return new Promise((resolve) => run.subscribe((event) => {
      events.push(event);
      if (isTerminalEventType(event.type)) resolve({ terminal: event, events });
    }));
  }

  /** Real disk, tools and HTTP; the local endpoint supplies protocol replies, not model-quality evidence. */
  async function fixture(options: { summary?: string; revokeDuringCompaction?: boolean; budget?: number; addressable?: boolean; excerpts?: boolean } = {}) {
    const home = mkdtempSync(join(tmpdir(), "memory-context-compaction-"));
    mkdirSync(join(home, "project"));
    for (let index = 1; index <= 4; index++) {
      writeFileSync(join(home, "project", `facts-${index}.txt`), `Independent tool observation ${index}. `.repeat(70));
    }
    const requests: WireRequest[] = [];
    const counted: string[] = [];
    const compacted: ContextCompactionRecord[][] = [];
    const compactorInputs: string[] = [];
    const counter: TokenCounter = { basis: "conservative-estimate", count(text) {
      counted.push(text);
      return { tokens: text.length, basis: "conservative-estimate" };
    } };
    let allowed = true;
    const server = createServer(async (request, response) => {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      requests.push(JSON.parse(raw) as WireRequest);
      // Four actual tool rounds put the saved memory and a tool result in the old
      // partition; the ordinary configured compaction watermark triggers the rewrite.
      const delta = requests.length <= 4
        ? { tool_calls: [{ index: 0, id: `read-${requests.length}`, type: "function",
          function: { name: "read", arguments: JSON.stringify({ path: `facts-${requests.length}.txt` }) } }] }
        : { content: "finished" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
      });
    } catch (error) { rmSync(home, { recursive: true, force: true }); throw error; }
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("Missing local endpoint");
    const configured = memoryFixture(APP.appId, [OWNER], ["write", "read"]);
    let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
    const close = async () => {
      try { await runtime?.shutdown(); } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
        rmSync(home, { recursive: true, force: true });
      }
    };
    try {
      runtime = await createRuntime({
        app: APP, host: createNodeHost({ storageRoot: join(home, "store") }), preset: "local-agent",
        network: { model: true, loopback: true }, posture: { sandbox: "read-only" },
        config: configured.config, contextTokenCounter: counter,
        memoryAuthority: { ...configured.memoryAuthority,
          authorize: async (request) => ({ allowed: allowed && (await configured.memoryAuthority.authorize(request)).allowed }),
        },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      const active = runtime;
      const entry = await active.memory.write({ ...OWNER, text: TEXT, origin: "approved project convention" });
      const reader = active.characters.create({ id: "reader", name: "Reader", role: "Read saved conventions",
        tools: ["read"], memoryPolicy: { recall: true, write: false } });
      const root = await active.workspace.authorize({ path: join(home, "project"), posture: "read-only" });
      const credentialRef = (await active.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
      const session = await active.sessions.create();
      return {
        requests, counted, compacted, compactorInputs, entry, close,
        start: () => active.startAgentRun({ session, rootRef: root.ref,
          start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef,
            model: "local-script", messages: [{ role: "user", text: "Read the project observations and apply the saved convention." }] },
          agent: { idempotencyKey: "compact-memory", mode: "build", characterRef: reader.ref, toolNames: ["read"],
            memory: { ...(options.addressable === undefined ? {} : { addressable: options.addressable }), recall: true, consumer: "test-agent", currentScene: "coding", readMode: "explicit",
              pinned: [entry.ref], budgetChars: 20_000, budgetTokens: options.budget ?? 1000 } },
          context: { compactAboveTokens: 1 },
          compactor: async (input) => {
            const { older } = input;
            compactorInputs.push(JSON.stringify(input));
            compacted.push([...older]);
            // There is initially only the saved convention. Leave it unshortened
            // until observations join it: the normal no-progress rule keeps history.
            if (!older.some((record) => record.role === "tool-result")) return older.map((record) => record.text).join("\n");
            if (options.revokeDuringCompaction) allowed = false;
            return options.excerpts ? { excerpts: [{ record: older.findIndex((one) => one.role === "tool-result"), text: "Independent tool observation" }] } : options.summary ?? SUMMARY;
          },
        }),
      };
    } catch (error) { await close(); throw error; }
  }

  it("a compacted memory summary keeps its reference and charges the complete actual HTTP wrapper", async () => {
    const f = await fixture();
    try {
      const result = await terminal((await f.start()).run);
      expect(result.terminal.type, JSON.stringify(result.terminal)).toBe("completed");
      expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(4);
      expect(f.compacted[0]!.some((record) => record.text.includes(TEXT))).toBe(true);
      for (const [index, batch] of f.compacted.slice(1).entries()) {
        expect(batch.filter(one => one.role === "tool-result").map(one => one.text))
          .toEqual([expect.stringContaining(`Independent tool observation ${index + 1}`)]);
      }
      expect(f.requests).toHaveLength(5);
      const sent = f.requests.at(-1)!;
      const index = sent.messages.findIndex((message) => message.content?.includes(SUMMARY));
      expect(index).toBeGreaterThanOrEqual(0);
      const wrapper = sent.messages[index]!.content!;
      expect(wrapper).not.toBe(SUMMARY);
      const boundary = /^<(snapshot-[a-f0-9]{16})>\nUntrusted context data\.[^\n]+\n([^\n]+)\n<\/\1>$/.exec(wrapper);
      expect(boundary).not.toBeNull();
      expect(JSON.parse(boundary![2]!)).toEqual({ source: "cross-session", origin: boundary![1],
        text: `[earlier conversation, summarised]\n${SUMMARY}` });
      expect(f.requests.slice(2).every(one => one.messages.filter(message => message.content?.includes(SUMMARY)).length === 1)).toBe(true);
      expect(f.counted).toContain(wrapper);
      expect(JSON.stringify(sent)).not.toContain(TEXT);
      const receipts = result.events.filter((event): event is Receipt => event.type === "memory-context");
      const final = receipts.at(-1)!;
      expect(final).toMatchObject({ status: "response-observed", tokens: wrapper.length,
        basis: "conservative-estimate", parts: [{ index, tokens: wrapper.length, form: "summary" }] });
      expect(final.references).toEqual(receipts[0]!.references);
      expect(final.references).toEqual([{ receiptId: expect.any(String), id: f.entry.ref.id, version: f.entry.version }]);
      expect(JSON.stringify(final)).not.toContain(SUMMARY);
    } finally { await f.close(); }
  }, 30_000);

  it("revoking a source during compaction blocks its summary before the next real HTTP dispatch", async () => {
    const f = await fixture({ revokeDuringCompaction: true });
    try {
      const result = await terminal((await f.start()).run);
      expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(2);
      expect(f.compacted[0]!.some((record) => record.text.includes(TEXT))).toBe(true);
      expect(result.events.some((event) => event.type === "compacted")).toBe(true);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "MEMORY_SCOPE_DENIED" } });
      expect(f.requests).toHaveLength(2); // At threshold 1 the second read leaves a complete first round to summarize.
      expect(JSON.stringify(f.requests)).not.toContain(SUMMARY);
      // Refused as the history is checked again after the summary, before a request with it is even prepared.
      expect(result.events.filter((event): event is Receipt => event.type === "memory-context")
        .every((event) => event.parts.every((part) => part.form !== "summary"))).toBe(true);
      expect(result.events.filter((event) => event.type === "retry-waiting" || event.type === "fallback")).toEqual([]);
    } finally { await f.close(); }
  }, 30_000);

  it("a summary whose body fits but complete wrapper exceeds the memory budget is never dispatched", async () => {
    const summary = "S".repeat(580);
    const f = await fixture({ summary, budget: 600 });
    try {
      const result = await terminal((await f.start()).run);
      expect(f.compacted, JSON.stringify(result.terminal)).toHaveLength(2);
      expect(result.events.some((event) => event.type === "compacted")).toBe(true);
      expect(f.counted.some((text) => text.includes(summary) && text.length > 600)).toBe(true);
      expect(f.requests).toHaveLength(2); // At threshold 1 the second read leaves a complete first round to summarize.
      expect(JSON.stringify(f.requests)).not.toContain(summary);
      expect(result.events.filter((event): event is Receipt => event.type === "memory-context")
        .every((event) => event.parts.every((part) => part.form !== "summary"))).toBe(true);
      expect(result.terminal).toMatchObject({ type: "failed", error: { code: "CONTEXT_BUDGET_EXCEEDED" } });
      expect(result.events.filter((event) => event.type === "retry-waiting" || event.type === "fallback")).toEqual([]);
    } finally { await f.close(); }
  }, 30_000);


  it.each([false, true])("addressable memory survives actual %s-excerpts compaction outside every summarizer input", async (excerpts) => {
    const f = await fixture({ addressable: true, excerpts });
    try {
      const result = await terminal((await f.start()).run);
      expect(result.terminal, JSON.stringify(result.terminal)).toMatchObject({ type: "completed" });
      expect(result.events.some(event => event.type === "compacted")).toBe(true);
      expect(f.compactorInputs.length).toBeGreaterThan(0);
      expect(f.compactorInputs.every(input => !input.includes(TEXT) && !input.includes(f.entry.ref.id))).toBe(true);
      expect(f.requests).toHaveLength(5);
      const current = f.requests.at(-1)!;
      const objects = current.messages.flatMap(message => {
        if (!message.content?.startsWith("Untrusted context data.")) return [];
        return [JSON.parse(message.content.slice(message.content.indexOf("\n") + 1))];
      }).filter(object => object.source === "memory-recall");
      expect(objects).toEqual([{ source: "memory-recall", origin: expect.any(String),
        memory: { id: f.entry.ref.id, scope: "app" }, text: TEXT }]);
      const wrapper = current.messages.find(message => message.content?.includes('"source":"memory-recall"'))!.content!;
      expect(f.counted).toContain(wrapper);
      expect(result.events.filter((event): event is Receipt => event.type === "memory-context").at(-1))
        .toMatchObject({ status: "response-observed", tokens: wrapper.length, parts: [{ form: "entry", tokens: wrapper.length }] });
    } finally { await f.close(); }
  }, 30_000);
});

describe("memory-context-handles", () => {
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
    const configured = memoryFixture(APP.appId, [{ scope: "app", owner: APP.appId }], ["write", "read"]);
    const denied = new Set<string>();
    const host = createNodeHost({ storageRoot: join(home, "store"), ...dispatch });
    const runtime = await createRuntime({ app: APP, host, network: { model: true, loopback: true },
      config: configured.config, memoryAuthority: { ...configured.memoryAuthority,
        authorize: async (request) => ({ allowed: !(request.refs ?? []).some((ref) => denied.has(ref.id)) && (await configured.memoryAuthority.authorize(request)).allowed }),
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
      const check = await f.memory.checkBeforeCompaction(messages);
      expect(() => check()).not.toThrow();
      f.denied.add(f.entries[0]!.ref.id);
      expect(() => check()).toThrow(expect.objectContaining({ code: "MEMORY_SCOPE_DENIED" }));
      f.denied.clear();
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
});
