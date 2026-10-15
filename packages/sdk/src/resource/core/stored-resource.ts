import { createPrologueError, mintRef } from "../../kernel/core/index.js";
import {
  listAllOfKind,
  type HostStorage,
  type StorageCommitInput,
  type StorageRecord,
} from "../../host/core/index.js";
import type { ResourceChunk, ResourceHandle, ResourceMediaKind } from "./publish.js";

/**
 * 已发布资源的落盘口。
 *
 * **只服务已发布的正文和句柄。** 暂存块、租约、血缘图都不走这里。
 * 加密和原子提交是 Host 的事；这里只规定记录怎么切、什么叫提交成功。
 */
export interface PublishedResourceStore {
  save(input: { readonly handle: ResourceHandle; readonly bytes: Uint8Array }): Promise<void>;
  readChunk(input: {
    readonly id: string;
    readonly offset: number;
    readonly length: number;
    readonly maxChunkBytes: number;
  }): Promise<ResourceChunk>;
  listHandles(): Promise<readonly ResourceHandle[]>;
  destroy(id: string): Promise<void>;
}

const INDEX_KIND = "published-resource";
const CHUNK_KIND = "published-resource-chunk";

interface StoredMeta {
  readonly mediaKind: ResourceMediaKind;
  readonly byteLength: number;
  readonly label: string;
  readonly revision: number;
  readonly chunkCount: number;
  readonly chunkSize: number;
}

function chunkId(id: string, index: number): string {
  return `${id}-${index}`;
}

function isChunkOf(resourceId: string, recordId: string): boolean {
  if (!recordId.startsWith(`${resourceId}-`)) {
    return false;
  }
  const rest = recordId.slice(resourceId.length + 1);
  return rest.length > 0 && /^[0-9]+$/.test(rest);
}

function asMediaKind(value: unknown): ResourceMediaKind | undefined {
  return value === "text" || value === "binary" || value === "json" ? value : undefined;
}

function asNatural(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function parseMeta(metadata: Readonly<Record<string, unknown>>): StoredMeta | undefined {
  const mediaKind = asMediaKind(metadata.mediaKind);
  const byteLength = asNatural(metadata.byteLength);
  const chunkCount = asNatural(metadata.chunkCount);
  const chunkSize = asNatural(metadata.chunkSize);
  const revision = asNatural(metadata.revision);
  if (
    mediaKind === undefined ||
    byteLength === undefined ||
    chunkCount === undefined ||
    chunkSize === undefined ||
    typeof metadata.label !== "string" ||
    revision === undefined ||
    revision < 1
  ) {
    return undefined;
  }
  if (byteLength === 0 ? chunkCount !== 0 : chunkCount === 0 || chunkSize < 1) {
    return undefined;
  }
  return {
    mediaKind,
    byteLength,
    label: metadata.label,
    revision,
    chunkCount,
    chunkSize,
  };
}

function handleOf(id: string, meta: StoredMeta): ResourceHandle {
  return {
    // 公开引用不重签：恢复出来的 revision 必须是当时发布的那一个。
    ref: mintRef("resource", id, meta.revision),
    mediaKind: meta.mediaKind,
    byteLength: meta.byteLength,
    label: meta.label,
    /*
     * 落盘那一份没记类型。**读回来就是不知道，不现场再嗅一遍**——
     * 嗅要字节，而这一步只读元数据；为了填一个字段去读整份正文，
     * 代价和收益不成比例。要类型的调用方按引用读一次自己认。
     */
    mediaType: undefined,
  };
}

async function destroyRecord(
  storage: Pick<HostStorage, "get" | "remove" | "purge">,
  kind: string,
  id: string,
): Promise<void> {
  const held = await storage.get({ kind, id });
  if (held === undefined) {
    return;
  }
  if (!held.tombstoned) {
    await storage.remove({ kind, id, expectedVersion: held.version });
  }
  await storage.purge({ kind, id });
}

/**
 * 用现役 ScopedStorage / Host 存已发布正文。
 *
 * 索引和分块同一次 `commitBatch` 提交；缺块不能当成发布成功。
 * 读只取当前这一块，不把整份装回 Runtime。
 */
export function createStoredPublishedResources(
  storage: Pick<HostStorage, "get" | "list" | "commitBatch" | "remove" | "purge" | "readSecure" | "discard">,
  chunkSize: number,
): PublishedResourceStore {
  const size = Math.max(1, chunkSize);

  return {
    async save(input): Promise<void> {
      const { handle, bytes } = input;
      if (bytes.byteLength !== handle.byteLength) {
        throw createPrologueError(
          "RESOURCE_DECLARATION_INVALID",
          "A published resource's stored bytes must match its declared length.",
        );
      }
      const chunks: Uint8Array[] = [];
      for (let offset = 0; offset < bytes.byteLength; offset += size) {
        chunks.push(new Uint8Array(bytes.subarray(offset, Math.min(offset + size, bytes.byteLength))));
      }
      const records: StorageCommitInput[] = chunks.map((chunk, index) => ({
        kind: CHUNK_KIND,
        id: chunkId(handle.ref.id, index),
        expectedVersion: 0,
        metadata: { index },
        secureBody: chunk,
      }));
      // 索引放最后：没有索引就不算发布成功，避免「有句柄、缺块」被当成可读。
      records.push({
        kind: INDEX_KIND,
        id: handle.ref.id,
        expectedVersion: 0,
        metadata: {
          mediaKind: handle.mediaKind,
          byteLength: handle.byteLength,
          label: handle.label,
          revision: handle.ref.revision,
          chunkCount: chunks.length,
          chunkSize: size,
        },
      });
      await storage.commitBatch(records);
    },

    async readChunk(input): Promise<ResourceChunk> {
      const held = await storage.get({ kind: INDEX_KIND, id: input.id });
      if (held === undefined || held.tombstoned) {
        throw createPrologueError(
          "RESOURCE_NOT_PUBLISHED",
          "That resource is not published; a staged block cannot be read as a finished resource.",
        );
      }
      const meta = parseMeta(held.metadata);
      if (meta === undefined) {
        throw createPrologueError(
          "STORAGE_RECONCILE_REQUIRED",
          "That published resource's index is unreadable; it was not returned as empty content.",
        );
      }
      if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset > meta.byteLength) {
        throw createPrologueError("RESOURCE_DECLARATION_INVALID", "That read offset is out of range.");
      }
      // 现役分块读：offset === byteLength 是合法 EOF，不是缺块。
      if (input.offset === meta.byteLength) {
        return { offset: input.offset, bytes: new Uint8Array(0), done: true };
      }
      const expectedChunks =
        meta.byteLength === 0 ? 0 : Math.ceil(meta.byteLength / meta.chunkSize);
      if (meta.chunkCount !== expectedChunks) {
        throw createPrologueError(
          "STORAGE_RECONCILE_REQUIRED",
          "That published resource's chunk index does not match its declared length; it was not returned as empty content.",
        );
      }
      const want = Math.min(input.length, input.maxChunkBytes);
      const index = Math.floor(input.offset / meta.chunkSize);
      if (index < 0 || index >= meta.chunkCount) {
        throw createPrologueError(
          "STORAGE_RECONCILE_REQUIRED",
          "That published resource is missing a stored chunk; it was not returned as empty content.",
        );
      }
      const expected = Math.min(meta.chunkSize, meta.byteLength - index * meta.chunkSize);
      const body = await storage.readSecure({ kind: CHUNK_KIND, id: chunkId(input.id, index) });
      if (body.byteLength !== expected) {
        throw createPrologueError(
          "STORAGE_RECONCILE_REQUIRED",
          "That published resource's stored chunk length does not match its index; it was not returned as empty content.",
        );
      }
      const inner = input.offset - index * meta.chunkSize;
      const end = Math.min(inner + want, body.byteLength);
      const bytes = new Uint8Array(body.subarray(inner, end));
      return {
        offset: input.offset,
        bytes,
        done: input.offset + bytes.byteLength >= meta.byteLength,
      };
    },

    async listHandles(): Promise<readonly ResourceHandle[]> {
      const handles: ResourceHandle[] = [];
      for (const record of await listAllOfKind(storage, INDEX_KIND)) {
        if (record.tombstoned) {
          continue;
        }
        const meta = parseMeta(record.metadata);
        if (meta === undefined) {
          continue;
        }
        handles.push(handleOf(record.id, meta));
      }
      return handles;
    },

    async destroy(id): Promise<void> {
      const held = await storage.get({ kind: INDEX_KIND, id });
      const meta = held === undefined || held.tombstoned ? undefined : parseMeta(held.metadata);
      // 先作废索引。这一条走原来的墓碑：一次 fsync 之后，重启就装不回这份资源。
      // 块不再逐条墓碑——那是按块数次的 fsync，删密文用不上提交路径。
      await destroyRecord(storage, INDEX_KIND, id);
      const chunkIds: string[] = [];
      if (meta !== undefined) {
        for (let index = 0; index < meta.chunkCount; index += 1) {
          chunkIds.push(chunkId(id, index));
        }
      } else {
        // 索引已经不在：按文件名把残留块找出来。崩溃在 unlink 之前会走到这里。
        for (const record of await listAllOfKind(storage, CHUNK_KIND)) {
          if (isChunkOf(id, record.id)) {
            chunkIds.push(record.id);
          }
        }
      }
      if (chunkIds.length === 0) {
        // 没有块可删也要把目录 fsync 一次：上一次可能已经 unlink，死在目录落稳之前。
        // 约定的第 0 块此时不在（扫过，或这份资源本来就没有块），缺文件算成功。
        await storage.discard({ kind: CHUNK_KIND, id: chunkId(id, 0), syncDirectory: true });
        return;
      }
      for (const [index, chunk] of chunkIds.entries()) {
        await storage.discard({
          kind: CHUNK_KIND,
          id: chunk,
          syncDirectory: index === chunkIds.length - 1,
        });
      }
    },
  };
}
