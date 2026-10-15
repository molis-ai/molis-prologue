import { createRequire, syncBuiltinESMExports } from "node:module";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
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

/** 这份资源落在盘上的索引和块。墓碑还在的话也是 `.json`。 */
function storedPieces(root: string, resourceId: string): { index: string[]; chunks: string[] } {
  const index: string[] = [];
  const chunks: string[] = [];
  const records = join(root, "records");
  const walk = (dir: string): void => {
    if (!existsSync(dir)) {
      return;
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.name.endsWith(".json")) {
        continue;
      }
      const base = entry.name.slice(0, -".json".length);
      if (dir.endsWith("~published-resource-chunk") && (base === resourceId || base.startsWith(`${resourceId}-`))) {
        chunks.push(path);
      } else if (dir.endsWith("~published-resource") && base === resourceId) {
        index.push(path);
      }
    }
  };
  walk(records);
  return { index, chunks };
}

/**
 * 第 `at` 次块 discard 在 unlink 之前抛出，只抛这一次。
 * 索引的 kind 是 `published-resource`，不会被算进这一次。
 */
function crashOnChunkDiscard(host: PrologueHost, at: number): void {
  const storage = host.storage as {
    discard(input: { kind: string; id: string; syncDirectory?: boolean }): Promise<void>;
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

interface FsSpy {
  readonly fsynced: string[];
  readN: number;
  restore(): void;
}

/** 包住 Node 的 fsync / read。`node:fs` 的 ESM 绑定是活的，包上之后 SDK 的调用看得到。 */
function spyOnFs(): FsSpy {
  const fs = createRequire(import.meta.url)("node:fs") as {
    openSync: (path: string, flags: string | number, mode?: number) => number;
    closeSync: (fd: number) => void;
    fsyncSync: (fd: number) => void;
    readFileSync: (path: string, options?: unknown) => unknown;
  };
  const openSync = fs.openSync;
  const closeSync = fs.closeSync;
  const fsyncSync = fs.fsyncSync;
  const readFileSync = fs.readFileSync;
  const paths = new Map<number, string>();
  const fsynced: string[] = [];
  let readN = 0;
  fs.openSync = (path, flags, mode) => {
    const fd = openSync(path, flags, mode);
    paths.set(fd, String(path));
    return fd;
  };
  fs.closeSync = (fd) => {
    paths.delete(fd);
    closeSync(fd);
  };
  fs.fsyncSync = (fd) => {
    fsyncSync(fd);
    fsynced.push(paths.get(fd) ?? `fd:${String(fd)}`);
  };
  fs.readFileSync = (path, options) => {
    readN += 1;
    return readFileSync(path, options);
  };
  syncBuiltinESMExports();
  return {
    fsynced,
    get readN() {
      return readN;
    },
    set readN(value: number) {
      readN = value;
    },
    restore() {
      fs.openSync = openSync;
      fs.closeSync = closeSync;
      fs.fsyncSync = fsyncSync;
      fs.readFileSync = readFileSync;
      syncBuiltinESMExports();
    },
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
    expect(receipt.purged.map((one) => one.id)).toContain(handle.ref.id);
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await runtime.shutdown();

    const restarted = await openRuntime(root, { maxChunkBytes: 32 });
    expect(restarted.resources.inspect(handle.ref)).toBeUndefined();
    await expect(restarted.resources.readChunk(handle.ref, 0)).rejects.toMatchObject({
      code: "RESOURCE_NOT_PUBLISHED",
    });
    await restarted.shutdown();
  });

  it("8 MiB 撤销只 fsync 几次，而且不给每一块写墓碑", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    const runtime = await openRuntime(root, { host });
    const bytes = new Uint8Array(8 * 1024 * 1024);
    const handle = await publishBytes(runtime, bytes);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const spy = spyOnFs();
    try {
      const probe = await host.storage.get({
        kind: `${APP.appId}~published-resource`,
        id: handle.ref.id,
      });
      expect(probe).toBeDefined();
      expect(spy.readN).toBeGreaterThan(0);
      spy.readN = 0;
      spy.fsynced.length = 0;

      await runtime.resources.revoke(handle.ref);

      expect(spy.fsynced.length).toBeGreaterThanOrEqual(2);
      expect(spy.fsynced.length).toBeLessThan(8);
      expect(spy.fsynced.filter((path) => path.endsWith("~published-resource-chunk")).length).toBeGreaterThanOrEqual(1);
      expect(spy.fsynced.filter((path) => path.includes("published-resource-chunk") && path.includes(".tmp"))).toEqual([]);
      expect(spy.readN).toBeLessThan(10);
    } finally {
      spy.restore();
    }
    expect(storedPieces(root, handle.ref.id)).toEqual({ index: [], chunks: [] });
    await runtime.shutdown();
  }, 60_000);

  it("discard 不读、不留墓碑，缺了再调一次也成功", async () => {
    const root = freshRoot();
    const host = createNodeHost({ storageRoot: root });
    await openRuntime(root, { host });
    await host.storage.commit({
      kind: "notes",
      id: "a",
      expectedVersion: 0,
      metadata: { n: 1 },
    });
    const file = join(root, "records", "notes", "a.json");
    expect(existsSync(file)).toBe(true);

    const spy = spyOnFs();
    try {
      expect(await host.storage.get({ kind: "notes", id: "a" })).toBeDefined();
      expect(spy.readN).toBeGreaterThan(0);
      spy.readN = 0;
      await host.storage.discard({ kind: "notes", id: "a" });
      expect(spy.readN).toBe(0);
    } finally {
      spy.restore();
    }

    expect(existsSync(file)).toBe(false);
    expect(await host.storage.get({ kind: "notes", id: "a" })).toBeUndefined();
    await host.storage.discard({ kind: "notes", id: "a", syncDirectory: true });
    await host.storage.discard({ kind: "notes", id: "never", syncDirectory: true });

    const other = await host.storage.commit({
      kind: "notes",
      id: "b",
      expectedVersion: 0,
      metadata: {},
    });
    expect((await host.storage.remove({ kind: "notes", id: "b", expectedVersion: other.version })).tombstoned).toBe(true);
    expect(existsSync(join(root, "records", "notes", "b.json"))).toBe(true);
    await host.storage.commit({ kind: "notes", id: "c", expectedVersion: 0, metadata: {} });
    await expect(host.storage.purge({ kind: "notes", id: "c" })).rejects.toMatchObject({
      code: "STORAGE_CONFLICT",
    });
  });
});
