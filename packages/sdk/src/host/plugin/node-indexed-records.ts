import { DatabaseSync } from "node:sqlite";
import { closeSync, constants, existsSync, fstatSync, fsyncSync, lstatSync, openSync, readSync, realpathSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createPrologueError, isPrologueError, type PrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment } from "../core/storage-contract.js";
import { assertStoredEnvelope, type StoredEnvelope } from "./node-storage-reader.js";

const RECORDS_TABLE = "CREATE TABLE records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id))";
/**
 * The format's own version, kept in the file (`PRAGMA user_version`) so whoever holds the file can say what it is without opening it as a store.
 * It is written in the same transaction that creates the table; any other value, 0 included, is not this format.
 */
const INDEXED_FORMAT_VERSION = 1;

const reconcile = () => createPrologueError("STORAGE_RECONCILE_REQUIRED", "The indexed store needs authorized writable reconciliation before further use.");
const conflict = () => createPrologueError("STORAGE_CONFLICT", "The indexed store identity changed.");
const same = (a: BigIntStats, b: BigIntStats) => a.dev === b.dev && a.ino === b.ino && a.mode === b.mode;
/** Only same-resource cleanup survives a failed recovery close; no business capability is returned. */
export interface NodeRecoveryCloseFailure extends PrologueError {
  readonly code: "STORAGE_RECONCILE_REQUIRED";
  close(): Promise<void>;
}
export function recoveryCloseFailure(close: () => Promise<void>): NodeRecoveryCloseFailure {
  const error = createPrologueError("STORAGE_RECONCILE_REQUIRED", "Recovery resources still require explicit closure.");
  return Object.defineProperty(error, "close", { value: close }) as NodeRecoveryCloseFailure;
}
export interface IndexedTransaction {
  read(kind: string, id: string): StoredEnvelope | undefined;
  write(kind: string, id: string, envelope: StoredEnvelope): void;
  remove(kind: string, id: string): void;
}

/** One fixed physical format. Normal I/O closes synchronously; an unconfirmed close retains only the original connection for cleanup. */
export class NodeIndexedRecords {
  readonly path: string;
  private readonly root: string;
  private readonly rootIdentity: BigIntStats;
  private identity: BigIntStats | undefined;
  private failed = false;
  private closed = false;
  private connection: DatabaseSync | undefined;
  private readonly kinds = new Set<string>();

  constructor(private readonly originalRoot: string, private readonly writable: boolean, private readonly current: () => void = () => {}) {
    if (!["darwin", "linux"].includes(process.platform) || Number(process.versions.node.split(".")[0]) < 24)
      throw createPrologueError("STORAGE_UNAVAILABLE", "Indexed memory needs a supported Node Host.");
    const root = this.originalRoot;
    const given = lstatSync(root, { bigint: true });
    if (!given.isDirectory()) throw reconcile();
    this.root = realpathSync(root); this.rootIdentity = lstatSync(this.root, { bigint: true });
    if (!same(given, this.rootIdentity)) throw conflict();
    this.path = join(this.root, "records.sqlite");
    this.identity = this.fileIdentity();
  }

  mount(kinds: readonly [string, string]): void {
    if (kinds[0].slice(0, -"memories".length) !== kinds[1].slice(0, -"memory-candidates".length)
      || !/^[^~]+~memories$/.test(kinds[0]) || !/^[^~]+~memory-candidates$/.test(kinds[1])) throw reconcile();
    for (const kind of kinds) {
      assertStorageSegment(kind, "kind");
      if (existsSync(join(this.root, "records", kind))) throw createPrologueError("STORAGE_UNAVAILABLE", "Existing file records cannot be converted by indexed storage.");
      this.kinds.add(kind);
    }
    if (this.writable && this.identity !== undefined) this.ready();
    else this.fence();
  }
  owns(kind: string): boolean { return this.kinds.has(kind); }
  invalidate(): void { this.failed = true; }
  assertReadable(): void { this.fence(); }
  close(): void { this.closed = true; this.closeConnection(); }

  private closeConnection(): void {
    const db = this.connection;
    if (db === undefined) return;
    try {
      if (db.isOpen) db.close();
      if (db.isOpen) throw reconcile();
      this.connection = undefined;
    } catch {
      this.failed = true;
      if (!db.isOpen) this.connection = undefined;
      throw reconcile();
    }
  }

  private fileIdentity(): BigIntStats | undefined {
    const held = lstatSync(this.path, { bigint: true, throwIfNoEntry: false });
    if (held !== undefined && (!held.isFile() || held.nlink !== 1n)) throw reconcile();
    return held;
  }
  private fence(journal = false): void {
    if (this.closed || this.failed) throw reconcile();
    this.current();
    const requested = lstatSync(this.originalRoot, { bigint: true, throwIfNoEntry: false });
    if (requested === undefined || !requested.isDirectory() || !same(requested, this.rootIdentity) || realpathSync(this.originalRoot) !== this.root) throw conflict();
    const root = lstatSync(this.root, { bigint: true, throwIfNoEntry: false });
    if (root === undefined || !root.isDirectory() || !same(root, this.rootIdentity)) throw conflict();
    const now = this.fileIdentity();
    if (this.identity === undefined ? now !== undefined : now === undefined || !same(now, this.identity)) throw conflict();
    for (const suffix of ["-wal", "-shm", ...(journal ? [] : ["-journal"])]) {
      if (lstatSync(this.path + suffix, { throwIfNoEntry: false }) !== undefined) throw reconcile();
    }
    const journalInfo = lstatSync(this.path + "-journal", { bigint: true, throwIfNoEntry: false });
    if (journalInfo !== undefined && (!journalInfo.isFile() || journalInfo.nlink !== 1n)) throw reconcile();
  }
  /** Reject WAL before SQLite can create sidecars even on a read-only connection.
   * This short fd is closed before any SQLite connection exists; it is never opened in a transaction. */
  private deleteHeader(readOnly: boolean): void {
    if (this.identity === undefined) return;
    this.fence(!readOnly);
    let fd: number | undefined;
    try {
      fd = openSync(this.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const before = fstatSync(fd, { bigint: true }), header = Buffer.alloc(100);
      if (!before.isFile() || !same(before, this.identity) || before.nlink !== 1n
        || readSync(fd, header, 0, header.length, 0) !== header.length
        || !header.subarray(0, 16).equals(Buffer.from("SQLite format 3\0")) || header[18] !== 1 || header[19] !== 1) throw reconcile();
      const after = fstatSync(fd, { bigint: true });
      if (!same(before, after) || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw conflict();
      this.fence(!readOnly);
    } catch (error) { if (isPrologueError(error)) throw error; throw reconcile(); }
    finally { if (fd !== undefined) { try { closeSync(fd); } catch { this.failed = true; throw reconcile(); } } }
  }
  private open(readOnly: boolean): DatabaseSync {
    if (this.connection !== undefined) throw reconcile();
    this.deleteHeader(readOnly);
    const uri = pathToFileURL(this.path); uri.searchParams.set("cache", "private"); uri.searchParams.set("mode", readOnly ? "ro" : this.identity === undefined ? "rwc" : "rw");
    return this.connection = new DatabaseSync(uri.href, { readOnly, allowExtension: false, timeout: 0 });
  }
  private schema(db: DatabaseSync): void {
    const mode = db.prepare("PRAGMA journal_mode").get()?.journal_mode;
    const schema = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").all();
    // This format is a closed ordinary table and its one BINARY composite primary key.
    // Extra triggers, views, collations, UNIQUE constraints or generated columns change target semantics.
    const table = schema.find(row => row.type === "table"), index = schema.find(row => row.type === "index");
    if (mode !== "delete" || schema.length !== 2 || table?.name !== "records" || table.tbl_name !== "records"
      || table.sql !== RECORDS_TABLE || index?.name !== "sqlite_autoindex_records_1" || index.tbl_name !== "records" || index.sql !== null
      || db.prepare("PRAGMA user_version").get()?.user_version !== INDEXED_FORMAT_VERSION)
      throw reconcile();
  }
  private configure(db: DatabaseSync): void {
    // Never convert an unexpected WAL database or lower the physical completion contract.
    this.schema(db);
    db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=EXTRA; PRAGMA secure_delete=ON");
    if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete"
      || db.prepare("PRAGMA synchronous").get()?.synchronous !== 3
      || db.prepare("PRAGMA secure_delete").get()?.secure_delete !== 1) throw reconcile();
  }
  private sync(): void {
    for (const path of [this.path, this.root]) {
      const fd = openSync(path, "r");
      try { fsyncSync(fd); } finally { closeSync(fd); }
    }
  }
  /** Authorized writable initialization only. Ordinary observation never calls this. */
  private ready(): void {
    this.fence(true);
    let db: DatabaseSync | undefined;
    try {
      db = this.open(false); this.configure(db); this.closeConnection(); db = undefined;
      this.fence(); this.sync(); this.fence();
    } catch {
      this.failed = true;
      try { this.closeConnection(); } catch { /* The same connection remains available only to explicit close. */ }
      throw reconcile();
    }
  }
  private reading<T>(work: (db: DatabaseSync) => T, missing: T): T {
    this.fence();
    if (this.identity === undefined) return missing;
    let db: DatabaseSync | undefined, result: T;
    try {
      db = this.open(true); db.exec("BEGIN"); this.schema(db); this.fence();
      result = work(db);
      this.closeConnection(); db = undefined; this.fence();
      return result;
    } catch (error) {
      try { this.closeConnection(); } catch { this.failed = true; throw reconcile(); }
      if (isPrologueError(error)) throw error;
      throw reconcile();
    }
  }
  private address(kind: string, id?: string): void {
    if (!this.owns(kind)) throw createPrologueError("STORAGE_UNAVAILABLE", "That kind has no indexed storage binding.");
    assertStorageSegment(kind, "kind"); if (id !== undefined) assertStorageSegment(id, "id");
  }
  capture(kind: string, ids: readonly string[]): readonly (Buffer | undefined)[] {
    this.address(kind); for (const id of ids) this.address(kind, id);
    if (ids.length > 1000) throw createPrologueError("STORAGE_KEY_INVALID", "An observation exceeds the storage page bound.");
    return this.reading(db => {
      if (ids.length === 0) return [];
      const rows = db.prepare(`SELECT id,envelope FROM records WHERE kind=? AND id IN (${ids.map(() => "?").join(",")})`).all(kind, ...ids);
      const byId = new Map(rows.map(row => [String(row.id), this.copy(row.envelope)]));
      return ids.map(id => byId.get(id));
    }, ids.map(() => undefined));
  }
  page(kind: string, limit: number, after?: string, prefix?: string): { ids: string[]; bytes: Buffer[]; more: boolean } {
    this.address(kind, prefix);
    // Safe segments are ASCII. The next final character gives an exclusive upper
    // bound, including malformed tails which must still reach address validation.
    const upper = prefix === undefined ? undefined : prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
    const range = prefix === undefined ? "" : " AND id>=? AND id<?";
    const parameters = prefix === undefined ? [kind] : [kind, prefix, upper!];
    return this.reading(db => {
      const rows = after === undefined
        ? db.prepare(`SELECT id,envelope FROM records WHERE kind=?${range} ORDER BY id LIMIT ?`).all(...parameters, limit)
        : db.prepare(`SELECT id,envelope FROM records WHERE kind=?${range} AND id>? ORDER BY id LIMIT ?`).all(...parameters, after, limit);
      const ids = rows.map(row => {
        if (typeof row.id !== "string") throw reconcile();
        return assertStorageSegment(row.id, "id");
      });
      const last = ids.at(-1);
      const more = last !== undefined && db.prepare(`SELECT 1 AS present FROM records WHERE kind=?${range} AND id>? LIMIT 1`).get(...parameters, last) !== undefined;
      return { ids, bytes: rows.map(row => this.copy(row.envelope)), more };
    }, { ids: [], bytes: [], more: false });
  }
  /** Offline whole-store verifier only: fixed kind inventory, no bodies and no writable recovery. */
  inspectionKinds(): readonly string[] {
    if (this.writable) throw createPrologueError("STORAGE_UNAVAILABLE", "Kind inventory belongs to read-only inspection.");
    const kinds = this.reading(db => db.prepare("SELECT DISTINCT kind FROM records ORDER BY kind").all().map(row => {
      if (typeof row.kind !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*~(?:memories|memory-candidates)$/.test(row.kind)) throw reconcile();
      return assertStorageSegment(row.kind, "kind");
    }), []);
    for (const kind of kinds) this.kinds.add(kind);
    return Object.freeze(kinds);
  }
  private copy(value: unknown): Buffer {
    if (!(value instanceof Uint8Array)) throw reconcile();
    return Buffer.from(value);
  }
  decode(bytes: Buffer): StoredEnvelope {
    try { const value: unknown = JSON.parse(bytes.toString("utf8")); assertStoredEnvelope(value); return value; }
    catch { throw reconcile(); }
  }
  read(kind: string, id: string): StoredEnvelope | undefined {
    const bytes = this.capture(kind, [id])[0]; return bytes === undefined ? undefined : this.decode(bytes);
  }
  material(kind: string, id: string): readonly string[] {
    return this.read(kind, id) === undefined ? [] : ["records.sqlite"];
  }

  /** SQL stays uncommitted through file work; known rollback compensates in the same synchronous custody. */
  transaction<T>(work: (tx: IndexedTransaction) => T, compensate: () => void = () => {}): T {
    if (!this.writable) throw createPrologueError("STORAGE_UNAVAILABLE", "This indexed reader cannot write.");
    this.fence();
    let db: DatabaseSync | undefined, attempted = false, committed = false, result: T;
    try {
      db = this.open(false);
      if (this.identity === undefined) {
        this.identity = this.fileIdentity();
        db.exec(`BEGIN; ${RECORDS_TABLE}; PRAGMA user_version=${INDEXED_FORMAT_VERSION}; COMMIT`);
      }
      this.configure(db); this.fence(); db.exec("BEGIN IMMEDIATE");
      const held = db;
      const tx: IndexedTransaction = {
        read: (kind, id) => { this.address(kind, id); const bytes = held.prepare("SELECT envelope FROM records WHERE kind=? AND id=?").get(kind, id)?.envelope;
          return bytes === undefined ? undefined : this.decode(this.copy(bytes)); },
        write: (kind, id, value) => { this.address(kind, id); this.fence(true); held.prepare("INSERT INTO records(kind,id,envelope) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET envelope=excluded.envelope").run(kind, id, Buffer.from(JSON.stringify(value))); },
        remove: (kind, id) => { this.address(kind, id); this.fence(true); held.prepare("DELETE FROM records WHERE kind=? AND id=?").run(kind, id); },
      };
      result = work(tx); this.fence(true); attempted = true; db.exec("COMMIT"); committed = true;
      this.closeConnection(); db = undefined; this.fence(); this.sync(); this.fence();
      return result;
    } catch (error) {
      let rolledBack = !attempted;
      try {
        if (db?.isTransaction) { db.exec("ROLLBACK"); rolledBack = true; }
        else if (attempted) rolledBack = false;
        this.closeConnection(); db = undefined;
        if (committed || !rolledBack) throw reconcile();
        this.fence(); compensate(); this.fence();
      } catch { this.failed = true; try { this.closeConnection(); } catch { /* Explicit close retains this connection. */ } throw reconcile(); }
      if (isPrologueError(error)) throw error;
      throw reconcile();
    }
  }
}
