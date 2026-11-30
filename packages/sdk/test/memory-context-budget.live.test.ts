import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  assembleAgentContext, createRuntime, isTerminalEventType,
  type AgentLoop, type AssembleAgentContext, type MemoryRecord, type MemoryPolicyConfig,
  type ModelEvent, type Run, type TokenCounter,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { isModelEvent } from "../src/model/core/index.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
