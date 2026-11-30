import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, projectInputReceipts, type ModelEvent, type Run, type Runtime, type Session } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
const says = (text: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\ndata: [DONE]\n\n`;
const call = (name: string, args: unknown) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: {
  tool_calls: [{ index: 0, id: name, function: { name, arguments: JSON.stringify(args) } }],
} }] })}\n\ndata: [DONE]\n\n`;
function terminal(run: Run): Promise<ModelEvent[]> {
  return new Promise(resolve => {
    const events: ModelEvent[] = [];
    run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
  });
}
async function server(reply: (body: { model: string; messages: { role: string; content: unknown }[] }, response: ServerResponse) => void) {
  const held: ServerResponse[] = [];
  const http = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    held.push(response);
    response.writeHead(200, { "content-type": "text/event-stream" });
    reply(JSON.parse(raw), response);
  });
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  closers.push(async () => { for (const response of held) response.destroy(); http.closeAllConnections(); await new Promise<void>(resolve => http.close(() => resolve())); });
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("No loopback address");
  return `http://127.0.0.1:${address.port}/chat`;
}
async function disk(maxInputRecords = 1000) {
  const home = mkdtempSync(join(tmpdir(), "prologue-input-origin-"));
  closers.push(() => rmSync(home, { recursive: true, force: true }));
  let atMs = 1000;
  const open = async () => {
    const host = createNodeHost({ storageRoot: join(home, "store") });
    const realClock = host.readClock.bind(host);
    host.readClock = async () => ({ ...await realClock(), wallTimeMs: atMs });
    const runtime = await createRuntime({ app: { appId: "prologue.input-origin", appVersion: "1.0.0" }, host,
      preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords } },
      posture: { sandbox: "workspace-write" }, rules: [{ source: "user", effect: "allow", kinds: ["local_write", "exec", "external_send"] }] });
    closers.push(async () => { await runtime.shutdown(); });
    const credentialRef = (await runtime.credentials.write({ label: "probe", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    return { runtime, credentialRef, host };
  };
  return { home, open, clock: (value: number) => { atMs = value; } };
}

describe("original input identity and Host time (real Node + HTTP)", () => {
  it.each([1000, 1].flatMap(limit => ["queued", "steer"].map(mode => ({ limit, mode }))))(
    "$mode survives carry, cancellation, restart and a $limit-record retention window", async ({ limit, mode }) => {
      let reached = Promise.withResolvers<void>();
      const endpoint = await server((body, response) => {
        reached.resolve();
        if (body.model === "hold") response.flushHeaders(); else response.end(says("done"));
      });
      const rig = await disk(limit);
      let opened = await rig.open();
      let session: Session = await opened.runtime.sessions.create();
      const sessionRef = session.ref;
      const start = async (key: string, model: string, carry = false) => {
        reached = Promise.withResolvers<void>();
        const launched = await opened.runtime.startAgentRun({ session, workspace: "none",
          start: { protocol: "openai-compatible", endpoint, credentialRef: opened.credentialRef, model, messages: [{ role: "user", text: "continue" }] },
          agent: { idempotencyKey: key, toolNames: [] }, ...(carry ? { queued: "carry" as const } : {}) });
        const ended = terminal(launched.run);
        await Promise.race([reached.promise, ended.then(events => { throw new Error(`No HTTP: ${events.at(-1)?.type}`); })]);
        return { ...launched, ended };
      };
      const sources = ["person", "app", "peer"] as const;
      if (mode === "queued") {
        for (const source of sources) await session.queueInput({ text: `Original ${source}`, source, key: source });
      } else {
        const original = await start("original", "hold"); rig.clock(1100);
        for (const source of sources) await original.control.steer({ text: `Original ${source}`, source, key: source });
        original.control.stop("cancelled");
        expect(projectInputReceipts(await original.ended).map(row => row.acceptedAtMs)).toEqual([1100, 1100, 1100]);
      }
      const original = (await session.inputQueue()).queued;
      const originalTime = mode === "queued" ? 1000 : 1100;
      expect(original.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
      rig.clock(1500);
      expect(await session.queueInput({ text: "Original person", source: "person", key: "person" })).toEqual({ inputId: original[0]!.inputId, replayed: true });
      await opened.runtime.shutdown(); rig.clock(2000); opened = await rig.open();
      session = (await opened.runtime.sessions.open(sessionRef))!;
      const carried = await start("carry-one", "hold", true);
      carried.control.stop("cancelled");
      const first = projectInputReceipts(await carried.ended);
      expect(first.map(row => row.atMs)).toEqual([2000, 2000, 2000]);
      expect(first.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
      const returned = (await session.inputQueue()).queued;
      expect(returned.map(row => row.atMs)).toEqual(sources.map(() => originalTime));
      expect(returned.map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
      await opened.runtime.shutdown(); rig.clock(3000); opened = await rig.open();
      session = (await opened.runtime.sessions.open(sessionRef))!;
      const final = await start("carry-two", "complete", true);
      const receipts = projectInputReceipts(await final.ended);
      expect(receipts.map(row => [row.steerId, row.source, row.state, row.acceptedAtMs])).toEqual(original.map(row => [row.inputId, row.source, "read", originalTime]));
      expect(receipts.map(row => row.atMs)).toEqual([3000, 3000, 3000]);
      const after = await session.inputQueue();
      expect(after.queued).toEqual([]);
      if (limit === 1000) expect(after.settled).toHaveLength(3);
      expect(after.settled.length).toBeLessThanOrEqual(limit);
      for (const row of after.settled) expect([row.atMs, row.acceptedAtMs]).toEqual([3000, originalTime]);
      const conversation = await session.conversation();
      expect(conversation.turns.at(-1)!.user.filter(row => row.steerId).map(row => row.acceptedAtMs)).toEqual(sources.map(() => originalTime));
    }, 20_000,
  );

  it("withdrawal retains its original acceptance time and does not carry it again", async () => {
    const rig = await disk(); const { runtime } = await rig.open(); const session = await runtime.sessions.create();
    const queued = await session.queueInput({ text: "Withdraw this original", key: "withdraw" });
    rig.clock(2000); await session.withdrawQueuedInput(queued.inputId); await session.withdrawQueuedInput(queued.inputId);
    const view = await session.inputQueue();
    expect(view.queued).toEqual([]);
    expect(view.settled).toEqual([{ inputId: queued.inputId, outcome: "withdrawn", atMs: 2000, acceptedAtMs: 1000 }]);
    await runtime.shutdown(); const reopened = await rig.open();
    expect(await (await reopened.runtime.sessions.open(session.ref))!.inputQueue()).toEqual(view);
  });

  it("a real parent model steer is a peer input in the child ledger and queue", async () => {
    const rig = await disk(); let runtime: Runtime; let parentCalls = 0;
    const steered = Promise.withResolvers<void>();
    const endpoint = await server((body, response) => {
      if (body.messages.some(row => row.role === "user" && JSON.stringify(row.content).includes("CHILD_ORIGINAL"))) {
        response.flushHeaders(); return;
      }
      parentCalls += 1;
      if (parentCalls === 1) response.end(call("dispatch-subagent", { instruction: "CHILD_ORIGINAL", tools: [], idempotencyKey: "child", background: true }));
      else if (parentCalls === 2) response.end(call("steer-subagent", { ref: runtime.subagents.list()[0]!.ref.id, text: "Peer generated nudge", when: "next" }));
      else { steered.resolve(); response.flushHeaders(); }
    });
    const opened = await rig.open(); runtime = opened.runtime;
    const session = await runtime.sessions.create();
    const rootRef = (await runtime.workspace.authorize({ path: rig.home })).ref;
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [{ id: "root", title: "root", dependsOn: [], onFailure: "block-for-human", assignee: session.ref }] });
    const parent = await runtime.startAgentRun({ session, rootRef, collaboration: { board: board.ref.id, node: "root" },
      start: { protocol: "openai-compatible", endpoint, model: "test", credentialRef: opened.credentialRef, messages: [{ role: "user", text: "Parent task" }] },
      agent: { idempotencyKey: "parent", mode: "build" } });
    const ended = terminal(parent.run);
    await Promise.race([steered.promise, ended.then(events => { throw new Error(`No peer steer: ${events.at(-1)?.type}`); })]);
    const child = runtime.subagents.list()[0]!;
    const childSession = (await runtime.sessions.open(child.session))!;
    const receipt = projectInputReceipts(await childSession.readRunProgress(child.run!))[0]!;
    expect(receipt).toMatchObject({ source: "peer", acceptedAtMs: 1000 });
    await runtime.subagents.cancel(child.ref);
    expect((await childSession.inputQueue()).queued[0]).toMatchObject({ inputId: receipt.steerId, source: "peer", acceptedAtMs: 1000 });
    parent.control.stop("cancelled"); await ended;
  }, 20_000);

  it("old direct prompts prove their acceptance time; old carried prompts do not", () => {
    const events: ModelEvent[] = [
      { type: "prompt", role: "user", text: "ordinary opening", atMs: 2000 },
      { type: "prompt", role: "user", text: "direct", steerId: "direct", atMs: 1000 },
      { type: "prompt", role: "user", text: "carried", steerId: "carried", atMs: 2000, carried: { from: "old-run" } },
      { type: "prompt", role: "user", text: "queued carry", steerId: "queued", atMs: 2000, carried: {} },
      { type: "cancelled" },
    ];
    expect(projectInputReceipts(events).map(row => [row.steerId, row.acceptedAtMs])).toEqual([["direct", 1000], ["carried", undefined], ["queued", undefined]]);
  });

  it.each([false, true])("old queued data after a prior carry=%s remains honest across another cancel/restart", async returned => {
    const reached = Promise.withResolvers<void>();
    const endpoint = await server((_body, response) => { response.flushHeaders(); reached.resolve(); });
    const rig = await disk(1); const first = await rig.open(); const session = await first.runtime.sessions.create();
    let inputKey: { kind: string; id: string } | undefined;
    const commit = first.host.storage.commit.bind(first.host.storage);
    first.host.storage.commit = input => {
      if (input.metadata.sessionId === session.ref.id && input.metadata.carry === "ask") inputKey = { kind: input.kind, id: input.id };
      return commit(input);
    };
    const receipt = await session.queueInput({ text: "Old queued original" });
    await first.runtime.shutdown();
    if (!inputKey) throw new Error("No input-owner commit observed");
    const row = (await first.host.storage.get(inputKey))!;
    const body = JSON.parse(new TextDecoder().decode(await first.host.storage.readSecure(inputKey)));
    delete body.inputRecords[0].acceptedAtMs;
    if (returned) body.inputRecords[0].from = { run: "old-carried-run", applied: true, endedBy: { state: "cancelled" } };
    await first.host.storage.commit({ ...inputKey, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    rig.clock(2000); const second = await rig.open(); const reopened = (await second.runtime.sessions.open(session.ref))!;
    expect((await reopened.inputQueue()).queued[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
    const started = await second.runtime.startAgentRun({ session: reopened, workspace: "none", queued: "carry",
      start: { protocol: "openai-compatible", endpoint, credentialRef: second.credentialRef, model: "hold", messages: [{ role: "user", text: "continue" }] },
      agent: { idempotencyKey: "old-carry", toolNames: [] } });
    const ended = terminal(started.run); await reached.promise; started.control.stop("cancelled");
    expect(projectInputReceipts(await ended)[0]).toMatchObject({ steerId: receipt.inputId, atMs: 2000 });
    expect(projectInputReceipts(await ended)[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
    await second.runtime.shutdown(); const third = await rig.open();
    const queue = await (await third.runtime.sessions.open(session.ref))!.inputQueue();
    expect(queue.queued[0]!.inputId).toBe(receipt.inputId);
    expect(queue.queued[0]!.acceptedAtMs).toBe(returned ? undefined : 1000);
  });

  it("the public Session export/import preserves original time and leaves old carried time unknown", async () => {
    const rig = await disk(); const { runtime } = await rig.open(); const session = await runtime.sessions.create();
    const ref = { kind: "run", id: "imported-inputs", revision: 1 } as const;
    const events: ModelEvent[] = [
      { type: "prompt", role: "user", text: "direct", steerId: "direct", atMs: 1000 },
      { type: "prompt", role: "user", text: "old carried", steerId: "old", atMs: 2000, carried: {} },
      { type: "prompt", role: "user", text: "current carried", steerId: "current", source: "app", atMs: 2000, acceptedAtMs: 1000, carried: {} },
      { type: "cancelled" },
    ];
    await session.adoptRun(ref, events);
    const pack = await session.exportPackage(); await runtime.shutdown();
    const reopened = await rig.open(); const imported = await reopened.runtime.sessions.import(pack);
    expect(projectInputReceipts(await imported.replay(ref)).map(row => [row.steerId, row.source, row.atMs, row.acceptedAtMs])).toEqual([
      ["direct", "person", 1000, 1000], ["old", "person", 2000, undefined], ["current", "app", 2000, 1000],
    ]);
    expect((await imported.conversation()).turns[0]!.user.map(row => row.acceptedAtMs)).toEqual([1000, undefined, 1000]);
  });
});
