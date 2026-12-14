import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createPrologueError,
  createRuntime,
  type PrologueHost,
  type Runtime,
} from "../src/index.js";
import { storeSnapshot } from "./support/node-host.js";

const APP = { appId: "prologue.revoke", appVersion: "0.1.0" };
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function freshRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "revoke-discard-"));
  roots.push(root);
  return root;
}

async function openRuntime(
  root: string,
  options: { readonly host?: PrologueHost; readonly maxChunkBytes?: number; readonly maxBytes?: number } = {},
): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: options.host ?? createNodeHost({ storageRoot: root }),
    preset: "model-only",
    ...(options.maxChunkBytes === undefined && options.maxBytes === undefined
      ? {}
      : {
          config: {
            resource: {
              publish: {
                ...(options.maxChunkBytes === undefined ? {} : { maxChunkBytes: options.maxChunkBytes }),
                ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
              },
            },
          },
        }),
  });
}

async function publishBytes(runtime: Runtime, bytes: Uint8Array) {
  const stage = runtime.resources.stage({
    mediaKind: "binary",
    byteLength: bytes.byteLength,
    label: "durable bytes",
  });
  stage.write(bytes);
  return stage.publishDurable();
}

/** 这份资源落在库里的索引和块。墓碑还在的话也算。 */
function storedPieces(root: string, resourceId: string): { index: string[]; chunks: string[] } {
  const index: string[] = [];
  const chunks: string[] = [];
  for (const key of Object.keys(storeSnapshot(root))) {
    const row = /^records:(.+)\/([^/]+)$/.exec(key);
    if (row === null) continue;
    const kind = row[1]!, id = row[2]!;
    if (kind.endsWith("~published-resource-chunk") && (id === resourceId || id.startsWith(`${resourceId}-`))) chunks.push(key);
    else if (kind.endsWith("~published-resource") && id === resourceId) index.push(key);
  }
  return { index, chunks };
}

/**
 * 第 `at` 次块 discard 在 unlink 之前抛出，只抛这一次。
 * 索引的 kind 是 `published-resource`，不会被算进这一次。
 */
function crashOnChunkDiscard(host: PrologueHost, at: number): void {
  const storage = host.storage as {
    discard(input: { kind: string; id: string }): Promise<void>;
  };
  const inner = storage.discard.bind(storage);
  let seen = 0;
  storage.discard = async (input) => {
    if (input.kind.includes("published-resource-chunk")) {
      seen += 1;
      if (seen === at) {
        throw createPrologueError(
          "STORAGE_RECONCILE_REQUIRED",
          "Simulated crash after the index was voided, before this chunk was unlinked.",
        );
      }
    }
    await inner(input);
  };
}

describe("撤销已发布资源：先作废索引，再 unlink 块", () => {
  it("多块资源撤销后盘上没有块、没有索引，新 Runtime 读是 RESOURCE_NOT_PUBLISHED", async () => {
    const root = freshRoot();
    const runtime = await openRuntime(root, { maxChunkBytes: 32 });
    const handle = await publishBytes(runtime, new Uint8Array(96));
    expect(storedPieces(root, handle.ref.id).chunks).toHaveLength(3);
    expect(storedPieces(root, handle.ref.id).index).toHaveLength(1);

    await runtime.resources.revoke(handle.ref);
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await expect(runtime.resources.readChunk(handle.ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await runtime.shutdown();

    const restarted = await openRuntime(root, { maxChunkBytes: 32 });
    expect(restarted.resources.inspect(handle.ref)).toBeUndefined();
    await expect(restarted.resources.readChunk(handle.ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await restarted.shutdown();
  });

  it("索引作废之后、块还没 unlink 完就崩溃：新 Runtime 装不回来，再撤一次清掉残留", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    crashOnChunkDiscard(host, 2);
    const runtime = await openRuntime(root, { host, maxChunkBytes: 32 });
    const handle = await publishBytes(runtime, new Uint8Array(96));

    await expect(runtime.resources.revoke(handle.ref)).rejects.toMatchObject({
      code: "STORAGE_RECONCILE_REQUIRED",
    });
    // 索引先走了墓碑再被清掉。块 0 已经 unlink，后面两块还在。
    expect(storedPieces(root, handle.ref.id).index).toEqual([]);
    expect(storedPieces(root, handle.ref.id).chunks).toHaveLength(2);
    await runtime.shutdown();

    const restarted = await openRuntime(root, { maxChunkBytes: 32 });
    expect(restarted.resources.inspect(handle.ref)).toBeUndefined();
    await expect(restarted.resources.readChunk(handle.ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await restarted.resources.revoke(handle.ref);
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await restarted.shutdown();
  });

  it("回收走到一半崩溃：同一次 Runtime 再收一次清掉残留，重启也读不回来", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    crashOnChunkDiscard(host, 2);
    const runtime = await openRuntime(root, { host, maxChunkBytes: 32 });
    const stage = runtime.resources.stage({ label: "discarded", mediaKind: "binary" });
    stage.discard();
    const handle = await publishBytes(runtime, new Uint8Array(96));
    const now = await runtime.readClock();
    runtime.resources.expireAt(handle.ref, now.wallTimeMs - 1);

    await expect(runtime.collectResources()).rejects.toMatchObject({
      code: "STORAGE_RECONCILE_REQUIRED",
    });
    expect(runtime.resources.inspect(handle.ref)).toBeDefined();
    expect(storedPieces(root, handle.ref.id).index).toEqual([]);
    expect(storedPieces(root, handle.ref.id).chunks).toHaveLength(2);

    const receipt = await runtime.collectResources();
    expect(receipt.purged.map(one => one.id)).toEqual([stage.ref.id, handle.ref.id]);
    expect((await runtime.collectResources()).purged).toEqual([]);
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await runtime.shutdown();

    const restarted = await openRuntime(root, { maxChunkBytes: 32 });
    expect(restarted.resources.inspect(handle.ref)).toBeUndefined();
    await expect(restarted.resources.readChunk(handle.ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await restarted.shutdown();
  });

  it("8 MiB 撤销不给每一块写墓碑，块和索引都不留", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openRuntime(root, { host });
    const handle = await publishBytes(runtime, new Uint8Array(8 * 1024 * 1024));
    expect(storedPieces(root, handle.ref.id).chunks.length).toBeGreaterThan(0);
    await runtime.resources.revoke(handle.ref);
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await runtime.shutdown();
  }, 60_000);

  it("discard 不留墓碑，缺了再调一次也成功；会话类记录仍要先墓碑后清除", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    await openRuntime(root, { host });
    await host.storage.commit({ kind: "notes", id: "a", expectedVersion: 0, metadata: { n: 1 } });
    expect(Object.keys(storeSnapshot(root))).toContain("records:notes/a");
    await host.storage.discard({ kind: "notes", id: "a" });
    expect(Object.keys(storeSnapshot(root))).not.toContain("records:notes/a");
    expect(await host.storage.get({ kind: "notes", id: "a" })).toBeUndefined();
    await host.storage.discard({ kind: "notes", id: "a" });
    await host.storage.discard({ kind: "notes", id: "never" });

    const other = await host.storage.commit({ kind: "notes", id: "b", expectedVersion: 0, metadata: {} });
    expect((await host.storage.remove({ kind: "notes", id: "b", expectedVersion: other.version })).tombstoned).toBe(true);
    expect(Object.keys(storeSnapshot(root))).toContain("records:notes/b");
    await host.storage.commit({ kind: "notes", id: "c", expectedVersion: 0, metadata: {} });
    await expect(host.storage.purge({ kind: "notes", id: "c" })).rejects.toMatchObject({ code: "STORAGE_CONFLICT" });
  });
});
