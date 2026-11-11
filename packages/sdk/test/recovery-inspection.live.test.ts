import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime, createPrologueError, type MemoryAuthority, type Runtime } from "../src/index.js";
import { createNodeHost, openNodeRecoveryInspection, type NodeRecoveryInspection } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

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
function bytes(root: string) {
  const result: Record<string, string> = {};
  const visit = (path: string) => { for (const entry of readdirSync(path, { withFileTypes: true })) {
    const next = join(path, entry.name), key = relative(root, next);
    if (entry.isDirectory()) { result[key] = "directory"; visit(next); }
    else result[key] = readFileSync(next).toString("base64");
  } };
  visit(root); return result;
}
async function ready() {
  const root = directory(), host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER, OTHER], ["save", "propose", "accept", "read", "manage-read", "delete"]);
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
  it("retries the same failed key cleanup after pending work settles without reopening the handle", async () => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Retained across close failure", origin: "person" });
    await f.stop(); const before = bytes(f.root), gate = barrier(); let hold = false;
    const authority = { ...f.options.memory.authority, authorizeAdoption: async () => {
      if (hold) { gate.enter(); await gate.held; } return true;
    } };
    const source = await open({ ...f.options, memory: { ...f.options.memory, authority } });
    hold = true;
    const pending = source.inspectMemory({ ref: entry.ref, identity: OWNER });
    const rejected = expect(pending).rejects.toMatchObject({ code: "CANCELLED" });
    await gate.entered;
    const fill = Buffer.prototype.fill, failure = new Error("one key disposal failure");
    let key: Buffer | undefined, disposals = 0;
    const fault = vi.spyOn(Buffer.prototype, "fill").mockImplementation(function(this: Buffer, ...args: unknown[]) {
      if (args[0] === 0) {
        disposals++;
        if (key === undefined) { key = this; throw failure; }
        expect(this === key).toBe(true);
      }
      return Reflect.apply(fill, this, args);
    });
    try {
      const closing = source.close(), failed = expect(closing).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED", close: source.close });
      await Promise.resolve(); expect(disposals).toBe(0);
      gate.release(); await rejected; await failed;
      expect(Object.getOwnPropertyDescriptor(await closing.catch(error => error), "close")?.enumerable).toBe(false);
      expect(disposals).toBe(1);
      await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: expect.stringMatching(/^(CANCELLED|RUNTIME_NOT_READY)$/) });
      await source.close(); await source.close();
      expect(disposals).toBe(2); expect(key?.byteLength).toBe(32);
      expect(key?.every(byte => byte === 0)).toBe(true);
      await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
      expect(bytes(f.root)).toEqual(before);
    } finally { gate.release(); fault.mockRestore(); }
  });

  it.each(["present", "absent", "purged", "termination-unselected", "termination-empty"] as const)("rejects %s changed during outer final authorization", async mode => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Nonempty store", origin: "person" });
    const session = mode === "termination-empty" ? undefined : await f.runtime.sessions.create();
    if (mode === "present") await session!.archive();
    let completePurge = async () => {};
    if (mode === "purged") {
      await session!.appendEntry({ key: "original", data: "Retained until original purge completes" });
      const preview = await session!.previewPurge(), purge = f.host.storage.purge.bind(f.host.storage);
      f.host.storage.purge = async () => { throw new Error("interrupted original purge"); };
      await expect(session!.purge(preview)).rejects.toThrow("interrupted original purge");
      f.host.storage.purge = purge; completePurge = () => session!.purge(preview);
    }
    const key = { kind: "sessions", id: session?.ref.id ?? "missing" };
    const original = session === undefined ? undefined : (await f.runtime.store.get(key))!;
    const missingRef = { kind: "session" as const, id: "not-yet-present", revision: 1 };
    let armed = false, calls = 0;
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorizeAdoption: async () => {
      if (armed && ++calls === 2) {
        if (mode === "present") await session!.restore();
        else if (mode === "termination-unselected") await session!.purge(await session!.previewPurge());
        else if (mode === "termination-empty") await f.runtime.sessions.create();
        else if (mode === "purged") await completePurge();
        else await f.runtime.store.commit({ kind: "sessions", id: missingRef.id, expectedVersion: 0, metadata: original!.metadata });
      }
      return true;
    } };
    const reader = await open({ ...f.options, memory: { ...f.options.memory, scopes: [], authority } }); armed = true;
    await expect(mode.startsWith("termination") ? reader.sessionTerminations({}) : reader.inspectSession({ ref: mode === "absent" ? missingRef : session!.ref }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(calls).toBe(2);
    if (mode === "present") expect((await f.runtime.store.get(key))?.metadata).toMatchObject({ state: "active" });
    if (mode === "purged") expect(await f.runtime.store.get(key)).toMatchObject({ version: original!.version + 1, metadata: { state: "purged", purge: { phase: "complete" } } });
  });

  it.each(["active", "archived"] as const)("returns canonical %s Session state without opening or changing it", async sessionState => {
    const f = await ready(), session = await f.runtime.sessions.create();
    await f.runtime.memory.write({ ...OWNER, text: "Nonempty original", origin: "person" });
    if (sessionState === "archived") await session.archive();
    const preview = await session.previewPurge(); await f.stop(); const before = bytes(f.root);
    const reader = await open(f.options);
    expect(await reader.inspectSession({ ref: session.ref })).toEqual({ state: "present", preview, sessionState });
    await reader.close(); expect(bytes(f.root)).toEqual(before);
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

  it.each(["present", "cleared", "absent"] as const)("rejects a late revoked %s Memory proof after the last management authorization", async state => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Private exact original", origin: "person" });
    if (state === "cleared") await f.runtime.memory.purge(entry.ref, { expectedVersion: 1, operationId: "original-delete" });
    await f.stop(); const before = bytes(f.root);
    let armed = false, allowed = true, managementCalls = 0;
    const assertCurrent = () => { if (!allowed) throw createPrologueError("MEMORY_SCOPE_DENIED", "The trusted inspection grant was revoked."); };
    const authority: MemoryAuthority = { ...f.options.memory.authority, assertCurrent,
      authorizeManagement: async () => {
        const decision = allowed;
        if (armed && ++managementCalls === 3) queueMicrotask(() => { allowed = false; });
        return { allowed: decision };
      } };
    const source = await open({ ...f.options, assertCurrent, memory: { ...f.options.memory, scopes: [OWNER], authority } });
    armed = true;
    await expect(source.inspectMemory({ ref: state === "absent" ? { ...entry.ref, id: "missing-original" } : entry.ref, identity: OWNER }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(allowed).toBe(false); expect(managementCalls).toBe(3);
    await source.close(); expect(bytes(f.root)).toEqual(before);
  });

  it.each(["empty-sessions", "absent-session", "index-get", "index-list", "index-secure"] as const)("checks current authority before delivering %s", async method => {
    const f = await ready();
    await f.host.storage.commit({ kind: INDEX, id: "index", expectedVersion: 0, metadata: { schema: 1 }, secureBody: new TextEncoder().encode("Private App index") });
    await f.stop(); const before = bytes(f.root);
    let armed = false, allowed = true, managementCalls = 0;
    const authority: MemoryAuthority = { ...f.options.memory.authority, authorizeManagement: async () => {
      const decision = allowed;
      if (armed && ++managementCalls === 2) queueMicrotask(() => { allowed = false; });
      return { allowed: decision };
    } };
    const source = await open({ ...f.options, memory: { ...f.options.memory, scopes: [OWNER], authority },
      assertCurrent: () => { if (!allowed) throw createPrologueError("MEMORY_SCOPE_DENIED", "The original grant was revoked."); } });
    armed = true;
    const request = method === "empty-sessions" ? source.sessionTerminations({})
      : method === "absent-session" ? source.inspectSession({ ref: { kind: "session", id: "missing", revision: 1 } })
      : method === "index-get" ? source.storage.get({ kind: INDEX, id: "index" })
      : method === "index-list" ? source.storage.list({ kind: INDEX }) : source.storage.readSecure({ kind: INDEX, id: "index" });
    await expect(request).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(allowed).toBe(false); expect(managementCalls).toBe(2);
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

  it("enumerates raw SDK terminal Sessions across empty pages and binds cursors to App and directory", async () => {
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
    const copy = directory(); cpSync(f.root, copy, { recursive: true });
    const another = await open({ ...f.options, storageRoot: copy });
    await expect(another.sessionTerminations({ limit: 1, cursor: first! })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    const foreign = await open({ ...f.options, app: { ...APP, appId: "other.app" }, memory: { ...f.options.memory,
      authority: { authorize: async () => true, authorizeManagement: async () => ({ allowed: true }), authorizeAdoption: async () => true } } });
    await expect(foreign.sessionTerminations({ cursor: first! })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect(await foreign.sessionTerminations({})).toEqual({ items: [], exhausted: true });
    expect(bytes(f.root)).toEqual(before);
  });

  it("requires the existing key and never creates a missing store or replaces a damaged key", async () => {
    const f = await ready(); await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    for (const damage of ["missing", "invalid"] as const) {
      const root = directory(); cpSync(f.root, root, { recursive: true });
      if (damage === "missing") rmSync(join(root, "storage.key")); else writeFileSync(join(root, "storage.key"), "wrong");
      const before = bytes(root);
      await expect(open({ ...f.options, storageRoot: root })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
      expect(bytes(root)).toEqual(before);
    }
    const empty = directory(), before = bytes(empty);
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

  it.each(["version", "metadata", "secure-tombstone", "cas"] as const)("rejects a damaged %s instead of returning an empty complete page", async damage => {
    const f = await ready(); const session = await f.runtime.sessions.create(); await session.appendEntry({ key: "x", data: "Private" }); await f.stop();
    // Host-envelope fault fixture: ordinary public Session writes cannot produce this corruption.
    const path = join(f.root, "records", `${APP.appId}~sessions`, `${session.ref.id}.json`);
    if (damage === "cas") writeFileSync(path + ".cas", "");
    else { const value = JSON.parse(readFileSync(path, "utf8"));
      if (damage === "version") value.version = 0;
      if (damage === "metadata") value.metadata = null;
      if (damage === "secure-tombstone") value.tombstoned = true;
      writeFileSync(path, JSON.stringify(value)); }
    const before = bytes(f.root), source = await open(f.options);
    await expect(source.sessionTerminations({})).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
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
    await expect(source.previewAdoptionCleanup({ ...OWNER, kind: "memory" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["missing", "purged"] as const)("matches the original legacy orphan/tombstone cleanup preview for a %s Session without adopting or writing", async state => {
    const f = await ready(), session = await f.runtime.sessions.create(), active = await f.runtime.sessions.create();
    const sessionRef = state === "missing" ? { ...session.ref, id: "missing-session" } : session.ref;
    if (state === "purged") await session.purge(await session.previewPurge());
    // Explicit legacy-format fixture through the public encrypted Store, shared with the existing adoption contract.
    for (const kind of ["memory", "memory-candidate"] as const) for (const [id, binding] of [["old-orphan", sessionRef], ["old-active", active.ref]] as const) {
      const value = { id, ...OWNER, text: "Private old content", origin: "person", tags: [],
        meta: { kind: "convention", sessionRef: binding }, createdAtMs: 100,
        ...(kind === "memory" ? { version: 4, tombstoned: true, updatedAtMs: 200 } : { state: "pending" }) };
      await f.runtime.store.commit({ kind: kind === "memory" ? "memories" : "memory-candidates", id: `owner.project-${OWNER.owner}.${id}.v1`,
        expectedVersion: 0, metadata: { scope: `owner.project-${OWNER.owner}`, rowId: id, version: 1, state: "active", shape: 1 },
        secureBody: new TextEncoder().encode(JSON.stringify(value)) });
    }
    const view = f.runtime.bindMemory(f.options.memory.context), requests = (["memory", "memory-candidate"] as const).map(kind => ({ kind, ...OWNER }));
    const expected = await Promise.all(requests.map(request => view.previewAdoptionCleanup(request))); await f.stop();
    const before = bytes(f.root), source = await open(f.options);
    for (const [index, request] of requests.entries()) {
      const page = await source.previewAdoptionCleanup(request);
      expect(page).toEqual(expected[index]);
      expect(page).toMatchObject({ outcome: "completed", exhausted: true, items: [{ ref: { id: "old-orphan" }, reason: `session-${state}` }] });
      expect(page.items).toHaveLength(1); expect(JSON.stringify(page)).not.toMatch(/Private|origin|text|evidence/);
    }
    await source.close(); expect(bytes(f.root)).toEqual(before);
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

  it("rejects an actual unfinished candidate decision without repairing it", async () => {
    const f = await ready(), candidate = await f.runtime.memoryCandidates.propose({ ...OWNER, text: "Candidate", origin: "person" }, { expectedVersion: 0, operationId: "propose" });
    const commit = f.host.storage.commit.bind(f.host.storage);
    f.host.storage.commit = async request => {
      if (request.kind.endsWith("~memory-candidates") && request.expectedVersion >= 2) throw new Error("candidate completion failure");
      return commit(request);
    };
    await expect(f.runtime.memoryCandidates.accept(candidate.ref, { expectedVersion: 1, operationId: "accept" })).rejects.toThrow("candidate completion failure");
    f.host.storage.commit = commit; await f.stop(); const before = bytes(f.root), source = await open(f.options);
    await expect(source.inspectMemory({ ref: candidate.ref, identity: OWNER })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(await source.previewMemoryPurge({ kind: "memory-candidate", ...OWNER })).toMatchObject({ outcome: "partial", items: [], exhausted: true });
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
      authorize: async requests => { if (requests.some(request => request.action === "delete")) { sawDelete = true; return mode !== "denied"; } return true; },
      authorizeManagement: async () => { if (sawDelete) revoked = true; return { allowed: true }; },
      assertCurrent: requests => { if (revoked && requests.some(request => request.action === "delete"))
        throw createPrologueError("MEMORY_SCOPE_DENIED", "The original grant was revoked."); },
    };
    const before = bytes(f.root), source = await open({ ...f.options, memory: { ...f.options.memory, authority } });
    await expect(source.inspectMemory({ ref: entry.ref, identity: OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    sawDelete = false; revoked = false;
    await expect(source.previewMemoryPurge({ kind: "memory", ...OWNER })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each((["cancel", "revoke", "close"] as const).flatMap(action => (["exact", "cleanup"] as const).map(method => ({ action, method }))))("rejects $action in $method while authorization waits and leaves all bytes unchanged", async ({ action, method }) => {
    const f = await ready(), entry = await f.runtime.memory.write({ ...OWNER, text: "Original", origin: "person" }); await f.stop();
    let held = false, allowed = true; const gate = barrier(), abort = new AbortController();
    const authority: MemoryAuthority = { ...f.options.memory.authority,
      authorizeAdoption: async () => { if (held) { gate.enter(); await gate.held; } return allowed; } };
    const source = await open({ ...f.options, memory: { ...f.options.memory, authority } }), before = bytes(f.root);
    held = true;
    const promise = method === "exact" ? source.inspectMemory({ ref: entry.ref, identity: OWNER, signal: abort.signal })
      : source.previewAdoptionCleanup({ kind: "memory", ...OWNER, signal: abort.signal });
    await gate.entered;
    let closed: Promise<void> | undefined;
    if (action === "cancel") abort.abort(); if (action === "revoke") allowed = false; if (action === "close") closed = source.close();
    gate.release();
    await expect(promise).rejects.toMatchObject({ code: action === "revoke" ? "MEMORY_SCOPE_DENIED" : "CANCELLED" });
    if (closed) { await closed; await expect(source.sessionTerminations({})).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" }); }
    expect(bytes(f.root)).toEqual(before);
  });
});
