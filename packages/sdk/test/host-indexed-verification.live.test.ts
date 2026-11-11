import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { createNodeHost, verifyNodeStorageContents } from "../src/node.js";
import { createRuntime } from "../src/index.js";
const root = () => mkdtempSync(join(tmpdir(), "prologue-indexed-verify-synthetic-"));
const snapshot = (root: string) => {
  const out: Record<string, string> = {};
  const read = (path: string) => { for (const entry of readdirSync(path, { withFileTypes: true })) {
    const file = join(path, entry.name); if (entry.isDirectory()) read(file); else out[relative(root, file)] = readFileSync(file).toString("base64");
  } }; read(root); return out;
};
const app = { appId: "indexed.verify", appVersion: "1.0.0" }, kind = app.appId + "~memories";
async function ready() {
  const storageRoot = root(), host = createNodeHost({ storageRoot, memoryStorageFormat: "indexed-v1", exclusiveOwner: true });
  const runtime = await createRuntime({ app, host });
  for (const [type, id, body] of [[kind, "a", "sealed".repeat(4000)], [app.appId + "~memory-candidates", "b", "candidate"], ["app-index", "file", "file-body"]]) {
    await host.storage.commit({ kind: type!, id: id!, expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode(body!) });
  }
  await runtime.shutdown();
  return { storageRoot, keyRoot: storageRoot, assertCurrent: () => {} };
}
it("existing public full verifier authenticates both layouts with the original key and zero writes", async () => {
  const options = await ready(), before = snapshot(options.storageRoot);
  await verifyNodeStorageContents(options); expect(snapshot(options.storageRoot)).toEqual(before);
  const db = new DatabaseSync(join(options.storageRoot, "records.sqlite"));
  const row = db.prepare("SELECT envelope FROM records WHERE kind=? AND id='b'").get(app.appId + "~memory-candidates")!;
  const value = JSON.parse(Buffer.from(row.envelope as Uint8Array).toString()); value.secure.tag = Buffer.alloc(16).toString("base64");
  db.prepare("UPDATE records SET envelope=? WHERE kind=? AND id='b'").run(Buffer.from(JSON.stringify(value)), app.appId + "~memory-candidates"); db.close();
  const corrupted = snapshot(options.storageRoot);
  await expect(verifyNodeStorageContents(options)).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
  expect(snapshot(options.storageRoot)).toEqual(corrupted);
});
it("hot journal and unsupported WAL layout are rejected without creating or modifying files", async () => {
  const options = await ready(), file = join(options.storageRoot, "records.sqlite");
  const killed = spawnSync(process.execPath, ["--input-type=module", "-e", `import{DatabaseSync}from'node:sqlite';const d=new DatabaseSync(process.argv[1]);d.exec('PRAGMA cache_size=1;BEGIN IMMEDIATE');d.prepare('UPDATE records SET envelope=zeroblob(100000) WHERE id=?').run('a');process.kill(process.pid,'SIGKILL')`, file]);
  expect(killed.signal).toBe("SIGKILL");
  const hot = snapshot(options.storageRoot);
  await expect(verifyNodeStorageContents(options)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(snapshot(options.storageRoot)).toEqual(hot);
  const walRoot = root(), db = new DatabaseSync(join(walRoot, "records.sqlite"));
  // Version 1 so the only thing wrong is WAL.
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id)); PRAGMA user_version=1"); db.close();
  const wal = snapshot(walRoot);
  await expect(verifyNodeStorageContents({ storageRoot: walRoot, keyRoot: walRoot, assertCurrent: () => {} })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
  expect(snapshot(walRoot)).toEqual(wal);
});
it("wrong table/kind and changed current bytes fail closed in the same verifier", async () => {
  for (const schema of ["CREATE TABLE records(garbage BLOB)", "CREATE TABLE records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id)); INSERT INTO records VALUES('foreign','a',X'00'); PRAGMA user_version=1"]) {
    // The second fixture is a current-version file whose only fault is the foreign kind.
    const storageRoot = root(), db = new DatabaseSync(join(storageRoot, "records.sqlite")); db.exec(schema); db.close();
    const before = snapshot(storageRoot);
    await expect(verifyNodeStorageContents({ storageRoot, keyRoot: storageRoot, assertCurrent: () => {} })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(snapshot(storageRoot)).toEqual(before);
  }
  const options = await ready(); let fences = 0;
  await expect(verifyNodeStorageContents({ ...options, assertCurrent: () => {
    if (++fences !== 3) return;
    const db = new DatabaseSync(join(options.storageRoot, "records.sqlite"));
    const row = db.prepare("SELECT envelope FROM records WHERE id='a'").get()!;
    const value = JSON.parse(Buffer.from(row.envelope as Uint8Array).toString()); value.metadata = { changed: true };
    db.prepare("UPDATE records SET envelope=? WHERE id='a'").run(Buffer.from(JSON.stringify(value))); db.close();
  } })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
});

it("the indexed store names its format version in the file, and any other version is refused without writing", async () => {
  const options = await ready(), file = join(options.storageRoot, "records.sqlite");
  const read = new DatabaseSync(file, { readOnly: true });
  try { expect(read.prepare("PRAGMA user_version").get()?.user_version).toBe(1); } finally { read.close(); }
  for (const version of [0, 2]) {
    const db = new DatabaseSync(file); db.exec(`PRAGMA user_version=${version}`); db.close();
    const before = snapshot(options.storageRoot);
    await expect(verifyNodeStorageContents(options)).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    const opened = (async () => {
      const runtime = await createRuntime({ app, host: createNodeHost({ storageRoot: options.storageRoot, memoryStorageFormat: "indexed-v1", exclusiveOwner: true }) });
      try { await runtime.store.list({ kind: "memories" }); } finally { await runtime.shutdown(); }
    })();
    await expect(opened).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    expect(snapshot(options.storageRoot)).toEqual(before);
  }
});

it("file-layout verification rejects a database or exact sidecar that appears after capture without writing it", async () => {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const storageRoot = root(), host = createNodeHost({ storageRoot });
    const runtime = await createRuntime({ app, host });
    await host.storage.commit({ kind: "app-index", id: "file", expectedVersion: 0, metadata: {}, secureBody: new TextEncoder().encode("file-body") });
    await runtime.shutdown();
    const marker = join(storageRoot, "unrelated-marker"); writeFileSync(marker, "synthetic marker");
    let calls = 0, injected: ReturnType<typeof snapshot> | undefined;
    await expect(verifyNodeStorageContents({ storageRoot, keyRoot: storageRoot, assertCurrent: () => {
      if (++calls !== 2) return;
      // Preserve directory entry count too: root inode/nlink are not a DB absence boundary.
      unlinkSync(marker);
      const path = join(storageRoot, "records.sqlite" + suffix);
      if (suffix === "") { const db = new DatabaseSync(path); db.exec("CREATE TABLE wrong_layout(body BLOB)"); db.close(); }
      else writeFileSync(path, "synthetic unexpected sidecar");
      injected = snapshot(storageRoot);
    } })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
    expect(injected).toBeDefined();
    expect(snapshot(storageRoot)).toEqual(injected);
  }
});

it.each(["empty", "blob"])("whole-store verification rejects an invalid %s record identity without skipping or coercing it", async shape => {
  const storageRoot = root(), db = new DatabaseSync(join(storageRoot, "records.sqlite"));
  // A store of this format in every other respect, so the verifier reaches the record it is about.
  db.exec("CREATE TABLE records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id)); PRAGMA user_version=1");
  const envelope = shape === "empty" ? Buffer.from([0])
    : Buffer.from(JSON.stringify({ version: 1, updatedAtMs: 0, metadata: {}, tombstoned: false }));
  db.prepare("INSERT INTO records(kind,id,envelope) VALUES(?,?,?)").run(kind, shape === "empty" ? "" : Buffer.from("a"), envelope);
  db.close();
  const before = snapshot(storageRoot);
  await expect(verifyNodeStorageContents({ storageRoot, keyRoot: storageRoot, assertCurrent: () => {} }))
    .rejects.toMatchObject({ code: shape === "empty" ? "STORAGE_KEY_INVALID" : "STORAGE_RECONCILE_REQUIRED" });
  expect(snapshot(storageRoot)).toEqual(before);
});
