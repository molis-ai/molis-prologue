import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, isTerminalEventType, projectInputReceipts, type ModelEvent, type Run } from "../src/index.js";
import { createNodeHost } from "../src/node.js";

const closers: (() => Promise<void> | void)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
const reply = 'data: {"choices":[{"index":0,"delta":{"content":"finished"}}]}\n\ndata: [DONE]\n\n';
function terminal(run: Run): Promise<ModelEvent[]> {
  return new Promise(resolve => {
    const events: ModelEvent[] = [];
    run.subscribe(event => { events.push(event); if (isTerminalEventType(event.type)) resolve(events); });
  });
}
async function model() {
  const reached = Promise.withResolvers<ServerResponse>();
  const requests: string[] = [], responses: ServerResponse[] = [];
  const server = createServer(async (request, response) => {
    let text = ""; for await (const chunk of request) text += chunk;
    requests.push(text); responses.push(response);
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (requests.length === 1) { response.flushHeaders(); reached.resolve(response); }
    else response.end(reply);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  closers.push(async () => { for (const response of responses) response.destroy(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback address");
  return { endpoint: `http://127.0.0.1:${address.port}/chat`, reached: reached.promise, requests };
}
async function disk(maxInputRecords = 1000) {
  const home = mkdtempSync(join(tmpdir(), "prologue-input-location-"));
  closers.push(() => rmSync(home, { recursive: true, force: true }));
  const open = async () => {
    const host = createNodeHost({ storageRoot: home });
    const runtime = await createRuntime({ app: { appId: "prologue.input-location", appVersion: "1.0.0" }, host,
      preset: "local-agent", network: { model: true, loopback: true }, config: { session: { maxInputRecords } } });
    closers.push(async () => { await runtime.shutdown(); });
    const credentialRef = (await runtime.credentials.write({ label: "probe", secret: { plaintext: new TextEncoder().encode("synthetic") } })).ref;
    return { runtime, host, credentialRef };
  };
  return { open };
}
function watchStorage(host: ReturnType<typeof createNodeHost>) {
  const seen: { operation: string; kind: string; id?: string }[] = [];
  for (const operation of ["get", "readSecure", "list", "commit", "remove", "purge"] as const) {
    const original = host.storage[operation].bind(host.storage);
    Object.assign(host.storage, { [operation]: (input: { kind: string; id?: string }) => {
      seen.push({ operation, kind: input.kind, ...(input.id === undefined ? {} : { id: input.id }) });
      return (original as (input: unknown) => unknown)(input);
    } });
  }
  const commitBatch = host.storage.commitBatch.bind(host.storage);
  host.storage.commitBatch = inputs => {
    seen.push({ operation: "commitBatch", kind: "batch" });
    return commitBatch(inputs);
  };
  return seen;
}

/** Exact lookup reads one input book, bounded by this same Session's metadata checks. */
function locationReads(sessionId: string) {
  return [
    { operation: "get", kind: "prologue.input-location~sessions", id: sessionId },
    { operation: "get", kind: "prologue.input-location~inputs", id: sessionId },
    { operation: "readSecure", kind: "prologue.input-location~inputs", id: sessionId },
    { operation: "get", kind: "prologue.input-location~sessions", id: sessionId },
  ];
}

describe("exact Session input location (real Node + HTTP)", () => {
  it("locates completed keyed direct inputs after restart without reading any Run or writing", async () => {
    const rig = await disk(), peer = await model(), opened = await rig.open();
    const session = await opened.runtime.sessions.create();
    const started = await opened.runtime.startAgentRun({ session, workspace: "none",
      start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
      agent: { idempotencyKey: "direct", toolNames: [] } });
    const ended = terminal(started.run), response = await peer.reached;
    const kept = await started.control.steer({ text: "ORIGINAL_DIRECT", key: "direct" });
    const withdrawn = await started.control.steer({ text: "WITHDRAWN_DIRECT", key: "withdrawn" });
    const unkeyed = await started.control.steer({ text: "UNKEYED_DIRECT" });
    await started.control.withdrawSteer(withdrawn.steerId);
    expect(await session.locateInput(kept.steerId)).toBeUndefined();
    const committing = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    const commit = opened.host.storage.commit.bind(opened.host.storage);
    opened.host.storage.commit = async input => {
      if (input.kind.endsWith("~inputs")) { committing.resolve(); await release.promise; }
      return commit(input);
    };
    // An empty first response takes the real retry boundary, where the pending input is consumed.
    response.end("data: [DONE]\n\n");
    await committing.promise;
    let located = false;
    const pending = session.locateInput(kept.steerId).then(value => { located = true; return value; });
    try {
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(located).toBe(false);
    } finally { release.resolve(); }
    expect((await ended).at(-1)?.type).toBe("completed");
    expect(peer.requests).toHaveLength(2);
    expect(peer.requests[1]).toContain("ORIGINAL_DIRECT");
    expect(peer.requests[1]).not.toContain("WITHDRAWN_DIRECT");
    const wanted = { state: "run", inputId: kept.steerId, run: started.run.ref };
    expect(await pending).toEqual(wanted);
    await opened.runtime.shutdown();
    const reopened = await rig.open(), restored = (await reopened.runtime.sessions.open(session.ref))!;
    const seen = watchStorage(reopened.host);
    expect(await restored.locateInput(kept.steerId)).toEqual(wanted);
    expect(await restored.locateInput(withdrawn.steerId)).toEqual({ ...wanted, inputId: withdrawn.steerId });
    expect(await restored.locateInput(unkeyed.steerId)).toBeUndefined();
    expect(await restored.locateInput("absent")).toBeUndefined();
    expect(seen).toEqual(Array.from({ length: 4 }, () => locationReads(session.ref.id)).flat());
    const receipts = projectInputReceipts(await restored.replay(started.run.ref));
    expect(receipts.find(row => row.steerId === kept.steerId)).toMatchObject({ state: "read", source: "person", acceptedAtMs: expect.any(Number) });
    expect(receipts.find(row => row.steerId === withdrawn.steerId)?.state).toBe("withdrawn");
  });

  it("tracks queued, carried, cancelled-back-to-queue and withdrawn states without changing origin", async () => {
    const rig = await disk(), peer = await model(), opened = await rig.open();
    const session = await opened.runtime.sessions.create();
    const queued = await session.queueInput({ text: "ORIGINAL_QUEUE", source: "app", key: "queued" });
    const original = (await session.inputQueue()).queued[0]!;
    expect(await session.locateInput(queued.inputId)).toEqual({ state: "queued", input: original });
    const started = await opened.runtime.startAgentRun({ session, workspace: "none", queued: "carry",
      start: { protocol: "openai-compatible", endpoint: peer.endpoint, credentialRef: opened.credentialRef, model: "probe", messages: [{ role: "user", text: "begin" }] },
      agent: { idempotencyKey: "carry", toolNames: [] } });
    const ended = terminal(started.run); await peer.reached;
    expect(await session.locateInput(queued.inputId)).toEqual({ state: "run", inputId: queued.inputId, run: started.run.ref });
    started.control.stop("cancelled"); expect((await ended).at(-1)?.type).toBe("cancelled");
    const returned = await session.locateInput(queued.inputId);
    expect(returned).toMatchObject({ state: "queued", input: { ...original, from: { run: started.run.ref.id } } });
    await opened.runtime.shutdown(); const next = await rig.open();
    const restored = (await next.runtime.sessions.open(session.ref))!;
    expect(await restored.locateInput(queued.inputId)).toEqual(returned);
    await restored.withdrawQueuedInput(queued.inputId);
    expect(await restored.locateInput(queued.inputId)).toEqual({ state: "withdrawn", inputId: queued.inputId });
    await next.runtime.shutdown(); const last = await rig.open();
    expect(await (await last.runtime.sessions.open(session.ref))!.locateInput(queued.inputId)).toEqual({ state: "withdrawn", inputId: queued.inputId });
  });

  it("keeps trimmed and foreign identities unknown, validates input and refuses a purged Session", async () => {
    const { runtime, host } = await (await disk(1)).open();
    const session = await runtime.sessions.create(), foreign = await runtime.sessions.create();
    const old = await session.queueInput({ text: "old" }); await session.withdrawQueuedInput(old.inputId);
    const current = await session.queueInput({ text: "current" }); await session.withdrawQueuedInput(current.inputId);
    const other = await foreign.queueInput({ text: "foreign" });
    const seen = watchStorage(host);
    for (const invalid of ["", null, undefined, 3, {}]) {
      await expect(session.locateInput(invalid as string)).rejects.toMatchObject({ code: "SESSION_INPUT_INVALID" });
    }
    expect(seen).toEqual([]);
    expect(await session.locateInput(old.inputId)).toBeUndefined();
    expect(await session.locateInput(other.inputId)).toBeUndefined();
    expect(await session.locateInput("missing")).toBeUndefined();
    expect(seen).toEqual(Array.from({ length: 3 }, () => locationReads(session.ref.id)).flat());
    const stale = (await runtime.sessions.open(session.ref))!;
    await session.archive(); seen.length = 0;
    await expect(stale.knownInputKeys()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(seen).toEqual(locationReads(session.ref.id).slice(0, 1));
    seen.length = 0;
    expect(await session.locateInput(current.inputId)).toEqual({ state: "withdrawn", inputId: current.inputId });
    expect(seen).toEqual(locationReads(session.ref.id));
    await session.purge(await session.previewPurge()); seen.length = 0;
    await expect(session.locateInput(current.inputId)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(session.inputQueue()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    await expect(session.knownInputKeys()).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
    expect(seen).toEqual([]);
  });

  it("refreshes an archived handle after another handle restores the Session before reading known keys", async () => {
    const { runtime, host } = await (await disk()).open();
    const session = await runtime.sessions.create();
    await session.queueInput({ text: "kept original", key: "kept-key" });
    const expected = await session.knownInputKeys();
    expect(expected.has("kept-key")).toBe(true);
    await session.archive();
    const other = (await runtime.sessions.open(session.ref))!;
    await other.restore();
    const seen = watchStorage(host);
    expect(await session.knownInputKeys()).toEqual(expected);
    expect(seen).toEqual(locationReads(session.ref.id));
  });

  it("propagates an InputBook read failure without writes or a history fallback", async () => {
    const { runtime, host } = await (await disk()).open();
    const session = await runtime.sessions.create(), queued = await session.queueInput({ text: "held" });
    const get = host.storage.get.bind(host.storage);
    host.storage.get = input => input.kind.endsWith("~inputs") ? Promise.reject(new Error("storage read failed")) : get(input);
    const seen = watchStorage(host);
    await expect(session.locateInput(queued.inputId)).rejects.toThrow("storage read failed");
    expect(seen).toEqual(locationReads(session.ref.id).slice(0, 2));
  });

  it("keeps an old carried record with no Run identity unknown", async () => {
    const rig = await disk(), opened = await rig.open(), session = await opened.runtime.sessions.create();
    let key: { kind: string; id: string } | undefined;
    const commit = opened.host.storage.commit.bind(opened.host.storage);
    opened.host.storage.commit = input => {
      if (input.kind.endsWith("~inputs")) key = { kind: input.kind, id: input.id };
      return commit(input);
    };
    const queued = await session.queueInput({ text: "old input" });
    await session.withdrawQueuedInput(queued.inputId); await opened.runtime.shutdown();
    if (!key) throw new Error("No input commit observed");
    const row = (await opened.host.storage.get(key))!;
    const body = JSON.parse(new TextDecoder().decode(await opened.host.storage.readSecure(key)));
    body.inputRecords[0].state = "carried";
    await commit({ ...key, expectedVersion: row.version, metadata: row.metadata, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    const next = await rig.open(), restored = (await next.runtime.sessions.open(session.ref))!;
    const seen = watchStorage(next.host);
    expect(await restored.locateInput(queued.inputId)).toBeUndefined();
    expect(seen).toEqual(locationReads(session.ref.id));
  });
});
