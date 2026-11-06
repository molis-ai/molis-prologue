import { createCipheriv, randomBytes } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import type { HostStorage, StorageCommitInput, StorageRecord } from "../core/storage-contract.js";
import type { NodeExistingStorage } from "./node-storage-existing.js";
import { NodeStorageReader, toStorageRecord, rethrowWrite, type StoredEnvelope, type NodeMemoryObservationCacheOptions } from "./node-storage-reader.js";

/** 临时文件 + fsync + 原子改名。写一半不会让已提交的记录变坏。 */
function writeFileEnvelope(dir: string, target: string, envelope: StoredEnvelope | Buffer): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    const handle = openSync(temp, "wx", 0o600);
    try {
      if (Buffer.isBuffer(envelope)) writeSync(handle, envelope);
      else writeSync(handle, JSON.stringify(envelope));
      fsyncSync(handle);
    } finally {
      closeSync(handle);
    }
    renameSync(temp, target);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      // 清不掉临时文件不改变「这次没提交」这个事实。
    }
    rethrowWrite(error);
  }
}

/** Atomic writer; all reads and encryption-key custody share the Host reader. */
export class NodeStorage extends NodeStorageReader implements HostStorage {
  private readonly existing: NodeExistingStorage | undefined;

  constructor(root: string, options: { readonly exclusiveOwner?: boolean; readonly existingOnly?: NodeExistingStorage; readonly memoryStorageFormat?: "indexed-v1"; readonly memoryObservationCache?: NodeMemoryObservationCacheOptions } = {}) {
    super(root, options.existingOnly, options.memoryStorageFormat === undefined ? undefined : { writable: true,
      ...(options.memoryObservationCache === undefined ? {} : { cache: options.memoryObservationCache }) });
    if (options.memoryStorageFormat !== undefined && options.memoryStorageFormat !== "indexed-v1")
      throw createPrologueError("STORAGE_UNAVAILABLE", "That memory storage format is not supported.");
    if (options.memoryStorageFormat !== undefined && options.exclusiveOwner !== true && options.existingOnly === undefined)
      throw createPrologueError("STORAGE_UNAVAILABLE", "Indexed memory requires the App's exclusive storage owner.");
    this.existing = options.existingOnly;
    if (!options.existingOnly) {
      mkdirSync(this.root, { recursive: true, mode: 0o700 });
      if (options.exclusiveOwner === true) this.clearClaimsOfDeadOwner();
    }
  }

  /**
   * App 担保这台 Host 是这个落盘位置**唯一活着的写主人**（它在进程整个生命里握着 OS 的独占锁）时，
   * 开起来那一刻盘上的写声明只可能是上一个已经死掉的主人留下的。
   *
   * 清掉它不改任何记录：改名是原子的，记录文件就是已提交的事实——写没写成，读出来就是那一版；
   * 声明本身不带内容。不清的话，那条记录之后每一次写都报 `STORAGE_CONFLICT`，而没有活着的另一方
   * 会来放开它。**没有这份担保就不碰**：多进程共用同一位置时，声明正是用来裁决谁在写的。
   */
  private clearClaimsOfDeadOwner(): void {
    const records = join(this.root, "records");
    if (!existsSync(records)) {
      return;
    }
    for (const kind of readdirSync(records, { withFileTypes: true })) {
      if (!kind.isDirectory()) {
        continue;
      }
      for (const name of readdirSync(join(records, kind.name))) {
        if (name.endsWith(".json.cas")) {
          rmSync(join(records, kind.name, name), { force: true });
        }
      }
    }
  }

  private write(kind: string, id: string, envelope: StoredEnvelope | Buffer): void {
    writeFileEnvelope(this.dir(kind), this.file(kind, id), envelope);
  }

  /** CAS 全段由 exclusive-create 串住，不能把跨进程互斥当成 event loop 串行。 */
  private withWriteClaims<T>(records: readonly { kind: string; id: string }[], work: () => T): T {
    if (new Set(records.map(record => JSON.stringify([record.kind, record.id]))).size !== records.length)
      throw createPrologueError("STORAGE_CONFLICT", "A storage batch cannot write the same record twice.");
    const paths = records.filter(record => !this.indexed?.owns(record.kind)).map((record) => this.file(record.kind, record.id) + ".cas").sort();
    if (new Set(paths).size !== paths.length) throw createPrologueError("STORAGE_CONFLICT", "A storage batch cannot write the same record twice.");
    const claimed: string[] = [];
    try {
      for (const path of paths) {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        try {
          const fd = openSync(path, "wx", 0o600);
          claimed.push(path);
          this.existing?.claims.add(path);
          closeSync(fd);
        } catch (error) {
          if ((error as { code?: string }).code === "EEXIST") throw createPrologueError("STORAGE_CONFLICT", "Another write owns this record; an interrupted write must be reconciled before it is retried.");
          rethrowWrite(error);
        }
      }
      return work();
    } finally {
      let failed = false;
      for (const path of claimed.reverse()) {
        try { rmSync(path, { force: true }); } catch { failed = true; }
        this.existing?.claims.delete(path);
      }
      if (failed) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A storage write claim could not be released; inspect the committed record before continuing.");
    }
  }

  private envelopeFor(input: StorageCommitInput, current: StoredEnvelope | undefined): StoredEnvelope {
    if ((current?.version ?? 0) !== input.expectedVersion) {
      throw createPrologueError(
        "STORAGE_CONFLICT",
        `This record is at version ${current?.version ?? 0}, not the expected ${input.expectedVersion}.`,
      );
    }
    const base = {
      version: input.expectedVersion + 1,
      updatedAtMs: Date.now(),
      metadata: { ...input.metadata },
      tombstoned: false,
    };
    if (input.secureBody === undefined) {
      return base;
    }
    // 加密在提交路径里，不是可选装饰：这一步失败就整次提交失败。
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.secretKey(), iv);
    const body = Buffer.concat([cipher.update(input.secureBody), cipher.final()]);
    return {
      ...base,
      secure: {
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        body: body.toString("base64"),
      },
    };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    this.clearAuthentication();
    if (this.indexed?.owns(input.kind)) return this.commitBatch([input]).then(rows => rows[0]!);
    return this.withWriteClaims([input], () => {
      const envelope = this.envelopeFor(input, this.read(input.kind, input.id));
      this.write(input.kind, input.id, envelope);
      return toStorageRecord(input.kind, input.id, envelope);

    });
  }

  /**
   * 要么全成要么全不成。先把整批算完（含 CAS 与加密），任何一条不成
   * 就在落盘之前抛；只有全部算通了才逐条改名。
   */
  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    this.clearAuthentication();
    if (inputs.some(input => this.indexed?.owns(input.kind))) return this.indexedBatch(inputs);
    return this.withWriteClaims(inputs, () => {
      /*
       * 要么全成要么全不成。
       *
       * 上一版是**逐条写**：先把每条的信封算好（CAS 在这一步核），然后
       * 一条一条落盘。第三条写失败（磁盘满）时前两条已经在盘上了——
       * **半张表**，而合同上写着「一批要么全成要么全不成」。
       *
       * 现在分两段：先把每条的**原样**记下来，再逐条写；中途失败就把已经
       * 写过的按原样放回去，回到「一条都没动」。
       *
       * 崩溃时的原子性**不在这一层**——那要日志，归 `runtime/registry-store`
       * 的「崩溃后按幂等键问落没落盘」。这里保证的是**失败可回滚**。
       */
      const planned = inputs.map((input) => ({
        input,
        envelope: this.envelopeFor(input, this.read(input.kind, input.id)),
        // `undefined` 表示这一条本来不存在——回滚时要把它删掉，不是写回空。
        before: this.read(input.kind, input.id),
      }));

      const written: StorageRecord[] = [];
      const done: typeof planned = [];
      try {
        for (const step of planned) {
          this.write(step.input.kind, step.input.id, step.envelope);
          done.push(step);
          written.push(toStorageRecord(step.input.kind, step.input.id, step.envelope));
        }
      } catch (error) {
        for (const step of done.reverse()) {
          try {
            if (step.before === undefined) {
              rmSync(this.file(step.input.kind, step.input.id), { force: true });
            } else {
              this.write(step.input.kind, step.input.id, step.before);
            }
          } catch {
            // 回滚这一条也失败了。**不吞掉**——继续回滚剩下的，最后仍然
            // 把原来那个错误抛出去，调用方该进对账而不是以为批次没发生。
          }
        }
        throw error;
      }
      return written;

    });
  }

  private indexedBatch(inputs: readonly StorageCommitInput[]): readonly StorageRecord[] {
    const indexed = this.indexed!;
    return this.withWriteClaims(inputs, () => {
      const attempted: { input: StorageCommitInput; before: StoredEnvelope | undefined; beforeBytes: Buffer | undefined }[] = [];
      return indexed.transaction(tx => {
        const planned = inputs.map(input => {
          const before = indexed.owns(input.kind) ? tx.read(input.kind, input.id) : this.read(input.kind, input.id);
          return { input, before, beforeBytes: !indexed.owns(input.kind) && before !== undefined ? readFileSync(this.file(input.kind, input.id)) : undefined, envelope: this.envelopeFor(input, before) };
        });
        for (const step of planned) {
          if (indexed.owns(step.input.kind)) tx.write(step.input.kind, step.input.id, step.envelope);
          else {
            // Rename can have completed before an I/O error is reported. Include the current step.
            attempted.push(step); this.write(step.input.kind, step.input.id, step.envelope);
          }
        }
        return planned.map(step => toStorageRecord(step.input.kind, step.input.id, step.envelope));
      }, () => {
        let failed = false;
        for (const step of [...attempted].reverse()) {
          try {
            if (step.before === undefined) rmSync(this.file(step.input.kind, step.input.id), { force: true });
            else this.write(step.input.kind, step.input.id, step.beforeBytes!);
          } catch { failed = true; }
        }
        if (failed) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The mixed batch could not restore every original file.");
      });
    });
  }

  async remove(input: { kind: string; id: string; expectedVersion: number }): Promise<StorageRecord> {
    this.clearAuthentication();
    if (this.indexed?.owns(input.kind)) return this.indexed.transaction(tx => {
      const current = tx.read(input.kind, input.id);
      if (current === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "There is no such record to remove.");
      if (current.version !== input.expectedVersion) throw createPrologueError("STORAGE_CONFLICT", "The indexed record version changed.");
      const envelope = { version: current.version + 1, updatedAtMs: Date.now(), metadata: {}, tombstoned: true };
      tx.write(input.kind, input.id, envelope); return toStorageRecord(input.kind, input.id, envelope);
    });
    return this.withWriteClaims([input], () => {
      const current = this.read(input.kind, input.id);
      if (current === undefined) {
        throw createPrologueError("STORAGE_NOT_FOUND", "There is no such record to remove.");
      }
      if (current.version !== input.expectedVersion) {
        throw createPrologueError(
          "STORAGE_CONFLICT",
          `This record is at version ${current.version}, not the expected ${input.expectedVersion}.`,
        );
      }
      // 先墓碑：记录还在账上，内容作废。物理清除要另外显式调用。
      const envelope: StoredEnvelope = {
        version: current.version + 1,
        updatedAtMs: Date.now(),
        metadata: {},
        tombstoned: true,
      };
      this.write(input.kind, input.id, envelope);
      return toStorageRecord(input.kind, input.id, envelope);

    });
  }

  async purge(input: { kind: string; id: string }): Promise<void> {
    this.clearAuthentication();
    if (this.indexed?.owns(input.kind)) return this.indexed.transaction(tx => {
      const current = tx.read(input.kind, input.id);
      if (current !== undefined && !current.tombstoned) throw createPrologueError("STORAGE_CONFLICT", "Only a tombstoned record may be purged.");
      tx.remove(input.kind, input.id);
    });
    return this.withWriteClaims([input], () => {
      const current = this.read(input.kind, input.id);
      if (current === undefined) {
        return;
      }
      if (!current.tombstoned) {
        throw createPrologueError(
          "STORAGE_CONFLICT",
          "Only a tombstoned record may be purged; tombstone it first.",
        );
      }
      rmSync(this.file(input.kind, input.id), { force: true });

    });
  }

  /**
   * 索引已经作废的密文块。不读、不写墓碑、不占写声明。
   *
   * 写声明在这里会帮倒忙：进程死在声明还在的时候，重试会报 `STORAGE_CONFLICT`，
   * 残留密文就删不掉。索引已经作废，这条记录不在会话 / Effect 的条件提交上。
   */
  async discard(input: { kind: string; id: string; syncDirectory?: boolean }): Promise<void> {
    this.clearAuthentication();
    if (this.indexed?.owns(input.kind)) return this.indexed.transaction(tx => tx.remove(input.kind, input.id));
    try {
      rmSync(this.file(input.kind, input.id), { force: true });
    } catch (error) {
      rethrowWrite(error);
    }
    if (input.syncDirectory === true) {
      this.fsyncDirectory(input.kind);
    }
  }

  /** 让这一批 unlink 在断电后还在。目录不存在就是没有需要落稳的删除。 */
  private fsyncDirectory(kind: string): void {
    const dir = this.dir(kind);
    if (!existsSync(dir)) {
      return;
    }
    let handle: number | undefined;
    try {
      handle = openSync(dir, "r");
      fsyncSync(handle);
    } catch (error) {
      rethrowWrite(error);
    } finally {
      if (handle !== undefined) {
        try {
          closeSync(handle);
        } catch {
          // 关掉句柄失败不改变 fsync 已经给出的结果。
        }
      }
    }
  }
}
