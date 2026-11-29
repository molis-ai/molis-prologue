import { createCipheriv, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, type HostStorage, type StorageCommitInput, type StorageListPage, type StorageObservationReader, type StorageRecord } from "../core/storage-contract.js";
import { decodeEnvelope, NodeRecords, storageFailure, type RecordsTransaction, type StoredEnvelope } from "./node-records.js";
import { AuthenticatedEnvelopes, createObservationReader, decryptStoredBody, DEFAULT_OBSERVATION_CACHE, toStorageRecord,
  type NodeObservationCacheOptions } from "./node-storage-observations.js";

const KEY_FILE = "storage.key";
const KEY_BYTES = 32;

export interface NodeStorageOptions {
  /** Recovery handles open only a store that already exists; they never mint a key or a fresh store. */
  readonly existingOnly?: boolean;
  /** Authenticated-body reuse across list pages. Either zero disables reuse. */
  readonly observationCache?: NodeObservationCacheOptions;
}

/**
 * Node Host 的原子存储：条件提交、冲突不覆盖、AES-256-GCM 加密体、先墓碑后清除。
 *
 * 所有种类都落在同一个 SQLite（`NodeRecords`）里；这里管的是语义：版本 CAS、加密和公开投影。
 * 密钥留在 Host 自己的闭包和 `storage.key`（仅本人可读），从不交给领域代码。
 */
export class NodeStorage implements HostStorage {
  private readonly records: NodeRecords;
  private readonly cache: AuthenticatedEnvelopes;
  private key: Buffer | undefined;

  constructor(private readonly root: string, options: NodeStorageOptions = {}) {
    if (options.existingOnly === true && !existsSync(join(root, KEY_FILE)))
      throw createPrologueError("STORAGE_UNAVAILABLE", "There is no existing Node store at that location.");
    this.cache = new AuthenticatedEnvelopes({ ...(options.observationCache ?? DEFAULT_OBSERVATION_CACHE) });
    this.records = new NodeRecords(root);
  }

  /** Idempotent. Stop every sharing Runtime and App I/O first; a closed store cannot be reopened. */
  close(): void {
    this.cache.clear();
    this.key?.fill(0);
    this.key = undefined;
    this.records.close();
  }

  observations(kind: string): StorageObservationReader {
    assertStorageSegment(kind, "kind");
    return createObservationReader(kind, { records: this.records, cache: this.cache,
      secretKey: () => this.secretKey(), currentKey: () => this.key });
  }

  private read(kind: string, id: string): StoredEnvelope | undefined {
    assertStorageSegment(kind, "kind"); assertStorageSegment(id, "id");
    const bytes = this.records.bytes(kind, id);
    return bytes === undefined ? undefined : decodeEnvelope(bytes);
  }

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const held = this.read(input.kind, input.id);
    return held === undefined ? undefined : toStorageRecord(input.kind, input.id, held);
  }

  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const page = await this.observations(input.kind).page({ limit: input.limit ?? 100, ...(input.cursor === undefined ? {} : { cursor: input.cursor }) });
    return { records: page.observation.records.filter((record): record is StorageRecord => record !== undefined), cost: page.cost,
      ...(page.cursor === undefined ? {} : { cursor: page.cursor }) };
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.read(input.kind, input.id);
    if (held?.secure === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "This record has no encrypted body.");
    try {
      return decryptStoredBody(held.secure, this.secretKey());
    } catch {
      // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
      throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key.");
    }
  }

  /** Every write runs inside one SQLite write transaction and forgets only the records it touched (B-22). */
  private write<T>(touched: readonly { kind: string; id: string }[], work: (tx: RecordsTransaction) => T): T {
    for (const one of touched) { assertStorageSegment(one.kind, "kind"); assertStorageSegment(one.id, "id"); }
    try {
      return this.records.transaction(work);
    } finally {
      for (const one of touched) this.cache.forget(one.kind, one.id);
    }
  }

  private envelopeFor(input: StorageCommitInput, current: StoredEnvelope | undefined): StoredEnvelope {
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw createPrologueError("STORAGE_CONFLICT", `This record is at version ${current?.version ?? 0}, not the expected ${input.expectedVersion}.`);
    }
    const base = { version: input.expectedVersion + 1, updatedAtMs: Date.now(), metadata: { ...input.metadata }, tombstoned: false };
    if (input.secureBody === undefined) return base;
    // 加密在提交路径里，不是可选装饰：这一步失败就整次提交失败。
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.secretKey(), iv);
    const body = Buffer.concat([cipher.update(input.secureBody), cipher.final()]);
    return { ...base, secure: { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), body: body.toString("base64") } };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    return this.commitAll([input])[0]!;
  }

  async commitGuarded(inputs: readonly StorageCommitInput[], assertCurrent: () => void): Promise<readonly StorageRecord[]> {
    assertCurrent();
    return inputs.length === 1 ? [await this.commit(inputs[0]!)] : this.commitBatch(inputs);
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    return this.commitAll(inputs);
  }

  /** 要么全成要么全不成：整批的版本核对、加密和写入在同一个事务里，任何一条不成就整批回滚。 */
  private commitAll(inputs: readonly StorageCommitInput[]): StorageRecord[] {
    if (new Set(inputs.map(input => `${input.kind}\0${input.id}`)).size !== inputs.length)
      throw createPrologueError("STORAGE_CONFLICT", "A storage batch cannot write the same record twice.");
    return this.write(inputs, tx => inputs.map(input => {
      const envelope = this.envelopeFor(input, tx.read(input.kind, input.id));
      tx.write(input.kind, input.id, envelope);
      return toStorageRecord(input.kind, input.id, envelope);
    }));
  }

  /** 先墓碑：记录还在账上，内容作废。物理清除要另外显式调用。 */
  async remove(input: { kind: string; id: string; expectedVersion: number }): Promise<StorageRecord> {
    return this.write([input], tx => {
      const current = tx.read(input.kind, input.id);
      if (current === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "There is no such record to remove.");
      if (current.version !== input.expectedVersion)
        throw createPrologueError("STORAGE_CONFLICT", `This record is at version ${current.version}, not the expected ${input.expectedVersion}.`);
      const envelope: StoredEnvelope = { version: current.version + 1, updatedAtMs: Date.now(), metadata: {}, tombstoned: true };
      tx.write(input.kind, input.id, envelope);
      return toStorageRecord(input.kind, input.id, envelope);
    });
  }

  /** 物理清除只对墓碑生效；记录已经不在就是已经清掉了（幂等）。 */
  async purge(input: { kind: string; id: string }): Promise<void> {
    this.write([input], tx => {
      const current = tx.read(input.kind, input.id);
      if (current === undefined) return;
      if (!current.tombstoned) throw createPrologueError("STORAGE_CONFLICT", "Only a tombstoned record may be purged; tombstone it first.");
      tx.remove(input.kind, input.id);
    });
  }

  /**
   * 索引已经作废的密文块：不读、不写墓碑。不在也成功，崩溃后续上删得掉。
   * 每次删除都是一次已落稳的 WAL 提交，所以 `syncDirectory` 在这里不需要再做什么。
   */
  async discard(input: { kind: string; id: string; syncDirectory?: boolean }): Promise<void> {
    this.write([input], tx => tx.remove(input.kind, input.id));
  }

  /**
   * 加密密钥由 Host 保管。文件权限压到仅本人可读；拿不到密钥就抛，
   * **绝不退成明文**——那是完成门明确禁止的降级。
   */
  private secretKey(): Buffer {
    if (this.key !== undefined) return this.key;
    const path = join(this.root, KEY_FILE);
    try {
      if (existsSync(path)) {
        const held = readFileSync(path);
        if (held.byteLength !== KEY_BYTES) {
          held.fill(0);
          throw new Error("key file was the wrong size");
        }
        return this.key = held;
      }
      const minted = randomBytes(KEY_BYTES);
      const handle = openSync(path, "wx", 0o600);
      try {
        writeSync(handle, minted);
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      chmodSync(path, 0o600);
      return this.key = minted;
    } catch (error) {
      const failure = storageFailure(error);
      if (failure.code === "STORAGE_QUOTA_EXCEEDED") throw failure;
      throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The Host could not obtain a storage key, so nothing was written in the clear.");
    }
  }
}
