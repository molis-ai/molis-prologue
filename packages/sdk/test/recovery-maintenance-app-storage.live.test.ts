import { cpSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrologueError, createRuntime, type MemoryAuthority } from "../src/index.js";
import { createNodeHost, openNodeRecoveryMaintenance, type NodeRecoveryMaintenance,
  type NodeRecoveryMaintenanceInput } from "../src/node.js";
import { memoryFixture } from "./fixtures/memory-automatic-formation.js";

const APP = { appId: "prologue.maintenance-index", appVersion: "0.1.0" };
const OWNER = { scope: "project" as const, owner: "project-one" };
const KIND = "app-session-index", KEY = { kind: KIND, id: "current" };
const ORIGINAL = '{"entries":[{"id":"selected","text":"App private copy"},{"id":"retained","text":"Keep this copy"}]}';
const CLEANED = '{"entries":[{"id":"retained","text":"Keep this copy"}]}';
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const roots: string[] = [], writers = new Set<NodeRecoveryMaintenance>();
afterEach(async () => {
  vi.restoreAllMocks();
  for (const writer of writers) await writer.close(); writers.clear();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function bytes(root: string) {
  const result: Record<string, string> = {};
  const visit = (path: string) => { for (const entry of readdirSync(path, { withFileTypes: true })) {
    const next = join(path, entry.name), key = relative(root, next);
    if (entry.isDirectory()) { result[key] = "directory"; visit(next); } else result[key] = readFileSync(next).toString("base64");
  } };
  visit(root); return result;
}
async function ready() {
  const root = mkdtempSync(join(tmpdir(), "prologue-maintenance-index-")); roots.push(root);
  const host = createNodeHost({ storageRoot: root });
  const fixture = memoryFixture(APP.appId, [OWNER], ["save", "read", "manage-read", "delete"]);
  const authority: MemoryAuthority = { ...fixture.memoryAuthority, authorizeAdoption: async () => true };
  const runtime = await createRuntime({ app: APP, host, config: fixture.config, memoryAuthority: authority });
  try {
    const session = await runtime.sessions.create(); await session.appendEntry({ key: "retained", data: "Original Session body" });
    await runtime.memory.write({ ...OWNER, text: "Retained SDK Memory", origin: "person" });
    const board = await runtime.boards.admit({ standing: { keepFinished: 5 }, nodes: [
      { id: "retained", title: "Retained dispatch", dependsOn: [], onFailure: "block-for-human", assignee: session.ref },
    ] });
    await runtime.boards.beginAttempt({ ref: board.ref, expectedVersion: board.version, nodeId: "retained",
      attempt: { session: session.ref, requestKey: "retained" }, atMs: Date.now() });
    await runtime.queue.enqueue({ key: "retained", sessionRef: session.ref, work: { kind: "retained", payload: { text: "Original queue" } },
      dueAtMs: Date.now() + 60_000, maxAttempts: 1 });
    await host.storage.commit({ ...KEY, expectedVersion: 0, metadata: { state: "original" }, secureBody: encode(ORIGINAL) });
    await host.storage.commit({ kind: KIND, id: "other", expectedVersion: 0, metadata: { state: "other" }, secureBody: encode("Other App row") });
  } finally { await runtime.shutdown(); }
  const options: NodeRecoveryMaintenanceInput = { storageRoot: root, app: APP, appStorageKind: KIND,
    sessionPurges: [], assertCurrent: () => {}, memory: { policy: fixture.config.memory, context: fixture.binding.context, authority, scopes: [OWNER] } };
  return { root, options };
}
async function open(options: NodeRecoveryMaintenanceInput) {
  const writer = await openNodeRecoveryMaintenance(options); writers.add(writer); return writer;
}
function barrier() {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; }), held = new Promise<void>(resolve => { release = resolve; });
  return { enter, release, entered, held };
}
async function controlled(options: NodeRecoveryMaintenanceInput) {
  const gate = barrier(), abort = new AbortController(); let target = 0, requests = 0, authorized = true, allowed = true;
  const authority: MemoryAuthority = { ...options.memory.authority, async authorizeManagement(request) {
    requests++;
    if (target !== 0 && requests === target) { gate.enter(); await gate.held; }
    return allowed ? options.memory.authority.authorizeManagement!(request) : { allowed: false };
  } };
  const input = { ...options, signal: abort.signal, memory: { ...options.memory, authority }, assertCurrent: () => {
    if (!authorized) throw createPrologueError("MEMORY_SCOPE_DENIED", "App maintenance was revoked.");
  } };
  const writer = await open(input);
  return { writer, input, gate, holdAt(value: number) { requests = 0; target = value; },
    revoke() { authorized = false; }, deny() { allowed = false; }, cancel() { abort.abort(); } };
}
function watchWipes(text: string) {
  const found: Uint8Array[] = [], fill = Uint8Array.prototype.fill;
  vi.spyOn(Uint8Array.prototype, "fill").mockImplementation(function (this: Uint8Array, value, start, end) {
    if (value === 0 && decode(this) === text) found.push(this);
    return fill.call(this, value, start, end);
  });
  return found;
}

describe("maintenance fixed App storage port", () => {
  it("commits only the App owner's CAS and reopens its encrypted successor while preserving every SDK file", async () => {
    const f = await ready(), before = bytes(f.root), writer = await open(f.options);
    expect(Object.keys(writer.storage).sort()).toEqual(["commit", "get", "list", "readSecure"]);
    expect(await writer.storage.get(KEY)).toMatchObject({ version: 1, metadata: { state: "original" }, hasSecureBody: true });
    expect((await writer.storage.list({ kind: KIND })).records.map(one => one.id)).toEqual(["current", "other"]);
    expect(decode(await writer.storage.readSecure(KEY))).toBe(ORIGINAL); expect(bytes(f.root)).toEqual(before);
    const body = encode(CLEANED), wiped = watchWipes(CLEANED);
    expect(await writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: { state: "cleaned" }, secureBody: body }))
      .toMatchObject({ version: 2, hasSecureBody: true, metadata: { state: "cleaned" } });
    expect(decode(body)).toBe(CLEANED); expect(wiped).toHaveLength(1); expect(wiped[0]).not.toBe(body);
    expect([...wiped[0]!].every(value => value === 0)).toBe(true);
    const after = bytes(f.root), selected = join("records", KIND, "current.json");
    expect(after[selected]).not.toEqual(before[selected]);
    expect(Object.fromEntries(Object.entries(after).filter(([path]) => path !== selected)))
      .toEqual(Object.fromEntries(Object.entries(before).filter(([path]) => path !== selected)));
    await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: { state: "stale" }, secureBody: encode("Stale") }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await writer.close(); expect(bytes(f.root)).toEqual(after);
    const reopened = await open(f.options);
    expect(await reopened.storage.get(KEY)).toMatchObject({ version: 2, metadata: { state: "cleaned" } });
    expect(decode(await reopened.storage.readSecure(KEY))).toBe(CLEANED); expect(bytes(f.root)).toEqual(after);
  });

  it.each([undefined, "another-index"])("rejects every storage method when the fixed kind is %s", async appStorageKind => {
    const f = await ready(), { appStorageKind: _kind, ...base } = f.options;
    const writer = await open({ ...base, ...(appStorageKind === undefined ? {} : { appStorageKind }) }), before = bytes(f.root);
    await expect(writer.storage.get(KEY)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(writer.storage.list({ kind: KIND })).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    await expect(writer.storage.readSecure(KEY)).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    const body = encode(CLEANED), wiped = watchWipes(CLEANED);
    await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: {}, secureBody: body }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(decode(body)).toBe(CLEANED); expect(wiped).toHaveLength(1); expect(bytes(f.root)).toEqual(before);
  });

  it.each([`${APP.appId}~sessions`, "../index"])("rejects reserved or malformed open kind %s before any writes", async appStorageKind => {
    const f = await ready(), before = bytes(f.root);
    await expect(open({ ...f.options, appStorageKind })).rejects.toMatchObject({ code: appStorageKind.includes("~") ? "MEMORY_SCOPE_DENIED" : "STORAGE_KEY_INVALID" });
    const writer = await open(f.options);
    await expect(writer.storage.commit({ kind: `${APP.appId}~sessions`, id: "new-session", expectedVersion: 0, metadata: {} }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
  });

  it.each(["deny", "revoke", "cancel", "close"] as const)("refuses commit after final authorization wait when %s occurs", async action => {
    const f = await ready(), c = await controlled(f.options), before = bytes(f.root), body = encode(CLEANED), wiped = watchWipes(CLEANED);
    c.holdAt(1);
    const operation = c.writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: { state: "cleaned" }, secureBody: body });
    await c.gate.entered; const closed = action === "close" ? c.writer.close() : undefined;
    if (action !== "close") c[action](); c.gate.release();
    await expect(operation).rejects.toMatchObject({ code: action === "cancel" || action === "close" ? "CANCELLED" : "MEMORY_SCOPE_DENIED" });
    await closed; expect(bytes(f.root)).toEqual(before); expect(decode(body)).toBe(CLEANED);
    expect(wiped).toHaveLength(1); expect([...wiped[0]!].every(value => value === 0)).toBe(true);
  });

  it.each(["get", "list", "readSecure"] as const)("snapshots the %s input before the first authorization wait", async method => {
    const f = await ready(), c = await controlled(f.options), request = { ...KEY }, before = bytes(f.root);
    c.holdAt(1); const operation = c.writer.storage[method](request); await c.gate.entered;
    request.id = "other"; request.kind = `${APP.appId}~sessions`; c.gate.release(); const result = await operation;
    if (method === "get") expect(result).toMatchObject({ id: "current", metadata: { state: "original" } });
    else if (method === "list") expect(result).toMatchObject({ records: [{ id: "current" }, { id: "other" }] });
    else expect(decode(result as Uint8Array)).toBe(ORIGINAL);
    expect(bytes(f.root)).toEqual(before);
  });

  it("freezes the open kind and snapshots commit identity, version, nested metadata and shared body bytes", async () => {
    const f = await ready(), c = await controlled(f.options);
    c.input.appStorageKind = "changed-index";
    const body = new Uint8Array(new SharedArrayBuffer(encode(CLEANED).byteLength)); body.set(encode(CLEANED));
    const request = { ...KEY, expectedVersion: 1, metadata: { nested: { state: "cleaned" } }, secureBody: body };
    c.holdAt(1); const operation = c.writer.storage.commit(request); await c.gate.entered;
    request.kind = `${APP.appId}~sessions`; request.id = "other"; request.expectedVersion = 0;
    request.metadata.nested.state = "mutated"; body.fill(65); c.gate.release();
    expect(await operation).toMatchObject({ ...KEY, version: 2, metadata: { nested: { state: "cleaned" } } });
    expect(decode(await c.writer.storage.readSecure(KEY))).toBe(CLEANED);
    expect([...body].every(value => value === 65)).toBe(true);
    expect(await c.writer.storage.get({ kind: KIND, id: "other" })).toMatchObject({ version: 1, metadata: { state: "other" } });
  });

  it("retains a dispatched commit when current authorization rejects its delivery, then reconciles by reopening", async () => {
    const f = await ready(), writer = await open({ ...f.options, assertCurrent: () => {
      const record: { metadata: { state: string } } = JSON.parse(readFileSync(join(f.root, "records", KIND, "current.json"), "utf8"));
      if (record.metadata.state === "cleaned") throw createPrologueError("MEMORY_SCOPE_DENIED", "App maintenance was revoked after dispatch.");
    } });
    const body = encode(CLEANED), wiped = watchWipes(CLEANED);
    await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: { state: "cleaned" }, secureBody: body }))
      .rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(decode(body)).toBe(CLEANED); expect(wiped).toHaveLength(1); await writer.close();
    const reopened = await open(f.options);
    expect(await reopened.storage.get(KEY)).toMatchObject({ version: 2, metadata: { state: "cleaned" } });
    expect(decode(await reopened.storage.readSecure(KEY))).toBe(CLEANED);
  });

  it("freezes shared metadata bytes using the Node JSON representation before authorization", async () => {
    const f = await ready(), c = await controlled(f.options), shared = new Uint8Array(new SharedArrayBuffer(1)); shared[0] = 7;
    const metadata = { counters: shared, at: new Date("2026-10-25T00:00:00.000Z"), absent: undefined,
      nested: { values: [undefined, NaN, Infinity] }, converted: { toJSON(key: string) { return { originalKey: key, value: shared[0] }; } } };
    const body = encode(CLEANED), wiped = watchWipes(CLEANED);
    c.holdAt(1); const operation = c.writer.storage.commit({ ...KEY, expectedVersion: 1, metadata, secureBody: body });
    await c.gate.entered; shared[0] = 9; metadata.at.setFullYear(2030); c.gate.release(); await operation; await c.writer.close();
    const reopened = await open(f.options);
    expect((await reopened.storage.get(KEY))?.metadata).toEqual({ counters: { 0: 7 }, at: "2026-10-25T00:00:00.000Z",
      nested: { values: [null, null, null] }, converted: { originalKey: "converted", value: 7 } });
    expect(shared[0]).toBe(9); expect(decode(body)).toBe(CLEANED); expect(wiped).toHaveLength(1);
    expect([...wiped[0]!].every(value => value === 0)).toBe(true);
  });

  it("rejects nonserializable metadata safely before any App storage write", async () => {
    const f = await ready(), writer = await open(f.options), before = bytes(f.root), body = encode(CLEANED);
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    for (const metadata of [cycle, { integer: 1n }]) {
      await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata, secureBody: body }))
        .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    }
    expect(bytes(f.root)).toEqual(before); expect(decode(body)).toBe(CLEANED);
  });

  it.each(["get", "list", "readSecure"] as const)("does not deliver %s after revocation during the final authorization", async method => {
    const f = await ready(), c = await controlled(f.options), before = bytes(f.root), wiped = watchWipes(ORIGINAL);
    c.holdAt(2); const operation = c.writer.storage[method](KEY); await c.gate.entered; c.revoke(); c.gate.release();
    await expect(operation).rejects.toMatchObject({ code: "MEMORY_SCOPE_DENIED" });
    expect(bytes(f.root)).toEqual(before);
    if (method === "readSecure") { expect(wiped).toHaveLength(1); expect([...wiped[0]!].every(value => value === 0)).toBe(true); }
  });

  it.each(["cancel", "close"] as const)("erases an undelivered decrypted body when %s occurs at final authorization", async action => {
    const f = await ready(), c = await controlled(f.options), before = bytes(f.root), wiped = watchWipes(ORIGINAL);
    c.holdAt(2); const operation = c.writer.storage.readSecure(KEY); await c.gate.entered;
    const closed = action === "close" ? c.writer.close() : undefined; if (action === "cancel") c.cancel(); c.gate.release();
    await expect(operation).rejects.toMatchObject({ code: "CANCELLED" }); await closed;
    expect(wiped).toHaveLength(1); expect([...wiped[0]!].every(value => value === 0)).toBe(true); expect(bytes(f.root)).toEqual(before);
    if (action === "close") await expect(c.writer.storage.get(KEY)).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });
  });

  it.each(["missing", "malformed"] as const)("does not repair a %s key or modify the target", async damage => {
    const f = await ready(), key = join(f.root, "storage.key");
    if (damage === "missing") rmSync(key); else writeFileSync(key, "invalid key");
    const before = bytes(f.root);
    await expect(open(f.options)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" }); expect(bytes(f.root)).toEqual(before);
  });

  it("allows an explicitly authorized first record when an existing keyed root has no records directory", async () => {
    const f = await ready();
    // An offline empty archive can retain its original key while the App explicitly recreates its own index.
    rmSync(join(f.root, "records"), { recursive: true });
    const before = bytes(f.root), writer = await open(f.options); expect(bytes(f.root)).toEqual(before);
    await writer.storage.commit({ ...KEY, expectedVersion: 0, metadata: { state: "cleaned" }, secureBody: encode(CLEANED) });
    expect(await writer.storage.get(KEY)).toMatchObject({ version: 1, metadata: { state: "cleaned" } });
    expect(decode(await writer.storage.readSecure(KEY))).toBe(CLEANED); await writer.close();
    expect(bytes(f.root)["storage.key"]).toEqual(before["storage.key"]);
  });

  it("rejects a same-content replacement root without touching either the retained or replacement copy", async () => {
    const f = await ready(), writer = await open(f.options), original = `${f.root}-original`; roots.push(original);
    renameSync(f.root, original); cpSync(original, f.root, { recursive: true }); const before = bytes(f.root);
    await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: {}, secureBody: encode(CLEANED) }))
      .rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    await writer.close(); expect(bytes(f.root)).toEqual(before); expect(bytes(original)).toEqual(before);
  });

  it("leaves an interrupted App CAS in place and rejects malformed record identities", async () => {
    const f = await ready(), writer = await open(f.options);
    const undamaged = bytes(f.root);
    await expect(writer.storage.commit({ kind: KIND, id: "../escape", expectedVersion: 0, metadata: {} }))
      .rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect(bytes(f.root)).toEqual(undamaged);
    writeFileSync(join(f.root, "records", KIND, "current.json.cas"), ""); const before = bytes(f.root);
    await expect(writer.storage.commit({ ...KEY, expectedVersion: 1, metadata: {}, secureBody: encode(CLEANED) }))
      .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(writer.storage.readSecure(KEY)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(bytes(f.root)).toEqual(before);
  });
});
