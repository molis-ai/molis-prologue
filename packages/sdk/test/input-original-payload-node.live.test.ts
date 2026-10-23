import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, projectInputReceipts, type ModelEvent, type QueuedInputRequest, type Run, type Session, type SteerInput } from "../src/index.js";
import { fingerprintText } from "../src/kernel/core/index.js";
import { createNodeHost } from "../src/node.js";

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
const original = Object.freeze({ text: "PERSON_RAW_ONLY", source: "person" as const });
const mixed = { text: "APP_RENDERED_WITH_MATERIALS", source: "app" as const, key: "mixed", original };
const answer = 'data: {"choices":[{"index":0,"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n';
function terminal(run: Run): Promise<ModelEvent[]> {
  return new Promise(resolve => {
    const events: ModelEvent[] = [];
    run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
  });
}
async function model() {
  let reached = Promise.withResolvers<ServerResponse>();
  const requests: string[] = [], responses: ServerResponse[] = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const chunk of request) body += chunk;
    requests.push(body); responses.push(response);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (JSON.parse(body).model === "hold") { response.flushHeaders(); reached.resolve(response); }
    else response.end(answer);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  closers.push(async () => { for (const response of responses) response.destroy(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback address");
  return { endpoint: `http://127.0.0.1:${address.port}/chat`, requests,
    next: () => { reached = Promise.withResolvers<ServerResponse>(); return reached.promise; } };
}
async function disk(maxInputRecords = 1) {
  const home = mkdtempSync(join(tmpdir(), "prologue-input-original-"));
  closers.push(() => rmSync(home, { recursive: true, force: true }));
  let atMs = 1000;
  const open = async (maxInputOriginalChars = 100_000) => {
    const host = createNodeHost({ storageRoot: home });
    const readClock = host.readClock.bind(host);
    host.readClock = async () => ({ ...await readClock(), wallTimeMs: atMs });
    const runtime = await createRuntime({ app: { appId: "prologue.input-original", appVersion: "1.0.0" }, host,
      preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords, maxInputOriginalChars } } });
    closers.push(async () => { await runtime.shutdown(); });
    const credentialRef = (await runtime.credentials.write({ label: "test", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    return { runtime, host, credentialRef };
  };
  return { open, clock: (value: number) => { atMs = value; } };
}

describe("mixed input originals (public Runtime, real Node and HTTP)", () => {
  it.each(["queue", "steer"])("%s keeps the original through trim, two carries, cancellation and restart without adding model text", async mode => {
    const rig = await disk(), peer = await model();
    let opened = await rig.open(), session: Session = await opened.runtime.sessions.create();
    const sessionRef = session.ref;
    const start = async (key: string, hold: boolean, carry = false) => {
      const reached = peer.next();
      const result = await opened.runtime.startAgentRun({ session, workspace: "none", ...(carry ? { queued: "carry" as const } : {}),
        start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: hold ? "hold" : "complete", messages: [{ role: "user", text: "continue" }] },
        agent: { idempotencyKey: key, toolNames: [] } });
      const ended = terminal(result.run);
      if (hold) await Promise.race([reached, ended.then(() => { throw new Error("No held HTTP request"); })]);
      return { ...result, ended };
    };
    if (mode === "queue") await session.queueInput(mixed);
    else {
      const run = await start("direct", true); await run.control.steer(mixed);
      run.control.stop("cancelled"); expect(projectInputReceipts(await run.ended)[0]?.original).toEqual(original);
    }
    // Carrying these after mixed trims its body-free carried locator; recovery must use the Run prompt.
    await session.queueInput({ text: "second", key: "second" });
    await session.queueInput({ text: "third", key: "third" });
    const first = (await session.inputQueue()).queued[0]!;
    expect(first.original).toEqual(original);
    expect(await session.queueInput(mixed)).toEqual({ inputId: first.inputId, replayed: true });
    await expect(session.queueInput({ ...mixed, original: { ...original, text: "changed" } })).rejects.toMatchObject({ code: "RUNTIME_IDEMPOTENCY_CONFLICT" });
    await opened.runtime.shutdown(); rig.clock(2000); opened = await rig.open(1);
    session = (await opened.runtime.sessions.open(sessionRef))!;
    const carried = await start("carry-one", true, true);
    expect(await session.locateInput(first.inputId)).toBeUndefined();
    carried.control.stop("cancelled");
    expect(projectInputReceipts(await carried.ended)[0]).toMatchObject({ original, acceptedAtMs: 1000, atMs: 2000 });
    expect((await session.inputQueue()).queued[0]).toMatchObject({ original, inputId: first.inputId, acceptedAtMs: 1000 });
    await opened.runtime.shutdown(); rig.clock(3000); opened = await rig.open(1);
    session = (await opened.runtime.sessions.open(sessionRef))!;
    const final = await start("carry-two", false, true);
    expect((await final.ended).at(-1)?.type).toBe("completed");
    expect(projectInputReceipts(await session.replay(final.run.ref))[0]).toMatchObject({ original, steerId: first.inputId, state: "read", acceptedAtMs: 1000 });
    expect((await session.conversation()).turns.at(-1)?.user.find(row => row.steerId === first.inputId)?.original).toEqual(original);
    expect(peer.requests.at(-1)).toContain(mixed.text);
    expect(peer.requests.every(body => !body.includes(original.text))).toBe(true);
    const pack = await session.exportPackage(); expect(pack.formatVersion).toBe(2);
    const imported = await opened.runtime.sessions.import(pack);
    expect(projectInputReceipts(await imported.replay(final.run.ref))[0]?.original).toEqual(original);
    expect((await session.inputQueue()).settled.every(row => !("original" in row))).toBe(true);
  }, 20_000);

  it("takes a deep data snapshot before Host waits and exposes immutable originals", async () => {
    const rig = await disk(), { runtime, host } = await rig.open(); const session = await runtime.sessions.create();
    const clock = host.readClock.bind(host), entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    host.readClock = async () => { entered.resolve(); await release.promise; return clock(); };
    const submitted = { ...mixed, original: { text: String(original.text), source: "person" as const } };
    const accepted = session.queueInput(submitted); await entered.promise;
    submitted.original.text = "CHANGED_AFTER_CALL"; release.resolve(); await accepted;
    const view = (await session.inputQueue()).queued[0]!;
    expect(view.original).toEqual(original); expect(Object.isFrozen(view.original)).toBe(true);
  });

  it("rejects invalid, peer, over-limit and accessor originals before any input write", async () => {
    const rig = await disk(), peer = await model(), { runtime, host, credentialRef } = await rig.open(20);
    const session = await runtime.sessions.create(), reached = peer.next();
    const run = await runtime.startAgentRun({ session, workspace: "none",
      start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef, model: "hold", messages: [{ role: "user", text: "begin" }] },
      agent: { idempotencyKey: "invalid", toolNames: [] } });
    const ended = terminal(run.run); await reached;
    const commit = host.storage.commit.bind(host.storage); let writes = 0, getterCalls = 0;
    host.storage.commit = input => { writes += 1; return commit(input); };
    const bad = [
      { ...mixed, source: "person" }, { ...mixed, source: "peer" }, { ...mixed, source: undefined },
      { ...mixed, original: { text: "x", source: "peer" } }, { ...mixed, original: { ...original, text: "x".repeat(21) } },
      { ...mixed, original: { ...original, extra: true } },
      Object.defineProperty({ ...mixed }, "original", { get() { getterCalls++; return original; } }),
      { ...mixed, original: Object.defineProperty({}, "text", { enumerable: true, get() { getterCalls++; return original.text; } }) },
    ];
    for (const value of bad) {
      await expect(session.queueInput(value as QueuedInputRequest)).rejects.toMatchObject({ code: "SESSION_INPUT_INVALID" });
      await expect(async () => run.control.steer(value as SteerInput)).rejects.toMatchObject({ code: "AGENT_CONTROL_INVALID" });
    }
    expect(getterCalls).toBe(0); expect(writes).toBe(0);
    expect(await session.inputQueue()).toMatchObject({ queued: [] });
    expect(projectInputReceipts(await session.readRunProgress(run.run.ref))).toEqual([]);
    run.control.stop("cancelled"); await ended;
  });

  it("withdraws without leaving a second body and does not invent originals for old inputs", async () => {
    const rig = await disk(), opened = await rig.open(); const session = await opened.runtime.sessions.create();
    const accepted = await session.queueInput(mixed); await session.withdrawQueuedInput(accepted.inputId);
    await session.queueInput({ text: "plain person", key: "old" });
    const view = await session.inputQueue();
    expect(view.queued[0]?.original).toBeUndefined(); expect(view.settled[0]).not.toHaveProperty("original");
    await opened.runtime.shutdown(); const next = await rig.open();
    const restored = (await next.runtime.sessions.open(session.ref))!;
    expect(await restored.locateInput(accepted.inputId)).toEqual({ state: "withdrawn", inputId: accepted.inputId });
    expect(await restored.inputQueue()).toEqual(view);
  });

  it("rejects old-format original imports and invalid declarations without creating a Session", async () => {
    const rig = await disk(), { runtime, host } = await rig.open(); let commits = 0;
    const commit = host.storage.commit.bind(host.storage);
    host.storage.commit = input => { commits++; return commit(input); };
    for (const [formatVersion, source, steerId] of [[1, "app", "one"], [2, "peer", "one"], [2, "app", undefined]] as const) {
      const body = { formatVersion, sessionId: "old-import", runs: [{ runId: "run", events: [
        { type: "prompt", role: "user", text: mixed.text, source, original, atMs: 1000, ...(steerId ? { steerId } : {}) }, { type: "completed" },
      ] }] };
      await expect(runtime.sessions.import({ ...body, digest: fingerprintText(JSON.stringify(body)) })).rejects.toMatchObject({ code: "SESSION_EXPORT_INVALID" });
    }
    expect(commits).toBe(0);
  });
});
