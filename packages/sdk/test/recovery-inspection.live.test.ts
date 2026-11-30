import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createRuntime, createPrologueError, type MemoryAuthority, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, type NodeRecoveryInspection } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { storeSnapshot as bytes } from "./support/node-host.js";

const APP = { appId: "prologue.recovery-inspection", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" };
const OTHER = { scope: "project" as const, owner: "project-two" };
const INDEX = "app-recovery-index";
const roots: string[] = [], runtimes = new Set<Runtime>(), readers = new Set<NodeRecoveryInspection>();
afterEach(async () => {
  for (const reader of readers) await reader.close(); readers.clear();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function directory() { const root = mkdtempSync(join(tmpdir(), "prologue-inspection-")); roots.push(root); return root; }
async function ready() {
  const root = directory(), host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["write", "approve", "read"]);
  const authority: MemoryAuthority = { ...fixture.memoryAuthority, authorizeAdoption: async request => request.appId === APP.appId
    && request.scopes.every(one => [OWNER, OTHER].some(allowed => one.scope === allowed.scope && one.owner === allowed.owner)) };
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: authority });
  runtimes.add(runtime);
  const options = { storageRoot: root, app: APP, appStorageKind: INDEX, assertCurrent: () => {},
    memory: { policy: fixture.config.memory, context: fixture.binding.context, authority, scopes: [OWNER, OTHER] } };
  const stop = async () => { await runtime.shutdown(); runtimes.delete(runtime); };
  return { root, host, runtime, options, stop };
}
async function open(input: Parameters<typeof openNodeRecoveryInspection>[0]) {
  const reader = await openNodeRecoveryInspection(input); readers.add(reader); return reader;
}
function barrier() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  return { enter, release, entered, held };
}

describe("offline recovery inspection through public Node entry points", () => {
  it.each(["active", "archived"] as const)("returns canonical %s Session state without opening or changing it", async sessionState => {
    const f = await ready(), session = await f.runtime.sessions.create();
    await f.runtime.memory.write({ ...OWNER, text: "Nonempty original", origin: "person" });
    if (sessionState === "archived") await session.archive();
    const preview = await session.previewPurge(); await f.stop(); const before = bytes(f.root);
    const reader = await open(f.options);
    expect(await reader.inspectSession({ ref: session.ref })).toEqual({ state: "present", preview, sessionState });
    await reader.close(); expect(bytes(f.root)).toEqual(before);
  });

  it("copies into a private on-disk scratch store (not process memory) that is removed when the handle closes", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" });
    await f.stop(); await f.host.closeStorage();
    const fs = createRequire(import.meta.url)("node:fs") as { mkdtempSync: (prefix: string) => string };
    const real = fs.mkdtempSync, made: string[] = [];
    fs.mkdtempSync = (prefix: string) => { const dir = real(prefix); if (prefix.includes("prologue-recovery-")) made.push(dir); return dir; };
    syncBuiltinESMExports();
    let source: NodeRecoveryInspection;
    try { source = await open(f.options); } finally { fs.mkdtempSync = real; syncBuiltinESMExports(); }
    expect(made).toHaveLength(1);
    expect(statSync(made[0]!).mode & 0o777).toBe(0o700);
    expect(statSync(join(made[0]!, "records.sqlite")).mode & 0o777).toBe(0o600);
    await source.close();
    expect(existsSync(made[0]!)).toBe(false);
  });

  it("opens read-only: no WAL or shared-memory file appears and nothing on disk changes", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" });
    await f.stop(); await f.host.closeStorage();
    const names = readdirSync(f.root).sort(), before = bytes(f.root);
    expect(names).not.toContain("records.sqlite-wal");
    const source = await open(f.options);
    expect((await source.sessionTerminations({})).items).toEqual([]);
    expect(readdirSync(f.root).sort()).toEqual(names);
    await source.close();
    expect(readdirSync(f.root).sort()).toEqual(names); expect(bytes(f.root)).toEqual(before);
  });

  it("reads a copy taken at open: a writer that opens later and checkpoints cannot change or damage what it sees", async () => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" });
    await f.stop(); await f.host.closeStorage();
    const source = await open(f.options);
    const writer = createNodeHost({ storageRoot: f.root });
    for (let i = 0; i < 50; i += 1) await writer.storage.commit({ kind: INDEX, id: `later-${i}`, expectedVersion: 0, metadata: { i } });
    await writer.closeStorage();
    expect((await source.storage.list({ kind: INDEX })).records).toEqual([]);
    expect(await source.inspectMemory({ ref: entry.ref, identity: OWNER })).toMatchObject({ state: "present" });
  });

  it("ignores a pre-0.1.0-rc records/ JSON tree: nothing read from it, no database created, every file left as it was", async () => {
    const f = await ready(); await f.stop(); await f.host.closeStorage();
    const old = directory();
    writeFileSync(join(old, "storage.key"), randomBytes(32));
    mkdirSync(join(old, "records", INDEX), { recursive: true });
    const envelope = JSON.stringify({ version: 3, updatedAtMs: 1, metadata: { schema: 1 }, tombstoned: false });
    writeFileSync(join(old, "records", INDEX, "index.json"), envelope);
    const names = readdirSync(old).sort();
    const source = await open({ ...f.options, storageRoot: old });
    expect(await source.storage.get({ kind: INDEX, id: "index" })).toBeUndefined();
    await source.close();
    expect(readdirSync(old).sort()).toEqual(names);
    expect(readFileSync(join(old, "records", INDEX, "index.json"), "utf8")).toBe(envelope);
  });

  it("requires the synchronous App barrier before reading or creating anything", async () => {
    const f = await ready(); await f.stop(); const before = bytes(f.root);
    const { assertCurrent: _current, ...without } = f.options;
    await expect(Reflect.apply(openNodeRecoveryInspection, undefined, [without])).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("rechecks the captured App barrier after the final open authorization", async () => {
    const f = await ready(); await f.stop(); const before = bytes(f.root);
    let allowed = true;
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorizeManagement: async () => {
      queueMicrotask(() => { allowed = false; }); return { allowed: true };
    } };
    await expect(open({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER], authority },
      assertCurrent: () => { if (!allowed) throw createPrologueError("MEMORY_SCOPE_DENIED", "The open grant was revoked."); } }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(allowed).toBe(false); expect(bytes(f.root)).toEqual(before);
  });

  it.each(["open", "read"] as const)("rejects nonvoid and rejected thenable barriers during %s without unhandled rejection", async phase => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Retained original", origin: "person" });
    await f.stop(); const before = bytes(f.root);
    for (const result of ["value", "thenable"] as const) {
      let armed = phase === "open";
      const options = { ...f.options, assertCurrent: () => {
        if (armed) return result === "value" ? true : Promise.reject(new Error("Asynchronous barrier refused"));
      } };
      if (phase === "open") await expect(open(options)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
      else { const source = await open(options); armed = true;
        await expect(source.sessionTerminations({})).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" }); await source.close(); }
      expect(bytes(f.root)).toEqual(before);
    }
  });

  it.each(["empty-sessions", "absent-session", "memory", "index-get", "index-list", "index-secure"] as const)("authorizes once at open, then the App's current fence refuses %s after revocation", async method => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Private exact original", origin: "person" });
    await f.host.storage.commit({ kind: INDEX, id: "index", expectedVersion: 0, metadata: { schema: 1 }, secureBody: new TextEncoder().encode("Private App index") });
    await f.stop(); const before = bytes(f.root);
    let allowed = true, managementCalls = 0;
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorizeManagement: async () => { managementCalls++; return { allowed: true }; } };
    const source = await open({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER], authority },
      assertCurrent: () => { if (!allowed) throw createPrologueError("MEMORY_SCOPE_DENIED", "The original grant was revoked."); } });
    const opened = managementCalls;
    expect(opened).toBe(1);
    allowed = false;
    const request = method === "empty-sessions" ? source.sessionTerminations({})
      : method === "absent-session" ? source.inspectSession({ ref: { kind: "session", id: "missing", revision: 1 } })
      : method === "memory" ? source.inspectMemory({ ref: entry.ref, identity: OWNER })
      : method === "index-get" ? source.storage.get({ kind: INDEX, id: "index" })
      : method === "index-list" ? source.storage.list({ kind: INDEX }) : source.storage.readSecure({ kind: INDEX, id: "index" });
    await expect(request).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(managementCalls).toBe(opened);
    await source.close(); expect(bytes(f.root)).toEqual(before);
  });

  it("reads nonempty T1 and independent T0 without changing files, keys, versions or bodies", async () => {
    const f = await ready(), session = await f.runtime.sessions.create();
    await session.adoptRun({ kind: "run", id: "original-run", revision: 1 }, [{ type: "prompt", role: "user", text: "Private run", atMs: 1 }, { type: "cancelled" }]);
    await session.appendEntry({ key: "note", data: "Private App note" });
    const bound = f.runtime.bindMemory({ ...f.options.memory.context, sessionRef: session.ref });
    const entry = await bound.memory.write({ ...OWNER, text: "Private initial", origin: "person", meta: { sessionRef: session.ref } });
    await bound.memory.update(entry.ref, { text: "Private version two" }, { expectedVersion: 1, operationId: "update" });
    const candidate = await bound.candidates.propose({ ...OWNER, text: "Private candidate", origin: "person", meta: { sessionRef: session.ref } }, { expectedVersion: 0, operationId: "propose" });
    await f.host.storage.commit({ kind: INDEX, id: session.ref.id, expectedVersion: 0, metadata: { schema: 1 }, secureBody: new TextEncoder().encode("App owned private index") });
    const target = directory(); cpSync(f.root, target, { recursive: true });
    await bound.memory.purge(entry.ref, { expectedVersion: 2, operationId: "remove" });
    await bound.candidates.purge(candidate.ref, { expectedVersion: 1, operationId: "candidate-remove" });
    const preview = await session.previewPurge(); await session.purge(preview); await f.stop();
    const before = bytes(f.root), targetBefore = bytes(target);
    const source = await open(f.options), restored = await open({ ...f.options, storageRoot: target });
    expect(await source.inspectMemory({ ref: entry.ref, identity: OWNER })).toEqual({ state: "cleared" });
    expect(await source.inspectMemory({ ref: candidate.ref, identity: OWNER })).toEqual({ state: "cleared" });
    expect(await source.inspectMemory({ ref: entry.ref, identity: OTHER })).toEqual({ state: "absent" });
    expect(await restored.inspectMemory({ ref: entry.ref, identity: OWNER })).toMatchObject({ state: "present", target: { ref: entry.ref, expectedVersion: 2, identity: OWNER } });
    expect(await restored.inspectMemory({ ref: candidate.ref, identity: OWNER })).toMatchObject({ state: "present", target: { ref: candidate.ref, expectedVersion: 1, sources: null } });
    expect(await source.inspectSession({ ref: session.ref })).toEqual({ state: "purged", termination: { preview, phase: "complete", version: preview.atVersion + 2 } });
    expect(await restored.inspectSession({ ref: session.ref })).toEqual({ state: "present", preview, sessionState: "active" });
    expect(await source.inspectSession({ ref: { kind: "session", id: "missing", revision: 1 } })).toEqual({ state: "absent" });
    const page = await restored.previewMemoryPurge({ kind: "memory", ...OWNER, sessionRef: session.ref });
    expect(page).toMatchObject({ outcome: "completed", exhausted: true, items: [{ ref: entry.ref, expectedVersion: 2, sessionRef: session.ref }] });
    expect(JSON.stringify(page)).not.toMatch(/Private|origin|text|evidence/);
    expect((await source.storage.list({ kind: INDEX })).records).toHaveLength(1);
    expect((await source.storage.get({ kind: INDEX, id: session.ref.id }))?.hasSecureBody).toBe(true);
    expect(new TextDecoder().decode(await source.storage.readSecure({ kind: INDEX, id: session.ref.id }))).toBe("App owned private index");
    await source.close(); await restored.close();
    expect(bytes(f.root)).toEqual(before); expect(bytes(target)).toEqual(targetBefore);
  });

  it("enumerates raw SDK terminal Sessions across empty pages; another App sees none of them", async () => {
    const f = await ready(), terminated: string[] = [];
    for (let i = 0; i < 4; i++) { const session = await f.runtime.sessions.create(); await session.appendEntry({ key: "x", data: "Original" });
      if (i % 2) { await session.purge(await session.previewPurge()); terminated.push(session.ref.id); } }
    await f.stop(); const before = bytes(f.root), source = await open(f.options);
    let cursor: string | undefined, first: string | undefined; const found: string[] = []; let empty = 0;
    do { const page = await source.sessionTerminations({ limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      expect(page.items.length).toBeLessThanOrEqual(1); if (!page.items.length) empty++;
      found.push(...page.items.map(one => one.preview.sessionRef.id)); cursor = page.cursor; first ??= cursor;
      expect(page.exhausted).toBe(cursor === undefined);
    } while (cursor);
    expect(found.sort()).toEqual(terminated.sort()); expect(empty).toBeGreaterThan(0);
    // A plain continuation carries no authority: another App's view of the same store sees only its own (no) Sessions.
    const foreign = await open({ ...f.options, app: { ...APP, appId: "other.app" }, memory: { ...f.options.memory,
      authority: { authorize: async () => true, authorizeManagement: async () => ({ allowed: true }), authorizeAdoption: async () => true } } });
    expect((await foreign.sessionTerminations({ cursor: first! })).items).toEqual([]);
    expect(await foreign.sessionTerminations({})).toEqual({ items: [], exhausted: true });
    expect(bytes(f.root)).toEqual(before);
  });

  it("requires an existing store and key, and never creates or replaces either", async () => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    const missingKey = directory(); cpSync(f.root, missingKey, { recursive: true }); rmSync(join(missingKey, "storage.key"));
    let before = bytes(missingKey);
    await expect(open({ ...f.options, storageRoot: missingKey })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(bytes(missingKey)).toEqual(before);
    const damagedKey = directory(); cpSync(f.root, damagedKey, { recursive: true }); writeFileSync(join(damagedKey, "storage.key"), "wrong");
    before = bytes(damagedKey);
    const source = await open({ ...f.options, storageRoot: damagedKey });
    await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    expect(bytes(damagedKey)).toEqual(before);
    const empty = directory(); before = bytes(empty);
    await expect(open({ ...f.options, storageRoot: join(empty, "missing") })).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
    expect(bytes(empty)).toEqual(before);
  });

  it("fails authenticated body reads with a wrong existing key without replacing it", async () => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Private canonical", origin: "person" });
    await f.stop(); writeFileSync(join(f.root, "storage.key"), Buffer.alloc(32, 17));
    const before = bytes(f.root), source = await open(f.options);
    await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    await expect(source.previewMemoryPurge({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["version", "metadata"] as const)("skips a damaged %s Session in listings while its exact inspection stays loud", async damage => {
    const f = await ready(); const session = await f.runtime.sessions.create(); await session.appendEntry({ key: "x", data: "Private" }); await f.stop();
    // Host-envelope fault fixture: ordinary public Session writes cannot produce this corruption.
    const db = new DatabaseSync(join(f.root, "records.sqlite"));
    try {
      const where = [`${APP.appId}~sessions`, session.ref.id];
      const row = db.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(...where) as { envelope: Uint8Array };
      const value = JSON.parse(Buffer.from(row.envelope).toString("utf8"));
      if (damage === "version") value.version = 0; else value.metadata = null;
      db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id=?").run(Buffer.from(JSON.stringify(value)), ...where);
    } finally { db.close(); }
    const before = bytes(f.root), source = await open(f.options);
    expect((await source.sessionTerminations({})).items).toEqual([]);
    await expect(source.inspectSession({ ref: session.ref })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("does not filter a bad registry identity or treat it as a cleared exact address", async () => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Private canonical", origin: "person" });
    const key = { kind: "memories", id: `owner.project-${OWNER.owner}.${entry.ref.id}.v1` };
    const record = (await f.runtime.store.get(key))!, body = await f.runtime.store.readSecure(key);
    const { scope: _scope, ...metadata } = record.metadata;
    await f.runtime.store.commit({ ...key, expectedVersion: record.version, metadata, secureBody: body }); await f.stop();
    const before = bytes(f.root), source = await open(f.options);
    await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(source.previewMemoryPurge({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it("preserves a real interrupted Session purge as cleaning without resuming it", async () => {
    const f = await ready(), session = await f.runtime.sessions.create(); await session.appendEntry({ key: "x", data: "Private" });
    const purge = f.host.storage.purge.bind(f.host.storage);
    f.host.storage.purge = async () => { throw new Error("interrupted child cleanup"); };
    const preview = await session.previewPurge(); await expect(session.purge(preview)).rejects.toThrow("interrupted child cleanup");
    f.host.storage.purge = purge; await f.stop(); const before = bytes(f.root), source = await open(f.options);
    expect(await source.inspectSession({ ref: session.ref })).toEqual({ state: "purged", termination: { preview, phase: "cleaning", version: preview.atVersion + 1 } });
    expect((await source.sessionTerminations({})).items[0]?.phase).toBe("cleaning"); expect(bytes(f.root)).toEqual(before);
  });

  it("inspects an unfinished candidate decision as a present original without repairing it", async () => {
    const f = await ready(), candidate = await f.runtime.memoryCandidates.propose({ ...OWNER, text: "Candidate", origin: "person" }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("candidate completion failure");
      return commit(request);
    };
    await expect(f.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("candidate completion failure");
    f.host.storage.commit = commit; await f.stop(); const before = bytes(f.root), source = await open(f.options);
    expect(await source.inspectMemory({ ref: candidate.ref, identity: OWNER })).toMatchObject({ state: "present" });
    expect(await source.previewMemoryPurge({ kind: "memory-candidate", ...OWNER })).toMatchObject({ outcome: "completed", items: [{ ref: candidate.ref }], exhausted: true });
    expect(bytes(f.root)).toEqual(before);
  });

  it("holds fixed App kind and declared scopes and refuses raw SDK access", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    const before = bytes(f.root), source = await open(f.options);
    await expect(source.storage.list({ kind: `${APP.appId}~memories` })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(source.storage.list({ kind: "different-index" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(source.previewMemoryPurge({ kind: "memory", scope: "user", owner: "unknown" })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const { appStorageKind: _kind, ...without } = f.options, absent = await open(without);
    await expect(absent.storage.list({ kind: INDEX })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(open({ ...f.options, appStorageKind: `${APP.appId}~sessions` })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["denied", "revoked"] as const)("requires the original per-entry delete authority when %s", async mode => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    let sawDelete = false, revoked = false;
    const authority: MemoryAuthority = { ...f.options.memory.authority,
      authorize: async requests => { if (requests.some(request => request.action === "write")) { sawDelete = true; return mode !== "denied"; } return true; },
      authorizeManagement: async () => { if (sawDelete) revoked = true; return { allowed: true }; },
      assertCurrent: requests => { if (revoked && requests.some(request => request.action === "write"))
        throw createPrologueError("MEMORY_SCOPE_DENIED", "The original grant was revoked."); },
    };
    const before = bytes(f.root), source = await open({ ...f.options, memory: { ...f.options.memory, authority } });
    await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    sawDelete = false; revoked = false;
    await expect(source.previewMemoryPurge({ kind: "memory", ...OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each((["cancel", "revoke", "close"] as const).flatMap(action => (["exact", "preview"] as const).map(method => ({ action, method }))))("rejects $action in $method while authorization waits and leaves all bytes unchanged", async ({ action, method }) => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    let held = false, allowed = true; const gate = barrier(), abort = new AbortController();
    const supplied = f.options.memory.authority;
    const authority: MemoryAuthority = { ...supplied,
      authorize: async requests => { if (held) { gate.enter(); await gate.held; } return allowed && supplied.authorize(requests); } };
    const source = await open({ ...f.options, memory: { ...f.options.memory, authority } }), before = bytes(f.root);
    held = true;
    const promise = method === "exact" ? source.inspectMemory({ ref: entry.ref, identity: OWNER, signal: abort.signal })
      : source.previewMemoryPurge({ kind: "memory", ...OWNER, signal: abort.signal });
    await gate.entered;
    let closed: Promise<void> | undefined;
    if (action === "cancel") abort.abort(); if (action === "revoke") allowed = false; if (action === "close") closed = source.close();
    gate.release();
    await expect(promise).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : "CANCELLED" });
    if (closed) { await closed; await expect(source.sessionTerminations({})).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" }); }
    expect(bytes(f.root)).toEqual(before);
  });
});
