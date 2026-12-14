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
async function waiting(runtime: Runtime, session?: Session, external = false, submit?: (request: Parameters<typeof runtime.waits.arm>[0]) => ReturnType<typeof runtime.waits.arm>) {
  const owner = session ?? await runtime.sessions.create(), other = await runtime.sessions.create();
  const board = await boardOf(runtime.boards, { nodes: [
    { id: "waiter", title: "waiter", dependsOn: [], onFailure: "block-for-human", assignee: owner.ref },
    { id: "blocker", title: "blocker", dependsOn: [], onFailure: "block-for-human", assignee: other.ref },
  ] });
  await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "running" });
  const request: Parameters<typeof runtime.waits.arm>[0] = { session: { ...owner.ref }, by: "app", reason: BODY, arrangement: {
    scope: { board: board.ref.id, node: "waiter", generation: 1 },
    on: external ? [{ kind: "external", check: { checker: { id: "file", version: "1" }, params: {}, schedule: { firstMs: 600_000 } } }]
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
    expect(one.wait.session).toEqual(owner.ref); expect(one.wait.scope.board).toBe(one.board.ref.id);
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
      await expect(registry.arm({ ...original.request, session: other.ref, arrangement: { ...original.request.arrangement, scope: { board: board.ref.id, node: "step", generation: 1 } } }, Date.now()))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await hostRows(f.runtime).get({ kind: "waits", id: original.row.id })).toEqual(before);
    } finally { registry.close(); }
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
