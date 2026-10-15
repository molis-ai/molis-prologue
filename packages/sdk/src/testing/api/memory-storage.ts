import { createPrologueError } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  type HostStorage,
  type StorageCommitInput,
  type StorageListPage,
  type StorageRecord,
} from "../../host/core/index.js";

interface Held {
  version: number;
  updatedAtMs: number;
  metadata: Record<string, unknown>;
  tombstoned: boolean;
  secureBody: Uint8Array | undefined;
}

/**
 * 进程内的存储替身。它忠实实现条件提交、墓碑和寻址校验——**状态机**
 * 可以在这里测。
 *
 * 它**不能证明加密，也不能证明跨重启**：正文就摆在内存里，进程一退全没。
 * 所以内存 Host 的能力表把 `storage` 报成 `absent`，
 * `require: ["storage"]` 在它上面会失败。真实落盘证据只由真实 Host 给。
 */
export class MemoryStorage implements HostStorage {
  private readonly kinds = new Map<string, Map<string, Held>>();

  private bucket(kind: string): Map<string, Held> {
    const key = assertStorageSegment(kind, "kind");
    const held = this.kinds.get(key);
    if (held !== undefined) {
      return held;
    }
    const made = new Map<string, Held>();
    this.kinds.set(key, made);
    return made;
  }

  private toRecord(kind: string, id: string, held: Held): StorageRecord {
    return {
      kind,
      id,
      version: held.version,
      updatedAtMs: held.updatedAtMs,
      metadata: held.metadata,
      hasSecureBody: held.secureBody !== undefined,
      tombstoned: held.tombstoned,
    };
  }

  private plan(input: StorageCommitInput): Held {
    const bucket = this.bucket(input.kind);
    const id = assertStorageSegment(input.id, "id");
    const current = bucket.get(id);
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        `This record is at version ${current?.version ?? 0}, not the expected ${input.expectedVersion}.`,
      );
    }
    return {
      version: input.expectedVersion + 1,
      updatedAtMs: Date.now(),
      metadata: { ...input.metadata },
      tombstoned: false,
      secureBody: input.secureBody === undefined ? undefined : new Uint8Array(input.secureBody),
    };
  }

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const held = this.bucket(input.kind).get(assertStorageSegment(input.id, "id"));
    return held === undefined ? undefined : this.toRecord(input.kind, input.id, held);
  }

  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const bucket = this.bucket(input.kind);
    const ids = [...bucket.keys()].sort();
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000);
    const from = input.cursor === undefined ? 0 : Math.max(ids.indexOf(input.cursor), 0);
    const slice = ids.slice(from, from + limit);
    const records = slice.map((id) => this.toRecord(input.kind, id, bucket.get(id) as Held));
    const next = ids[from + limit];
    return next === undefined ? { records } : { records, cursor: next };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    const planned = this.plan(input);
    this.bucket(input.kind).set(input.id, planned);
    return this.toRecord(input.kind, input.id, planned);
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    // 先把整批算完；任何一条冲突就在写之前抛，保证要么全成要么全不成。
    const planned = inputs.map((input) => ({ input, held: this.plan(input) }));
    return planned.map((step) => {
      this.bucket(step.input.kind).set(step.input.id, step.held);
      return this.toRecord(step.input.kind, step.input.id, step.held);
    });
  }

  async remove(input: { kind: string; id: string; expectedVersion: number }): Promise<StorageRecord> {
    const bucket = this.bucket(input.kind);
    const id = assertStorageSegment(input.id, "id");
    const current = bucket.get(id);
    if (current === undefined) {
      throw createPrologueError("STORAGE_NOT_FOUND", "There is no such record to remove.");
    }
    if (current.version !== input.expectedVersion) {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        `This record is at version ${current.version}, not the expected ${input.expectedVersion}.`,
      );
    }
    const tombstone: Held = {
      version: current.version + 1,
      updatedAtMs: Date.now(),
      metadata: {},
      tombstoned: true,
      secureBody: undefined,
    };
    bucket.set(id, tombstone);
    return this.toRecord(input.kind, id, tombstone);
  }

  async purge(input: { kind: string; id: string }): Promise<void> {
    const bucket = this.bucket(input.kind);
    const id = assertStorageSegment(input.id, "id");
    const current = bucket.get(id);
    if (current === undefined) {
      return;
    }
    if (!current.tombstoned) {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        "Only a tombstoned record may be purged; tombstone it first.",
      );
    }
    bucket.delete(id);
  }

  async discard(input: { kind: string; id: string; syncDirectory?: boolean }): Promise<void> {
    // 内存没有目录可 fsync。缺记录也是成功：和磁盘上「文件不在」是同一句话。
    void input.syncDirectory;
    this.bucket(input.kind).delete(assertStorageSegment(input.id, "id"));
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.bucket(input.kind).get(assertStorageSegment(input.id, "id"));
    if (held?.secureBody === undefined) {
      throw createPrologueError("STORAGE_NOT_FOUND", "This record has no encrypted body.");
    }
    // 这里没有加密可言：内存替身证明不了机密性，只证明状态机。
    return new Uint8Array(held.secureBody);
  }
}
