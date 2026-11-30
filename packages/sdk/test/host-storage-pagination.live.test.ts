import { mkdtempSync, rmSync } from "node:fs";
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
      await store.remove({ kind: "notes", id: "b", expectedVersion: 1 });
      await store.purge({ kind: "notes", id: "b" });
      await seed(store, ["aa", "bb"]);
      const next = await store.list({ kind: "notes", limit: 2, cursor: first.cursor! });
      expect(next.records.map((r) => r.id)).toEqual(["bb", "c"]);
      const final = await store.list({ kind: "notes", limit: 2, cursor: next.cursor! });
      expect(final.records.map((r) => r.id)).toEqual(["d"]);
      expect(final.cursor).toBeUndefined();
    });
  }

  it("Node: the cursor is a plain continuation that survives a fresh Host; a malformed one is refused", async () => {
    const root = temporary();
    const store = createNodeHost({ storageRoot: root }).storage;
    await seed(store, ["record-a", "record-b", "record-c"]);
    const first = await store.list({ kind: "notes", limit: 1 });
    const token: string = JSON.parse(JSON.stringify(first.cursor));
    expect(token).not.toContain(root);
    const reopened = createNodeHost({ storageRoot: root }).storage;
    expect((await reopened.list({ kind: "notes", limit: 1, cursor: token })).records.map((r) => r.id)).toEqual(["record-b"]);
    await expect(reopened.list({ kind: "notes", cursor: "../escape" })).rejects.toMatchObject({ code: "STORAGE_KEY_INVALID" });
    expect((await store.list({ kind: "notes", limit: 1 })).cost).toEqual({ scanned: 1, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", metadataReads: 1 });
  });
});
