import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, type MemoryAuthority, type MemoryAuthorizationRequest, type MemoryPurgePreviewItem, type MemorySessionPurgeSelection, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance, type NodeRecoveryInspection, type NodeRecoveryMaintenance } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { storeSnapshot as bytes } from "./support/node-host.js";
const APP = { appId: "prologue.cold-purge-inspection", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" }, OTHER = { scope: "character" as const, owner: "historic.owner" };
const roots: string[] = [], runtimes = new Set<Runtime>(), handles: { close(): Promise<void> }[] = [];
afterEach(async () => { for (const handle of handles.splice(0)) await handle.close();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
// `revoke()` aborts every decision already handed out, as an App's manual revoke would.
async function ready(grant: { authorize?: (request: MemoryAuthorizationRequest) => boolean | Promise<boolean> } = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-cold-purge-")); roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
  const revocation = new AbortController();
  const authority: MemoryAuthority = { ...fixture.memoryAuthority, authorize: async request => ({ revoked: revocation.signal,
    allowed: (await fixture.memoryAuthority.authorize(request)).allowed && (await grant.authorize?.(request) ?? true) }) };
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: authority }); runtimes.add(runtime);
  const session = await runtime.sessions.create(), selected = { kind: "session" as const, sessionRef: session.ref, operationId: "original-parent" };
  const options = { storageRoot: root, app: APP, assertCurrent: () => {}, memory: { policy: fixture.config.memory,
    context: fixture.binding.context, authority, scopes: [OWNER, OTHER], purgeSelections: [selected] } };
  const bound = runtime.bindMemory({ ...fixture.binding.context, sessionRef: session.ref });
  const stop = async () => { await runtime.shutdown(); runtimes.delete(runtime); };
  return { root, runtime, host, session, selected, options, bound, stop, revoke: () => revocation.abort() };
}
async function reader(options: Parameters<typeof openNodeRecoveryInspection>[0]) {
  const value = await openNodeRecoveryInspection(options); handles.push(value); return value;
}
async function writer(options: Parameters<typeof openNodeRecoveryInspection>[0]) {
  const value = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [] }); handles.push(value); return value;
}
async function allPreview(handle: NodeRecoveryInspection, selection: MemorySessionPurgeSelection,
  kind: "memory" | "memory-candidate") {
  let cursor: string | undefined; const items: MemoryPurgePreviewItem[] = [];
  do { const page = await handle.previewMemoryPurge({ kind, selection, limit: 1, ...(cursor ? { cursor } : {}) });
    expect(page.outcome).toBe("completed"); items.push(...page.items); cursor = page.cursor; expect(page.exhausted).toBe(cursor === undefined); } while (cursor);
  return items;
}

describe("cold canonical Session selection and independent metadata coverage", () => {
  it.each(["active", "archived", "purged"] as const)("reads %s exact canonical bindings without writes or source-link expansion", async state => {
    let cold = false;
    // Cold, every Session deletion must carry the original parent decision.
    const f = await ready({ authorize: request => !cold || request.purgeSelection === undefined || request.purgeSelection.operationId === "original-parent" });
    const formal = await f.bound.memory.write({ ...OTHER, text: "Private selected", origin: "person", meta: { sessionRef: f.session.ref } });
    const candidate = await f.bound.candidates.propose({ ...OWNER, text: "Private candidate", origin: "person", meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "candidate" });
    const survivor = await f.runtime.memory.write({ ...OTHER, text: "Retain evidence", origin: "person", meta: { evidence: [{ kind: "session", ref: f.session.ref.id }] } });
    if (state === "archived") await f.session.archive();
    if (state === "purged") await f.session.purge(await f.session.previewPurge());
    await f.stop(); cold = true; const before = bytes(f.root), source = await reader(f.options);
    const selected = [...await allPreview(source, f.selected, "memory"), ...await allPreview(source, f.selected, "memory-candidate")];
    expect(selected.map(item => item.ref.id).sort()).toEqual([formal.ref.id, candidate.ref.id].sort());
    expect(JSON.stringify(selected)).not.toMatch(/Private|text|origin|evidence/);
    const maintenance = await writer(f.options);
    expect(bytes(f.root)).toEqual(before);
    for (const item of selected) await maintenance.purgeMemory({ ref: item.ref, identity: item.identity, expectedVersion: item.expectedVersion,
      operationId: `child-${item.ref.id}`, selection: f.selected });
    await maintenance.close(); await source.close();
    const reopened = await reader(f.options);
    for (const item of selected) expect(await reopened.inspectMemory({ ref: item.ref, identity: item.identity })).toEqual({ state: "cleared" });
    cold = false; expect(await reopened.inspectMemory({ ref: survivor.ref, identity: OTHER })).toMatchObject({ state: "present", target: { ref: survivor.ref, expectedVersion: 1 } });
    expect(await allPreview(reopened, f.selected, "memory")).toEqual([]);
  });

  it("purges a candidate whose acceptance was left unfinished", async () => {
    const f = await ready(), entry = await f.bound.candidates.propose({ ...OWNER, text: "Private pending decision", origin: "person",
      meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("Interrupted candidate completion");
      return commit(request);
    };
    await expect(f.bound.candidates.accept(entry.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("Interrupted candidate completion");
    f.host.storage.commit = commit; await f.stop(); const before = bytes(f.root), source = await reader(f.options);
    expect(await source.previewMemoryPurge({ kind: "memory-candidate", selection: f.selected }))
      .toMatchObject({ outcome: "completed", items: [{ ref: entry.ref }], issues: [] });
    const maintenance = await writer(f.options);
    // A half-made decision no longer blocks deletion of its candidate.
    await expect(maintenance.purgeMemory({ ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child", selection: f.selected }))
      .resolves.toEqual({ status: "purged" });
    expect(bytes(f.root)).not.toEqual(before);
  });

  it("intersects fixed selections and scopes even when the supplied authority allows everything", async () => {
    const f = await ready(), entry = await f.bound.memory.write({ ...OTHER, text: "Private other owner", origin: "person", meta: { sessionRef: f.session.ref } });
    await f.stop(); const before = bytes(f.root);
    const source = await reader({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER] } });
    await expect(source.previewMemoryPurge({ kind: "memory", selection: f.selected })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const maintenance = await writer({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER] } });
    await expect(maintenance.purgeMemory({ ref: entry.ref, identity: OTHER, expectedVersion: 1, operationId: "child", selection: f.selected })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("freezes opening selections and cannot reuse cursors under another decision", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "One", origin: "person" });
    await f.runtime.memory.write({ ...OWNER, text: "Two", origin: "person" }); await f.stop();
    const original = structuredClone(f.selected), source = await reader(f.options);
    f.selected.operationId = "changed-parent";
    await expect(source.previewMemoryPurge({ kind: "memory", selection: f.selected })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const first = await source.previewMemoryPurge({ kind: "memory", selection: original, limit: 1 }); expect(first.cursor).toBeDefined();
    await expect(source.previewMemoryPurge({ kind: "memory-candidate", selection: original, cursor: first.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(source.previewMemoryPurge({ kind: "memory", selection: original, ...OWNER } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("reopens only the durable original decision; a repeat is already-absent and nothing at the identity is not-found", async () => {
    let original: { ref: MemoryPurgePreviewItem["ref"]; expectedVersion: number } | undefined;
    const f = await ready({ authorize: request => request.purgeSelection === undefined || request.scopes.length === 0
      || request.refs?.[0]?.id === original?.ref.id && request.scopes.every(scope => scope.scope === OWNER.scope && scope.owner === OWNER.owner) });
    const entry = await f.bound.memory.write({ ...OWNER, text: "Selected", origin: "person", meta: { sessionRef: f.session.ref } }); original = { ref: entry.ref, expectedVersion: 1 };
    await f.stop(); const fixed = { ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child-original", selection: f.selected };
    const first = await writer(f.options); expect(await first.purgeMemory(fixed)).toEqual({ status: "purged" }); await first.close(); const before = bytes(f.root);
    const second = await writer(f.options); expect(await second.purgeMemory(fixed)).toEqual({ status: "already-absent" }); expect(bytes(f.root)).toEqual(before);
    for (const repeated of [{ ...fixed, expectedVersion: 2 }, { ...fixed, operationId: "new-child" }])
      expect(await second.purgeMemory(repeated)).toEqual({ status: "already-absent" });
    // A decision outside the handle's original selections is refused before any read.
    await expect(second.purgeMemory({ ...fixed, selection: { ...f.selected, operationId: "new-parent" } })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const other = await writer({ ...f.options, memory: { ...f.options.memory, authority: { authorize: async () => ({ allowed: true }) } } });
    await expect(other.purgeMemory({ ...fixed, ref: { ...entry.ref, id: "missing" } })).rejects.toMatchObject({ code: "STORAGE_NOT_FOUND" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("uses the canonical legacy binding without a Session or App Index and retains CAS", async () => {
    const f = await ready(), sessionRef = { kind: "session" as const, id: "missing-session", revision: 1 };
    const selection = { kind: "session" as const, sessionRef, operationId: "raw-original" };
    const row = { id: "legacy", ...OTHER, text: "Private legacy", origin: "person", tags: [], version: 4,
      tombstoned: false, meta: { kind: "convention", sessionRef }, createdAtMs: 1, updatedAtMs: 2 };
    await f.runtime.store.commit({ kind: "memories", id: "owner.character-historic.owner.legacy.v1", expectedVersion: 0,
      metadata: { scope: "owner.character-historic.owner", rowId: "legacy", version: 1, state: "active", shape: 1 },
      secureBody: new TextEncoder().encode(JSON.stringify(row)) });
    await f.stop(); const options = { ...f.options, memory: { ...f.options.memory, purgeSelections: [selection] } };
    const source = await reader(options), items = await allPreview(source, selection, "memory");
    expect(items).toMatchObject([{ ref: { id: "legacy" }, expectedVersion: 4, identity: OTHER, sessionRef }]);
    expect(await source.inspectSession({ ref: sessionRef })).toEqual({ state: "absent" });
    const maintenance = await writer(options), item = items[0]!;
    const fixed = { ref: item.ref, identity: OTHER, expectedVersion: 4, operationId: "raw-child", selection };
    const before = bytes(f.root);
    await expect(maintenance.purgeMemory({ ...fixed, expectedVersion: 3 })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(bytes(f.root)).toEqual(before); await maintenance.purgeMemory(fixed);
    expect(await source.inspectMemory({ ref: item.ref, identity: OTHER })).toEqual({ state: "cleared" });
  });

  it("a revoke right after the Session deletion decision stops it before any write, even for a cleared original", async () => {
    let revokeAfterDecision = false;
    const f = await ready({ authorize: request => { if (revokeAfterDecision && request.purgeSelection !== undefined) queueMicrotask(() => f.revoke()); return true; } });
    const entry = await f.bound.memory.write({ ...OWNER, text: "Selected", origin: "person", meta: { sessionRef: f.session.ref } });
    await f.bound.memory.purge(entry.ref, { expectedVersion: 1, operationId: "existing-clear" }); await f.stop();
    const maintenance = await writer(f.options);
    const before = bytes(f.root); revokeAfterDecision = true;
    await expect(maintenance.purgeMemory({ ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child", selection: f.selected }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["revoke", "cancel", "close"] as const)("does not deliver an empty page after %s during its decision", async action => {
    let armed = false, closed: Promise<void> | undefined;
    const abort = new AbortController(); let source: NodeRecoveryInspection;
    const f = await ready({ authorize: request => { if (armed && request.purgeSelection !== undefined) { armed = false;
      if (action === "revoke") f.revoke(); else if (action === "cancel") abort.abort(); else closed = source.close();
    } return true; } });
    await f.stop(); source = await reader(f.options); const before = bytes(f.root); armed = true;
    await expect(source.previewMemoryPurge({ kind: "memory-candidate", selection: f.selected, signal: abort.signal })).rejects.toMatchObject({ code: ["cancel", "close"].includes(action) ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    await closed; expect(bytes(f.root)).toEqual(before);
  });
});
