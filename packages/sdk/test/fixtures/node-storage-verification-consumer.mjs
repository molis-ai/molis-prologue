import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createNodeHost, verifyNodeStorageContents } from "@prologue/sdk/node";

// This exact public consumer also runs after installing the controlled archive in an empty directory.
let networkCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { networkCalls++; throw new Error("Network is forbidden in this offline contract"); };
after(() => { globalThis.fetch = originalFetch; assert.equal(networkCalls, 0, "NSV-06: zero model/network calls"); });
const KIND = "io.molis.snapshot~records", OTHER = "another-owner~records";
const BODY = "test-only retained SDK body";
const recordPath = (root, id, kind = KIND) => join(root, "records", kind, id + ".json");
const idFor = index => String(index).padStart(5, "0");

function temporary(t) {
  const base = mkdtempSync(join(tmpdir(), "sdk-storage-verification-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const live = join(base, "live"), archive = join(base, "archive");
  mkdirSync(live, { mode: 0o700 }); mkdirSync(archive, { mode: 0o700 });
  return { base, live, archive };
}

// Content digests here measure the zero-write contract; key/body bytes never appear in diagnostics.
function fingerprint(root) {
  if (lstatSync(root, { throwIfNoEntry: false }) === undefined) return undefined;
  const entries = [];
  function visit(path, relative) {
    const info = lstatSync(path);
    entries.push({ relative, mode: info.mode, uid: info.uid, gid: info.gid, ino: info.ino, nlink: info.nlink,
      mtime: info.mtimeMs, ctime: info.ctimeMs, size: info.size,
      ...(info.isSymbolicLink() ? { link: readlinkSync(path) } : info.isFile() ? { digest: createHash("sha256").update(readFileSync(path)).digest("hex") } : {}) });
    if (info.isDirectory()) for (const child of readdirSync(path).sort()) visit(join(path, child), relative + "/" + child);
  }
  visit(root, ""); return entries;
}

async function unchanged(f, work) {
  const before = [fingerprint(f.live), fingerprint(f.archive)];
  try { return await work(); }
  finally { assert.deepEqual([fingerprint(f.live), fingerprint(f.archive)], before, "NSV-02: both roots, all bytes, modes, inodes and claims stay unchanged"); }
}

function verify(f, overrides = {}) {
  return verifyNodeStorageContents({ storageRoot: f.archive, keyRoot: f.live, assertCurrent() {}, ...overrides });
}

async function refused(f, code, overrides = {}) {
  await unchanged(f, () => assert.rejects(verify(f, overrides), error => {
    assert.equal(error.code, code);
    const publicError = JSON.stringify(error);
    assert.equal(publicError.includes(f.base), false, "no internal absolute path in public errors");
    assert.equal(publicError.includes(BODY), false, "no body in public errors");
    assert.equal(publicError.includes("private-fence-detail"), false, "no callback or cancellation reason in public errors");
    return true;
  }));
}

async function seed(t, sealed = true, count = 1002) {
  const f = temporary(t), storage = createNodeHost({ storageRoot: f.live }).storage;
  for (let index = 0; index < count; index++) await storage.commit({ kind: KIND, id: idFor(index), expectedVersion: 0, metadata: { index },
    ...(sealed && [0, 1, count - 1].includes(index) ? { secureBody: index === 0 ? new Uint8Array() : Buffer.from(BODY) } : {}) });
  if (sealed) {
    const file = recordPath(f.live, "00001"), envelope = JSON.parse(readFileSync(file, "utf8"));
    envelope.tombstoned = true; writeFileSync(file, JSON.stringify(envelope));
    assert.equal((await storage.get({ kind: KIND, id: "00001" })).tombstoned, true);
    assert.equal(Buffer.from(await storage.readSecure({ kind: KIND, id: "00001" })).toString(), BODY, "public reader confirms the retained-cipher tombstone is valid");
    await storage.commit({ kind: OTHER, id: "kept", expectedVersion: 0, metadata: {}, secureBody: Buffer.from(BODY) });
  } else if (count > 1) await storage.remove({ kind: KIND, id: "00001", expectedVersion: 1 });
  rmSync(join(f.live, "leases"), { recursive: true, force: true });
  cpSync(f.live, f.archive, { recursive: true });
  rmSync(join(f.archive, "storage.key"), { force: true });
  return { ...f, storage };
}

function corruptTag(path) {
  const record = JSON.parse(readFileSync(path, "utf8"));
  const tag = Buffer.from(record.secure.tag, "base64"); tag[0] ^= 1;
  record.secure.tag = tag.toString("base64"); writeFileSync(path, JSON.stringify(record));
}

test("NSV-01/02: all kinds and pages, empty body and retained-cipher tombstone authenticate with no leases", async t => {
  const f = await seed(t);
  chmodSync(join(f.live, "storage.key"), 0o640);
  assert.equal(await unchanged(f, () => verify(f)), undefined);
  assert.equal(await unchanged(f, () => verify(f, { storageRoot: f.live })), undefined, "snapshot may authenticate the same existing root");
  for (const root of [f.live, f.archive]) assert.equal(existsSync(join(root, "leases")), false);
  assert.equal(existsSync(join(f.archive, "storage.key")), false, "verification never copies a key into the archive");
  const keyPath = join(f.live, "storage.key"), original = readFileSync(keyPath);
  for (const [label, bytes] of [["wrong valid 32-byte key", randomBytes(32)], ["short key", randomBytes(31)], ["missing key", undefined]]) await t.test(label, async () => {
    if (bytes === undefined) rmSync(keyPath); else writeFileSync(keyPath, bytes);
    try { await refused(f, "STORAGE_ENCRYPTION_UNAVAILABLE"); }
    finally { writeFileSync(keyPath, original, { mode: 0o640 }); }
  });
  for (const [label, id, kind] of [["empty sealed body", "00000", KIND], ["sealed tombstone", "00001", KIND], ["last-page cipher", "01001", KIND], ["another owner kind", "kept", OTHER]]) await t.test(label, async () => {
    const path = recordPath(f.archive, id, kind), bytes = readFileSync(path);
    corruptTag(path);
    try { await refused(f, "STORAGE_ENCRYPTION_UNAVAILABLE"); }
    finally { writeFileSync(path, bytes); }
  });
  assert.equal(await unchanged(f, () => verify(f)), undefined, "failure cleanup permits a later independent operation");
});

test("NSV-03: empty/checkpoint-only/1002 metadata records have no encryption-key dependency", async t => {
  const empty = temporary(t);
  assert.equal(await unchanged(empty, () => verify(empty)), undefined);
  mkdirSync(join(empty.archive, "checkpoints"));
  writeFileSync(join(empty.archive, "checkpoints", "kept.json"), JSON.stringify({ id: "kept", before: [["file", "test-only checkpoint"]] }));
  assert.equal(await unchanged(empty, () => verify(empty)), undefined);
  const f = await seed(t, false);
  assert.equal(existsSync(join(f.live, "storage.key")), false);
  assert.equal(await unchanged(f, () => verify(f)), undefined);
  // An unusable key must not become a dependency when no sealed record asks for one.
  mkdirSync(join(f.live, "storage.key"));
  assert.equal(await unchanged(f, () => verify(f)), undefined);
  for (const root of [empty.live, empty.archive, f.archive]) assert.equal(existsSync(join(root, "storage.key")), false);
});

test("NSV-03: metadata-only archives remain verifiable when the original key-root directory is gone", async t => {
  const f = await seed(t, false);
  rmSync(f.live, { recursive: true, force: true });
  assert.equal(await unchanged(f, () => verify(f)), undefined);
  assert.equal(existsSync(f.live), false, "the operation does not recreate the original root");
  await refused(f, "STORAGE_UNAVAILABLE", { keyRoot: "relative-key-root" });
  await refused(f, "STORAGE_UNAVAILABLE", { keyRoot: recordPath(f.archive, "00000") });
  const linkedRoot = join(f.base, "linked-key-root"); symlinkSync(f.archive, linkedRoot);
  await refused(f, "STORAGE_UNAVAILABLE", { keyRoot: linkedRoot });
  const controller = new AbortController(); controller.abort();
  await refused(f, "CANCELLED", { signal: controller.signal });
  let current = true;
  setImmediate(() => { current = false; });
  await refused(f, "EFFECT_NOT_AUTHORIZED", { assertCurrent() { if (!current) throw new Error("private-fence-detail"); } });
  assert.equal(existsSync(f.live), false);
});

test("NSV-01/02: each sealed record shape still requires the original key-root directory", async t => {
  for (const entry of [
    { label: "only a last-page body", count: 1002, id: "01001", kind: KIND, empty: false, tombstone: false },
    { label: "only an empty body", count: 3, id: "00000", kind: KIND, empty: true, tombstone: false },
    { label: "only a retained-cipher tombstone", count: 3, id: "00000", kind: KIND, empty: false, tombstone: true },
    { label: "only another owner kind", count: 3, id: "kept", kind: OTHER, empty: false, tombstone: false },
  ]) await t.test(entry.label, async () => {
    const f = await seed(t, false, entry.count);
    await f.storage.commit({ kind: entry.kind, id: entry.id, expectedVersion: entry.kind === OTHER ? 0 : 1,
      metadata: {}, secureBody: entry.empty ? new Uint8Array() : Buffer.from(BODY) });
    const path = recordPath(f.live, entry.id, entry.kind);
    if (entry.tombstone) {
      const envelope = JSON.parse(readFileSync(path, "utf8"));
      envelope.tombstoned = true; writeFileSync(path, JSON.stringify(envelope));
    }
    mkdirSync(join(f.archive, "records", entry.kind), { recursive: true });
    cpSync(path, recordPath(f.archive, entry.id, entry.kind));
    assert.equal(await unchanged(f, () => verify(f)), undefined, "the archive authenticates before the original root is lost");
    rmSync(f.live, { recursive: true, force: true });
    await refused(f, "STORAGE_UNAVAILABLE");
    assert.equal(existsSync(f.live), false);
  });
});

test("NSV-04: authenticate the archive with the original Home key, without reading live records or copying keys", async t => {
  const f = await seed(t, true, 3), livePath = recordPath(f.live, "00000"), good = readFileSync(livePath);
  corruptTag(livePath);
  assert.equal(await unchanged(f, () => verify(f)), undefined, "live corrupt + archive good passes");
  writeFileSync(livePath, good);
  corruptTag(recordPath(f.archive, "00000"));
  await refused(f, "STORAGE_ENCRYPTION_UNAVAILABLE"); // live good + archive corrupt refuses
  assert.equal(existsSync(join(f.archive, "storage.key")), false);
});

test("NSV-02: invalid envelopes, unresolved claims and linked/special paths refuse without repairs", async t => {
  const f = await seed(t, true, 3), path = recordPath(f.archive, "00000"), original = readFileSync(path);
  for (const [label, bad] of [["malformed JSON", "{"], ["bad metadata", JSON.stringify({ version: 1, updatedAtMs: 1, metadata: [], tombstoned: false })],
    ["bad base64", JSON.stringify({ ...JSON.parse(original), secure: { iv: "bad", tag: "bad", body: "" } })]]) await t.test(label, async () => {
    writeFileSync(path, bad);
    try { await refused(f, "STORAGE_RECONCILE_REQUIRED"); } finally { writeFileSync(path, original); }
  });
  const claim = path + ".cas"; writeFileSync(claim, "unresolved original claim", { mode: 0o600 });
  await refused(f, "STORAGE_RECONCILE_REQUIRED"); rmSync(claim);
  for (const link of ["symbolic record", "hard-linked record"]) await t.test(link, async () => {
    rmSync(path);
    if (link === "symbolic record") symlinkSync(recordPath(f.live, "00000"), path); else linkSync(recordPath(f.live, "00000"), path);
    try { await refused(f, "STORAGE_RECONCILE_REQUIRED"); } finally { rmSync(path); writeFileSync(path, original); }
  });
  const key = join(f.live, "storage.key"), bytes = readFileSync(key), other = join(f.base, "private-key-fixture");
  writeFileSync(other, bytes); rmSync(key); symlinkSync(other, key);
  await refused(f, "STORAGE_ENCRYPTION_UNAVAILABLE"); rmSync(key); writeFileSync(key, bytes, { mode: 0o600 });
  const badKind = join(f.archive, "records", "linked-owner"); symlinkSync(join(f.live, "records", KIND), badKind);
  await refused(f, "STORAGE_RECONCILE_REQUIRED"); rmSync(badKind);
  await refused(f, "STORAGE_UNAVAILABLE", { storageRoot: join(f.archive, "missing") });
  await refused(f, "STORAGE_UNAVAILABLE", { keyRoot: join(f.live, "missing") });
  await refused(f, "STORAGE_UNAVAILABLE", { storageRoot: "relative-root" });
});

test("NSV-05: cancellation and synchronous currentness fences stop success, sanitize details and leave no handles", async t => {
  const f = await seed(t), early = new AbortController(); early.abort(new Error("private-fence-detail"));
  await refused(f, "CANCELLED", { signal: early.signal });
  const during = new AbortController(); let calls = 0;
  await refused(f, "CANCELLED", { signal: during.signal, assertCurrent() { if (++calls === 50) during.abort(new Error("private-fence-detail")); } });
  assert.equal(calls, 50, "the cancellation happened during enumeration after sealed records were read");
  let current = true;
  setImmediate(() => { current = false; });
  await refused(f, "EFFECT_NOT_AUTHORIZED", { assertCurrent() { if (!current) throw new Error("private-fence-detail"); } });
  await refused(f, "EFFECT_NOT_AUTHORIZED", { assertCurrent: async () => { throw new Error("private-fence-detail"); } });
  let seen = 0;
  await refused(f, "EFFECT_NOT_AUTHORIZED", { assertCurrent() { if (++seen === 50) throw new Error("private-fence-detail"); } });
  assert.equal(await unchanged(f, () => verify(f)), undefined);
  assert.equal(Buffer.from(await f.storage.readSecure({ kind: KIND, id: "00001" })).toString(), BODY);
  const next = await f.storage.commit({ kind: KIND, id: "next", expectedVersion: 0, metadata: { after: true }, secureBody: Buffer.from(BODY) });
  assert.equal(next.version, 1);
  assert.equal(Buffer.from(await f.storage.readSecure({ kind: KIND, id: "next" })).toString(), BODY, "ordinary public reads/writes retain their semantics");
});
