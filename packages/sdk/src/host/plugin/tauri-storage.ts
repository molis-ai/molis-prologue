import { createPrologueError } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  type HostStorage,
  type StorageCommitInput,
  type StorageListPage,
  type StorageRecord,
} from "../core/storage-contract.js";

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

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
    });
    if (!Array.isArray(raw)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Storage list was not an array.");
    }
    return { records: raw.map((entry) => this.record(entry)) };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    return this.record(
      await this.call("storage_commit", {
        kind: assertStorageSegment(input.kind, "kind"),
        id: assertStorageSegment(input.id, "id"),
        expectedVersion: input.expectedVersion,
        metadata: input.metadata,
        secureBody: input.secureBody === undefined ? null : Array.from(input.secureBody),
      }),
    );
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    // 原生侧还没有批量命令。逐条提交会破坏「要么全成要么全不成」，
    // 所以这里明确不支持，而不是假装是原子的。
    if (inputs.length > 1) {
      throw createPrologueError(
        "STORAGE_RECONCILE_REQUIRED",
        "This Host has no atomic batch commit yet; commit records one at a time instead.",
      );
    }
    const only = inputs[0];
    return only === undefined ? [] : [await this.commit(only)];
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

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const raw = await this.call("storage_read_secure", {
      kind: assertStorageSegment(input.kind, "kind"),
      id: assertStorageSegment(input.id, "id"),
    });
    if (!Array.isArray(raw)) {
      throw createPrologueError("HOST_RESPONSE_INVALID", "Encrypted body was not a byte array.");
    }
    return new Uint8Array(raw as number[]);
  }
}
