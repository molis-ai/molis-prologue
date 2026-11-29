import { DatabaseSync, type StatementSync } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, isPlainRecord } from "../core/storage-contract.js";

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
/** Out of space or over quota while writing: SQLite reports an EDQUOT write as `SQLITE_IOERR_WRITE`. */
const SQLITE_IOERR_WRITE = 778;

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
  if (code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG" || primary === SQLITE_FULL || sqlite === SQLITE_IOERR_WRITE)
    return createPrologueError("STORAGE_QUOTA_EXCEEDED", "The local store ran out of space or quota; nothing was committed.");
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

/** Writable: WAL, full sync, secure delete, a bounded `-wal`, then the one-time legacy import. */
function openWritable(root: string): DatabaseSync {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, "records.sqlite"), { allowExtension: false, timeout: SQLITE_BUSY_TIMEOUT_MS });
  try {
    // Switching a fresh file to WAL and creating the table can meet another opener doing the same; SQLite reports that
    // lock-order clash at once instead of waiting, so wait it out here (bounded by the lock wait).
    untilUnlocked(() => db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA journal_size_limit=${JOURNAL_SIZE_LIMIT}; ${RECORDS_TABLE}`));
    importLegacyRecords(db, root);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Read-only: no new file, no `-wal`/`-shm`, no journal-mode switch, no import or rename.
 * A layout whose legacy JSON was never imported is read from a private in-memory copy instead.
 */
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
 * Read-only, nothing on disk changes. With a live writer (`-wal` present) read through WAL like any reader. With none,
 * copy the store into a private in-memory database once, at open, reading the main file as immutable — so no
 * `-wal`/`-shm` appears, and a writer that opens later cannot checkpoint under a long-lived handle. If the files
 * changed during the copy, copy once more; a second change is `STORAGE_UNAVAILABLE`. A legacy layout never imported
 * is copied in from its JSON.
 */
function openReadOnly(root: string): DatabaseSync {
  const path = join(root, "records.sqlite");
  // A writer is live (its `-wal` exists): read through WAL like any reader, so its later commits stay visible and
  // its checkpoints are safe. Nothing new is created: those files are already there.
  if (existsSync(`${path}-wal`)) {
    const live = new DatabaseSync(readOnlyUri(path), { readOnly: true, allowExtension: false, timeout: SQLITE_BUSY_TIMEOUT_MS });
    try {
      if (!existsSync(join(root, "records")) || legacyRetired(root) || importMarked(live)) return live;
    } catch (error) { live.close(); throw error; }
    live.close();
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const before = fileState(path);
    const memory = new DatabaseSync(":memory:", { allowExtension: false });
    try {
      memory.exec(RECORDS_TABLE);
      let imported = false;
      if (existsSync(path)) {
        memory.prepare("ATTACH DATABASE ? AS disk").run(readOnlyUri(path));
        memory.exec("INSERT INTO records SELECT kind,id,envelope FROM disk.records");
        imported = importMarked(memory, "disk.prologue_meta");
        memory.exec("DETACH DATABASE disk");
      }
      if (!imported && !legacyRetired(root)) copyLegacyRecords(memory, root);
      if (fileState(path) === before) return memory;
      memory.close();
    } catch (error) {
      memory.close();
      throw error;
    }
  }
  throw createPrologueError("STORAGE_UNAVAILABLE", "The local store changed while it was being read; try again.");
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
 * 拥有：连接与事务。不拥有：版本 CAS、加密和公开投影——那是 `NodeStorage`。旧 JSON 目录的一次性导入见本文件末尾。
 * 跨进程写由 SQLite 自己的写锁串住（`BEGIN IMMEDIATE`）；进程崩在事务中途，SQLite 自己回滚，没有要人清的写声明。
 */
export class NodeRecords {
  private readonly db: DatabaseSync;
  private readonly statements: ReturnType<typeof prepareStatements>;
  private readonly readOnly: boolean;

  constructor(readonly root: string, options: { readonly readOnly?: boolean } = {}) {
    let db: DatabaseSync | undefined;
    try {
      db = options.readOnly === true ? openReadOnly(root) : openWritable(root);
      this.statements = prepareStatements(db);
    } catch (error) {
      try { db?.close(); } catch { /* Nothing was handed out. */ }
      throw isPrologueError(error) ? error : storageFailure(error, "open");
    }
    this.db = db;
    this.readOnly = options.readOnly === true;
  }

  get isOpen(): boolean { return this.db.isOpen; }

  close(): void {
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

/*
 * 旧版把每条记录写成 `records/<kind>/<id>.json`。开库时一次性导进来，旧目录改名留作备份。
 *
 * 「已经导过」的标记和导入的行在**同一个事务**里提交：死在提交之前，什么都没导、下次重来；
 * 提交之后，再开库（含另一个进程同时开库）一律不再导，不会把后来删掉的记录导回来。
 * 一个文件一个文件地读、插，不把整个旧库装进内存。认不出的文件跳过不炸，名单写进备份目录的
 * `import-skipped.json`；已经在库里的行不覆盖。没有双写、没有开关——导完就只剩 SQLite 这一份。
 */
const META_TABLE = "CREATE TABLE IF NOT EXISTS prologue_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)";
const LEGACY_IMPORT = "legacy-json-records";
/** Written into the legacy folder once its import committed: even if the database is later moved aside, that folder is never imported again. */
const LEGACY_SENTINEL = ".prologue-imported";
/** 另一个进程正在导入时最多再等几轮锁（每轮一个锁等待）。L5 物理等待，不是业务限额。 */
const IMPORT_LOCK_ROUNDS = 12;

function importMarked(db: DatabaseSync, table = "prologue_meta"): boolean {
  try { return db.prepare(`SELECT 1 AS done FROM ${table} WHERE key=?`).get(LEGACY_IMPORT) !== undefined; }
  catch { return false; } // No marker table yet: nothing was imported.
}

function legacyRetired(root: string): boolean {
  return existsSync(join(root, "records", LEGACY_SENTINEL));
}

/** Stream every importable legacy envelope into `insert`; return the `.json` files that could not be read as one. */
function streamLegacy(legacy: string, insert: (kind: string, id: string, bytes: Buffer) => void): string[] {
  const skipped: string[] = [];
  for (const kind of entries(legacy, true)) {
    try { assertStorageSegment(kind, "kind"); } catch { skipped.push(`${kind}/`); continue; }
    for (const name of entries(join(legacy, kind), false)) {
      if (!name.endsWith(".json")) continue;
      let row: { id: string; bytes: Buffer };
      try {
        const id = assertStorageSegment(name.slice(0, -".json".length), "id");
        const bytes = readFileSync(join(legacy, kind, name));
        if (tryDecodeEnvelope(bytes) === DAMAGED) throw new Error("not an envelope");
        row = { id, bytes };
      } catch {
        // 单条坏文件留在备份目录里，不拖垮整库。
        skipped.push(`${kind}/${name}`);
        continue;
      }
      // A failed insert (disk full, I/O) is not a bad file: it fails the whole import, nothing is marked done.
      insert(kind, row.id, row.bytes);
    }
  }
  return skipped;
}

/** Writable open: import once under the write lock, waiting out a concurrent importer rather than failing startup. */
function importLegacyRecords(db: DatabaseSync, root: string): void {
  const legacy = join(root, "records");
  if (!existsSync(legacy)) return;
  let skipped: readonly string[] = [];
  for (let round = 0; !legacyRetired(root) && !importMarked(db); round += 1) {
    try { db.exec("BEGIN IMMEDIATE"); }
    catch (error) {
      if (isBusy(error) && round < IMPORT_LOCK_ROUNDS) continue;
      if (isBusy(error)) throw createPrologueError("STORAGE_UNAVAILABLE", "Another process is still importing the earlier storage layout; open the Host again shortly.");
      throw storageFailure(error, "write");
    }
    try {
      db.exec(META_TABLE);
      if (!importMarked(db)) {
        const insert = db.prepare("INSERT OR IGNORE INTO records(kind,id,envelope) VALUES(?,?,?)");
        let imported = 0;
        skipped = streamLegacy(legacy, (kind, id, bytes) => { insert.run(kind, id, bytes); imported += 1; });
        db.prepare("INSERT INTO prologue_meta(key,value) VALUES(?,?)").run(LEGACY_IMPORT, JSON.stringify({ imported, skipped: skipped.length }));
      }
    } catch (error) {
      try { if (db.isTransaction) db.exec("ROLLBACK"); } catch { /* 连接自己收尾。 */ }
      throw storageFailure(error, "write");
    }
    try { db.exec("COMMIT"); }
    catch (error) {
      try { if (db.isTransaction) db.exec("ROLLBACK"); } catch { /* 连接自己收尾。 */ }
      throw storageFailure(error, "commit");
    }
  }
  retireLegacyFolder(legacy, skipped);
}

/** Read-only recovery view: copy the never-imported legacy rows into a private in-memory database; nothing on disk changes. */
function copyLegacyRecords(db: DatabaseSync, root: string): void {
  const legacy = join(root, "records");
  if (!existsSync(legacy)) return;
  const insert = db.prepare("INSERT OR IGNORE INTO records(kind,id,envelope) VALUES(?,?,?)");
  streamLegacy(legacy, (kind, id, bytes) => { insert.run(kind, id, bytes); });
}

/**
 * 导入已经提交之后的收尾，**尽力而为**：记下跳过的文件，再把旧目录改名留作备份。
 * 任何一步失败都不影响已导入的数据——标记已经挡住第二次导入；目录原样留着，下次开库再试改名。
 */
function retireLegacyFolder(legacy: string, skipped: readonly string[]): void {
  try {
    if (!existsSync(join(legacy, LEGACY_SENTINEL))) writeFileSync(join(legacy, LEGACY_SENTINEL), "imported into records.sqlite\n");
    if (skipped.length > 0) writeFileSync(join(legacy, "import-skipped.json"), JSON.stringify(skipped, null, 2));
    renameSync(legacy, existsSync(`${legacy}.migrated`) ? `${legacy}.migrated-${Date.now()}` : `${legacy}.migrated`);
  } catch {
    // 另一个进程已经先改了名，或这次改不了：数据都在库里，下次开库再试。
  }
}

/** 目录里的条目名；隐藏文件和别的杂物不认。 */
function entries(dir: string, directories: boolean): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(entry => !entry.name.startsWith(".") && (directories ? entry.isDirectory() : entry.isFile()))
      .map(entry => entry.name);
  } catch {
    return [];
  }
}
