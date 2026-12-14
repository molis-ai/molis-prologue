import { createPrologueError, encodeBase64 } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  type HostStorage,
  type StorageCommitInput,
  type StorageListPage,
  type StorageListCost,
  type StorageRecord,
} from "../core/storage-contract.js";

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

function listCost(raw: unknown): StorageListCost {
  if (raw === null || typeof raw !== "object") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list cost was invalid.");
  }
  const value = raw as Record<string, unknown>;
  const count = (key: string): number => {
    const n = value[key];
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list cost was invalid.");
    }
    return n;
  };
  if (value.directoryTraversal !== "full" && value.directoryTraversal !== "bounded") {
    throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list traversal was invalid.");
  }
  return { scanned: count("scanned"), directoryEntries: count("directoryEntries"),
    directoryEnumerations: count("directoryEnumerations"), directoryTraversal: value.directoryTraversal,
    metadataReads: count("metadataReads") };
}

/**
 * 桌面 Host 的存储窄桥。只编解码，不在 JS 里做落盘、加密或版本判定——
 * 那些是原生侧的真值。回执里没有路径。
 */
export class TauriStorage implements HostStorage {
  constructor(private readonly call: Invoke) {}

  private record(raw: unknown): StorageRecord {
    if (typeof raw !== "object" || raw === null) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage record was not an object.");
    }
    const value = raw as Record<string, unknown>;
    if (
      typeof value.kind !== "string" ||
      typeof value.id !== "string" ||
      typeof value.version !== "number" ||
      typeof value.updatedAtMs !== "number" ||
      typeof value.hasSecureBody !== "boolean" ||
      typeof value.tombstoned !== "boolean" ||
      typeof value.metadata !== "object" ||
      value.metadata === null
    ) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage record was invalid.");
    }
    // Host 不该把落盘路径送回来。真送了就是合同失败。
    if ("path" in value || "file" in value || "root" in value) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Host returned a storage path.");
    }
    return {
      kind: value.kind,
      id: value.id,
      version: value.version,
      updatedAtMs: value.updatedAtMs,
      metadata: value.metadata as Record<string, unknown>,
      hasSecureBody: value.hasSecureBody,
      tombstoned: value.tombstoned,
    };
  }

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const raw = await this.call("storage_get", {
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
    });
    return raw === null || raw === undefined ? undefined : this.record(raw);
  }

  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const raw = await this.call("storage_list", {
      kind: assertStorageSegment(input.kind, "kind"),
      limit: Math.min(Math.max(input.limit ?? 100, 1), 1000),
      cursor: input.cursor ?? null,
    });
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list was not a page.");
    }
    const page = raw as Record<string, unknown>;
    if (!Array.isArray(page.records) ||
      (page.cursor !== undefined && (typeof page.cursor !== "string" || page.cursor.length === 0 || page.cursor.length > 1024)) ||
      "path" in page || "file" in page || "root" in page) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list page was invalid.");
    }
    const records = page.records.map((entry) => this.record(entry));
    const cost = listCost(page.cost);
    // Ids the native store could not read; tolerant: anything else in that field is ignored, not fatal.
    const damaged = Array.isArray(page.damaged) ? page.damaged.filter((id): id is string => typeof id === "string") : [];
    return { records, cost, ...(typeof page.cursor === "string" ? { cursor: page.cursor } : {}), ...(damaged.length === 0 ? {} : { damaged }) };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    if (input.batchAction) return (await this.commitBatch([input]))[0]!;
    return this.record(
      await this.call("storage_commit", {
        kind: assertStorageSegment(input.kind, "kind"),
        id: assertStorageSegment(input.id, "id"),
        expectedVersion: input.expectedVersion,
        metadata: input.metadata,
        secureBody: input.secureBody === undefined ? null : encodeBase64(input.secureBody),
      }),
    );
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    if (inputs.length === 0) {
      return [];
    }
    // 片段照样先正规化——批量不是绕过校验的口子。
    const items = inputs.map((input) => ({
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
      expectedVersion: input.expectedVersion,
      ...(input.batchAction && { batchAction: input.batchAction }),
      metadata: input.metadata,
      secureBody: input.secureBody === undefined ? null : encodeBase64(input.secureBody),
    }));
    // 原生侧的批量命令：**写到一半失败会把已经落盘的放回原样**，
    // 不是逐条提交然后留下半张表。
    const raw = await this.call("storage_commit_batch", { items });
    if (!Array.isArray(raw)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Batch commit did not return a list.");
    }
    return raw.map((one) => this.record(one));
  }

  async remove(input: { kind: string; id: string; expectedVersion: number }): Promise<StorageRecord> {
    return this.record(
      await this.call("storage_remove", {
        kind: assertStorageSegment(input.kind, "kind"),
        id: assertStorageSegment(input.id, "id"),
        expectedVersion: input.expectedVersion,
      }),
    );
  }

  async purge(input: { kind: string; id: string }): Promise<void> {
    await this.call("storage_purge", {
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
    });
  }

  async discard(input: { kind: string; id: string }): Promise<void> {
    await this.call("storage_discard", {
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
    });
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const raw = await this.call("storage_read_secure", {
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
    });
    if (!(raw instanceof ArrayBuffer)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Expected an encrypted storage response as binary data.");
    }
    return new Uint8Array(raw);
  }
}
