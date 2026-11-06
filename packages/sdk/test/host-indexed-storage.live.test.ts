import { createDecipheriv } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import fs, { mkdtempSync, readFileSync, existsSync, renameSync, copyFileSync, writeFileSync, statSync, utimesSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { createNodeHost, type NodeRecoveryCloseFailure } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const APP = { appId: "indexed.test", appVersion: "1.0.0" };
const KINDS = ["indexed.test~memories", "indexed.test~memory-candidates"] as const;
const runtimes = new Set<Runtime>();
const fresh = () => mkdtempSync(join(tmpdir(), "prologue-indexed-synthetic-"));
const bytes = (text: string) => new TextEncoder().encode(text);
const files = (root: string) => Object.fromEntries(fs.readdirSync(root, { recursive: true }).map(path => String(path)).sort()
  .map(path => [path, fs.statSync(join(root, path)).isFile() ? readFileSync(join(root, path)).toString("base64") : "directory"]));
async function opened(root = fresh()) {
  const host = createNodeHost({ storageRoot: root, exclusiveOwner: true, memoryStorageFormat: "indexed-v1" });
  const runtime = await createRuntime({ app: APP, host });
  runtimes.add(runtime);
  return { host, runtime, root, db: join(root, "records.sqlite") };
}
async function put(host: ReturnType<typeof createNodeHost>, id: string, text: string, kind: string = KINDS[0]) {
  return host.storage.commit({ kind, id, expectedVersion: 0, metadata: { label: "original" }, secureBody: bytes(text) });
}
afterEach(async () => { vi.restoreAllMocks(); syncBuiltinESMExports();
  for (const runtime of runtimes) await runtime.shutdown(); runtimes.clear();
});

it("NodeHost closeStorage ends only storage after Runtime shutdown and is concurrent/idempotent", async () => {
  const f = await opened(); await put(f.host, "A", "original"); await f.runtime.shutdown();
  expect((await f.host.storage.get({ kind: KINDS[0], id: "A" }))?.version).toBe(1);
  const before = files(f.root), closing = f.host.closeStorage(); expect(f.host.closeStorage()).toBe(closing);
  await closing; await f.host.closeStorage();
  await expect(f.host.storage.get({ kind: KINDS[0], id: "A" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  await expect(createRuntime({ app: APP, host: f.host })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(files(f.root)).toEqual(before); expect((await f.host.readClock()).wallTimeMs).toBeGreaterThan(0);
});

it("NodeHost closeStorage before the first Runtime prevents a fresh mount without writing a database", async () => {
  const root = fresh(), host = createNodeHost({ storageRoot: root, exclusiveOwner: true, memoryStorageFormat: "indexed-v1" });
  const before = files(root); await host.closeStorage();
  await expect(createRuntime({ app: APP, host })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(files(root)).toEqual(before); expect(existsSync(join(root, "records.sqlite"))).toBe(false);
});

it.each(["ordinary-read", "initialization"] as const)("NodeHost closeStorage retains the original connection after %s failed", async phase => {
  const seeded = await opened(); await put(seeded.host, "A", "retained original");
  let host = seeded.host;
  if (phase === "initialization") {
    await seeded.runtime.shutdown(); await host.closeStorage();
    host = createNodeHost({ storageRoot: seeded.root, exclusiveOwner: true, memoryStorageFormat: "indexed-v1" });
  }
  const before = files(seeded.root), nativeClose = DatabaseSync.prototype.close, retained = new Set<DatabaseSync>();
  const fault = vi.spyOn(DatabaseSync.prototype, "close").mockImplementation(function(this: DatabaseSync) {
    retained.add(this); throw new Error("injected before native close of the same indexed connection");
  });
  try {
    await expect(phase === "initialization" ? createRuntime({ app: APP, host }) : host.storage.get({ kind: KINDS[0], id: "A" }))
      .rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(fault).toHaveBeenCalledTimes(2); expect(retained.size).toBe(1);
    const connection = [...retained][0]!; expect(connection.isOpen).toBe(true);
    await seeded.runtime.shutdown(); expect(fault).toHaveBeenCalledTimes(2);
    const closing = host.closeStorage(); expect(host.closeStorage()).toBe(closing);
    let failure: NodeRecoveryCloseFailure | undefined;
    try { await closing; throw new Error("expected close failure"); }
    catch (error) {
      expect(error).toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED", close: host.closeStorage });
      failure = error as NodeRecoveryCloseFailure;
    }
    expect(Object.getOwnPropertyDescriptor(failure, "close")?.enumerable).toBe(false);
    expect(fault).toHaveBeenCalledTimes(3); expect(connection.isOpen).toBe(true);
    await expect(failure!.close()).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED", close: host.closeStorage });
    expect(fault).toHaveBeenCalledTimes(4); expect(files(seeded.root)).toEqual(before);
    fault.mockRestore(); await failure!.close(); await host.closeStorage(); expect(connection.isOpen).toBe(false);
    await expect(host.storage.get({ kind: KINDS[0], id: "A" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(files(seeded.root)).toEqual(before);
  } finally {
    fault.mockRestore(); await seeded.runtime.shutdown(); await host.closeStorage();
    for (const connection of retained) if (connection.isOpen) nativeClose.call(connection);
  }
});

describe("indexed complete bytes and storage lifecycle, real synthetic Node files", () => {
  it("is opt-in, lazy, exact kinds only, keyset pages bounded", async () => {
    const root = fresh(), unmounted = createNodeHost({ storageRoot: root, exclusiveOwner: true, memoryStorageFormat: "indexed-v1" });
    expect(existsSync(join(root, "records.sqlite"))).toBe(false);
    await put(unmounted, "plain", "outside", "app-index");
    expect(existsSync(join(root, "records.sqlite"))).toBe(false);
    const { host, runtime, db } = await opened();
    expect(existsSync(db)).toBe(false);
    await put(host, "a", "short"); await put(host, "b", "cross-page-".repeat(2000));
    await put(host, "c", "candidate", KINDS[1]);
    const page = await host.storage.list({ kind: KINDS[0], limit: 1 });
    expect(page.records.map(row => row.id)).toEqual(["a"]); expect(page.cost).toMatchObject({ scanned: 1, metadataReads: 1, directoryTraversal: "bounded" });
    expect((await host.storage.list({ kind: KINDS[0], limit: 1, cursor: page.cursor! })).records.map(row => row.id)).toEqual(["b"]);
    expect(new TextDecoder().decode(await host.storage.readSecure({ kind: KINDS[0], id: "b" }))).toBe("cross-page-".repeat(2000));
    expect(existsSync(join(db + "-journal"))).toBe(false);
    expect(existsSync(join(db, "..", "records", KINDS[0]))).toBe(false);
    const ordinaryRoot = fresh(), ordinary = createNodeHost({ storageRoot: ordinaryRoot });
    await put(ordinary, "a", "default"); expect(existsSync(join(ordinaryRoot, "records", KINDS[0], "a.json"))).toBe(true);
    expect(existsSync(join(ordinaryRoot, "records.sqlite"))).toBe(false);
    await runtime.shutdown();
  });

  it("refresh copies complete BLOBs and detects same length/version/counter raw payload mutation", async () => {
    const { host, db, runtime } = await opened(); await put(host, "a", "synthetic-original");
    const reader = host.storage.observations!(KINDS[0])!, capture = await reader.capture(["a", "absent"]);
    const steady = await capture.refresh(["a", "absent"]);
    expect(steady.records[0]).toBe(capture.records[0]); expect(steady.records[1]).toBeUndefined();
    expect(new TextDecoder().decode(capture.readSecure("a"))).toBe("synthetic-original");
    const sql = new DatabaseSync(db), envelope = sql.prepare("SELECT envelope FROM records WHERE kind=? AND id='a'").get(KINDS[0])!.envelope as Uint8Array;
    sql.close();
    const value = JSON.parse(Buffer.from(envelope).toString()), body = Buffer.from(value.secure.body), disk = readFileSync(db), at = disk.indexOf(body), before = statSync(db);
    expect(at).toBeGreaterThan(0); const counter = Buffer.from(disk.subarray(24, 28));
    disk[at] = disk[at] === 65 ? 66 : 65; writeFileSync(db, disk); utimesSync(db, before.atime, before.mtime);
    expect(readFileSync(db).subarray(24, 28)).toEqual(counter); expect(statSync(db).size).toBe(before.size);
    const changed = await capture.refresh(["a"]);
    expect(changed.records[0]?.version).toBe(capture.records[0]?.version); expect(changed.records[0]).not.toBe(capture.records[0]);
    expect(() => changed.readSecure("a")).toThrow(expect.objectContaining({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" }));
    await runtime.shutdown();
  });

  it("observation refresh preserves requested order and the first issued duplicate identity", async () => {
    const { host } = await opened(); await put(host, "a", "body-a"); await put(host, "b", "body-b");
    const captured = await host.storage.observations!(KINDS[0])!.capture(["a", "b", "a", "absent"]);
    expect(captured.records[2]).not.toBe(captured.records[0]);
    const refreshed = await captured.refresh(["b", "a", "a", "absent"]);
    expect(refreshed.ids).toEqual(["b", "a", "a", "absent"]);
    expect(refreshed.records[0]).toBe(captured.records[1]);
    expect(refreshed.records[1]).toBe(captured.records[0]);
    expect(refreshed.records[2]).toBe(captured.records[0]);
    expect(refreshed.records[3]).toBeUndefined();
    expect(new TextDecoder().decode(refreshed.readSecure("a"))).toBe("body-a");
    expect(new TextDecoder().decode(refreshed.readSecure("b"))).toBe("body-b");
    await expect(refreshed.refresh(["unissued"])).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect((await refreshed.refresh(["a"])).records[0]).toBe(captured.records[0]);
  });

  it("rejects DB and root replacement and close failures, never returns cached bytes", async () => {
    const { host, root, db } = await opened(); await put(host, "a", "same");
    const capture = await host.storage.observations!(KINDS[0])!.capture(["a"]);
    copyFileSync(db, db + ".replacement"); renameSync(db + ".replacement", db);
    await expect(capture.refresh(["a"])).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    const second = await opened(); await put(second.host, "a", "other");
    const observed = await second.host.storage.observations!(KINDS[0])!.capture(["a"]);
    renameSync(second.root, second.root + "-original"); fs.mkdirSync(second.root);
    await expect(observed.refresh(["a"])).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(root).not.toBe(second.root);
    const third = await opened(); await put(third.host, "a", "closing");
    const original = DatabaseSync.prototype.close;
    vi.spyOn(DatabaseSync.prototype, "close").mockImplementationOnce(function (this: DatabaseSync) { original.call(this); throw new Error("close unknown"); });
    await expect(third.host.storage.get({ kind: KINDS[0], id: "a" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(third.host.storage.get({ kind: KINDS[0], id: "absent" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(third.host.storage.list({ kind: KINDS[0] })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  });

  it("hot journal read fails without changing either file; only writable reopening recovers", async () => {
    const { host, db, root, runtime } = await opened(); await put(host, "a", "rollback-".repeat(16000));
    const killed = spawnSync(process.execPath, ["--input-type=module", "-e", `import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync(process.argv[1]); db.exec('PRAGMA cache_size=1; BEGIN IMMEDIATE'); db.prepare('UPDATE records SET envelope=zeroblob(200000) WHERE id=?').run('a'); process.kill(process.pid,'SIGKILL');`, db]);
    expect(killed.signal).toBe("SIGKILL"); expect(existsSync(db + "-journal")).toBe(true);
    const before = [readFileSync(db), readFileSync(db + "-journal")];
    await expect(host.storage.get({ kind: KINDS[0], id: "a" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(readFileSync(db)).toEqual(before[0]); expect(readFileSync(db + "-journal")).toEqual(before[1]);
    await runtime.shutdown();
    const reopened = await opened(root);
    expect(existsSync(db + "-journal")).toBe(false);
    expect(new TextDecoder().decode(await reopened.host.storage.readSecure({ kind: KINDS[0], id: "a" }))).toBe("rollback-".repeat(16000));
  });

  it("mixed CAS is preflighted; rename-after-error rolls back DB and every attempted file", async () => {
    const { host, root } = await opened(); await put(host, "a", "before"); await put(host, "old", "file-before", "app-index");
    const oldPath = join(root, "records", "app-index", "old.json"), originalBytes = readFileSync(oldPath);
    const updates = [
      { kind: KINDS[0], id: "a", expectedVersion: 1, metadata: {}, secureBody: bytes("after") },
      { kind: KINDS[1], id: "new-candidate", expectedVersion: 0, metadata: {}, secureBody: bytes("new") },
      { kind: "app-index", id: "old", expectedVersion: 1, metadata: {}, secureBody: bytes("file-after") },
      { kind: "app-index", id: "new", expectedVersion: 0, metadata: {}, secureBody: bytes("file-new") },
    ];
    const real = fs.renameSync; let injectedAfterRename = 0;
    vi.spyOn(fs, "renameSync").mockImplementation((from, to) => { real(from, to); if (String(to).endsWith("/new.json")) { injectedAfterRename += 1; throw Object.assign(new Error("rename reported failure"), { code: "ENOSPC" }); } });
    syncBuiltinESMExports();
    await expect(host.storage.commitBatch(updates)).rejects.toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED" });
    expect(injectedAfterRename).toBe(1); vi.restoreAllMocks(); syncBuiltinESMExports();
    expect(readFileSync(oldPath)).toEqual(originalBytes); expect(existsSync(join(root, "records", "app-index", "new.json"))).toBe(false);
    expect(new TextDecoder().decode(await host.storage.readSecure({ kind: KINDS[0], id: "a" }))).toBe("before");
    expect(await host.storage.get({ kind: KINDS[1], id: "new-candidate" })).toBeUndefined();
    expect((await host.storage.commitBatch(updates)).length).toBe(4);
    await expect(host.storage.commitBatch(updates)).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });

  it("unknown COMMIT invalidates this owner, preserves mixed file writes, and writable reopen confirms tombstone", async () => {
    const { host, root, db, runtime } = await opened(); await put(host, "a", "forgotten-".repeat(2000)); await put(host, "untouched", "retain");
    const sql = new DatabaseSync(db), old = Buffer.from(sql.prepare("SELECT envelope FROM records WHERE id='a'").get()!.envelope as Uint8Array);
    const other = Buffer.from(sql.prepare("SELECT envelope FROM records WHERE id='untouched'").get()!.envelope as Uint8Array); sql.close();
    const oldSealed = JSON.parse(old.toString()).secure, key = readFileSync(join(root, "storage.key"));
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(oldSealed.iv, "base64")); decipher.setAuthTag(Buffer.from(oldSealed.tag, "base64"));
    expect(Buffer.concat([decipher.update(Buffer.from(oldSealed.body, "base64")), decipher.final()]).toString()).toBe("forgotten-".repeat(2000));
    key.fill(0);
    const markers = (oldSealed.body as string).match(/.{32}/g)!;
    expect(markers.some(marker => readFileSync(db).includes(Buffer.from(marker)))).toBe(true);
    const real = DatabaseSync.prototype.exec;
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, statement: string) { real.call(this, statement); if (statement === "COMMIT") throw new Error("lost commit response"); });
    await expect(host.storage.remove({ kind: KINDS[0], id: "a", expectedVersion: 1 })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    vi.restoreAllMocks();
    await expect(host.storage.get({ kind: KINDS[0], id: "a" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await expect(host.storage.list({ kind: KINDS[0] })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await runtime.shutdown();
    const reopened = await opened(root);
    expect(await reopened.host.storage.get({ kind: KINDS[0], id: "a" })).toMatchObject({ tombstoned: true, hasSecureBody: false });
    const current = new DatabaseSync(db); expect(Buffer.from(current.prepare("SELECT envelope FROM records WHERE id='untouched'").get()!.envelope as Uint8Array)).toEqual(other); current.close();
    expect(readFileSync(db).includes(old)).toBe(false);
    const cipher = Buffer.from(JSON.parse(old.toString()).secure.body); expect(readFileSync(db).includes(cipher.subarray(0, 64))).toBe(false);
    expect(existsSync(db + "-journal")).toBe(false);
    const physical = readFileSync(db); // All live b-tree, free space, freelist and overflow pages, not SELECT output.
    expect(markers.some(marker => physical.includes(Buffer.from(marker)))).toBe(false);
    const mixed = await opened(); await put(mixed.host, "a", "db-before"); await put(mixed.host, "file", "file-before", "app-index");
    vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (this: DatabaseSync, statement: string) { real.call(this, statement); if (statement === "COMMIT") throw new Error("unknown mixed commit"); });
    await expect(mixed.host.storage.commitBatch([
      { kind: KINDS[0], id: "a", expectedVersion: 1, metadata: {}, secureBody: bytes("db-planned") },
      { kind: "app-index", id: "file", expectedVersion: 1, metadata: {}, secureBody: bytes("file-planned") },
    ])).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    vi.restoreAllMocks();
    expect(JSON.parse(readFileSync(join(mixed.root, "records", "app-index", "file.json"), "utf8")).version).toBe(2);
    await expect(mixed.host.storage.get({ kind: KINDS[0], id: "a" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    await mixed.runtime.shutdown();
    const reconciled = await opened(mixed.root);
    expect(new TextDecoder().decode(await reconciled.host.storage.readSecure({ kind: KINDS[0], id: "a" }))).toBe("db-planned");
    expect(new TextDecoder().decode(await reconciled.host.storage.readSecure({ kind: "app-index", id: "file" }))).toBe("file-planned");
  });
});

it("pins capture and refresh addresses against caller array mutation", async () => {
  const { host } = await opened(); await put(host, "A", "body-A"); await put(host, "B", "body-B");
  const reader = host.storage.observations!(KINDS[0])!, ids = ["A"];
  const captured = await reader.capture(ids); ids[0] = "B";
  expect(captured.ids).toEqual(["A"]);
  expect(() => captured.readSecure("B")).toThrow(expect.objectContaining({ code: "STORAGE_NOT_FOUND" }));
  expect(new TextDecoder().decode(captured.readSecure("A"))).toBe("body-A");
  await expect(captured.refresh(["B"])).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
  const selected = ["A"], refreshed = await captured.refresh(selected); selected[0] = "B";
  expect(refreshed.ids).toEqual(["A"]);
  expect(() => refreshed.readSecure("B")).toThrow(expect.objectContaining({ code: "STORAGE_NOT_FOUND" }));
  expect(new TextDecoder().decode(refreshed.readSecure("A"))).toBe("body-A");
  await expect(refreshed.refresh(["B"])).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
});

it("rejects extra triggers and changed primary-key collation before any target side effect", async () => {
  const { host, db } = await opened(); await put(host, "A", "formal"); await put(host, "B", "unselected", KINDS[1]);
  const raw = new DatabaseSync(db);
  raw.exec(`CREATE TRIGGER cross_kind AFTER UPDATE ON records BEGIN DELETE FROM records WHERE kind='${KINDS[1]}'; END`); raw.close();
  const before = readFileSync(db);
  const read = await host.storage.get({ kind: KINDS[0], id: "A" }).catch(error => error);
  const write = await host.storage.commit({ kind: KINDS[0], id: "A", expectedVersion: 1, metadata: {}, secureBody: bytes("changed") }).catch(error => error);
  const check = new DatabaseSync(db, { readOnly: true }), rows = check.prepare("SELECT kind,id FROM records ORDER BY kind,id").all(); check.close();
  expect(rows).toHaveLength(2);
  expect(read).toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" }); expect(write).toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(readFileSync(db)).toEqual(before);
  const other = await opened(); await put(other.host, "A", "formal");
  const collated = new DatabaseSync(other.db);
  collated.exec("BEGIN; ALTER TABLE records RENAME TO old; CREATE TABLE records(kind TEXT NOT NULL COLLATE NOCASE,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id)); INSERT INTO records SELECT * FROM old; DROP TABLE old; COMMIT"); collated.close();
  const altered = readFileSync(other.db);
  await expect(other.host.storage.get({ kind: KINDS[0], id: "A" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(readFileSync(other.db)).toEqual(altered);
});
