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
 * storage 表示支持进程内记录，不能据此推断真实存储。
 */
export class MemoryStorage implements HostStorage {
  constructor(private readonly now: () => number = Date.now) {}
  private readonly kinds = new Map<string, Map<string, Held>>();
  /** Local opaque tokens only: this test double makes no encryption/restart claim. */
  private readonly cursors = new Map<string, { kind: string; after: string }>();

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
      metadata: structuredClone(held.metadata),
      hasSecureBody: held.secureBody !== undefined,
      tombstoned: held.tombstoned,
    };
  }

  private plan(input: StorageCommitInput): Held {
    const bucket = this.bucket(input.kind);
    const id = assertStorageSegment(input.id, "id");
    const current = bucket.get(id);
    if (input.batchAction) {
      if (!current || current.tombstoned || current.version !== input.expectedVersion) {
        throw createPrologueError("STORAGE_CONFLICT", "A required record is missing or has changed.");
      }
      return current;
    }
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        `This record is at version ${current?.version ?? 0}, not the expected ${input.expectedVersion}.`,
      );
    }
    return {
      version: input.expectedVersion + 1,
      updatedAtMs: this.now(),
      metadata: structuredClone(input.metadata),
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
    const continuation = input.cursor === undefined ? undefined : this.cursors.get(input.cursor);
    if (input.cursor !== undefined && continuation?.kind !== input.kind) {
      throw createPrologueError("STORAGE_KEY_INVALID", "The storage list cursor is invalid for this store and kind.");
    }
    const all = [...bucket.keys()].sort();
    const ids = all.filter((id) => continuation === undefined || id > continuation.after);
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000);
    const slice = ids.slice(0, limit);
    const records = slice.map((id) => this.toRecord(input.kind, id, bucket.get(id) as Held));
    const cost = { scanned: slice.length, directoryEntries: 0, directoryEnumerations: 0,
      directoryTraversal: "full" as const, metadataReads: 0 };
    const last = slice.at(-1);
    if (ids.length <= slice.length || last === undefined) return { records, cost };
    const cursor = crypto.randomUUID();
    this.cursors.set(cursor, { kind: input.kind, after: last });
    return { records, cost, cursor };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    if (input.batchAction) return (await this.commitBatch([input]))[0]!;
    const planned = this.plan(input);
    this.bucket(input.kind).set(input.id, planned);
    return this.toRecord(input.kind, input.id, planned);
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    // 先把整批算完；任何一条冲突就在写之前抛，保证要么全成要么全不成。
    if (new Set(inputs.map(input => input.kind + "\0" + input.id)).size !== inputs.length) {
      throw createPrologueError("STORAGE_CONFLICT", "A storage batch cannot write the same record twice.");
    }
    const planned = inputs.map((input) => ({ input, held: this.plan(input) }));
    return planned.map((step) => {
      const bucket = this.bucket(step.input.kind);
      if (step.input.batchAction === "discard") bucket.delete(step.input.id);
      else if (!step.input.batchAction) bucket.set(step.input.id, step.held);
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
      updatedAtMs: this.now(),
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

  async discard(input: { kind: string; id: string }): Promise<void> {
    // 缺记录也是成功：和磁盘上「记录不在」是同一句话。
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
