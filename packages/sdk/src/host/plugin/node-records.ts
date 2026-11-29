import { DatabaseSync, type StatementSync } from "node:sqlite";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, isPlainRecord } from "../core/storage-contract.js";

/** 磁盘上的记录形状。App 看不到这个，它是 Host 的内部事实。 */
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

/**
 * 同一张表，和以前 `indexed-v1` 一字不差：已经是 SQLite 的旧库原样打开，不转换。
 * 不锁 `user_version`——格式没有版本号可以拒读。
 */
const RECORDS_TABLE = "CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id))";
/** SQLite 锁等待：真实物理上限（L5），不是业务限额。多进程写同一库时排队而不是立刻报冲突。 */
const SQLITE_BUSY_TIMEOUT_MS = 5_000;
const SQLITE_BUSY = 5, SQLITE_LOCKED = 6, SQLITE_FULL = 13;

/** 磁盘满和配额是稳定错误，不能让调用方以为写成功了。 */
export function storageFailure(error: unknown, unusable = "A local write did not report a usable result; it was not retried."): PrologueError {
  const code = (error as { code?: unknown } | undefined)?.code;
  const sqlite = (error as { errcode?: unknown } | undefined)?.errcode;
  const primary = typeof sqlite === "number" ? sqlite & 0xff : undefined;
  if (code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG" || primary === SQLITE_FULL)
    return createPrologueError("STORAGE_QUOTA_EXCEEDED", "The local store ran out of space; nothing was committed.");
  if (primary === SQLITE_BUSY || primary === SQLITE_LOCKED)
    return createPrologueError("STORAGE_CONFLICT", "Another writer held the local store for too long; nothing was committed.");
  return createPrologueError("STORAGE_RECONCILE_REQUIRED", unusable);
}

export interface RecordsTransaction {
  read(kind: string, id: string): StoredEnvelope | undefined;
  write(kind: string, id: string, envelope: StoredEnvelope): void;
  remove(kind: string, id: string): void;
}

/**
 * Node Host 的唯一存储引擎：一个 SQLite 文件，WAL，一条长连接。
 *
 * 拥有：连接、事务和旧 JSON 目录的一次性导入。不拥有：版本 CAS、加密和公开投影——那是 `NodeStorage`。
 * 跨进程写由 SQLite 自己的写锁串住（`BEGIN IMMEDIATE`）；进程崩在事务中途，SQLite 自己回滚，
 * 没有要人清的写声明。
 */
export class NodeRecords {
  private readonly db: DatabaseSync;
  private readonly statements: {
    readonly get: StatementSync; readonly put: StatementSync; readonly remove: StatementSync;
    readonly page: StatementSync; readonly pageAfter: StatementSync;
    readonly range: StatementSync; readonly rangeAfter: StatementSync;
  };

  constructor(readonly root: string) {
    let db: DatabaseSync | undefined;
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 });
      db = new DatabaseSync(join(root, "records.sqlite"), { allowExtension: false, timeout: SQLITE_BUSY_TIMEOUT_MS });
      db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; ${RECORDS_TABLE}`);
    } catch (error) {
      try { db?.close(); } catch { /* Nothing was opened for use. */ }
      throw storageFailure(error, "The local store could not be opened: records.sqlite is damaged or is not a Prologue store. Move it aside or restore a backup.");
    }
    this.db = db;
    const prepare = (sql: string) => this.db.prepare(sql);
    this.statements = {
      get: prepare("SELECT envelope FROM records WHERE kind=? AND id=?"),
      put: prepare("INSERT INTO records(kind,id,envelope) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET envelope=excluded.envelope"),
      remove: prepare("DELETE FROM records WHERE kind=? AND id=?"),
      page: prepare("SELECT id,envelope FROM records WHERE kind=? ORDER BY id LIMIT ?"),
      pageAfter: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>? ORDER BY id LIMIT ?"),
      range: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>=? AND id<? ORDER BY id LIMIT ?"),
      rangeAfter: prepare("SELECT id,envelope FROM records WHERE kind=? AND id>=? AND id<? AND id>? ORDER BY id LIMIT ?"),
    };
    try {
      this.importLegacyFiles();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  get isOpen(): boolean { return this.db.isOpen; }

  close(): void {
    try { if (this.db.isOpen) this.db.close(); }
    catch (error) { throw storageFailure(error); }
  }

  private open(): void {
    if (!this.db.isOpen) throw createPrologueError("STORAGE_UNAVAILABLE", "This Node storage was closed.");
  }

  /** 原样字节。坏行由调用方按单条处理，不在这里炸掉整页。 */
  bytes(kind: string, id: string): Buffer | undefined {
    this.open();
    let held: unknown;
    try { held = this.statements.get.get(kind, id)?.envelope; } catch (error) { throw storageFailure(error); }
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
      throw storageFailure(error);
    }
    const kept = rows.slice(0, limit);
    return {
      ids: kept.map(row => String(row.id)),
      bytes: kept.map(row => Buffer.from(row.envelope as Uint8Array)),
      more: rows.length > limit,
    };
  }

  /** 一个写事务：读、算、写全在 SQLite 写锁里。抛错就整批回滚，盘上一条都没动。 */
  transaction<T>(work: (tx: RecordsTransaction) => T): T {
    this.open();
    const { get, put, remove } = this.statements;
    try {
      this.db.exec("BEGIN IMMEDIATE");
    } catch (error) {
      throw storageFailure(error);
    }
    try {
      const result = work({
        read: (kind, id) => {
          const held = get.get(kind, id)?.envelope;
          return held instanceof Uint8Array ? decodeEnvelope(Buffer.from(held)) : undefined;
        },
        write: (kind, id, envelope) => { put.run(kind, id, Buffer.from(JSON.stringify(envelope))); },
        remove: (kind, id) => { remove.run(kind, id); },
      });
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try { if (this.db.isTransaction) this.db.exec("ROLLBACK"); } catch { /* SQLite 在连接上自己收尾。 */ }
      // A refusal from `work` (CAS conflict, encryption) is already the answer; anything else is a write we cannot vouch for.
      if (isPrologueError(error)) throw error;
      throw storageFailure(error);
    }
  }

  /**
   * 旧版把每条记录写成 `records/<kind>/<id>.json`。开库时一次性导进来，旧目录改名留作备份。
   *
   * 「已经导过」的标记和导入的行在**同一个事务**里提交：死在提交之前，什么都没导、下次重来；
   * 提交之后，再开库（含另一个进程同时开库）一律不再导，不会把后来删掉的记录导回来。
   * 宽容：认不出的文件跳过不炸，名单写进备份目录的 `import-skipped.json`；已经在库里的行不覆盖。
   * 没有双写、没有开关——导完就只剩 SQLite 这一份。
   */
  private importLegacyFiles(): void {
    const legacy = join(this.root, "records");
    if (!existsSync(legacy)) return;
    let skipped: readonly string[] = [];
    try {
      this.db.exec(META_TABLE);
      this.db.exec("BEGIN IMMEDIATE");
      if (this.db.prepare("SELECT 1 AS done FROM prologue_meta WHERE key=?").get(LEGACY_IMPORT) === undefined) {
        const found = readLegacyRecords(legacy);
        const insert = this.db.prepare("INSERT OR IGNORE INTO records(kind,id,envelope) VALUES(?,?,?)");
        for (const [kind, id, bytes] of found.rows) insert.run(kind, id, bytes);
        this.db.prepare("INSERT INTO prologue_meta(key,value) VALUES(?,?)")
          .run(LEGACY_IMPORT, JSON.stringify({ imported: found.rows.length, skipped: found.skipped.length }));
        skipped = found.skipped;
      }
      this.db.exec("COMMIT");
    } catch (error) {
      try { if (this.db.isTransaction) this.db.exec("ROLLBACK"); } catch { /* 连接自己收尾。 */ }
      throw storageFailure(error);
    }
    retireLegacyFolder(legacy, skipped);
  }
}

const META_TABLE = "CREATE TABLE IF NOT EXISTS prologue_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)";
const LEGACY_IMPORT = "legacy-json-records";

/** Every importable legacy envelope, plus the `.json` files that could not be read as one (`kind/file`). */
function readLegacyRecords(legacy: string): { rows: [string, string, Buffer][]; skipped: string[] } {
  const rows: [string, string, Buffer][] = [], skipped: string[] = [];
  for (const kind of safeEntries(legacy, true)) {
    for (const name of safeEntries(join(legacy, kind), false)) {
      if (!name.endsWith(".json")) continue;
      try {
        const id = assertStorageSegment(name.slice(0, -".json".length), "id");
        const bytes = readFileSync(join(legacy, kind, name));
        if (!isStoredEnvelope(JSON.parse(bytes.toString("utf8")))) throw new Error("not an envelope");
        rows.push([kind, id, bytes]);
      } catch {
        // 单条坏文件留在备份目录里，不拖垮整库。
        skipped.push(`${kind}/${name}`);
      }
    }
  }
  return { rows, skipped };
}

/**
 * 导入已经提交之后的收尾，**尽力而为**：记下跳过的文件，再把旧目录改名留作备份。
 * 任何一步失败都不影响已导入的数据——标记已经挡住了第二次导入；目录原样留着，下次开库再试改名。
 */
function retireLegacyFolder(legacy: string, skipped: readonly string[]): void {
  try {
    if (skipped.length > 0) writeFileSync(join(legacy, "import-skipped.json"), JSON.stringify(skipped, null, 2));
    renameSync(legacy, existsSync(`${legacy}.migrated`) ? `${legacy}.migrated-${Date.now()}` : `${legacy}.migrated`);
  } catch {
    // 另一个进程已经先改了名，或这次改不了：数据都在库里，下次开库再试。
  }
}

/** 目录里叫得出安全片段名的条目；隐藏文件和别的杂物不认。 */
function safeEntries(dir: string, directories: boolean): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(entry => !entry.name.startsWith(".") && (directories ? entry.isDirectory() : entry.isFile()))
      .map(entry => entry.name)
      .filter(name => {
        if (!directories) return true;
        try { assertStorageSegment(name, "kind"); return true; } catch { return false; }
      });
  } catch {
    return [];
  }
}

export function decodeEnvelope(bytes: Buffer): StoredEnvelope {
  let value: unknown;
  try { value = JSON.parse(bytes.toString("utf8")); } catch { value = undefined; }
  if (!isStoredEnvelope(value)) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded; it needs to be reconciled by hand.");
  return value;
}
