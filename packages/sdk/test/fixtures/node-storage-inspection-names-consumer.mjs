import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createNodeHost, verifyNodeStorageContents } from "@prologue/sdk/node";

const KIND = "inspection~records", BODY = "test-only archived body";
let fetches = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { fetches++; throw new Error("offline verification"); };
after(() => { globalThis.fetch = originalFetch; assert.equal(fetches, 0); });

async function seed(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sdk-inspection-names-"))), live = join(base, "live"), archive = join(base, "archive");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const storage = createNodeHost({ storageRoot: live }).storage;
  await storage.commit({ kind: KIND, id: "kept", expectedVersion: 0, metadata: { kept: true }, secureBody: Buffer.from(BODY) });
  cpSync(live, archive, { recursive: true }); rmSync(join(archive, "storage.key"));
  return { base, live, archive, storage };
}

// Digests measure the zero-write boundary without putting body or key bytes in test diagnostics.
function fingerprint(root) {
  if (lstatSync(root, { throwIfNoEntry: false }) === undefined) return undefined;
  const entries = [];
  function visit(path, relative) {
    const info = lstatSync(path);
    entries.push({ relative, mode: info.mode, uid: info.uid, gid: info.gid, ino: info.ino, nlink: info.nlink, size: info.size,
      mtime: info.mtimeMs, ctime: info.ctimeMs,
      ...(info.isSymbolicLink() ? { link: readlinkSync(path) } : info.isFile() ? { digest: createHash("sha256").update(readFileSync(path)).digest("hex") } : {}) });
    if (info.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name), relative + "/" + name);
  }
  visit(root, ""); return entries;
}

async function unchanged(f, run) {
  const before = [fingerprint(f.live), fingerprint(f.archive)];
  try { return await run(); }
  finally { assert.deepEqual([fingerprint(f.live), fingerprint(f.archive)], before, "NSV-11: both roots and original key remain unchanged"); }
}
const verify = (f, overrides = {}) => verifyNodeStorageContents({ storageRoot: f.archive, keyRoot: f.live, assertCurrent() {}, ...overrides });
async function refused(f, code, run) {
  await unchanged(f, () => assert.rejects(run(), error => {
    assert.equal(error.code, code);
    assert.equal(JSON.stringify(error).includes(f.base), false);
    assert.equal(JSON.stringify(error).includes(BODY), false);
    return true;
  }));
}

test("NSV-11: unsafe archive names are stored-data reconciliation failures, followed by successful recovery", async t => {
  for (const field of ["kind", "id"]) await t.test(field, async child => {
    const f = await seed(child), records = join(f.archive, "records");
    const good = field === "kind" ? join(records, KIND) : join(records, KIND, "kept.json");
    const bad = field === "kind" ? join(records, "unsafe kind") : join(records, KIND, "unsafe id.json");
    renameSync(good, bad);
    try { await refused(f, "STORAGE_RECONCILE_REQUIRED", () => verify(f)); }
    finally { renameSync(bad, good); }
    assert.equal(await unchanged(f, () => verify(f)), undefined);
    assert.equal(Buffer.from(await f.storage.readSecure({ kind: KIND, id: "kept" })).toString(), BODY);
  });
});

test("NSV-11: caller key errors and original root/key failures keep their existing codes", async t => {
  const f = await seed(t);
  await refused(f, "STORAGE_KEY_INVALID", () => f.storage.get({ kind: KIND, id: "unsafe id" }));
  await refused(f, "STORAGE_KEY_INVALID", () => f.storage.list({ kind: "unsafe kind" }));
  await refused(f, "STORAGE_UNAVAILABLE", () => verify(f, { keyRoot: join(f.base, "missing-original-root") }));
  const key = join(f.live, "storage.key"), original = readFileSync(key);
  writeFileSync(key, original.subarray(0, 31));
  try { await refused(f, "STORAGE_ENCRYPTION_UNAVAILABLE", () => verify(f)); }
  finally { writeFileSync(key, original); original.fill(0); }
  assert.equal(await unchanged(f, () => verify(f)), undefined);
});
