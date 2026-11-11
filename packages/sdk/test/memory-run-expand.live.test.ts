import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type AgentMemoryControl, type AgentMemoryExpansionReceipt,
  type AgentStartInput, type MemoryAuthorizationRequest, type MemoryEntry, type ModelEvent, type Run, type ScenarioPack, type ToolRunner } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.memory-expand", appVersion: "1.0.0" };
const OWNER = { scope: "app", owner: APP.appId } as const;
const reference = (entry: MemoryEntry) => ({ ...OWNER, ref: entry.ref, version: entry.version });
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

async function fixture(options: { budget?: number; maxItems?: number; maxChars?: number; recall?: boolean; rounds?: number; compact?: boolean; holdPrepare?: boolean; addressAfterCompaction?: boolean; excerpts?: boolean; omittedRace?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-expand-"));
  const requests: Wire[] = [], receipts: AgentMemoryExpansionReceipt[] = [];
  const compacted: string[] = [];
  const compactorInputs: string[] = [];
  const atTool = barrier(), continueTool = barrier(), inGrant = barrier(), continueGrant = barrier();
  let allowExplicit = true, holdGrant = false, grantHeld = false, reads = 0;
  let onAuthorization: (batch: readonly MemoryAuthorizationRequest[]) => Promise<void> = async () => undefined;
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
      ? { tool_calls: [{ index: 0, id: `expand-${turn}`, type: "function", function: { name: "recall-approved", arguments: JSON.stringify({ turn, ...(memoryId === undefined ? {} : { memoryId }) }) } }] }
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
  const configured = memoryFixture(APP.appId, [OWNER], ["read", "save", "manage-read", "delete"]);
  const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true, loopback: true },
    config: { memory: { ...configured.config.memory,
      ...(options.omittedRace ? { taxonomy: { ...configured.config.memory.taxonomy,
        kinds: { values: [{ id: "convention", label: "Convention" }, { id: "hidden", label: "Hidden" }], default: "convention" } } } : {}),
      budgets: { budgetTokens: options.budget ?? 4096,
      maxItems: options.maxItems ?? 20, maxChars: options.maxChars ?? 2000 },
      matrix: { default: { ...configured.config.memory.matrix.default, read: { modes: ["resident", "task", "explicit"] } },
        ...(options.omittedRace ? { rows: [{ id: "hidden", selector: { kinds: ["hidden"] }, read: { modes: [] } }] } : {}) } } },
    memoryAuthority: { ...configured.memoryAuthority,
      async authorizeRecall(request) {
        if (request.readMode === "explicit" && holdGrant) { grantHeld = true; inGrant.release(); await continueGrant.wait; }
        const result = await configured.memoryAuthority.authorizeRecall!(request);
        return { ...result, allowed: result.allowed && (request.readMode !== "explicit" || allowExplicit) };
      },
      async authorize(requests) { await onAuthorization(requests); return requests.every((one) => one.action !== "read" || (!denied.has(one.target.ref.id)
        && (one.readMode !== "explicit" || allowExplicit))) && configured.memoryAuthority.authorize(requests); },
    },
    contextTokenCounter: { basis: "conservative-estimate", count: (text) => { onCount(text); return { tokens: text.length, basis: "conservative-estimate" }; } },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  const entries = await Promise.all([options.omittedRace ? "Alpha never-admitted convention. ".repeat(15) : "Alpha saved convention", "Beta saved preference", "Gamma saved decision"].map((text) => runtime.memory.write({ ...OWNER, text, origin: "person" })));
  const get = host.storage.get.bind(host.storage);
  host.storage.get = async (request) => { if (request.kind.endsWith("~memories")) reads++; return get(request); };
  let memory!: AgentMemoryControl;
  const ready = barrier();
  let onTool: (turn: number, args: { memoryId?: string }) => Promise<string> = async () => {
    atTool.release(); await continueTool.wait; return "App action completed";
  };
  const execute: ToolRunner = async (call) => { await ready.wait; return onTool((call.args as { turn: number }).turn, call.args as { memoryId?: string }); };
  const pack: ScenarioPack = { id: "approved-memory", version: "1.0.0", source: { kind: "app-embedded" },
    needs: { hostCapabilities: [], executors: ["approved-memory"] }, permissions: { tools: ["recall-approved"], network: [], paths: [] },
    memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: false }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    tools: [{ executor: "approved-memory", registration: { name: "recall-approved", version: "1", description: "Ask the App for approved memory references", effectKind: "safe-read", gate: "broker", timeoutMs: 10_000, idempotency: "none", startsEarly: false,
      parameters: { type: "object", properties: { turn: { type: "integer" }, memoryId: { type: "string" } }, required: ["turn"], additionalProperties: false } } }] };
  const session = await runtime.sessions.create({ pack, executors: { "approved-memory": execute } });
  const reader = runtime.characters.create({ id: "reader", version: 1, name: "Reader", role: "Use approved context", tools: ["recall-approved"], memoryPolicy: { recall: options.recall ?? true, write: false } });
  runtime.characters.publish(reader.ref);
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  const start = async (memoryOptions: AgentStartInput["memory"] = { skip: true }) => {
    const started = await runtime.startAgentRun({ session, workspace: "app",
      start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local", messages: [{ role: "user", text: "Use the App action, then respond." }] },
      agent: { idempotencyKey: "expand-run", mode: "build", characterRef: reader.ref, toolNames: ["recall-approved"], budget: { maxTurns: 10 },
        memory: options.recall === false ? { recall: false } : { recall: true, consumer: "test-agent", currentScene: "coding", scopes: [OWNER], budgetChars: 2000, budgetTokens: options.budget ?? 4096, ...memoryOptions } },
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
    const summary = final.messages.find((message) => message.content?.startsWith("[earlier conversation, summarised]"));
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
  let recalledBoth = false, authorizedA = 0, held = false;
  try {
    const [a, b] = f.entries;
    f.setAuthorizationObserver(async batch => {
      const reads = batch.filter(one => one.action === "read" && one.readMode === "explicit");
      if (reads.length === 2 && reads.some(one => one.target.ref.id === a!.ref.id) && reads.some(one => one.target.ref.id === b!.ref.id)) recalledBoth = true;
      if (!recalledBoth || reads.length !== 1) return;
      if (reads[0]!.target.ref.id === a!.ref.id) authorizedA++;
      // After the recall's final joint authorization, A completes its canonical
      // read (two current grants and the payload-policy grant); B then waits.
      if (!held && authorizedA >= 3 && reads[0]!.target.ref.id === b!.ref.id) {
        held = true; inB.release(); await continueB.wait;
      }
    });
    f.setTool(async (_turn, memory) => {
      const expanded = await memory.expand({ references: [reference(a!), reference(b!)] });
      f.receipts.push(expanded);
      return JSON.stringify({ outcome: expanded.outcome, tokens: expanded.tokens, basis: expanded.basis });
    });
    const started = await f.start({ skip: true, addressable: true, budgetChars: 100 }), done = terminal(started.run);
    await inB.wait;
    expect(authorizedA).toBe(3);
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
