import { DatabaseSync, type StatementSync } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { isPlainRecord } from "../core/storage-contract.js";

/**
 * 库里的记录形状。App 看不到这个，它是 Host 的内部事实。
 * 和原生 Host 那张表同名同列，但加密正文的形状不同（这里 `tag` 单独存，原生把它接在 `body` 尾部）——
 * 两台 Host 从不共用一个落盘位置。
 */
export interface StoredEnvelope {
  readonly version: number;
  readonly updatedAtMs: number;
  readonly metadata: Record<string, unknown>;
  readonly tombstoned: boolean;
  /** 加密正文：随机 IV、AES-GCM 认证标签和密文，都用 base64。 */
  readonly secure?: { readonly iv: string; readonly tag: string; readonly body: string };
}

/** 认得的字段类型对就收；多出来的扩展键不当损坏（AGENTS §3.5.1 宽容读取）。 */
export function isStoredEnvelope(value: unknown): value is StoredEnvelope {
  if (!isPlainRecord(value) || !Number.isSafeInteger(value.version) || (value.version as number) < 1
    || typeof value.updatedAtMs !== "number" || !isPlainRecord(value.metadata) || typeof value.tombstoned !== "boolean") return false;
  const secure = value.secure;
  return secure === undefined || (isPlainRecord(secure) && typeof secure.iv === "string" && typeof secure.tag === "string" && typeof secure.body === "string");
}

/** A stored row whose envelope cannot be read: listings skip it, a write may replace or delete it. */
export const DAMAGED = Symbol("damaged");
export function tryDecodeEnvelope(bytes: Buffer): StoredEnvelope | typeof DAMAGED {
  try {
    const value: unknown = JSON.parse(bytes.toString("utf8"));
    return isStoredEnvelope(value) ? value : DAMAGED;
  } catch {
    return DAMAGED;
  }
}
export function decodeEnvelope(bytes: Buffer): StoredEnvelope {
  const value = tryDecodeEnvelope(bytes);
  if (value === DAMAGED) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded; it needs to be reconciled by hand.");
  return value;
}

/**
 * 和以前 `indexed-v1` 同一张表：已经是 SQLite 的旧库原样打开，不转换。
 * 不锁 `user_version`——格式没有版本号可以拒读。
 */
export const RECORDS_TABLE = "CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id))";
/** SQLite 锁等待：真实物理上限（L5），不是业务限额。多进程写同一库时排队而不是立刻报错。 */
export const SQLITE_BUSY_TIMEOUT_MS = 5_000;
/** `-wal` 在检查点之后截到的上限：旧页面镜像不在盘上长留（L5 磁盘卫生，不是业务限额）。 */
const JOURNAL_SIZE_LIMIT = 16 * 1024 * 1024;
const SQLITE_BUSY = 5, SQLITE_LOCKED = 6, SQLITE_CORRUPT = 11, SQLITE_FULL = 13, SQLITE_NOTADB = 26;

export type StoragePhase = "open" | "read" | "write" | "commit";
export function isBusy(error: unknown): boolean {
  const sqlite = (error as { errcode?: unknown } | undefined)?.errcode;
  const primary = typeof sqlite === "number" ? sqlite & 0xff : undefined;
  return primary === SQLITE_BUSY || primary === SQLITE_LOCKED;
}

/**
 * 稳定错误码只说清一件事。`STORAGE_CONFLICT` 只留给版本核对；锁等太久是「这次没写成、可以再试」；
 * 只有提交那一步失败才是真不知道写没写成（`STORAGE_RECONCILE_REQUIRED`）。
 */
export function storageFailure(error: unknown, phase: StoragePhase): PrologueError {
  const code = (error as { code?: unknown } | undefined)?.code;
  const sqlite = (error as { errcode?: unknown } | undefined)?.errcode;
  const primary = typeof sqlite === "number" ? sqlite & 0xff : undefined;
  // `SQLITE_IOERR_WRITE` is also EIO, a failing disk or NFS, and node:sqlite does not expose the OS errno, so it is not
  // reported as quota here: it is an ordinary failure before COMMIT and an unknown outcome at COMMIT.
  if (code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG" || primary === SQLITE_FULL)
    return createPrologueError("STORAGE_QUOTA_EXCEEDED", "The local store ran out of space; nothing was committed.");
  if (isBusy(error))
    return createPrologueError("STORAGE_UNAVAILABLE", "Another process held the local store for too long; nothing was committed. Try again.");
  if (phase === "commit")
    return createPrologueError("STORAGE_RECONCILE_REQUIRED", "A local commit did not report a usable result; it was not retried. Read the record back before continuing.");
  // Only a file SQLite itself calls damaged is "damaged": a permission or path problem must not invite moving a healthy store aside.
  if (phase === "open" && (primary === SQLITE_CORRUPT || primary === SQLITE_NOTADB))
    return createPrologueError("STORAGE_RECONCILE_REQUIRED", "The local store could not be opened: records.sqlite is damaged or is not a Prologue store. Move it aside or restore a backup.");
  return createPrologueError("STORAGE_UNAVAILABLE", "The local store could not complete this operation; nothing was committed.");
}

export interface RecordsTransaction {
  read(kind: string, id: string): StoredEnvelope | typeof DAMAGED | undefined;
  write(kind: string, id: string, envelope: StoredEnvelope): void;
  remove(kind: string, id: string): void;
}

/**
 * Writable: WAL, full sync, secure delete, a bounded `-wal`. Storage from before 0.1.0-rc is not migrated:
 * an old `records/<kind>/<id>.json` tree is neither read nor touched.
 */
function openWritable(root: string): DatabaseSync {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, "records.sqlite"), { allowExtension: false, timeout: SQLITE_BUSY_TIMEOUT_MS });
  try {
    // Switching a fresh file to WAL and creating the table can meet another opener doing the same; SQLite reports that
    // lock-order clash at once instead of waiting, so wait it out here (bounded by the lock wait).
    untilUnlocked(() => db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA journal_size_limit=${JOURNAL_SIZE_LIMIT}; ${RECORDS_TABLE}`));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function readOnlyUri(path: string): string {
  const uri = pathToFileURL(path); uri.searchParams.set("mode", "ro");
  // No `-wal` means every committed page is in the main file: read it as immutable so SQLite creates no `-wal`/`-shm`.
  // With a `-wal` left behind (a writer that did not close), read through it; those files already exist.
  if (!existsSync(`${path}-wal`)) uri.searchParams.set("immutable", "1");
  return uri.href;
}

/** What could change under a copy: the main file and its `-wal`. */
function fileState(path: string): string {
  const one = (file: string) => { const held = statSync(file, { throwIfNoEntry: false }); return held === undefined ? "-" : `${held.size}:${held.mtimeMs}`; };
  return `${one(path)}|${one(`${path}-wal`)}`;
}

/**
 * Read-only, nothing on disk changes. With a live writer (`-wal` present) read through WAL like any reader, so its
 * later commits stay visible and its checkpoints are safe; those files already exist. With none, copy the store into
 * a private in-memory database once, at open, reading the main file as immutable — so no `-wal`/`-shm` appears, and a
 * writer that opens later cannot checkpoint under a long-lived handle. If the files changed during the copy, copy once
 * more; a second change is `STORAGE_UNAVAILABLE`.
 */
function openReadOnly(root: string): { db: DatabaseSync; scratch?: string } {
  const path = join(root, "records.sqlite");
  if (existsSync(`${path}-wal`)) return { db: new DatabaseSync(readOnlyUri(path), { readOnly: true, allowExtension: false, timeout: SQLITE_BUSY_TIMEOUT_MS }) };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const before = fileState(path);
    // A private copy on disk, not in memory: a large store must not exhaust the process. Its directory is 0700, the
    // file 0600, and both are removed when the view closes.
    const scratch = mkdtempSync(join(tmpdir(), "prologue-recovery-"));
    let copy: DatabaseSync | undefined;
    try {
      chmodSync(scratch, 0o700);
      copy = new DatabaseSync(join(scratch, "records.sqlite"), { allowExtension: false });
      chmodSync(join(scratch, "records.sqlite"), 0o600);
      copy.exec(`PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; ${RECORDS_TABLE}`);
      if (existsSync(path)) {
        copy.prepare("ATTACH DATABASE ? AS disk").run(readOnlyUri(path));
        copy.exec("INSERT INTO records SELECT kind,id,envelope FROM disk.records; DETACH DATABASE disk");
      }
      if (fileState(path) === before) return { db: copy, scratch };
    } catch (error) {
      discardScratch(copy, scratch);
      throw error;
    }
    discardScratch(copy, scratch);
  }
  throw createPrologueError("STORAGE_UNAVAILABLE", "The local store changed while it was being read; try again.");
}

function discardScratch(copy: DatabaseSync | undefined, scratch: string): void {
  try { if (copy?.isOpen === true) copy.close(); } catch { /* Removing the directory below is what matters. */ }
  rmSync(scratch, { recursive: true, force: true });
}

/** Retry a step SQLite refused with an immediate busy/locked (no busy-handler wait), until the lock wait elapses. */
function untilUnlocked<T>(step: () => T): T {
  const deadline = Date.now() + SQLITE_BUSY_TIMEOUT_MS;
  for (;;) {
    try { return step(); }
    catch (error) {
      if (!isBusy(error) || Date.now() >= deadline) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

function prepareStatements(db: DatabaseSync) {
  const prepare = (sql: string): StatementSync => db.prepare(sql);
  return {
    get: prepare("SELECT envelope FROM records WHERE kind=? AND id=?"),
    put: prepare("INSERT INTO records(kind,id,envelope) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET envelope=excluded.envelope"),
    remove: prepare("DELETE FROM records WHERE kind=? AND id=?"),
    page: prepare("SELECT id,envelope FROM records WHERE kind=? ORDER BY id LIMIT ?"),
    pageAfter: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>? ORDER BY id LIMIT ?"),
    range: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>=? AND id<? ORDER BY id LIMIT ?"),
    rangeAfter: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>=? AND id<? AND id>? ORDER BY id LIMIT ?"),
    sealed: prepare("SELECT 1 AS sealed FROM records WHERE CASE WHEN json_valid(CAST(envelope AS TEXT)) THEN json_type(CAST(envelope AS TEXT),'$.secure') END IS NOT NULL LIMIT 1"),
  };
}

/**
 * Node Host 的唯一存储引擎：一个 SQLite 文件，WAL，一条长连接。
 *
 * 拥有：连接与事务。不拥有：版本 CAS、加密和公开投影——那是 `NodeStorage`。
 * 跨进程写由 SQLite 自己的写锁串住（`BEGIN IMMEDIATE`）；进程崩在事务中途，SQLite 自己回滚，没有要人清的写声明。
 */
export class NodeRecords {
  private readonly db: DatabaseSync;
  private readonly statements: ReturnType<typeof prepareStatements>;
  private readonly readOnly: boolean;
  /** The private copy behind a recovery view, removed on close. */
  private readonly scratch: string | undefined;

  constructor(readonly root: string, options: { readonly readOnly?: boolean } = {}) {
    let opened: { db: DatabaseSync; scratch?: string } | undefined;
    try {
      opened = options.readOnly === true ? openReadOnly(root) : { db: openWritable(root) };
      this.statements = prepareStatements(opened.db);
    } catch (error) {
      if (opened?.scratch !== undefined) discardScratch(opened.db, opened.scratch);
      else try { opened?.db.close(); } catch { /* Nothing was handed out. */ }
      throw isPrologueError(error) ? error : storageFailure(error, "open");
    }
    this.db = opened.db;
    this.scratch = opened.scratch;
    this.readOnly = options.readOnly === true;
  }

  get isOpen(): boolean { return this.db.isOpen; }

  close(): void {
    if (this.scratch !== undefined) { discardScratch(this.db, this.scratch); return; }
    try { if (this.db.isOpen) this.db.close(); }
    catch (error) { throw storageFailure(error, "write"); }
  }

  private open(): void {
    if (!this.db.isOpen) throw createPrologueError("STORAGE_UNAVAILABLE", "This Node storage was closed.");
  }

  /** 原样字节，不解码；读者决定一条坏行是整次失败（精确读）还是跳过（列表）。 */
  bytes(kind: string, id: string): Buffer | undefined {
    this.open();
    let held: unknown;
    try { held = this.statements.get.get(kind, id)?.envelope; } catch (error) { throw storageFailure(error, "read"); }
    return held instanceof Uint8Array ? Buffer.from(held) : undefined;
  }

  capture(kind: string, ids: readonly string[]): readonly (Buffer | undefined)[] {
    return ids.map(id => this.bytes(kind, id));
  }

  /** 按 id 升序的一页；多取一条只为了说出「后面还有没有」。 */
  page(kind: string, limit: number, after?: string, prefix?: string): { ids: string[]; bytes: Buffer[]; more: boolean } {
    this.open();
    const take = limit + 1;
    let rows: Record<string, unknown>[];
    try {
      if (prefix === undefined) {
        rows = after === undefined ? this.statements.page.all(kind, take) : this.statements.pageAfter.all(kind, after, take);
      } else {
        // 安全片段都是 ASCII：前缀末字符加一就是开区间上界。
        const upper = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
        rows = after === undefined ? this.statements.range.all(kind, prefix, upper, take) : this.statements.rangeAfter.all(kind, prefix, upper, after, take);
      }
    } catch (error) {
      throw storageFailure(error, "read");
    }
    const kept = rows.slice(0, limit);
    return { ids: kept.map(row => String(row.id)), bytes: kept.map(row => Buffer.from(row.envelope as Uint8Array)), more: rows.length > limit };
  }

  /** Whether any stored record carries an encrypted body — a key that never sealed anything may be replaced. */
  hasSealedBodies(): boolean {
    this.open();
    try { return this.statements.sealed.get() !== undefined; } catch (error) { throw storageFailure(error, "read"); }
  }

  /**
   * 让 `-wal` 里被清除记录的旧页面镜像尽早落回主文件、不在盘上长留。PASSIVE：不等任何锁，不卡住事件循环；
   * 有读者占着时这次做多少算多少，`journal_size_limit` 在下一次完整检查点时把 `-wal` 截短。
   */
  checkpoint(): void {
    try { this.db.exec("PRAGMA wal_checkpoint(PASSIVE)"); } catch { /* A busy checkpoint changes nothing committed. */ }
  }

  /**
   * 一个写事务：读、算、写全在 SQLite 写锁里。提交之前的任何失败都整批回滚，盘上一条都没动；
   * 只有提交那一步失败才是真不知道写没写成。
   */
  transaction<T>(work: (tx: RecordsTransaction) => T): T {
    this.open();
    if (this.readOnly) throw createPrologueError("STORAGE_UNAVAILABLE", "This recovery view of the Node store is read-only.");
    this.begin();
    const { get, put, remove } = this.statements;
    let result: T;
    try {
      result = work({
        read: (kind, id) => {
          const held = get.get(kind, id)?.envelope;
          return held instanceof Uint8Array ? tryDecodeEnvelope(Buffer.from(held)) : undefined;
        },
        write: (kind, id, envelope) => { put.run(kind, id, Buffer.from(JSON.stringify(envelope))); },
        remove: (kind, id) => { remove.run(kind, id); },
      });
    } catch (error) {
      this.rollback();
      // A refusal from `work` (CAS conflict, encryption) is already the answer.
      if (isPrologueError(error)) throw error;
      throw storageFailure(error, "write");
    }
    try {
      this.db.exec("COMMIT");
    } catch (error) {
      this.rollback();
      throw storageFailure(error, "commit");
    }
    return result;
  }

  /** Hold the store's write lock around `work` without writing anything (the key replacement decision). */
  exclusive<T>(work: () => T): T {
    this.open();
    if (this.readOnly) throw createPrologueError("STORAGE_UNAVAILABLE", "This recovery view of the Node store is read-only.");
    this.begin();
    try { return work(); }
    finally { this.rollback(); }
  }

  /** One more full lock wait before giving up: a writer that briefly overran is not worth an error. */
  private begin(): void {
    for (let attempt = 0; ; attempt += 1) {
      try { this.db.exec("BEGIN IMMEDIATE"); return; }
      catch (error) { if (!isBusy(error) || attempt >= 1) throw storageFailure(error, "write"); }
    }
  }

  private rollback(): void {
    try { if (this.db.isTransaction) this.db.exec("ROLLBACK"); } catch { /* SQLite 在连接上自己收尾。 */ }
  }
}
