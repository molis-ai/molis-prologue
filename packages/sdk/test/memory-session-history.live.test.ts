import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createRuntime, isTerminalEventType, type AgentLoop, type AgentStartInput, type ModelEvent,
  type ModelMessage, type Run, type Session, type SessionOpeningReader } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
    await session.adoptRun(legacy, events);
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
    const envelope = f.runtime.delivery.send({ to: session.ref, from: from.ref, kind: "inject", body: "NEW_PEER_FACT", idempotencyKey: "new-peer" }, (await f.runtime.readClock()).wallTimeMs);
    f.runtime.delivery.markDelivered(envelope.ref, (await f.runtime.readClock()).wallTimeMs);
    await f.runtime.acceptInjection({ envelope: envelope.ref, accepted: true });
    const first = await f.start(session, [{ role: "user", text: FIRST }], { skip: true });
    expect((await terminal(first.run)).terminal.type).toBe("completed");
    const opening = (await session.replay(first.run.ref)).filter(event => event.type === "prompt");
    expect(opening).toEqual([expect.objectContaining({ source: "peer", text: expect.stringContaining("NEW_PEER_FACT") }), expect.objectContaining({ text: FIRST })]);
    expect(opening[1]).not.toHaveProperty("source");
    expect(await session.pendingInjections()).toEqual([]);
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
