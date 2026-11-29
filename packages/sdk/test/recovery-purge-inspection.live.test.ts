import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryAuthority, type MemoryPurgePreviewItem, type MemorySessionPurgeSelection, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, openNodeRecoveryMaintenance, type NodeRecoveryInspection, type NodeRecoveryMaintenance } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
const APP = { appId: "prologue.cold-purge-inspection", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" }, OTHER = { scope: "character" as const, owner: "historic.owner" };
const roots: string[] = [], runtimes = new Set<Runtime>(), handles: { close(): Promise<void> }[] = [];
afterEach(async () => { for (const handle of handles.splice(0)) await handle.close();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function bytes(root: string) {
  const result: Record<string, string> = {};
  const visit = (path: string) => { for (const entry of readdirSync(path, { withFileTypes: true })) {
    const next = join(path, entry.name); if (entry.isDirectory()) visit(next); else result[relative(root, next)] = readFileSync(next).toString("base64");
  } }; visit(root); return result;
}
async function ready(overrides: Partial<MemoryAuthority> = {}) {
  const root = mkdtempSync(join(tmpdir(), "prologue-cold-purge-")); roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
  const authority: MemoryAuthority = { ...fixture.memoryAuthority, authorizeAdoption: async () => true,
    authorizePurgeInspection: async () => true, assertPurgeInspectionCurrent: () => {}, ...overrides };
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: authority }); runtimes.add(runtime);
  const session = await runtime.sessions.create(), selected = { kind: "session" as const, sessionRef: session.ref, operationId: "original-parent" };
  const options = { storageRoot: root, app: APP, assertCurrent: () => {}, memory: { policy: fixture.config.memory,
    context: fixture.binding.context, authority, scopes: [OWNER, OTHER], purgeSelections: [selected] } };
  const bound = runtime.bindMemory({ ...fixture.binding.context, sessionRef: session.ref });
  const stop = async () => { await runtime.shutdown(); runtimes.delete(runtime); };
  return { root, runtime, host, session, selected, options, bound, stop };
}
async function reader(options: Parameters<typeof openNodeRecoveryInspection>[0]) {
  const value = await openNodeRecoveryInspection(options); handles.push(value); return value;
}
async function writer(options: Parameters<typeof openNodeRecoveryInspection>[0]) {
  const value = await openNodeRecoveryMaintenance({ ...options, sessionPurges: [] }); handles.push(value); return value;
}
const denied = () => { throw createPrologueError("MEMORY_SCOPE_DENIED", "The original inspection grant was revoked."); };
async function allCoverage(handle: NodeRecoveryInspection | NodeRecoveryMaintenance, knownScopes = [OWNER, OTHER]) {
  let cursor: string | undefined; const pages = [];
  do { const page = await handle.verifyPurgeCoverage({ operationId: "parent", knownScopes, limit: 1, ...(cursor ? { cursor } : {}) });
    pages.push(page); cursor = page.cursor; expect(page.exhausted).toBe(cursor === undefined); } while (cursor);
  return pages;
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
    const f = await ready({ authorize: async requests => requests.every(request => !cold || request.action !== "delete" || request.purgeSelection?.operationId === "original-parent") });
    const formal = await f.bound.memory.write({ ...OTHER, text: "Private selected", origin: "person", meta: { sessionRef: f.session.ref } });
    const candidate = await f.bound.candidates.propose({ ...OWNER, text: "Private candidate", origin: "person", meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "candidate" });
    const survivor = await f.runtime.memory.write({ ...OTHER, text: "Retain evidence", origin: "person", meta: { evidence: [{ kind: "session", ref: f.session.ref.id }] } });
    if (state === "archived") await f.session.archive();
    if (state === "purged") await f.session.purge(await f.session.previewPurge());
    await f.stop(); cold = true; const before = bytes(f.root), source = await reader(f.options);
    const selected = [...await allPreview(source, f.selected, "memory"), ...await allPreview(source, f.selected, "memory-candidate")];
    expect(selected.map(item => item.ref.id).sort()).toEqual([formal.ref.id, candidate.ref.id].sort());
    expect(JSON.stringify(selected)).not.toMatch(/Private|text|origin|evidence/);
    expect((await allCoverage(source)).every(page => page.status === "covered")).toBe(true);
    const maintenance = await writer(f.options);
    expect((await allCoverage(maintenance)).every(page => page.status === "covered")).toBe(true);
    expect(bytes(f.root)).toEqual(before);
    for (const item of selected) await maintenance.purgeMemory({ ref: item.ref, identity: item.identity, expectedVersion: item.expectedVersion,
      operationId: `child-${item.ref.id}`, selection: f.selected });
    await maintenance.close(); await source.close();
    const reopened = await reader(f.options);
    for (const item of selected) expect(await reopened.inspectMemory({ ref: item.ref, identity: item.identity })).toEqual({ state: "cleared" });
    cold = false; expect(await reopened.inspectMemory({ ref: survivor.ref, identity: OTHER })).toMatchObject({ state: "present", target: { ref: survivor.ref, expectedVersion: 1 } });
    expect(await allPreview(reopened, f.selected, "memory")).toEqual([]);
  });

  it.each(["reader", "writer"] as const)("%s coverage keeps unknown owners visible without reading encrypted bodies", async mode => {
    const f = await ready(); await f.runtime.memory.write({ ...OTHER, text: "Private unknown owner", origin: "person" });
    await f.stop(); writeFileSync(join(f.root, "storage.key"), Buffer.alloc(32, 17));
    const before = bytes(f.root), handle = mode === "reader" ? await reader(f.options) : await writer(f.options);
    const pages = await allCoverage(handle, [OWNER]); expect(pages.some(page => page.status === "needs-reconcile")).toBe(true);
    expect(JSON.stringify(pages.map(({ cursor: _cursor, ...page }) => page))).not.toMatch(/historic|Private|ref|count/);
    await handle.close(); expect(bytes(f.root)).toEqual(before);
  });

  it.each(["authorize", "current"] as const)("does not exchange adoption permission for missing %s inspection permission", async missing => {
    const f = await ready(missing === "authorize" ? { authorizePurgeInspection: undefined } as unknown as Partial<MemoryAuthority>
      : { assertPurgeInspectionCurrent: undefined } as unknown as Partial<MemoryAuthority>);
    await f.runtime.memory.write({ ...OWNER, text: "Retained original", origin: "person" }); await f.stop();
    const before = bytes(f.root), source = await reader(f.options), maintenance = await writer(f.options);
    for (const handle of [source, maintenance]) await expect(handle.verifyPurgeCoverage({ operationId: "parent", knownScopes: [OWNER] })).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    await expect(source.previewMemoryPurge({ kind: "memory", selection: f.selected })).rejects.toMatchObject({ code: "RUNTIME_MODULE_UNAVAILABLE" });
    expect((await source.previewMemoryPurge({ kind: "memory", ...OWNER })).items).toHaveLength(1);
    expect(bytes(f.root)).toEqual(before);
  });

  it("does not mistake metadata coverage for a resolved candidate acceptance", async () => {
    const f = await ready(), entry = await f.bound.candidates.propose({ ...OWNER, text: "Private pending decision", origin: "person",
      meta: { sessionRef: f.session.ref } }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("Interrupted candidate completion");
      return commit(request);
    };
    await expect(f.bound.candidates.accept(entry.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("Interrupted candidate completion");
    f.host.storage.commit = commit; await f.stop(); const before = bytes(f.root), source = await reader(f.options);
    expect((await allCoverage(source)).every(page => page.status === "covered")).toBe(true);
    expect(await source.previewMemoryPurge({ kind: "memory-candidate", selection: f.selected }))
      .toMatchObject({ outcome: "partial", items: [], issues: [{ code: "STORAGE_RECONCILE_REQUIRED" }] });
    const maintenance = await writer(f.options);
    // A half-made decision no longer blocks deletion of its candidate.
    await expect(maintenance.purgeMemory({ ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child", selection: f.selected }))
      .resolves.toMatchObject({ storageFiles: expect.any(Array) });
    expect(bytes(f.root)).not.toEqual(before);
  });

  it("intersects fixed selections and scopes even when the supplied authority allows everything", async () => {
    const f = await ready(), entry = await f.bound.memory.write({ ...OTHER, text: "Private other owner", origin: "person", meta: { sessionRef: f.session.ref } });
    await f.stop(); const before = bytes(f.root);
    const source = await reader({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER] } });
    await expect(source.verifyPurgeCoverage({ operationId: "parent", knownScopes: [OTHER] })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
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
    const page = await source.verifyPurgeCoverage({ operationId: "parent", knownScopes: [OWNER], limit: 1 });
    await expect(source.verifyPurgeCoverage({ operationId: "other", knownScopes: [OWNER], cursor: page.cursor! })).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
    await expect(source.previewMemoryPurge({ kind: "memory", selection: original, ...OWNER } as never)).rejects.toMatchObject({ code: "MEMORY_NOT_ACCEPTED" });
  });

  it("reopens only the durable original full tuple and never equates absent with cleared", async () => {
    let original: { ref: MemoryPurgePreviewItem["ref"]; expectedVersion: number } | undefined;
    const f = await ready({ authorizePurgeInspection: async request => request.purpose !== "session-purge" || request.ref.id === original?.ref.id
      && request.expectedVersion === original.expectedVersion && request.operationId === "child-original"
      && request.identity.scope === OWNER.scope && request.identity.owner === OWNER.owner });
    const entry = await f.bound.memory.write({ ...OWNER, text: "Selected", origin: "person", meta: { sessionRef: f.session.ref } }); original = { ref: entry.ref, expectedVersion: 1 };
    await f.stop(); const fixed = { ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child-original", selection: f.selected };
    const first = await writer(f.options); await first.purgeMemory(fixed); await first.close(); const before = bytes(f.root);
    const second = await writer(f.options); await second.purgeMemory(fixed); expect(bytes(f.root)).toEqual(before);
    for (const changed of [{ ...fixed, expectedVersion: 2 }, { ...fixed, operationId: "new-child" }, { ...fixed, selection: { ...f.selected, operationId: "new-parent" } }])
      await expect(second.purgeMemory(changed)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const other = await writer({ ...f.options, memory: { ...f.options.memory, authority: { ...f.options.memory.authority, authorizePurgeInspection: async () => true } } });
    await expect(other.purgeMemory({ ...fixed, ref: { ...entry.ref, id: "missing" } })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["coverage-empty", "coverage-cleared", "preview-empty", "preview-unselected"] as const)("rejects %s changed during final authorization", async mode => {
    let armed = false, calls = 0, mutate = async () => {};
    const f = await ready({ authorizePurgeInspection: async () => { if (armed && ++calls === 2) await mutate(); return true; } });
    const entry = await f.runtime.memory.write({ ...OWNER, text: "Unselected original", origin: "person" });
    if (mode === "coverage-cleared") await f.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "clear" });
    const source = await reader(f.options);
    let cursor: string | undefined;
    if (mode === "coverage-empty") cursor = (await source.verifyPurgeCoverage({ operationId: "parent", knownScopes: [OWNER] })).cursor;
    if (mode.endsWith("empty")) mutate = async () => { await f.runtime.memoryCandidates.propose({ ...OWNER, text: "New candidate", origin: "person" }, { expectedVersion: 0, operationId: "insert" }); };
    else if (mode === "coverage-cleared") {
      const row = (await f.runtime.store.list({ kind: "memories", limit: 10 })).records[0]!;
      mutate = async () => { await f.runtime.store.commit({ kind: "memories", id: row.id, expectedVersion: row.version, metadata: { ...row.metadata, shape: 999 } }); };
    } else mutate = async () => { await f.runtime.memory.update(entry.ref, { text: "Successor" }, { expectedVersion: 1, operationId: "update" }); };
    armed = true;
    await expect(mode.startsWith("preview") ? source.previewMemoryPurge({ kind: mode === "preview-empty" ? "memory-candidate" : "memory", selection: f.selected })
      : source.verifyPurgeCoverage({ operationId: "parent", knownScopes: [OWNER], ...(cursor ? { cursor } : {}) })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(calls).toBe(2);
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

  it("rechecks the independent deletion permission after the post-purge exact read", async () => {
    let armed = false, allowed = true;
    const f = await ready({ assertPurgeInspectionCurrent: () => { if (!allowed) denied(); }, authorizeManagement: async () => {
      if (armed) queueMicrotask(() => { allowed = false; }); return { allowed: true };
    } });
    const entry = await f.bound.memory.write({ ...OWNER, text: "Selected", origin: "person", meta: { sessionRef: f.session.ref } });
    await f.bound.memory.purge(entry.ref, { expectedVersion: 1, operationId: "existing-clear" }); await f.stop();
    // A retry may observe an already cleared tuple; a later scope check must not launder revoked dedicated authority.
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorizeManagement: async () => ({ allowed: true }),
      authorizePurgeInspection: async request => { if (request.purpose === "session-purge") armed = true; return true; } };
    let management = 0;
    authority.authorizeManagement = async () => { if (armed && ++management === 1) allowed = false; return { allowed: true }; };
    const maintenance = await writer({ ...f.options, memory: { ...f.options.memory, authority } });
    const before = bytes(f.root);
    await expect(maintenance.purgeMemory({ ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child", selection: f.selected }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(management).toBeGreaterThan(0); expect(bytes(f.root)).toEqual(before);
  });

  it("does not expose the handle's fixed caller context to a current checker", async () => {
    const f = await ready({ authorizeAdoption: async request => request.context.consumer === "test-person",
      assertPurgeInspectionCurrent: request => { Reflect.set(request.context, "consumer", "mutated"); } });
    const entry = await f.bound.memory.write({ ...OWNER, text: "Selected", origin: "person", meta: { sessionRef: f.session.ref } });
    await f.stop(); const maintenance = await writer(f.options);
    const input = { ref: entry.ref, identity: OWNER, expectedVersion: 1, operationId: "child", selection: f.selected };
    await maintenance.purgeMemory(input); const before = bytes(f.root);
    await maintenance.purgeMemory(input); expect((await allCoverage(maintenance)).every(page => page.status === "covered")).toBe(true);
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["revoke", "cancel", "close", "nonvoid", "thenable"] as const)("does not deliver an empty page after %s at final permission", async action => {
    let armed = false, calls = 0, allowed = true, closed: Promise<void> | undefined;
    const abort = new AbortController(); let source: NodeRecoveryInspection;
    const f = await ready({ authorizePurgeInspection: async () => { if (armed && ++calls === 2) {
      if (["revoke", "nonvoid", "thenable"].includes(action)) allowed = false; else if (action === "cancel") abort.abort(); else closed = source.close();
    } return true; }, assertPurgeInspectionCurrent: () => { if (!allowed) {
      if (action === "nonvoid") return true as never;
      if (action === "thenable") return Promise.reject(new Error("Async checker refused")) as never;
      denied();
    } } });
    await f.stop(); source = await reader(f.options); const before = bytes(f.root); armed = true;
    await expect(source.previewMemoryPurge({ kind: "memory-candidate", selection: f.selected, signal: abort.signal })).rejects.toMatchObject({ code: ["cancel", "close"].includes(action) ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    await closed; expect(bytes(f.root)).toEqual(before);
  });
});
