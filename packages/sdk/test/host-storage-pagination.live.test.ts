import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { MemoryStorage } from "../src/testing/api/index.js";
import type { HostStorage } from "../src/host/core/index.js";

const roots: string[] = [];
function temporary(): string {
  const root = mkdtempSync(join(tmpdir(), "prologue-storage-page-"));
  roots.push(root);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

async function seed(store: HostStorage, ids: readonly string[]): Promise<void> {
  for (const id of ids) await store.commit({ kind: "notes", id, expectedVersion: 0, metadata: {} });
}

describe("Host keyset continuation", () => {
  for (const mode of ["node", "memory"] as const) {
    it(`${mode}: deleting the consumed last record does not restart the list`, async () => {
      const store = mode === "node" ? createNodeHost({ storageRoot: temporary() }).storage : new MemoryStorage();
      await seed(store, ["d", "b", "a", "c"]);
      const first = await store.list({ kind: "notes", limit: 2 });
      expect(first.records.map((r) => r.id)).toEqual(["a", "b"]);
      expect(first.cursor).toBeDefined();
      expect(["a", "b", "c", "d"]).not.toContain(first.cursor);
      await store.remove({ kind: "notes", id: "b", expectedVersion: 1 });
      await store.purge({ kind: "notes", id: "b" });
      await seed(store, ["aa", "bb"]);
      const next = await store.list({ kind: "notes", limit: 2, cursor: first.cursor! });
      expect(next.records.map((r) => r.id)).toEqual(["bb", "c"]);
      const final = await store.list({ kind: "notes", limit: 2, cursor: next.cursor! });
      expect(final.records.map((r) => r.id)).toEqual(["d"]);
      expect(final.cursor).toBeUndefined();
      await expect(store.list({ kind: "other", cursor: first.cursor! })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
      await expect(store.list({ kind: "notes", cursor: first.cursor! + "x" })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
      const other = mode === "node" ? createNodeHost({ storageRoot: temporary() }).storage : new MemoryStorage();
      await expect(other.list({ kind: "notes", cursor: first.cursor! })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    });
  }

  it("Node: serialized cursor survives a fresh Host; even a copied key cannot move it to another root", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["private-record-a", "private-record-b", "private-record-c"]);
    const first = await store.list({ kind: "notes", limit: 1 });
    const token: string = JSON.parse(JSON.stringify(first.cursor));
    expect(token).not.toContain("private-record-a");
    expect(token).not.toContain(root);
    expect(Buffer.from(token, "base64url").toString("utf8")).not.toContain("private-record-a");
    const reopened = createNodeHost({ storageRoot: root }).storage;
    expect((await reopened.list({ kind: "notes", limit: 1, cursor: token })).records.map((r) => r.id)).toEqual(["private-record-b"]);
    const anotherRoot = temporary();
    copyFileSync(join(root, "storage.key"), join(anotherRoot, "storage.key"));
    const another = createNodeHost({ storageRoot: anotherRoot }).storage;
    await expect(another.list({ kind: "notes", cursor: token })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    const bytes = Buffer.from(token, "base64url");
    bytes[0] = bytes[0]! ^ 1;
    await expect(reopened.list({ kind: "notes", cursor: bytes.toString("base64url") })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
  });

  it("Node: cursor ciphertext cannot be used as an encrypted record body", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["a", "b"]);
    const token = (await store.list({ kind: "notes", limit: 1 })).cursor!;
    const bytes = Buffer.from(token, "base64url");
    const file = join(root, "records", "notes", "a.json");
    const envelope = JSON.parse(readFileSync(file, "utf8"));
    envelope.secure = { iv: bytes.subarray(0, 12).toString("base64"), tag: bytes.subarray(12, 28).toString("base64"), body: bytes.subarray(28).toString("base64") };
    writeFileSync(file, JSON.stringify(envelope));
    await expect(store.readSecure({ kind: "notes", id: "a" })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
  });

  it("Node: reports all enumerated names, including names filtered out before metadata reads", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["a", "b", "c"]);
    const dir = join(root, "records", "notes");
    writeFileSync(join(dir, "in-flight.tmp"), "");
    mkdirSync(join(dir, "extra-directory"));
    const page = await store.list({ kind: "notes", limit: 1 });
    expect(page.cost).toEqual({ scanned: 1, directoryEntries: 5, directoryEnumerations: 1, directoryTraversal: "full", metadataReads: 1 });
    expect((await store.list({ kind: "absent" })).cost).toEqual({ scanned: 0, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "full", metadataReads: 0 });
  });

  it.skipIf(process.platform === "win32")("Node: a vanished record consumes the page and still yields a continuation", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["b"]);
    // A directory name whose target has disappeared reproduces ENOENT during the real read.
    symlinkSync(join(root, "gone-record"), join(root, "records", "notes", "a.json"));
    const page = await store.list({ kind: "notes", limit: 1 });
    expect(page.records).toEqual([]);
    expect(page.cursor).toBeDefined();
    expect(page.cost).toEqual({ scanned: 1, directoryEntries: 2, directoryEnumerations: 1, directoryTraversal: "full", metadataReads: 1 });
    expect((await store.list({ kind: "notes", cursor: page.cursor! })).records.map((r) => r.id)).toEqual(["b"]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("NSV-06: ordinary Node reads distinguish inaccessible records from absent records", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["a"]);
    const dir = join(root, "records", "notes");
    chmodSync(dir, 0o000);
    try {
      await expect(store.get({ kind: "notes", id: "a" })).rejects.toMatchObject({ code: "STORAGE_RECONCILE_REQUIRED" });
    } finally {
      chmodSync(dir, 0o700);
    }
    expect((await store.get({ kind: "notes", id: "a" }))?.version).toBe(1);
    expect(await store.get({ kind: "notes", id: "missing" })).toBeUndefined();
  });

  it("Node: no cursor is returned when its encryption key is unavailable", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["a", "b"]);
    writeFileSync(join(root, "storage.key"), "damaged-key");
    await expect(store.list({ kind: "notes", limit: 1 })).rejects.toMatchObject({ code: "STORAGE_ENCRYPTION_UNAVAILABLE" });
    expect((await store.get({ kind: "notes", id: "a" }))?.version).toBe(1);
  });
});
