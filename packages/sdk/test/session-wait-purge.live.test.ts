import { withoutObservations } from "./support/node-host.js";
import { sessionCommands } from "../src/session/core/index.js";
import { deliveryOwner, hostRows, openForInspection, waitOwner } from "./support/storage-inspection.js";
import { createRegistryStore } from "../src/runtime/core/index.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWaitRegistry } from "../src/orchestration/core/index.js";
import { type HeldWait, type Runtime, type Session, type PurgePreview, type MemoryAuthority } from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { boardOf } from "./support/boards.js";
import { runBoardOf } from "../src/composition/core/runtime-handle.js";

const APP = { appId: "prologue.session-wait-purge", appVersion: "1.0.0" };
const BODY = "private original wait reason";
const roots: string[] = [], runtimes = new Set<Runtime>();
afterEach(async () => {
  vi.restoreAllMocks();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>(resolve => { enter = resolve; }), held: new Promise<void>(resolve => { release = resolve; }), enter: () => enter(), release: () => release() };
}
async function fixture(extra: Partial<Parameters<typeof openForInspection>[0]> = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-wait-purge-")); roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const memory = memoryFixture(APP.appId, [], ["read", "write"]);
  const authority: MemoryAuthority = memory.memoryAuthority;
  const runtime = await openForInspection({ app: APP, host, config: memory.config, memoryAuthority: authority, ...extra }); runtimes.add(runtime);
  return { root, host, runtime, async stop() { await runtime.shutdown(); runtimes.delete(runtime); } };
}
type BoardRequest = Parameters<Runtime["waits"]["arm"]>[0] & {
  arrangement: Extract<Parameters<Runtime["waits"]["arm"]>[0]["arrangement"], { scope: { kind: "board-step" } }>;
};
async function waiting(runtime: Runtime, session?: Session, external = false, submit?: (request: BoardRequest) => ReturnType<typeof runtime.waits.arm>) {
  const owner = session ?? await runtime.sessions.create(), other = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { id: "waiter", title: "waiter", dependsOn: [], onFailure: "block-for-human", assignee: owner.ref },
    { id: "blocker", title: "blocker", dependsOn: [], onFailure: "block-for-human", assignee: other.ref },
  ] });
  await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "running" });
  const request: BoardRequest = { session: { ...owner.ref }, by: "app", reason: BODY, arrangement: {
    scope: { kind: "board-step" as const, board: board.ref.id, node: "waiter", generation: 1 },
    on: external ? [{ kind: "external", check: { checker: { id: "file" }, params: {}, schedule: { firstMs: 600_000 } } }]
      : [{ kind: "node", board: board.ref.id, node: "blocker" }],
    mode: "all", until: "success", onFailure: "block", onEarlyContinue: "keep", deadlineMs: Date.now() + 1_200_000, autoContinue: true,
  } };
  const armed = await (submit === undefined ? runtime.waits.arm(request) : submit(request));
  expect(armed.wait.state).toBe("waiting");
  await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "waiting" });
  const row = (await hostRows(runtime).list({ kind: "waits" })).records.find(item => item.metadata.rowId === armed.wait.ref.id);
  expect(row?.hasSecureBody).toBe(true);
  return { owner, board, wait: armed.wait, request, row: row!, preview: await owner.previewPurge() };
}
/** A fresh Runtime over the same store: the cold path after a restart. */
async function reopen(root: string) { const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: root }) }); runtimes.add(runtime); return runtime; }
async function legacyComplete(runtime: Runtime, preview: PurgePreview) {
  for (const phase of ["cleaning", "complete"] as const) {
    const row = (await hostRows(runtime).get({ kind: "sessions", id: preview.sessionRef.id }))!;
    await hostRows(runtime).commit({ kind: "sessions", id: row.id, expectedVersion: row.version, metadata: { state: "purged", purge: { preview, phase } } });
  }
}

describe("Session purge owns real wait retention and late dispatch", () => {
  it("clears terminal wait bodies and live views, preserves archived neighbors across reopen", async () => {
    const f = await fixture(), first = await waiting(f.runtime), neighbor = await waiting(f.runtime);
    await f.runtime.waits.cancel(first.wait.ref.id, "private terminal note");
    await neighbor.owner.archive();
    await first.owner.purge(first.preview);
    expect(f.runtime.waits.get(first.wait.ref.id)).toBeUndefined();
    expect(await hostRows(f.runtime).get({ kind: "waits", id: first.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    expect(f.runtime.waits.get(neighbor.wait.ref.id)?.reason).toBe(BODY);
    await f.stop();
    const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
    expect(runtime.waits.list({ session: first.owner.ref.id })).toEqual([]);
    expect(runtime.waits.get(neighbor.wait.ref.id)?.reason).toBe(BODY);
    expect(await runtime.sessions.open(first.owner.ref)).toBeUndefined();
  });

  it("an old complete purge left its wait behind: the same decision on a reopened Runtime clears it and never auto-dispatches", async () => {
    const f = await fixture(), one = await waiting(f.runtime);
    await f.runtime.waits.continueEarly(one.wait.ref.id);
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("eligible");
    await legacyComplete(f.runtime, one.preview); await f.stop();
    let starts = 0;
    const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }), collaborationHost: {
      admitDispatch: async () => ({ admit: true }), startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; },
    } }); runtimes.add(runtime);
    expect(starts).toBe(0); expect(runtime.waits.get(one.wait.ref.id)).toBeUndefined();
    expect((await hostRows(runtime).get({ kind: "waits", id: one.row.id }))?.hasSecureBody).toBe(true);
    const receipt = { state: "purged", preview: one.preview, version: one.preview.atVersion + 2 };
    expect(await runtime.sessions.purge(one.preview)).toEqual(receipt);
    expect(await runtime.sessions.purge(one.preview)).toEqual(receipt);
    expect(await hostRows(runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    expect(starts).toBe(0);
  });
  it.each(["waits", "artifacts", "envelopes"] as const)("isolates damaged %s on restart and preserves neighboring state", async kind => {
    const f = await fixture({ sessionsReach: () => true });
    const create = async (id: string) => {
      if (kind === "waits") return (await waiting(f.runtime)).wait.ref;
      if (kind === "envelopes") {
        const from = (await f.runtime.sessions.create()).ref, to = (await f.runtime.sessions.create()).ref;
        const sent = deliveryOwner(f.runtime).send({ from, to, idempotencyKey: id, body: id, kind: "request" }, Date.now());
        await f.runtime.delivery.flush();
        return sent.ref;
      }
      const staged = f.runtime.resources.stage({ mediaKind: "text", label: id });
      staged.write(new TextEncoder().encode(id));
      const body = await staged.publishDurable();
      return (await f.runtime.artifacts.create({ type: "note", title: id, bodyRef: body.ref })).ref;
    };
    if (kind === "artifacts") f.runtime.artifacts.registerType({ name: "note", revertible: false });
    const first = await create("damaged");
    const board = f.runtime.boards.refs()[0];
    const io = hostRows(f.runtime);
    const original = (await io.list({ kind })).records[0]!;
    const key = { kind, id: original.id };
    const saved = await io.readSecure(key);
    const intact = await create("intact");
    await io.commit({ ...key, expectedVersion: original.version, metadata: original.metadata, secureBody: Uint8Array.of(1) });
    await f.stop();
    const next = await reopen(f.root);
    expect(next.ledgerFailures.some(e => e.kind === "stored-row-skipped")).toBe(true);
    if (intact.kind === "artifact") expect(next.artifacts.get(intact)?.title).toBe("intact");
    if (intact.kind === "envelope") expect(next.delivery.get(intact).body).toBe("intact");
    if (intact.kind === "wait") {
      expect(next.waits.get(intact.id)?.reason).toBe(BODY);
      const node = next.boards.get(board!).nodes[0]!;
      expect(node.wait?.ref.id).toBe(first.id);
      expect(node.continuation?.state).toBe("armed");
    }
    await hostRows(next).commit({ ...key, expectedVersion: original.version + 1, metadata: original.metadata, secureBody: saved! });
    await next.shutdown(); runtimes.delete(next);
    const repaired = await reopen(f.root);
    if (first.kind === "artifact") expect(repaired.artifacts.get(first)?.title).toBe("damaged");
    if (first.kind === "envelope") expect(repaired.delivery.get(first).body).toBe("damaged");
    if (first.kind === "wait") expect(repaired.waits.get(first.id)?.state).toBe("waiting");
  });

  it.each(["head", "attempt", "progress", "eligible"])("holds a wait through damaged %s and does not invent a continuation", async fault => {
    const f = await fixture(), one = await waiting(f.runtime);
    const io = hostRows(f.runtime);
    if (fault === "eligible") await f.runtime.waits.continueEarly(one.wait.ref.id);
    const kind = fault === "attempt" || fault === "head" ? "taskboards" : "waits";
    const id = kind === "waits" ? one.row.id : "global." + one.board.ref.id + (fault === "attempt" ? ".1" : "");
    const key = { kind, id };
    const row = (await io.get(key))!, entry = JSON.parse(new TextDecoder().decode(await io.readSecure(key)));
    if (fault === "progress") entry.checks = { progress: null, generation: 2, planned: 0 };
    if (fault === "attempt") entry.node.attempts = [null];
    await io.commit({ ...key, expectedVersion: row.version, metadata: row.metadata,
      secureBody: fault === "head" || fault === "eligible" ? Uint8Array.of(1) : new TextEncoder().encode(JSON.stringify(entry)) });
    await f.stop();
    let starts = 0;
    const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }),
      collaborationHost: { admitDispatch: async () => ({ admit: true }), startContinuation: async () => {
        starts++; return { refused: { code: "NO_MODEL" } };
      } } });
    runtimes.add(runtime);
    expect(runtime.ledgerFailures.some(item => item.kind === "stored-row-skipped")).toBe(true);
    if (kind === "taskboards") {
      expect((await hostRows(runtime).get({ kind: "waits", id: one.row.id }))?.version).toBe(one.row.version);
    } else {
      expect(runtime.boards.get(one.board.ref).nodes[0]!.continuation?.state).toBe(fault === "eligible" ? "eligible" : "armed");
      if (fault === "eligible") {
        await new Promise(resolve => setTimeout(resolve, 150));
        expect(starts).toBe(0);
      }
    }
  });

  it.each(["body-id", "body-session", "header-scope"] as const)("rejects %s corruption without clearing the original wait; original decision retries after repair", async fault => {
    const f = await fixture(), one = await waiting(f.runtime);
    const original = (await hostRows(f.runtime).get({ kind: "waits", id: one.row.id }))!, bytes = await hostRows(f.runtime).readSecure({ kind: "waits", id: one.row.id });
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (fault === "body-id") body.id = "unrelated-wait";
    if (fault === "body-session") body.session = { kind: "session", id: one.owner.ref.id, revision: 2 };
    await hostRows(f.runtime).commit({ kind: "waits", id: original.id, expectedVersion: original.version,
      metadata: { ...original.metadata, ...(fault === "header-scope" ? { scope: "project.unknown" } : {}) }, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    await expect(one.owner.purge(one.preview)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    const still = (await hostRows(f.runtime).get({ kind: "waits", id: original.id }))!;
    expect(still.hasSecureBody).toBe(true); expect(still.tombstoned).toBe(false);
    await hostRows(f.runtime).commit({ kind: "waits", id: original.id, expectedVersion: still.version, metadata: original.metadata, secureBody: bytes });
    await one.owner.purge(one.preview);
    expect(await hostRows(f.runtime).get({ kind: "waits", id: original.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it.each(["before", "after"] as const)("retries original wait removal after a real Host %s response failure", async when => {
    const f = await fixture(), one = await waiting(f.runtime), remove = f.host.storage.remove.bind(f.host.storage); let failed = false;
    f.host.storage.remove = async input => {
      if (input.kind.endsWith("~waits") && !failed) { failed = true; if (when === "after") await remove(input); throw new Error("wait removal lost"); }
      return remove(input);
    };
    await expect(one.owner.purge(one.preview)).rejects.toThrow("wait removal lost"); expect(failed).toBe(true);
    expect(await f.runtime.sessions.open(one.owner.ref)).toBeUndefined();
    await f.stop();
    const runtime = await reopen(f.root);
    expect(await runtime.sessions.purge(one.preview)).toMatchObject({ version: one.preview.atVersion + 2 });
    expect(await hostRows(runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it("purge does not wait for an in-flight checker and late results cannot write wait or board", async () => {
    const gate = barrier(); let calls = 0;
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }),
      check: async (_request, signal) => { calls++; await readFile(join(f.root, "ready.txt"), "utf8"); gate.enter(); await gate.held; expect(signal.aborted).toBe(true); return { status: "satisfied" }; } } });
    writeFileSync(join(f.root, "ready.txt"), "READY"); const one = await waiting(f.runtime, undefined, true);
    const checking = waitOwner(f.runtime).runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 }); await gate.entered;
    await one.owner.purge(one.preview); const board = f.runtime.boards.get(one.board.ref);
    gate.release(); await checking;
    await waitOwner(f.runtime).runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 });
    expect(calls).toBe(1); expect(f.runtime.boards.get(one.board.ref)).toEqual(board);
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it("a checker waiting for the clock cannot dispatch after purge", async () => {
    let calls = 0;
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }), check: async () => { calls++; return { status: "pending" }; } } });
    const one = await waiting(f.runtime, undefined, true), gate = barrier(), clock = f.host.readClock.bind(f.host); let hold = true;
    f.host.readClock = async () => { if (hold) { hold = false; gate.enter(); await gate.held; } return clock(); };
    const checking = waitOwner(f.runtime).runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 });
    const rejected = expect(checking).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" }); await gate.entered;
    await one.owner.purge(one.preview); gate.release(); await rejected;
    expect(calls).toBe(0); expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
  });

  it.each(["purge", "shutdown"] as const)("late continuation material after %s cannot create an envelope", async ending => {
    let starts = 0;
    const f = await fixture({ collaborationHost: { admitDispatch: async () => ({ admit: true }),
      startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; } } });
    const one = await waiting(f.runtime), neighbor = await waiting(f.runtime), gate = barrier(), clock = f.host.readClock.bind(f.host);
    let hold = true;
    f.host.readClock = async () => {
      if (hold && new Error().stack?.includes("Object.material")) { hold = false; gate.enter(); await gate.held; }
      return clock();
    };
    try {
      await f.runtime.waits.continueEarly(one.wait.ref.id); await gate.entered;
      if (ending === "purge") await one.owner.purge(one.preview); else await f.stop();
      gate.release();
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      expect(starts).toBe(0); expect(f.runtime.delivery.list({ to: one.owner.ref })).toEqual([]);
      await f.stop();
      const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
      if (ending === "purge") {
        expect(await runtime.sessions.open(one.owner.ref)).toBeUndefined(); expect(runtime.delivery.list({ to: one.owner.ref })).toEqual([]);
      }
      expect(runtime.waits.get(neighbor.wait.ref.id)?.reason).toBe(BODY);
    } finally { gate.release(); }
  });

  it.each(["delivered", "cancelled"] as const)("drains the real %s envelope write before purge can commit its barrier", async state => {
    const f = await fixture(), one = await waiting(f.runtime), gate = barrier(), commit = f.host.storage.commit.bind(f.host.storage);
    let hold = true, purged = false, lateWrites = 0;
    const unsubscribe = f.runtime.delivery.subscribe(event => {
      // A real synchronous listener can change the envelope after send queued its first write.
      // The resulting markDelivered conflict must still drain both already queued changes.
      if (state === "cancelled" && event.type === "sent") deliveryOwner(f.runtime).cancel(event.envelope.ref, undefined, Date.now());
    });
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~envelopes")) {
        if (purged) lateWrites++;
        if (hold) { hold = false; gate.enter(); await gate.held; }
      }
      return commit(request);
    };
    try {
      await f.runtime.waits.continueEarly(one.wait.ref.id); await gate.entered;
      let finished = false;
      const purge = one.owner.purge(one.preview).then(() => { purged = true; finished = true; });
      // Real Node storage is synchronous beneath its Promise API. Let all runnable microtasks finish;
      // only the held envelope commit may keep the Session lane occupied.
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(finished).toBe(false);
      expect((await hostRows(f.runtime).get({ kind: "sessions", id: one.owner.ref.id }))?.metadata.state).toBe("active");
      gate.release(); await purge;
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      const rows = (await hostRows(f.runtime).list({ kind: "envelopes" })).records;
      expect(rows).toHaveLength(1); expect(lateWrites).toBe(0); expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe(state);
      await f.stop();
      const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
      expect(await runtime.sessions.open(one.owner.ref)).toBeUndefined();
      expect((await hostRows(runtime).list({ kind: "envelopes" })).records).toEqual(rows);
    } finally { gate.release(); unsubscribe(); }
  });

  it("does not complete or rewrite delivery after injection awaited across purge", async () => {
    const f = await fixture(), one = await waiting(f.runtime), gate = barrier(), open = f.runtime.sessions.open.bind(f.runtime.sessions);
    const intercepted = vi.spyOn(f.runtime.sessions, "open").mockImplementation(async ref => {
      const session = await open(ref);
      if (session?.ref.id === one.owner.ref.id) {
        const port = sessionCommands(session);
        const accept = port.acceptInjected.bind(port);
        vi.spyOn(port, "acceptInjected").mockImplementation(async input => { const receipt = await accept(input); gate.enter(); await gate.held; return receipt; });
      }
      return session;
    });
    try {
      await f.runtime.waits.continueEarly(one.wait.ref.id); await gate.entered;
      const preview = await one.owner.previewPurge(); await one.owner.purge(preview);
      const rows = (await hostRows(f.runtime).list({ kind: "envelopes" })).records;
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("accepted");
      gate.release();
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("accepted");
      expect((await hostRows(f.runtime).list({ kind: "envelopes" })).records).toEqual(rows);
      expect((await hostRows(f.runtime).get({ kind: "sessions", id: one.owner.ref.id }))?.hasSecureBody).toBe(false);
    } finally { gate.release(); intercepted.mockRestore(); }
  });

  it("does not dispatch a continuation when its real envelope commit fails before injection; the next push puts the material again, once (OM-O11)", async () => {
    let starts = 0;
    const f = await fixture({ collaborationHost: { admitDispatch: async () => ({ admit: true }),
      startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; } } });
    const one = await waiting(f.runtime), commit = f.host.storage.commit.bind(f.host.storage);
    const original = new Error("HOST_ENVELOPE_COMMIT_FAILED"); let failed = false, envelopeWrites = 0;
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~envelopes")) {
        envelopeWrites++;
        if (!failed) { failed = true; throw original; }
      }
      return commit(request);
    };
    await f.runtime.waits.continueEarly(one.wait.ref.id);
    await vi.waitFor(() => expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state === "blocked" ||
      f.runtime.ledgerFailures.some(row => row.detail === `continuation-push: ${original.message}`)).toBe(true));
    expect(failed).toBe(true); expect(starts).toBe(0);
    expect(await sessionCommands(one.owner).pendingInjections()).toEqual([]);
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("eligible");
    expect(f.runtime.ledgerFailures).toEqual([expect.objectContaining({ kind: "continuation-failed", detail: `continuation-push: ${original.message}` })]);
    expect(f.runtime.ledgerFailures[0]?.code).toBeUndefined();
    // send and markDelivered were already queued by the original Delivery owner. Keep its real outcome for reconciliation.
    expect((await hostRows(f.runtime).list({ kind: "envelopes" })).records).toHaveLength(1);
    expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("delivered");
    const held = f.runtime.boards.get(one.board.ref).nodes[0]!.continuation!;
    await runBoardOf(f.runtime).claimContinuation({ ref: one.board.ref, nodeId: "waiter", continuationId: held.ref.id, revision: held.revision, claim: { mode: "start" } });
    await runBoardOf(f.runtime).releaseContinuation({ ref: one.board.ref, nodeId: "waiter", continuationId: held.ref.id, revision: held.revision + 1, to: "eligible" });
    // The failed attempt is not kept: the next push puts the same keyed material again, the store is back, so it goes in —
    // under the same envelope, once — and only then is the App asked to start (it refuses here).
    await vi.waitFor(() => expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("blocked"));
    expect(f.runtime.ledgerFailures.filter(row => row.detail === `continuation-push: ${original.message}`)).toHaveLength(1);
    expect(starts).toBe(1);
    expect((await hostRows(f.runtime).list({ kind: "envelopes" })).records).toHaveLength(1);
    expect(await sessionCommands(one.owner).pendingInjections()).toHaveLength(1);
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation).toMatchObject({ state: "blocked", requestKey: held.requestKey, reason: { code: "NO_MODEL" } });
  });

  it("delivers live continuation material and lets the App callback reenter its Session", async () => {
    let starts = 0;
    const f = await fixture({ collaborationHost: { admitDispatch: async () => ({ admit: true }), startContinuation: async input => {
      starts++;
      const session = (await f.runtime.sessions.open(input.continuation.target.session))!;
      expect((await sessionCommands(session).pendingInjections())[0]?.text).toContain(BODY);
      await session.appendEntry({ key: "callback", data: { ok: true } });
      return { refused: { code: "NO_MODEL" } };
    } } });
    const one = await waiting(f.runtime);
    await f.runtime.waits.continueEarly(one.wait.ref.id);
    await vi.waitFor(() => expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("blocked"));
    expect(starts).toBe(1); expect((await one.owner.entries()).some(entry => entry.key === "callback")).toBe(true);
    expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("completed");
  });

  it("rejects an invalid exact Run identity before arming the real board", async () => {
    const f = await fixture();
    const one = await waiting(f.runtime, undefined, false, async request => {
      await expect(f.runtime.waits.arm({ ...request, run: { kind: "run", id: "invalid-revision", revision: 2 } }))
        .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect((await hostRows(f.runtime).list({ kind: "waits" })).records).toEqual([]);
      return f.runtime.waits.arm(request);
    });
    expect(one.wait.state).toBe("waiting");
  });

  it("uses the Host clock, admits only a real Run of the owner, and never accepts a declared terminal Run", async () => {
    const f = await fixture();
    const before = (await f.runtime.readClock()).wallTimeMs;
    const one = await waiting(f.runtime, undefined, false, async request => {
      const run = { kind: "run" as const, id: "not-live", revision: 1 };
      for (const extra of [{ run }, { runEnded: true }, { by: "agent" }]) {
        await expect(f.runtime.waits.arm({ ...request, ...extra } as typeof request))
          .rejects.toMatchObject({ code: "WAIT_CONDITION_INVALID" });
      }
      expect(f.runtime.waits.list()).toEqual([]);
      return f.runtime.waits.arm(request);
    });
    expect(one.wait.createdAtMs).toBeGreaterThanOrEqual(before);
    expect(one.wait.createdAtMs).toBeLessThanOrEqual((await f.runtime.readClock()).wallTimeMs);
    await f.runtime.waits.cancel(one.wait.ref.id, "done");
    expect(f.runtime.waits.list({ states: ["waiting"] })).toEqual([]);
    const restored = await reopen(f.root);
    expect(restored.waits.list({ states: ["waiting"] })).toEqual([]);
    expect(restored.waits.get(one.wait.ref.id)?.state).toBe("cancelled");
  });

  it("isolates caller-owned wait identity and arrangement before its first storage await", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create();
    const one = await waiting(f.runtime, owner, false, request => {
      const pending = f.runtime.waits.arm(request);
      Reflect.set(request.session, "id", "caller-replaced-owner"); Reflect.set(request.arrangement.scope, "board", "caller-replaced-board");
      return pending;
    });
    expect(one.wait.session).toEqual(owner.ref); expect(one.wait.scope).toMatchObject({ kind: "board-step", board: one.board.ref.id });
    await owner.purge(one.preview);
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it("does not dispatch an eligible continuation whose canonical Session never existed", async () => {
    const f = await fixture(), missing = { kind: "session" as const, id: "never-created", revision: 1 };
    const board = await boardOf(f.runtime.boards, { nodes: [{ id: "step", title: "step", dependsOn: [], onFailure: "block-for-human", assignee: missing }] });
    const wait = { kind: "wait" as const, id: "missing-session-wait", revision: 1 };
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "running" });
    await runBoardOf(f.runtime).armWait({ ref: board.ref, scope: { node: "step", generation: 1 }, wait, target: missing, auto: true });
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "waiting" });
    await runBoardOf(f.runtime).settleWait({ ref: board.ref, nodeId: "step", wait, outcome: "satisfied", onFailure: "block" }); await f.stop();
    let starts = 0;
    const runtime = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }), collaborationHost: {
      admitDispatch: async () => ({ admit: true }), startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; },
    } }); runtimes.add(runtime);
    expect(starts).toBe(0); expect(await runtime.sessions.open(missing)).toBeUndefined();
    expect(runtime.boards.get(board.ref).nodes[0]?.continuation?.state).toBe("eligible");
  });

  it.each(["present", "cleared"] as const)("the original Registry refuses a new wait reusing a %s identity", async state => {
    const f = await fixture(), original = await waiting(f.runtime), other = await f.runtime.sessions.create();
    if (state === "cleared") await original.owner.purge(original.preview);
    const before = await hostRows(f.runtime).get({ kind: "waits", id: original.row.id });
    const board = await boardOf(f.runtime.boards, { nodes: [{ id: "step", title: "step", dependsOn: [], onFailure: "block-for-human", assignee: other.ref }] });
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "running" });
    const registry = createWaitRegistry({ newId: () => original.wait.ref.id, now: async () => Date.now(),
      store: createRegistryStore<Omit<HeldWait, "ref"> & { readonly id: string }>({ store: hostRows(f.runtime), kind: "waits" }),
      board: { arm: input => runBoardOf(f.runtime).armWait({ ref: board.ref, scope: input.scope, wait: input.wait, target: input.target, auto: input.auto }),
        settle: input => runBoardOf(f.runtime).settleWait({ ref: board.ref, nodeId: input.node, wait: input.wait, outcome: input.outcome, onFailure: input.onFailure }), prepareStepCancellation: () => async () => undefined },
      sources: { command: () => undefined, commandOutput: async () => undefined, envelope: () => undefined, replyTo: () => undefined,
        pending: () => undefined, node: (id, node) => f.runtime.boards.get({ kind: "task-board", id, revision: 1 }).nodes.find(one => one.id === node), holds: () => true },
    });
    try {
      await expect(registry.arm({ ...original.request, session: other.ref, arrangement: { ...original.request.arrangement, scope: { kind: "board-step" as const, board: board.ref.id, node: "step", generation: 1 } } }, Date.now()))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await hostRows(f.runtime).get({ kind: "waits", id: original.row.id })).toEqual(before);
    } finally { registry.close(); }
  });

  it("deleteIfEmpty resumes a partially cleaned permanent decision", async () => {
    const f = await fixture(), one = await waiting(f.runtime);
    const remove = f.host.storage.remove.bind(f.host.storage);
    let attempts = 0;
    f.host.storage.remove = async request => {
      if (request.kind.endsWith("~waits") && ++attempts === 1) throw new Error("partial purge");
      return remove(request);
    };
    await expect(one.owner.deleteIfEmpty()).rejects.toThrow("partial purge");
    expect(await one.owner.deleteIfEmpty()).toBe(true);
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    expect(await hostRows(f.runtime).get({ kind: "sessions", id: one.owner.ref.id })).toMatchObject({ metadata: { purge: { phase: "complete" } } });
  });

  it("retries an interrupted ephemeral cleanup without reactivating its wait", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create({ ephemeral: true }), one = await waiting(f.runtime, owner);
    const remove = f.host.storage.remove.bind(f.host.storage);
    let attempts = 0;
    f.host.storage.remove = async request => {
      if (request.kind.endsWith("~waits") && ++attempts === 1) throw new Error("interrupted cleanup");
      return remove(request);
    };
    await expect(owner.purge()).rejects.toThrow("interrupted cleanup");
    expect(owner.state).toBe("purged");
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ hasSecureBody: true });
    await owner.purge();
    await owner.purge();
    expect(attempts).toBe(2);
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
  });

  it("refuses an ephemeral purge preview taken before another Run", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create({ ephemeral: true });
    const old = await owner.previewPurge();
    await sessionCommands(owner).adoptRun({ kind: "run", id: "late", revision: 1 }, [{ type: "cancelled" }]);
    await expect(owner.purge(old)).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
    expect((await owner.previewPurge()).runs).toBe(1);
    await owner.purge();
  });

  it("published wait identity is immutable and ephemeral Sessions retain only their own process lifetime", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create({ ephemeral: true }), one = await waiting(f.runtime, owner);
    expect(Reflect.set(one.wait.session, "id", "different-owner")).toBe(false);
    expect(Reflect.set(f.runtime.waits.get(one.wait.ref.id)!.session, "id", "different-owner")).toBe(false);
    await owner.purge(one.preview);
    expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
    expect(await hostRows(f.runtime).get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    await expect(f.runtime.waits.arm(one.request)).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  });
});

describe("wait ownership on the Node store", () => {
  it("using a previous wait as a template cannot copy its owner or terminal evidence", async () => {
    const f = await fixture();
    const one = await waiting(f.runtime, undefined, false, request => {
      const template = { ...request.arrangement, run: { kind: "run", id: "closed", revision: 1 }, continued: true,
        settledAtMs: 1, checks: { generation: 17, planned: 1, progress: [] }, note: "old" };
      return f.runtime.waits.arm({ ...request, arrangement: template });
    });
    await f.stop();
    const again = await reopen(f.root);
    for (const wait of [one.wait, again.waits.get(one.wait.ref.id)]) {
      expect(wait?.state).toBe("waiting");
      for (const key of ["run", "continued", "settledAtMs", "checks", "note"]) expect(wait).not.toHaveProperty(key);
    }
  });
  it.each(["cancel", "continueEarly"] as const)("a stale process cannot replace %s already acknowledged on disk", async first => {
    const f = await fixture(), one = await waiting(f.runtime), stale = await reopen(f.root);
    const id = one.wait.ref.id;
    expect(stale.waits.get(id)?.state).toBe("waiting");
    const current = await f.runtime.waits[first](id);
    await expect(stale.waits[first === "cancel" ? "continueEarly" : "cancel"](id)).rejects.toBeDefined();
    const again = await reopen(f.root);
    expect(again.waits.get(id)).toEqual(current);
  });
  it.each(["missing", "unknown", "refused", "changed"] as const)("restart never delegates a check after it becomes %s", async reason => {
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }), check: async () => ({ status: "pending" }) } });
    const one = await waiting(f.runtime, undefined, true), id = one.wait.ref.id;
    await f.stop();
    let calls = 0;
    const restored = await openForInspection({ app: APP, host: createNodeHost({ storageRoot: f.root }),
      ...(reason === "missing" ? {} : { conditionCheckers: {
        describe: () => reason === "unknown" ? undefined : { readOnly: reason !== "refused", checkParams: () => reason === "changed" ? "wrong params" : undefined },
        check: async () => { calls++; return { status: "satisfied" as const }; },
      } }) });
    runtimes.add(restored);
    await waitOwner(restored).runCheck({ wait: id, generation: 2, dueAtMs: Date.now() + 1 });
    expect(calls).toBe(0);
    expect(restored.waits.get(id)?.state).toBe("needs-reconciliation");
    expect(restored.waits.get(id)?.observations[0]?.checkerError?.code).toBeDefined();
  });
  it("a node observation during clock lookup does not consume the only scheduled external check", async () => {
    let calls = 0;
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }), check: async () => { calls++; return { status: "satisfied" }; } } });
    const one = await waiting(f.runtime, undefined, true, request => {
      const { deadlineMs: _, ...arrangement } = request.arrangement;
      return f.runtime.waits.arm({ ...request, arrangement: { ...arrangement, on: [...arrangement.on,
        { kind: "node", board: arrangement.scope.board, node: "blocker" }] } });
    });
    const id = one.wait.ref.id, gate = barrier(), clock = f.host.readClock.bind(f.host);
    let hold = true;
    f.host.readClock = async () => { if (hold) { hold = false; gate.enter(); await gate.held; } return clock(); };
    const checking = waitOwner(f.runtime).runCheck({ wait: id, generation: 1, dueAtMs: Date.now() + 600_001 });
    await gate.entered;
    try {
      for (const to of ["running", "succeeded"] as const) await f.runtime.boards.transition({ ref: one.board.ref, nodeId: "blocker", to });
      await waitOwner(f.runtime).check(Date.now());
      expect(f.runtime.waits.get(id)?.observations[1]?.status).toBe("satisfied");
    } finally { gate.release(); await checking; }
    expect(calls).toBe(1);
    expect(f.runtime.waits.get(id)?.state).toBe("satisfied");
  });
});

it.each(["cancel", "continueEarly"] as const)("an in-flight check survives rejected %s and never overwrites its lost acknowledgement", async how => {
  for (const committed of [false, true]) {
    let aborted: boolean | undefined;
    const gate = barrier();
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }),
      check: async (_, signal) => { gate.enter(); await gate.held; aborted = signal.aborted; return { status: "satisfied" }; } } });
    const one = await waiting(f.runtime, undefined, true, request => {
      const {deadlineMs: _, ...arrangement} = request.arrangement;
      return f.runtime.waits.arm({ ...request, arrangement });
    });
    const id = one.wait.ref.id;
    const check = waitOwner(f.runtime).runCheck({ wait: id, generation: 1, dueAtMs: Date.now() + 600_001 });
    await gate.entered;
    const commit = f.host.storage.commit.bind(f.host.storage);
    let dropped = false;
    f.host.storage.commit = async (...args) => {
      if (!dropped && args[0].kind.endsWith("~waits")) {
        dropped = true;
        if (committed) await commit(...args);
        throw new Error("wait confirmation lost");
      }
      return commit(...args);
    };
    try {
      const action = f.runtime.waits[how](id);
      if (committed) await expect(action).resolves.toMatchObject({ state: "cancelled" });
      else await expect(action).rejects.toThrow("wait confirmation lost");
      expect(dropped).toBe(true);
    } finally { gate.release(); await check; }
    expect(aborted).toBe(committed);
    const expected = committed ? "cancelled" : "satisfied";
    expect(f.runtime.waits.get(id)?.state).toBe(expected);
    await f.stop();
    const restored = await reopen(f.root);
    expect(restored.waits.get(id)?.state).toBe(expected);
    expect(restored.waits.get(id)?.continued === true).toBe(committed && how === "continueEarly");
  }
});

it.each(["source", "metadata", "repair"])("tracks incomplete session-link cleanup across %s failure", async fault => {
  const f = await fixture(), runtime = f.runtime, target = await runtime.sessions.create();
  const other = await runtime.sessions.create(), sibling = await runtime.sessions.create();
  const scope = { kind: "global" } as const, io = hostRows(runtime);
  const links = createRegistryStore({ store: io, kind: "session-links" });
  const value = { session: target.ref.id, creator: other.ref.id };
  const row = { scope, id: value.session, shape: 1, value };
  await links.put(row);
  await links.put({ scope, id: sibling.ref.id, shape: 1, value: { session: sibling.ref.id, creator: value.creator } });
  const key = { kind: "session-links", id: "global." + value.session };
  const good = (await io.get(key))!;
  if (fault !== "source") {
    await io.commit({ ...key, expectedVersion: good.version, metadata: { ...good.metadata, rowId: sibling.ref.id },
      secureBody: Uint8Array.of(1) });
  }
  let failed = false;
  const list = f.host.storage.list.bind(f.host.storage);
  f.host.storage.list = async request => {
    if (!failed && request.kind.endsWith("~session-links")) {
      failed = true;
      if (fault === "source") throw new Error("temporary link outage");
      if (fault === "repair") {
        const page = await list(request);
        await io.commit({ ...key, expectedVersion: good.version + 1, metadata: good.metadata,
          secureBody: new TextEncoder().encode(JSON.stringify(value)) });
        return page;
      }
    }
    return list(request);
  };
  const preview = await target.previewPurge();
  if (fault !== "metadata") {
    await expect(target.purge(preview)).rejects.toThrow();
    expect((await io.get({ kind: "sessions", id: value.session }))!.metadata.purge).toMatchObject({ phase: "cleaning" });
    expect(await links.get(scope, value.session)).toBeDefined();
  }
  await target.purge(preview);
  expect(await io.get(key)).toBeUndefined();
  expect(await links.get(scope, sibling.ref.id)).toBeDefined();
});

it("retains a refused external check without requiring another deadline or blocking a neighbor purge", async () => {
  const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }),
    check: async () => ({ status: "unknown", refused: { code: "NO_ACCESS" } }) } });
  const one = await waiting(f.runtime, undefined, true);
  await waitOwner(f.runtime).runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 });
  expect(f.runtime.waits.get(one.wait.ref.id)?.state).toBe("needs-reconciliation");
  await f.stop();
  const next = await reopen(f.root);
  expect(next.waits.get(one.wait.ref.id)?.state).toBe("needs-reconciliation");
  const neighbor = await next.sessions.create();
  await neighbor.purge();
  expect(next.waits.get(one.wait.ref.id)?.checks?.progress[0]?.stopped?.code).toBe("NO_ACCESS");
});

it.each(["attempt", "outage", "tombstone"])("isolates a child row through %s and keeps cleanup retryable", async mode => {
  const f = await fixture(), kind = "subagents", io = hostRows(f.runtime);
  const store = createRegistryStore({ store: io, kind });
  const entry = { id: "child", parentSessionId: "parent", sessionId: "child", attempts: [null] };
  await store.put({ scope: { kind: "global" }, id: "child", shape: 1, value: entry });
  const key = { kind, id: "global.child" }, row = (await io.get(key))!;
  if (mode !== "attempt") await io.commit({ ...key, expectedVersion: row.version, metadata: row.metadata, secureBody: Uint8Array.of(1) });
  await f.stop();
  const host = createNodeHost({ storageRoot: f.root });
  const list = host.storage.list.bind(host.storage), purge = host.storage.purge.bind(host.storage);
  let fail = true;
  host.storage.list = request => {
    if (mode === "outage" && request.kind.endsWith("~effects")) throw new Error("ledger offline");
    return list(request);
  };
  host.storage.purge = async request => {
    if (mode === "tombstone" && fail && request.kind.endsWith("~subagents")) { fail = false; throw new Error("retry purge"); }
    await purge(request);
  };
  const rt = await openForInspection({ app: APP, host }); runtimes.add(rt);
  expect(rt.subagents.unreadable!()).toHaveLength(1);
  const clear = () => rt.subagents.clearUnreadable!(key.id);
  if (mode === "outage") {
    await expect(clear()).rejects.toMatchObject({ code: "EFFECT_RECONCILE_REQUIRED" });
    expect((await hostRows(rt).get(key))?.tombstoned).toBe(false);
    return;
  }
  if (mode === "tombstone") await expect(clear()).rejects.toThrow("retry purge");
  await clear();
  expect(await hostRows(rt).get(key)).toBeUndefined();
  expect(rt.subagents.unreadable!()).toHaveLength(0);
});

it("recovers a committed wait change between header and body without replaying the old decision", async () => {
  const f = await fixture(), one = await waiting(f.runtime);
  await f.stop();
  const host = withoutObservations(createNodeHost({ storageRoot: f.root }));
  const second = createNodeHost({ storageRoot: f.root });
  const read = host.storage.readSecure.bind(host.storage);
  let advanced = false;
  host.storage.readSecure = async request => {
    const bytes = await read(request);
    if (!advanced && request.kind.endsWith("~waits") && request.id === one.row.id) {
      advanced = true;
      const value = JSON.parse(new TextDecoder().decode(bytes));
      await second.storage.commit({ ...request, expectedVersion: one.row.version, metadata: one.row.metadata,
        secureBody: new TextEncoder().encode(JSON.stringify({ ...value, state: "cancelled", settledAtMs: Date.now() })) });
    }
    return bytes;
  };
  try {
    const next = await openForInspection({ app: APP, host }); runtimes.add(next);
    expect(advanced).toBe(true);
    expect(next.waits.get(one.wait.ref.id)?.state).toBe("cancelled");
    expect(next.boards.get(one.board.ref).nodes[0]?.wait).toBeUndefined();
    expect(next.ledgerFailures).toEqual([]);
  } finally { await second.closeStorage(); }
});

it.each(["cancel", "continueEarly"] as const)("reopens the settled board after another instance ran %s between reads", async action => {
  const f = await fixture(), one = await waiting(f.runtime);
  const host = withoutObservations(createNodeHost({ storageRoot: f.root }));
  const read = host.storage.readSecure.bind(host.storage);
  let advanced = false;
  host.storage.readSecure = async request => {
    const bytes = await read(request);
    if (!advanced && request.kind.endsWith("~waits") && request.id === one.row.id) {
      advanced = true;
      if (action === "cancel") await f.runtime.waits.cancel(one.wait.ref.id, "done");
      else await f.runtime.waits.continueEarly(one.wait.ref.id);
    }
    return bytes;
  };
  const next = await openForInspection({ app: APP, host }); runtimes.add(next);
  expect(advanced).toBe(true);
  expect(next.waits.get(one.wait.ref.id)?.state).toBe(f.runtime.waits.get(one.wait.ref.id)?.state);
  expect(next.boards.get(one.board.ref).nodes[0]?.wait).toEqual(f.runtime.boards.get(one.board.ref).nodes[0]?.wait);
  expect(next.boards.get(one.board.ref).version).toEqual(f.runtime.boards.get(one.board.ref).version);
  expect(next.ledgerFailures).toEqual([]);
});
