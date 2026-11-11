import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, createRegistryStore, createWaitRegistry, type HeldWait, type Runtime, type Session, type PurgePreview, type MemoryAuthority } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance, type NodeRecoveryInspection, type NodeRecoveryMaintenance } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.session-wait-purge", appVersion: "1.0.0" };
const BODY = "private original wait reason";
const roots: string[] = [], runtimes = new Set<Runtime>(), handles = new Set<NodeRecoveryInspection | NodeRecoveryMaintenance>();
afterEach(async () => {
  vi.restoreAllMocks();
  for (const handle of handles) await handle.close(); handles.clear();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function barrier() {
  let enter!: () => void, release!: () => void;
  return { entered: new Promise<void>(resolve => { enter = resolve; }), held: new Promise<void>(resolve => { release = resolve; }), enter: () => enter(), release: () => release() };
}
async function fixture(extra: Partial<Parameters<typeof createRuntime>[0]> = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-wait-purge-")); roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const memory = memoryFixture(APP.appId, [], ["read", "manage-read", "delete"]);
  const authority: MemoryAuthority = { ...memory.memoryAuthority, authorizeAdoption: async () => true };
  const runtime = await createRuntime({ app: APP, host, config: memory.config, memoryAuthority: authority, ...extra }); runtimes.add(runtime);
  const options = { storageRoot: root, app: APP, assertCurrent: () => {}, memory: { policy: memory.config.memory, context: memory.binding.context, authority, scopes: [] } };
  return { root, host, runtime, options, async stop() { await runtime.shutdown(); runtimes.delete(runtime); } };
}
async function waiting(runtime: Runtime, session?: Session, external = false, submit?: (request: Parameters<typeof runtime.waits.arm>[0]) => ReturnType<typeof runtime.waits.arm>) {
  const owner = session ?? await runtime.sessions.create(), other = await runtime.sessions.create();
  const board = await runtime.boards.admit({ nodes: [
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
  const armed = await (submit === undefined ? runtime.waits.arm(request, Date.now()) : submit(request));
  expect(armed.wait.state).toBe("waiting");
  await runtime.boards.transition({ ref: board.ref, nodeId: "waiter", to: "waiting" });
  const row = (await runtime.store.list({ kind: "waits" })).records.find(item => item.metadata.rowId === armed.wait.ref.id);
  expect(row?.hasSecureBody).toBe(true);
  return { owner, board, wait: armed.wait, request, row: row!, preview: await owner.previewPurge() };
}
async function reader(options: Parameters<typeof openNodeRecoveryInspection>[0]) { const handle = await openNodeRecoveryInspection(options); handles.add(handle); return handle; }
async function writer(options: Parameters<typeof openNodeRecoveryInspection>[0], preview: PurgePreview) {
  const handle = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [preview] }); handles.add(handle); return handle;
}
async function legacyComplete(runtime: Runtime, preview: PurgePreview) {
  for (const phase of ["cleaning", "complete"] as const) {
    const row = (await runtime.store.get({ kind: "sessions", id: preview.sessionRef.id }))!;
    await runtime.store.commit({ kind: "sessions", id: row.id, expectedVersion: row.version, metadata: { state: "purged", purge: { preview, phase } } });
  }
}

describe("Session purge owns real wait retention and late dispatch", () => {
  it("clears terminal wait bodies and live views, preserves archived neighbors across reopen", async () => {
    const f = await fixture(), first = await waiting(f.runtime), neighbor = await waiting(f.runtime);
    await f.runtime.waits.cancel(first.wait.ref.id, Date.now(), "private terminal note");
    await neighbor.owner.archive();
    await first.owner.purge(first.preview);
    expect(f.runtime.waits.get(first.wait.ref.id)).toBeUndefined();
    expect(await f.runtime.store.get({ kind: "waits", id: first.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    expect(f.runtime.waits.get(neighbor.wait.ref.id)?.reason).toBe(BODY);
    await f.stop();
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
    expect(runtime.waits.list({ session: first.owner.ref.id })).toEqual([]);
    expect(runtime.waits.get(neighbor.wait.ref.id)?.reason).toBe(BODY);
    expect(await runtime.sessions.open(first.owner.ref)).toBeUndefined();
  });

  it("inspects body-free original IDs before old complete retention, and never auto-dispatches its continuation", async () => {
    const f = await fixture(), one = await waiting(f.runtime);
    await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now());
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("eligible");
    await legacyComplete(f.runtime, one.preview); await f.stop();
    let starts = 0;
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: f.root }), collaborationHost: {
      admitDispatch: async () => ({ admit: true }), startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; },
    } }); runtimes.add(runtime);
    expect(starts).toBe(0); expect(runtime.waits.get(one.wait.ref.id)).toBeUndefined();
    expect((await runtime.store.get({ kind: "waits", id: one.row.id }))?.hasSecureBody).toBe(true);
    await runtime.shutdown(); runtimes.delete(runtime);
    const source = await reader(f.options), page = await source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview, limit: 1 });
    expect(page).toEqual({ waits: [one.wait.ref], exhausted: true }); expect(JSON.stringify(page)).not.toContain(BODY);
    await source.close();
    const maintenance = await writer(f.options, one.preview);
    const receipt = { state: "purged", preview: one.preview, version: one.preview.atVersion + 2 };
    expect(await maintenance.purgeSession({ ref: one.owner.ref })).toEqual(receipt);
    expect(await maintenance.purgeSession({ ref: one.owner.ref })).toEqual(receipt);
    await maintenance.close();
    const proof = await reader(f.options);
    expect(await proof.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).toEqual({ waits: [], exhausted: true });
  });

  it("uses the global cursor only as scan continuation, rejects wrong preview and App, and copies input before await", async () => {
    const f = await fixture(), one = await waiting(f.runtime), other = await waiting(f.runtime); await f.stop();
    const source = await reader(f.options); const found: string[] = []; let cursor: string | undefined;
    do {
      const submitted = { ref: { ...one.owner.ref }, preview: structuredClone(one.preview), limit: 1, ...(cursor === undefined ? {} : { cursor }) };
      const promise = source.inspectSessionWaits(submitted); submitted.ref.id = other.owner.ref.id; Reflect.set(submitted.preview, "atVersion", 99);
      const page = await promise; found.push(...page.waits.map(ref => ref.id)); cursor = page.cursor;
    } while (cursor !== undefined);
    expect(found).toEqual([one.wait.ref.id]);
    await expect(source.inspectSessionWaits({ ref: other.owner.ref, preview: one.preview })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(source.inspectSessionWaits({ ref: one.owner.ref, preview: { ...one.preview, resources: 99 } })).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
    const foreign = await reader({ ...f.options, app: { ...APP, appId: "prologue.other" } });
    await expect(foreign.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
  });

  it.each(["body-id", "body-session", "header-scope"] as const)("rejects %s corruption without clearing the original wait; original decision retries after repair", async fault => {
    const f = await fixture(), one = await waiting(f.runtime);
    const original = (await f.runtime.store.get({ kind: "waits", id: one.row.id }))!, bytes = await f.runtime.store.readSecure({ kind: "waits", id: one.row.id });
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (fault === "body-id") body.id = "unrelated-wait";
    if (fault === "body-session") body.session = { kind: "session", id: one.owner.ref.id, revision: 2 };
    await f.runtime.store.commit({ kind: "waits", id: original.id, expectedVersion: original.version,
      metadata: { ...original.metadata, ...(fault === "header-scope" ? { scope: "project.unknown" } : {}) }, secureBody: new TextEncoder().encode(JSON.stringify(body)) });
    await expect(one.owner.purge(one.preview)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    const still = (await f.runtime.store.get({ kind: "waits", id: original.id }))!;
    expect(still.hasSecureBody).toBe(true); expect(still.tombstoned).toBe(false);
    await f.runtime.store.commit({ kind: "waits", id: original.id, expectedVersion: still.version, metadata: original.metadata, secureBody: bytes });
    await one.owner.purge(one.preview);
    expect(await f.runtime.store.get({ kind: "waits", id: original.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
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
    const maintenance = await writer(f.options, one.preview);
    expect(await maintenance.purgeSession({ ref: one.owner.ref })).toMatchObject({ version: one.preview.atVersion + 2 });
    await maintenance.close();
    const source = await reader(f.options);
    expect((await source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).waits).toEqual([]);
  });

  it("wait page final authorization detects a real concurrent wait change", async () => {
    const f = await fixture(), one = await waiting(f.runtime); let armed = false, calls = 0;
    const authority = { ...f.options.memory.authority, authorizeAdoption: async () => {
      if (armed && ++calls === 2) await f.runtime.waits.cancel(one.wait.ref.id, Date.now()); return true;
    } };
    const source = await reader({ ...f.options, memory: { ...f.options.memory, authority } }); armed = true;
    await expect(source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(f.runtime.waits.get(one.wait.ref.id)?.state).toBe("cancelled");
  });

  it("revocation/cancellation prevent publication and deletion, close failure retries the same original key", async () => {
    const f = await fixture(), one = await waiting(f.runtime); await f.stop(); let current = true;
    const options = { ...f.options, assertCurrent: () => { if (!current) throw new Error("revoked"); } };
    const source = await reader(options), maintenance = await writer(options, one.preview);
    const signal = AbortSignal.abort();
    await expect(source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview, signal })).rejects.toMatchObject({ code: "CANCELLED" });
    await expect(maintenance.purgeSession({ ref: one.owner.ref, signal })).rejects.toMatchObject({ code: "CANCELLED" });
    current = false;
    await expect(source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).rejects.toThrow("revoked");
    await expect(maintenance.purgeSession({ ref: one.owner.ref })).rejects.toThrow("revoked");
    current = true; expect((await source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).waits).toEqual([one.wait.ref]);
    const original = Buffer.prototype.fill; let key: Buffer | undefined, disposals = 0;
    const fault = vi.spyOn(Buffer.prototype, "fill").mockImplementation(function(this: Buffer, ...args: unknown[]) {
      if (args[0] === 0 && this.byteLength === 32) { disposals++; if (key === undefined) { key = this; throw new Error("key close failed"); } expect(this).toBe(key); }
      return Reflect.apply(original, this, args);
    });
    try { await expect(source.close()).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" }); await source.close(); await source.close(); expect(disposals).toBe(2); expect(key?.every(byte => byte === 0)).toBe(true); }
    finally { fault.mockRestore(); }
    await expect(source.inspectSessionWaits({ ref: one.owner.ref, preview: one.preview })).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  });

  it("purge does not wait for an in-flight checker and late results cannot write wait or board", async () => {
    const gate = barrier(); let calls = 0;
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }),
      check: async (_request, signal) => { calls++; await readFile(join(f.root, "ready.txt"), "utf8"); gate.enter(); await gate.held; expect(signal.aborted).toBe(true); return { status: "satisfied" }; } } });
    writeFileSync(join(f.root, "ready.txt"), "READY"); const one = await waiting(f.runtime, undefined, true);
    const checking = f.runtime.waits.runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 }); await gate.entered;
    await one.owner.purge(one.preview); const board = f.runtime.boards.get(one.board.ref);
    gate.release(); await checking;
    await f.runtime.waits.runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 });
    expect(calls).toBe(1); expect(f.runtime.boards.get(one.board.ref)).toEqual(board);
    expect(await f.runtime.store.get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it("a checker waiting for the clock cannot dispatch after purge", async () => {
    let calls = 0;
    const f = await fixture({ conditionCheckers: { describe: () => ({ readOnly: true, checkParams: () => undefined }), check: async () => { calls++; return { status: "pending" }; } } });
    const one = await waiting(f.runtime, undefined, true), gate = barrier(), clock = f.host.readClock.bind(f.host); let hold = true;
    f.host.readClock = async () => { if (hold) { hold = false; gate.enter(); await gate.held; } return clock(); };
    const checking = f.runtime.waits.runCheck({ wait: one.wait.ref.id, generation: 1, dueAtMs: Date.now() + 600_001 });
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
      await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now()); await gate.entered;
      if (ending === "purge") await one.owner.purge(one.preview); else await f.stop();
      gate.release();
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      expect(starts).toBe(0); expect(f.runtime.delivery.list({ to: one.owner.ref })).toEqual([]);
      await f.stop();
      const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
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
      if (state === "cancelled" && event.type === "sent") f.runtime.delivery.cancel(event.envelope.ref, undefined, Date.now());
    });
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~envelopes")) {
        if (purged) lateWrites++;
        if (hold) { hold = false; gate.enter(); await gate.held; }
      }
      return commit(request);
    };
    try {
      await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now()); await gate.entered;
      let finished = false;
      const purge = one.owner.purge(one.preview).then(() => { purged = true; finished = true; });
      // Real Node storage is synchronous beneath its Promise API. Let all runnable microtasks finish;
      // only the held envelope commit may keep the Session lane occupied.
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(finished).toBe(false);
      expect((await f.runtime.store.get({ kind: "sessions", id: one.owner.ref.id }))?.metadata.state).toBe("active");
      gate.release(); await purge;
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      const rows = (await f.runtime.store.list({ kind: "envelopes" })).records;
      expect(rows).toHaveLength(1); expect(lateWrites).toBe(0); expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe(state);
      await f.stop();
      const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: f.root }) }); runtimes.add(runtime);
      expect(await runtime.sessions.open(one.owner.ref)).toBeUndefined();
      expect((await runtime.store.list({ kind: "envelopes" })).records).toEqual(rows);
    } finally { gate.release(); unsubscribe(); }
  });

  it("does not complete or rewrite delivery after injection awaited across purge", async () => {
    const f = await fixture(), one = await waiting(f.runtime), gate = barrier(), open = f.runtime.sessions.open.bind(f.runtime.sessions);
    const intercepted = vi.spyOn(f.runtime.sessions, "open").mockImplementation(async ref => {
      const session = await open(ref);
      if (session?.ref.id === one.owner.ref.id) {
        const accept = session.acceptInjected.bind(session);
        vi.spyOn(session, "acceptInjected").mockImplementation(async input => { const receipt = await accept(input); gate.enter(); await gate.held; return receipt; });
      }
      return session;
    });
    try {
      await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now()); await gate.entered;
      const preview = await one.owner.previewPurge(); await one.owner.purge(preview);
      const rows = (await f.runtime.store.list({ kind: "envelopes" })).records;
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("accepted");
      gate.release();
      await vi.waitFor(() => expect(f.runtime.ledgerFailures.some(row => row.kind === "continuation-failed" && row.detail?.startsWith("continuation-push:"))).toBe(true));
      expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("accepted");
      expect((await f.runtime.store.list({ kind: "envelopes" })).records).toEqual(rows);
      expect((await f.runtime.store.get({ kind: "sessions", id: one.owner.ref.id }))?.hasSecureBody).toBe(false);
    } finally { gate.release(); intercepted.mockRestore(); }
  });

  it("does not dispatch a continuation when its real envelope commit fails before injection", async () => {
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
    await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now());
    await vi.waitFor(() => expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state === "blocked" ||
      f.runtime.ledgerFailures.some(row => row.detail === `continuation-push: ${original.message}`)).toBe(true));
    expect(failed).toBe(true); expect(starts).toBe(0);
    expect(await one.owner.pendingInjections()).toEqual([]);
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("eligible");
    expect(f.runtime.ledgerFailures).toEqual([expect.objectContaining({ kind: "continuation-failed", detail: `continuation-push: ${original.message}` })]);
    expect(f.runtime.ledgerFailures[0]?.code).toBeUndefined();
    // send and markDelivered were already queued by the original Delivery owner. Keep its real outcome for reconciliation.
    expect((await f.runtime.store.list({ kind: "envelopes" })).records).toHaveLength(1);
    expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("delivered");
    const held = f.runtime.boards.get(one.board.ref).nodes[0]!.continuation!, writesBeforeRetry = envelopeWrites;
    await f.runtime.boards.claimContinuation({ ref: one.board.ref, nodeId: "waiter", revision: held.revision, claim: { mode: "start" } });
    await f.runtime.boards.releaseContinuation({ ref: one.board.ref, nodeId: "waiter", revision: held.revision + 1, to: "eligible" });
    await vi.waitFor(() => expect(f.runtime.ledgerFailures.filter(row => row.detail === `continuation-push: ${original.message}`)).toHaveLength(2));
    expect(envelopeWrites).toBe(writesBeforeRetry); expect(starts).toBe(0);
    expect(await one.owner.pendingInjections()).toEqual([]);
    expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation).toMatchObject({ state: "eligible", requestKey: held.requestKey });
  });

  it("delivers live continuation material and lets the App callback reenter its Session", async () => {
    let starts = 0;
    const f = await fixture({ collaborationHost: { admitDispatch: async () => ({ admit: true }), startContinuation: async input => {
      starts++;
      const session = (await f.runtime.sessions.open(input.continuation.target.session))!;
      expect((await session.pendingInjections())[0]?.text).toContain(BODY);
      await session.appendEntry({ key: "callback", data: { ok: true } });
      return { refused: { code: "NO_MODEL" } };
    } } });
    const one = await waiting(f.runtime);
    await f.runtime.waits.continueEarly(one.wait.ref.id, Date.now());
    await vi.waitFor(() => expect(f.runtime.boards.get(one.board.ref).nodes[0]?.continuation?.state).toBe("blocked"));
    expect(starts).toBe(1); expect((await one.owner.entries()).some(entry => entry.key === "callback")).toBe(true);
    expect(f.runtime.delivery.list({ to: one.owner.ref })[0]?.state).toBe("completed");
  });

  it("rejects an invalid exact Run identity before arming the real board", async () => {
    const f = await fixture();
    const one = await waiting(f.runtime, undefined, false, async request => {
      await expect(f.runtime.waits.arm({ ...request, run: { kind: "run", id: "invalid-revision", revision: 2 } }, Date.now()))
        .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
      expect((await f.runtime.store.list({ kind: "waits" })).records).toEqual([]);
      return f.runtime.waits.arm(request, Date.now());
    });
    expect(one.wait.state).toBe("waiting");
  });

  it("isolates caller-owned wait identity and arrangement before its first storage await", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create();
    const one = await waiting(f.runtime, owner, false, request => {
      const pending = f.runtime.waits.arm(request, Date.now());
      Reflect.set(request.session, "id", "caller-replaced-owner"); Reflect.set(request.arrangement.scope, "board", "caller-replaced-board");
      return pending;
    });
    expect(one.wait.session).toEqual(owner.ref); expect(one.wait.scope.board).toBe(one.board.ref.id);
    await owner.purge(one.preview);
    expect(await f.runtime.store.get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
  });

  it("does not dispatch an eligible continuation whose canonical Session never existed", async () => {
    const f = await fixture(), missing = { kind: "session" as const, id: "never-created", revision: 1 };
    const board = await f.runtime.boards.admit({ nodes: [{ id: "step", title: "step", dependsOn: [], onFailure: "block-for-human", assignee: missing }] });
    const wait = { kind: "wait" as const, id: "missing-session-wait", revision: 1 };
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "running" });
    await f.runtime.boards.armWait({ ref: board.ref, scope: { node: "step", generation: 1 }, wait, target: missing, auto: true });
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "waiting" });
    await f.runtime.boards.settleWait({ ref: board.ref, nodeId: "step", wait, outcome: "satisfied", onFailure: "block" }); await f.stop();
    let starts = 0;
    const runtime = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: f.root }), collaborationHost: {
      admitDispatch: async () => ({ admit: true }), startContinuation: async () => { starts++; return { refused: { code: "NO_MODEL" } }; },
    } }); runtimes.add(runtime);
    expect(starts).toBe(0); expect(await runtime.sessions.open(missing)).toBeUndefined();
    expect(runtime.boards.get(board.ref).nodes[0]?.continuation?.state).toBe("eligible");
  });

  it.each(["present", "cleared"] as const)("the original Registry refuses a new wait reusing a %s identity", async state => {
    const f = await fixture(), original = await waiting(f.runtime), other = await f.runtime.sessions.create();
    if (state === "cleared") await original.owner.purge(original.preview);
    const before = await f.runtime.store.get({ kind: "waits", id: original.row.id });
    const board = await f.runtime.boards.admit({ nodes: [{ id: "step", title: "step", dependsOn: [], onFailure: "block-for-human", assignee: other.ref }] });
    await f.runtime.boards.transition({ ref: board.ref, nodeId: "step", to: "running" });
    const registry = createWaitRegistry({ newId: () => original.wait.ref.id, now: async () => Date.now(),
      store: createRegistryStore<Omit<HeldWait, "ref"> & { readonly id: string }>({ store: f.runtime.store, kind: "waits" }),
      board: { arm: input => f.runtime.boards.armWait({ ref: board.ref, scope: input.scope, wait: input.wait, target: input.target, auto: input.auto }),
        settle: input => f.runtime.boards.settleWait({ ref: board.ref, nodeId: input.node, wait: input.wait, outcome: input.outcome, onFailure: input.onFailure }), cancelStep: async () => undefined },
      sources: { command: () => undefined, commandOutput: async () => undefined, envelope: () => undefined, replyTo: () => undefined,
        pending: () => undefined, node: (id, node) => f.runtime.boards.get({ kind: "task-board", id, revision: 1 }).nodes.find(one => one.id === node), holds: () => true },
    });
    try {
      await expect(registry.arm({ ...original.request, session: other.ref, arrangement: { ...original.request.arrangement, scope: { board: board.ref.id, node: "step", generation: 1 } } }, Date.now()))
        .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
      expect(await f.runtime.store.get({ kind: "waits", id: original.row.id })).toEqual(before);
    } finally { registry.close(); }
  });

  it("published wait identity is immutable and ephemeral Sessions retain only their own process lifetime", async () => {
    const f = await fixture(), owner = await f.runtime.sessions.create({ ephemeral: true }), one = await waiting(f.runtime, owner);
    expect(Reflect.set(one.wait.session, "id", "different-owner")).toBe(false);
    expect(Reflect.set(f.runtime.waits.get(one.wait.ref.id)!.session, "id", "different-owner")).toBe(false);
    await owner.purge(one.preview);
    expect(f.runtime.waits.get(one.wait.ref.id)).toBeUndefined();
    expect(await f.runtime.store.get({ kind: "waits", id: one.row.id })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    await expect(f.runtime.waits.arm(one.request, Date.now())).rejects.toMatchObject({ code: "SESSION_NOT_ACTIVE" });
  });
});
