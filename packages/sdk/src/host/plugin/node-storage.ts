import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  type HostStorage,
  type StorageCommitInput,
  type StorageListPage,
  type StorageRecord,
} from "../core/storage-contract.js";

/** 磁盘上的记录形状。App 看不到这个，它是 Host 的内部事实。 */
interface StoredEnvelope {
  readonly version: number;
  readonly updatedAtMs: number;
  readonly metadata: Record<string, unknown>;
  readonly tombstoned: boolean;
  /** 加密正文：随机 IV、AES-GCM 认证标签和密文，都用 base64。 */
  readonly secure?: { readonly iv: string; readonly tag: string; readonly body: string };
}

const KEY_FILE = "storage.key";
const KEY_BYTES = 32;

/** A list cursor is a purpose-bound capability-free continuation, not a record id. */
function cursorAad(root: string, kind: string): Buffer {
  return Buffer.from(JSON.stringify(["prologue.storage.list.v1", realpathSync(root), kind]));
}

function invalidCursor(): never {
  throw createPrologueError("STORAGE_KEY_INVALID", "The storage list cursor is invalid for this store and kind.");
}

function encodeCursor(root: string, kind: string, id: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(cursorAad(root, kind));
  const body = Buffer.concat([cipher.update(JSON.stringify({ kind, id })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function decodeCursor(root: string, kind: string, token: string, key: () => Buffer): string {
  if (token.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(token)) invalidCursor();
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length <= 28 || bytes.toString("base64url") !== token || !existsSync(join(root, KEY_FILE))) invalidCursor();
  const held = key();
  try {
    const decipher = createDecipheriv("aes-256-gcm", held, bytes.subarray(0, 12));
    decipher.setAAD(cursorAad(root, kind));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const value: unknown = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
    if (value === null || typeof value !== "object" || !("kind" in value) || value.kind !== kind || !("id" in value) || typeof value.id !== "string") invalidCursor();
    return assertStorageSegment(value.id, "id");
  } catch {
    return invalidCursor();
  }
}

function storageRecord(kind: string, id: string, envelope: StoredEnvelope): StorageRecord {
  return { kind, id, version: envelope.version, updatedAtMs: envelope.updatedAtMs,
    metadata: envelope.metadata, hasSecureBody: envelope.secure !== undefined,
    tombstoned: envelope.tombstoned };
}

function isQuotaError(error: unknown): boolean {
  const code = (error as { code?: unknown } | undefined)?.code;
  return code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG";
}

/** 磁盘满和配额是稳定错误，不能让调用方以为写成功了。 */
function rethrowWrite(error: unknown): never {
  if (isQuotaError(error)) {
    throw createPrologueError(
      "STORAGE_QUOTA_EXCEEDED",
      "The local store ran out of space; nothing was committed.",
    );
  }
  throw createPrologueError(
    "STORAGE_RECONCILE_REQUIRED",
    "A local write did not report a usable result; it was not retried.",
  );
}

/**
 * 文件落盘的原子存储。用「临时文件 + fsync + 原子改名」而不是数据库：
 * 完成门要的是条件提交、加密和不损坏，这套语义足够，且不必为流程
 * 先背上一个数据库引擎。真需要查询能力时再选。
 */
export class NodeStorage implements HostStorage {
  private readonly root: string;
  private key: Buffer | undefined;

  constructor(root: string, options: { readonly exclusiveOwner?: boolean } = {}) {
    this.root = root;
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    if (options.exclusiveOwner === true) {
      this.clearClaimsOfDeadOwner();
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

  /**
   * 加密密钥由 Host 保管。文件权限压到仅本人可读；拿不到密钥就抛，
   * **绝不退成明文**——那是完成门明确禁止的降级。
   */
  private secretKey(): Buffer {
    if (this.key !== undefined) {
      return this.key;
    }
    const path = join(this.root, KEY_FILE);
    try {
      if (existsSync(path)) {
        const held = readFileSync(path);
        if (held.byteLength !== KEY_BYTES) {
          throw new Error("key file was the wrong size");
        }
        this.key = held;
        return held;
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
      this.key = minted;
      return minted;
    } catch (error) {
      if (isQuotaError(error)) {
        rethrowWrite(error);
      }
      throw createPrologueError(
        "STORAGE_ENCRYPTION_UNAVAILABLE",
        "The Host could not obtain a storage key, so nothing was written in the clear.",
      );
    }
  }

  private dir(kind: string): string {
    return join(this.root, "records", assertStorageSegment(kind, "kind"));
  }

  private file(kind: string, id: string): string {
    return join(this.dir(kind), `${assertStorageSegment(id, "id")}.json`);
  }

  private read(kind: string, id: string): StoredEnvelope | undefined {
    const path = this.file(kind, id);
    try {
      return JSON.parse(readFileSync(path, "utf8")) as StoredEnvelope;
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return undefined;
      throw createPrologueError(
        "STORAGE_RECONCILE_REQUIRED",
        "A stored record could not be decoded; it needs to be reconciled by hand.",
      );
    }
  }

  /** 临时文件 + fsync + 原子改名。写一半不会让已提交的记录变坏。 */
  private write(kind: string, id: string, envelope: StoredEnvelope): void {
    const dir = this.dir(kind);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = this.file(kind, id);
    const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      const handle = openSync(temp, "wx", 0o600);
      try {
        writeSync(handle, JSON.stringify(envelope));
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

  /** CAS 全段由 exclusive-create 串住，不能把跨进程互斥当成 event loop 串行。 */
  private withWriteClaims<T>(records: readonly { kind: string; id: string }[], work: () => T): T {
    const paths = records.map((record) => this.file(record.kind, record.id) + ".cas").sort();
    if (new Set(paths).size !== paths.length) throw createPrologueError("STORAGE_CONFLICT", "A storage batch cannot write the same record twice.");
    const claimed: string[] = [];
    try {
      for (const path of paths) {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        try {
          const fd = openSync(path, "wx", 0o600);
          claimed.push(path);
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

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const held = this.read(input.kind, input.id);
    return held === undefined ? undefined : storageRecord(input.kind, input.id, held);
  }

  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const dir = this.dir(input.kind);
    const after = input.cursor === undefined ? undefined : decodeCursor(this.root, input.kind, input.cursor, () => this.secretKey());
    const cost = { scanned: 0, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "full" as const, metadataReads: 0 };
    if (!existsSync(dir)) {
      return { records: [], cost };
    }
    const names = readdirSync(dir);
    cost.directoryEntries = names.length;
    cost.directoryEnumerations = 1;
    const ids = names
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -".json".length))
      .sort()
      .filter((id) => after === undefined || id > after);
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000);
    const slice = ids.slice(0, limit);
    const records: StorageRecord[] = [];
    for (const id of slice) {
      cost.scanned += 1;
      cost.metadataReads += 1;
      const held = this.read(input.kind, id);
      if (held !== undefined) {
        records.push(storageRecord(input.kind, id, held));
      }
    }
    const last = slice.at(-1);
    return ids.length <= slice.length || last === undefined ? { records, cost }
      : { records, cost, cursor: encodeCursor(this.root, input.kind, last, this.secretKey()) };
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    return this.withWriteClaims([input], () => {
      const envelope = this.envelopeFor(input, this.read(input.kind, input.id));
      this.write(input.kind, input.id, envelope);
      return storageRecord(input.kind, input.id, envelope);

    });
  }

  /**
   * 要么全成要么全不成。先把整批算完（含 CAS 与加密），任何一条不成
   * 就在落盘之前抛；只有全部算通了才逐条改名。
   */
  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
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
          written.push(storageRecord(step.input.kind, step.input.id, step.envelope));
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

  async remove(input: { kind: string; id: string; expectedVersion: number }): Promise<StorageRecord> {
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
      return storageRecord(input.kind, input.id, envelope);

    });
  }

  async purge(input: { kind: string; id: string }): Promise<void> {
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

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.read(input.kind, input.id);
    if (held?.secure === undefined) {
      throw createPrologueError("STORAGE_NOT_FOUND", "This record has no encrypted body.");
    }
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.secretKey(),
        Buffer.from(held.secure.iv, "base64"),
      );
      decipher.setAuthTag(Buffer.from(held.secure.tag, "base64"));
      return new Uint8Array(
        Buffer.concat([decipher.update(Buffer.from(held.secure.body, "base64")), decipher.final()]),
      );
    } catch {
      // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
      throw createPrologueError(
        "STORAGE_ENCRYPTION_UNAVAILABLE",
        "The encrypted body did not authenticate against the Host key.",
      );
    }
  }
}
