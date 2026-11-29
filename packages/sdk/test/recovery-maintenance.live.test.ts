import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { createPrologueError, createRuntime, type MemoryAuthority, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance,
  type NodeRecoveryMaintenance, type NodeRecoveryMaintenanceInput } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { storeSnapshot as bytes } from "./support/node-host.js";

const APP = { appId: "prologue.recovery-maintenance", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" };
const roots: string[] = [], runtimes = new Set<Runtime>(), writers = new Set<NodeRecoveryMaintenance>();
afterEach(async () => {
  for (const writer of writers) await writer.close(); writers.clear();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function directory() { const root = mkdtempSync(join(tmpdir(), "prologue-maintenance-")); roots.push(root); return root; }
async function ready() {
  const root = directory(), host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const authority: MemoryAuthority = { ...fixture.memoryAuthority,
    authorizeAdoption: async request => request.appId === APP.appId
      && request.scopes.every(one => one.scope === OWNER.scope && one.owner === OWNER.owner),
    authorizePurgeInspection: async () => true,
    assertPurgeInspectionCurrent: () => {} };
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: authority }); runtimes.add(runtime);
  const options: NodeRecoveryMaintenanceInput = { storageRoot: root, app: APP, sessionPurges: [], assertCurrent: () => {},
    memory: { policy: fixture.config.memory, context: fixture.binding.context, authority, scopes: [OWNER] } };
  return { root, host, runtime, options, async stop() { await runtime.shutdown(); runtimes.delete(runtime); } };
}
async function open(input: NodeRecoveryMaintenanceInput) { const writer = await openNodeRecoveryMaintenance(input); writers.add(writer); return writer; }
function barrier() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  return { enter, release, entered, held };
}

describe("Node recovery maintenance uses only the selected original owners", () => {
  it("does not activate an unselected dispatch or expired queue during open, selected purges or close", async () => {
    const f = await ready(), retained = await f.runtime.sessions.create(), selected = await f.runtime.sessions.create();
    await retained.appendEntry({ key: "retain", data: "Original unselected Session" });
    await selected.appendEntry({ key: "remove", data: "Selected private data" });
    let board = await f.runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
      { id: "unselected", title: "Retained work", dependsOn: [], onFailure: "block-for-human", assignee: retained.ref },
    ] });
    board = await f.runtime.boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "unselected",
      attempt: { session: retained.ref, requestKey: "retain-dispatch" }, atMs: Date.now() });
    const queued = await f.runtime.queue.enqueue({ key: "retained-future", sessionRef: retained.ref,
      work: { kind: "unselected-work", payload: { original: "Retained queue payload" } }, dueAtMs: Date.now() + 200, maxAttempts: 1 });
    expect(board.nodes[0]!.attempts[0]!.state).toBe("dispatching"); expect(queued.state).toBe("queued");
    const formal = await f.runtime.memory.write({ ...OWNER, text: "Delete formal", origin: "person" });
    const candidate = await f.runtime.memoryCandidates.propose({ ...OWNER, text: "Delete candidate", origin: "person" }, { expectedVersion: 0, operationId: "propose" });
    const preview = await selected.previewPurge(); await f.stop();
    const before = bytes(f.root); await delay(Math.max(0, queued.dueAtMs - Date.now()) + 20); expect(bytes(f.root)).toEqual(before);
    const writer = await open({ ...f.options, sessionPurges: [preview] }); expect(bytes(f.root)).toEqual(before);
    await writer.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "formal-remove" });
    await writer.purgeMemory({ ref: candidate.ref, identity: OWNER, expectedVersion: 1, operationId: "candidate-remove" });
    expect(await writer.purgeSession({ ref: selected.ref })).toMatchObject({ state: "purged", preview });
    await writer.close();
    const after = bytes(f.root), selectedIds = [formal.ref.id, candidate.ref.id, selected.ref.id];
    const unselected = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([path]) => !selectedIds.some(id => path.includes(id))));
    expect(unselected(after)).toEqual(unselected(before));
    const inspection = await openNodeRecoveryInspection(f.options);
    try { expect(await inspection.inspectMemory({ ref: formal.ref, identity: OWNER })).toEqual({ state: "cleared" });
      expect(await inspection.inspectMemory({ ref: candidate.ref, identity: OWNER })).toEqual({ state: "cleared" });
      expect(await inspection.inspectSession({ ref: retained.ref })).toMatchObject({ state: "present" });
      expect(await inspection.inspectSession({ ref: selected.ref })).toMatchObject({ state: "purged", termination: { phase: "complete", preview } });
    } finally { await inspection.close(); }
    const reopened = await open({ ...f.options, sessionPurges: [preview] });
    expect(await reopened.purgeSession({ ref: selected.ref })).toMatchObject({ state: "purged", preview });
    await reopened.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "formal-remove" });
    await reopened.close(); expect(bytes(f.root)).toEqual(after);
  });

  it("keeps purge coverage and cleanup on the same bounded owners without ordinary startup", async () => {
    const f = await ready(), session = await f.runtime.sessions.create();
    const memory = f.runtime.bindMemory({ ...f.options.memory.context, sessionRef: session.ref });
    const formal = await memory.memory.write({ ...OWNER, text: "Bound original", origin: "person", meta: { sessionRef: session.ref } });
    const preview = await session.previewPurge(); await f.stop(); const writer = await open({ ...f.options, sessionPurges: [preview] });
    let cursor: string | undefined;
    do { const page = await writer.verifyPurgeCoverage({ operationId: "coverage-bound", knownScopes: [OWNER], ...(cursor === undefined ? {} : { cursor }) });
      expect(page.status).toBe("covered"); cursor = page.cursor;
    } while (cursor);
    await writer.purgeSession({ ref: session.ref });
    await writer.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "cleanup" });
  });

  it("requires independently fixed Session decisions and retains the original target version", async () => {
    const f = await ready(), session = await f.runtime.sessions.create(), preview = await session.previewPurge();
    await session.archive(); await f.stop(); const before = bytes(f.root);
    const denied = await open(f.options);
    await expect(denied.purgeSession({ ref: session.ref })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(open({ ...f.options, sessionPurges: [preview, { ...preview, atVersion: preview.atVersion + 1 }] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const stale = await open({ ...f.options, sessionPurges: [preview] });
    await expect(stale.purgeSession({ ref: session.ref })).rejects.toMatchObject({ code: "SESSION_PURGE_PREVIEW_STALE" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("rejects stale Memory versions without altering the target; an absent target is already done", async () => {
    const f = await ready(), formal = await f.runtime.memory.write({ ...OWNER, text: "Version one", origin: "person" });
    await f.runtime.memory.update(formal.ref, { text: "Version two" }, { expectedVersion: 1, operationId: "update" }); await f.stop();
    const before = bytes(f.root), writer = await open(f.options);
    await expect(writer.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "stale" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(await writer.purgeMemory({ ref: { ...formal.ref, id: "missing" }, identity: OWNER, expectedVersion: 1, operationId: "missing" })).toEqual({ status: "already-absent" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("continues an interrupted Session's original purge decision without a Runtime reopen", async () => {
    const f = await ready(), session = await f.runtime.sessions.create(); await session.appendEntry({ key: "x", data: "Original private data" });
    const preview = await session.previewPurge(), purge = f.host.storage.purge.bind(f.host.storage);
    f.host.storage.purge = async () => { throw new Error("interrupted cleanup"); };
    await expect(session.purge(preview)).rejects.toThrow("interrupted cleanup"); f.host.storage.purge = purge; await f.stop();
    const reader = await openNodeRecoveryInspection(f.options);
    try { expect(await reader.inspectSession({ ref: session.ref })).toMatchObject({ state: "purged", termination: { phase: "cleaning", preview } }); }
    finally { await reader.close(); }
    const writer = await open({ ...f.options, sessionPurges: [preview] });
    expect(await writer.purgeSession({ ref: session.ref })).toEqual({ state: "purged", preview, version: preview.atVersion + 2 });
    await writer.close(); const after = bytes(f.root), again = await open({ ...f.options, sessionPurges: [preview] });
    await again.purgeSession({ ref: session.ref }); await again.close(); expect(bytes(f.root)).toEqual(after);
  });

  it("never creates a key while opening an existing target", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    const copy = directory(); cpSync(f.root, copy, { recursive: true }); rmSync(join(copy, "storage.key")); const copyBefore = bytes(copy);
    await expect(open({ ...f.options, storageRoot: copy })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(bytes(copy)).toEqual(copyBefore);
  });

  it("rejects an unknown registry identity instead of filtering it into a complete purge", async () => {
    const f = await ready(), formal = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" });
    const key = { kind: "memories", id: `owner.project-${OWNER.owner}.${formal.ref.id}.v1` };
    const record = (await f.runtime.store.get(key))!, secureBody = await f.runtime.store.readSecure(key), { scope: _scope, ...metadata } = record.metadata;
    await f.runtime.store.commit({ ...key, expectedVersion: record.version, metadata, secureBody }); await f.stop();
    const before = bytes(f.root), writer = await open(f.options);
    expect(await writer.verifyPurgeCoverage({ operationId: "coverage-bad", knownScopes: [OWNER] })).toMatchObject({ status: "needs-reconcile" });
    await expect(writer.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "remove" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("does not repair or delete an actual unfinished candidate acceptance", async () => {
    const f = await ready(), candidate = await f.runtime.memoryCandidates.propose({ ...OWNER, text: "Original candidate", origin: "person" }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("interrupted candidate completion");
      return commit(request);
    };
    await expect(f.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("interrupted candidate completion");
    f.host.storage.commit = commit;
    const original = f.runtime.bindMemory(f.options.memory.context), beforeOriginal = bytes(f.root);
    expect(await original.previewPurge({ kind: "memory-candidate", ...OWNER })).toMatchObject({ outcome: "partial", items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
    expect(bytes(f.root)).toEqual(beforeOriginal);
    await f.stop(); const before = bytes(f.root), writer = await open(f.options);
    await expect(writer.purgeMemory({ ref: candidate.ref, identity: OWNER, expectedVersion: 1, operationId: "remove" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await writer.close(); expect(bytes(f.root)).toEqual(before);
  });

  it.each(["cancel", "revoke", "close"] as const)("honors %s after a permission wait before dispatch", async action => {
    const f = await ready(), formal = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    const gate = barrier(), abort = new AbortController(); let held = false, authorized = true;
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorize: async requests => {
      if (held && requests.some(one => one.action === "delete")) { gate.enter(); await gate.held; } return true;
    } };
    const writer = await open({ ...f.options, memory: { ...f.options.memory, authority }, assertCurrent: () => {
      if (!authorized) throw createPrologueError("MEMORY_SCOPE_DENIED", "App maintenance was revoked.");
    } });
    const before = bytes(f.root); held = true;
    const operation = writer.purgeMemory({ ref: formal.ref, identity: OWNER, expectedVersion: 1, operationId: "remove", signal: abort.signal });
    await gate.entered; let closed: Promise<void> | undefined;
    if (action === "cancel") abort.abort(); if (action === "revoke") authorized = false; if (action === "close") closed = writer.close();
    gate.release(); await expect(operation).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : "CANCELLED" });
    if (closed) { await closed; await expect(writer.verifyPurgeCoverage({ operationId: "after-close", knownScopes: [OWNER] })).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" }); }
    expect(bytes(f.root)).toEqual(before);
  });

  it("rejects asynchronous App barriers before opening or changing the store", async () => {
    const f = await ready(); await f.runtime.sessions.create(); await f.stop(); const before = bytes(f.root);
    await expect(open({ ...f.options, assertCurrent: async () => {} })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });
});
