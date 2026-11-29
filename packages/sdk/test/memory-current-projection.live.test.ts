import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type AgentMemoryControl, type AgentMemoryExpansionReceipt, type MemoryEntry, type ModelEvent, type Run, type ScenarioPack } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
async function fixture(options: { rounds?: number; compact?: boolean; expires?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "memory-current-projection-"));
  const requests: Wire[] = [], compacted: string[] = [];
  const inGrant = barrier(), continueGrant = barrier(), ready = barrier();
  let allow = true, holdGrant = false, grantHeld = false, denyUpdated = false;
  let wallTime = Date.now();
  let afterPrepare: () => Promise<void> = async () => undefined;
  let onTool: (turn: number, memory: AgentMemoryControl) => Promise<string> = async () => "App action completed";
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw) as Wire);
    const turn = requests.length;
    const delta = turn <= (options.rounds ?? 1)
      ? { tool_calls: [{ index: 0, id: `action-${turn}`, type: "function", function: { name: "edit-memory", arguments: JSON.stringify({ turn }) } }] }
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
    memoryAuthority: { ...configured.memoryAuthority, async authorize(requests) {
      if (requests.some((request) => request.action === "read")) {
        if (holdGrant) { grantHeld = true; inGrant.release(); await continueGrant.wait; }
        if (!allow || (denyUpdated && requests.some((request) => request.action === "read" && request.context.purpose === "task" && request.target.version > 1))) return false;
      }
      return configured.memoryAuthority.authorize(requests);
    } },
    contextTokenCounter: { basis: "conservative-estimate", count: (text) => ({ tokens: text.length, basis: "conservative-estimate" }) },
    rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
  });
  const entries = await Promise.all([TEXT, "Another independent saved convention."].map((text) => runtime.memory.write({ ...OWNER, text, origin: "person", ...(options.expires ? { meta: { expiresAtMs: wallTime + 1000 } } : {}) })));
  let memory!: AgentMemoryControl;
  const pack: ScenarioPack = { id: "current-memory", version: "1.0.0", source: { kind: "app-embedded" },
    needs: { hostCapabilities: [], executors: ["app"] }, permissions: { tools: ["edit-memory"], network: [], paths: [] },
    memory: { scope: "session", write: "deny" }, roster: [{ role: "assistant", skills: [], writes: false }], planning: { plannedBy: "assistant", planFirst: false }, config: {},
    tools: [{ executor: "app", registration: { name: "edit-memory", version: "1", description: "Perform a trusted App memory action", effectKind: "safe-read", gate: "broker", timeoutMs: 10_000, idempotency: "none", startsEarly: false,
      parameters: { type: "object", properties: { turn: { type: "integer" } }, required: ["turn"], additionalProperties: false } } }] };
  const session = await runtime.sessions.create({ pack, executors: { app: async (call) => { await ready.wait; return onTool((call.args as { turn: number }).turn, memory); } } });
  const reader = runtime.characters.create({ id: "reader", version: 1, name: "Reader", role: "Use approved context", tools: ["edit-memory"], memoryPolicy: { recall: true, write: false } });
  runtime.characters.publish(reader.ref);
  const credentialRef = (await runtime.credentials.write({ label: "local", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
  return { runtime, entries, requests, compacted, inGrant, continueGrant,
    revoke() { allow = false; }, denyUpdated() { denyUpdated = true; }, expire() { wallTime += 1001; }, hold() { holdGrant = true; }, get grantHeld() { return grantHeld; },
    setTool(fn: typeof onTool) { onTool = fn; }, setPrepare(fn: typeof afterPrepare) { afterPrepare = fn; },
    async start(pinned: readonly MemoryEntry[] = [entries[0]!]) {
      const started = await runtime.startAgentRun({ session, workspace: "app",
        start: { protocol: "openai-compatible", endpoint: `http://127.0.0.1:${address.port}/chat`, credentialRef, model: "local", messages: [{ role: "user", text: "Perform the App action and continue answering." }] },
        agent: { idempotencyKey: "current-projection", mode: "build", characterRef: reader.ref, toolNames: ["edit-memory"], budget: { maxTurns: 10 },
          memory: { recall: true, consumer: "test-agent", currentScene: "coding", readMode: "explicit", pinned: pinned.map((entry) => entry.ref), scopes: [OWNER], budgetChars: 2000, budgetTokens: 2000 } },
        ...(options.compact ? { context: { compactAboveTokens: 1 }, compactor: async ({ older }) => {
          const text = older.map((one) => one.text).join("\n"); compacted.push(text);
          return !older.some((one) => one.role === "tool-result") ? text
            : text.includes(TEXT) || text.includes(SUMMARY) ? SUMMARY : "Earlier App observations were summarized without saved conventions.";
        } } : {}),
      });
      memory = started.memory; ready.release(); return started;
    },
    async close() { continueGrant.release(); ready.release(); await runtime.shutdown(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(home, { recursive: true, force: true }); },
  };
}

it.each(["disable", "pause", "edit", "remove", "purge"] as const)("a tool can %s consumed memory and the next real request continues without the old projection", async (action) => {
  const f = await fixture();
  try {
    const entry = f.entries[0]!;
    f.setTool(async () => {
      const options = { expectedVersion: 1, operationId: `tool-${action}` };
      if (action === "disable") await f.runtime.memory.disable(entry.ref, "person opted out", options);
      else if (action === "pause") await f.runtime.memory.pause(entry.ref, "person paused", options);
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
    else expect(persisted).toMatchObject({ version: 2, [action === "disable" ? "disabled" : "paused"]: { reason: expect.any(String) } });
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
