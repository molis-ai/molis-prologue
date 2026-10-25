import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createNodeHost, verifyNodeStorageContents } from "@prologue/sdk/node";

// Wrap real filesystem calls only to place real external mutations at deterministic I/O boundaries.
// No SDK hook, fake stat, decoded body, model, Runtime or network is involved.
const disk = Object.fromEntries(Object.entries(fs).filter(([, value]) => typeof value === "function"));
const KIND = "inspection~records", OTHER = "later-owner~records", BODY = "test-only inspection body";
const pathFor = (root, id, kind = KIND) => join(root, "records", kind, id + ".json");
let fetches = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { fetches++; throw new Error("offline contract"); };
after(() => { globalThis.fetch = originalFetch; assert.equal(fetches, 0, "NSV-06: zero network calls"); });

async function seed(t, count = 1, sealed = true) {
  const base = disk.realpathSync(disk.mkdtempSync(join(tmpdir(), "sdk-inspection-races-"))), live = join(base, "live"), archive = join(base, "archive");
  t.after(() => disk.rmSync(base, { recursive: true, force: true }));
  const storage = createNodeHost({ storageRoot: live }).storage;
  for (let i = 0; i < count; i++) await storage.commit({ kind: KIND, id: String(i).padStart(5, "0"), expectedVersion: 0,
    metadata: { i }, ...(sealed ? { secureBody: Buffer.from(BODY) } : {}) });
  await storage.commit({ kind: OTHER, id: "kept", expectedVersion: 0, metadata: {} });
  disk.cpSync(live, archive, { recursive: true });
  disk.rmSync(join(archive, "storage.key"), { force: true });
  return { base, live, archive, storage };
}

function fingerprint(root) {
  const entries = [];
  function visit(path, relative) {
    const info = disk.lstatSync(path);
    entries.push({ relative, mode: info.mode, ino: info.ino, nlink: info.nlink, size: info.size, mtime: info.mtimeMs, ctime: info.ctimeMs,
      ...(info.isSymbolicLink() ? { link: disk.readlinkSync(path) } : info.isFile() ? { digest: createHash("sha256").update(disk.readFileSync(path)).digest("hex") } : {}) });
    if (info.isDirectory()) for (const child of disk.readdirSync(path).sort()) visit(join(path, child), relative + "/" + child);
  }
  visit(root, ""); return entries;
}

async function race(f, code, { target, seam, mutate }) {
  const handles = new Map(), buffers = [];
  let fired = false, expected;
  function change() {
    if (fired) return;
    fired = true; mutate();
    expected = [fingerprint(f.live), fingerprint(f.archive)];
  }
  fs.lstatSync = (...args) => {
    const info = disk.lstatSync(...args);
    if (seam === "after-lstat" && args[0] === target) change();
    return info;
  };
  fs.openSync = (...args) => {
    const fd = disk.openSync(...args); handles.set(fd, args[0]);
    if (seam === "after-open" && args[0] === target) change();
    return fd;
  };
  fs.closeSync = fd => { try { return disk.closeSync(fd); } finally { handles.delete(fd); } };
  fs.readFileSync = (...args) => {
    const bytes = disk.readFileSync(...args);
    if (Buffer.isBuffer(bytes)) buffers.push(bytes);
    const path = typeof args[0] === "number" ? handles.get(args[0]) : args[0];
    if (seam === "after-read" && path === target && !fired) queueMicrotask(change);
    if (seam === "during-read" && path === target) change();
    return bytes;
  };
  syncBuiltinESMExports();
  try {
    await assert.rejects(verifyNodeStorageContents({ storageRoot: f.archive, keyRoot: f.live, assertCurrent() {} }), error => {
      assert.equal(error.code, code);
      assert.equal(JSON.stringify(error).includes(f.base), false, "errors expose no absolute path");
      assert.equal(JSON.stringify(error).includes(BODY), false, "errors expose no body");
      return true;
    });
  } finally {
    for (const name of ["lstatSync", "openSync", "closeSync", "readFileSync"]) fs[name] = disk[name];
    syncBuiltinESMExports();
    assert.equal(fired, true, "the real filesystem mutation was reached");
    assert.equal(handles.size, 0, "every inspection descriptor is closed on refusal");
    for (const bytes of buffers) assert.equal(bytes.every(byte => byte === 0), true, "inspection-owned read buffers are wiped on refusal");
    assert.deepEqual([fingerprint(f.live), fingerprint(f.archive)], expected, "only the explicitly injected external mutation changed disk");
  }
}

test("NSV-07: frozen multi-page inventory refuses insertions, missing cursor records and kind changes", async t => {
  const seeded = await seed(t, 1002, false);
  for (const label of ["insert before cursor", "remove next-page cursor", "add kind", "remove later kind"]) await t.test(label, async () => {
    const f = { ...seeded, archive: join(seeded.base, label.replaceAll(" ", "-")) };
    disk.cpSync(seeded.live, f.archive, { recursive: true });
    await race(f, "STORAGE_CONFLICT", { target: pathFor(f.archive, "00999"), seam: "after-read", mutate() {
      if (label === "insert before cursor") disk.copyFileSync(pathFor(f.archive, "00000"), pathFor(f.archive, "00000a"));
      if (label === "remove next-page cursor") disk.renameSync(pathFor(f.archive, "01000"), join(f.base, "held-record"));
      if (label === "add kind") disk.mkdirSync(join(f.archive, "records", "new-owner~records"));
      if (label === "remove later kind") disk.renameSync(join(f.archive, "records", OTHER), join(f.base, "held-kind"));
    } });
  });
});

test("NSV-08: ordinary Node storage has no inspection lifecycle or enumeration surface", async t => {
  const f = await seed(t);
  for (const name of ["closeInspection", "recordKinds", "inspection", "keyRoot", "closed"]) assert.equal(name in f.storage, false, name);
  await verifyNodeStorageContents({ storageRoot: f.archive, keyRoot: f.live, assertCurrent() {} });
  assert.equal(Buffer.from(await f.storage.readSecure({ kind: KIND, id: "00000" })).toString(), BODY);
  await f.storage.commit({ kind: KIND, id: "after", expectedVersion: 0, metadata: {}, secureBody: Buffer.from(BODY) });
  assert.equal(Buffer.from(await f.storage.readSecure({ kind: KIND, id: "after" })).toString(), BODY);
});

test("NSV-09: a sealed record disappearing between list and readSecure is a conflict", async t => {
  const f = await seed(t), target = pathFor(f.archive, "00000");
  await race(f, "STORAGE_CONFLICT", { target, seam: "after-read", mutate() { disk.renameSync(target, join(f.base, "held-record")); } });
});

test("NSV-10: record and key path replacement cannot pass lstat/open/descriptor checks", async t => {
  for (const kind of ["record", "key"]) for (const seam of ["after-lstat", "after-open", "during-read"]) {
    for (const replacement of seam === "after-lstat" ? ["symlink", "inode"] : ["inode"]) await t.test(`${kind} ${seam} ${replacement}`, async child => {
      const f = await seed(child), target = kind === "key" ? join(f.live, "storage.key") : pathFor(f.archive, "00000");
      const other = join(f.base, "same-valid-bytes"); disk.copyFileSync(target, other);
      await race(f, "STORAGE_CONFLICT", { target, seam, mutate() {
        disk.renameSync(target, join(f.base, "held-original"));
        if (replacement === "symlink") disk.symlinkSync(other, target); else disk.copyFileSync(other, target);
      } });
    });
  }
});
