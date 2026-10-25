import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, isPlainRecord, type HostStorage, type StorageListPage, type StorageRecord } from "../core/storage-contract.js";

/** 磁盘上的记录形状。App 看不到这个，它是 Host 的内部事实。 */
export interface StoredEnvelope {
  readonly version: number;
  readonly updatedAtMs: number;
  readonly metadata: Record<string, unknown>;
  readonly tombstoned: boolean;
  /** 加密正文：随机 IV、AES-GCM 认证标签和密文，都用 base64。 */
  readonly secure?: { readonly iv: string; readonly tag: string; readonly body: string };
}

const KEY_FILE = "storage.key";
const KEY_BYTES = 32;

function isQuotaError(error: unknown): boolean {
  const code = (error as { code?: unknown } | undefined)?.code;
  return code === "ENOSPC" || code === "EDQUOT" || code === "EFBIG";
}

/** 磁盘满和配额是稳定错误，不能让调用方以为写成功了。 */
export function rethrowWrite(error: unknown): never {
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

function existingDirectory(root: string): string {
  try {
    if (!isAbsolute(root) || !lstatSync(root).isDirectory()) throw new Error();
    return realpathSync(root);
  } catch { throw createPrologueError("STORAGE_UNAVAILABLE", "Verification requires a safe existing absolute directory."); }
}

function keyRootLocation(root: string): string {
  try {
    if (!isAbsolute(root)) throw new Error();
    return lstatSync(root, { throwIfNoEntry: false }) === undefined ? root : existingDirectory(root);
  } catch { throw createPrologueError("STORAGE_UNAVAILABLE", "Verification requires a safe absolute original key-root location."); }
}

/** The same current envelope as #102's inspection, including a legitimate retained-cipher tombstone. */
function assertInspectionEnvelope(value: unknown): asserts value is StoredEnvelope {
  if (!isPlainRecord(value) || Object.keys(value).some(key => !["version", "updatedAtMs", "metadata", "tombstoned", "secure"].includes(key))
    || !Number.isSafeInteger(value.version) || (value.version as number) < 1
    || !Number.isSafeInteger(value.updatedAtMs) || (value.updatedAtMs as number) < 0
    || !isPlainRecord(value.metadata) || typeof value.tombstoned !== "boolean") throw new Error();
  if (value.secure !== undefined) {
    if (!isPlainRecord(value.secure) || Object.keys(value.secure).some(key => !["iv", "tag", "body"].includes(key))) throw new Error();
    for (const name of ["iv", "tag", "body"] as const) {
      const text = value.secure[name];
      if (typeof text !== "string" || Buffer.from(text, "base64").toString("base64") !== text
        || name !== "body" && Buffer.from(text, "base64").length !== (name === "iv" ? 12 : 16)) throw new Error();
    }
  }
}

/** Shared Node record reading and key custody. Only the internal inspection mode is existing-only. */
export class NodeStorageReader implements Pick<HostStorage, "get" | "list" | "readSecure"> {
  protected readonly root: string;
  private readonly keyRoot: string;
  private readonly inspection: boolean;
  private key: Buffer | undefined;
  private closed = false;

  constructor(root: string, inspection?: { readonly keyRoot: string }) {
    this.inspection = inspection !== undefined;
    this.root = inspection === undefined ? root : existingDirectory(root);
    this.keyRoot = inspection === undefined ? root : keyRootLocation(inspection.keyRoot);
  }

  closeInspection(): void {
    this.closed = true;
    this.key?.fill(0);
    this.key = undefined;
  }

  private assertOpen(): void {
    if (this.closed) throw createPrologueError("RUNTIME_NOT_READY", "This storage inspection is closed.");
  }

  /** No owner filter: an offline verification must authenticate every stored kind. */
  recordKinds(): readonly string[] {
    this.assertOpen();
    const records = join(this.root, "records");
    try {
      const info = lstatSync(records, { throwIfNoEntry: false });
      if (info === undefined) return [];
      if (!info.isDirectory()) throw new Error();
      return readdirSync(records).sort().map(kind => {
        assertStorageSegment(kind, "kind");
        if (!lstatSync(join(records, kind)).isDirectory()) throw new Error();
        return kind;
      });
    } catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected store has an invalid records directory."); }
  }

  /**
   * 加密密钥由 Host 保管。文件权限压到仅本人可读；拿不到密钥就抛，
   * **绝不退成明文**——那是完成门明确禁止的降级。
   */
  protected secretKey(): Buffer {
    this.assertOpen();
    if (this.key !== undefined) {
      return this.key;
    }
    const path = join(this.keyRoot, KEY_FILE);
    try {
      if (existsSync(path)) {
        if (this.inspection && (!lstatSync(path).isFile() || lstatSync(path).nlink !== 1)) throw new Error();
        const held = readFileSync(path);
        if (held.byteLength !== KEY_BYTES) {
          held.fill(0);
          throw new Error("key file was the wrong size");
        }
        this.key = held;
        return held;
      }
      if (this.inspection) throw new Error("Verification cannot create a key");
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

  protected dir(kind: string): string {
    this.assertOpen();
    const records = join(this.root, "records"), dir = join(records, assertStorageSegment(kind, "kind"));
    if (this.inspection) {
      try {
        for (const path of [records, dir]) {
          const info = lstatSync(path, { throwIfNoEntry: false });
          if (info !== undefined && !info.isDirectory()) throw new Error();
        }
      } catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected store has an invalid records directory."); }
    }
    return dir;
  }

  protected file(kind: string, id: string): string {
    return join(this.dir(kind), `${assertStorageSegment(id, "id")}.json`);
  }

  protected read(kind: string, id: string): StoredEnvelope | undefined {
    const path = this.file(kind, id);
    try {
      if (this.inspection && (!lstatSync(path).isFile() || lstatSync(path).nlink !== 1)) throw new Error();
      const held: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (this.inspection) assertInspectionEnvelope(held);
      return held as StoredEnvelope;
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return undefined;
      throw createPrologueError(
        "STORAGE_RECONCILE_REQUIRED",
        "A stored record could not be decoded; it needs to be reconciled by hand.",
      );
    }
  }

  protected toRecord(kind: string, id: string, envelope: StoredEnvelope): StorageRecord {
    return {
      kind,
      id,
      version: envelope.version,
      updatedAtMs: envelope.updatedAtMs,
      metadata: envelope.metadata,
      hasSecureBody: envelope.secure !== undefined,
      tombstoned: envelope.tombstoned,
    };
  }

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const held = this.read(input.kind, input.id);
    return held === undefined ? undefined : this.toRecord(input.kind, input.id, held);
  }
  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    if (this.inspection) return this.listForVerification(input);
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
        records.push(this.toRecord(input.kind, id, held));
      }
    }
    const last = slice.at(-1);
    return ids.length <= slice.length || last === undefined ? { records, cost }
      : { records, cost, cursor: encodeCursor(this.root, input.kind, last, this.secretKey()) };
  }

  /** Private in-operation positions never become public Host cursors or require a metadata-only store's key. */
  private async listForVerification(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const dir = this.dir(input.kind);
    if (!existsSync(dir)) {
      return { records: [] };
    }
    const names = readdirSync(dir);
    if (this.inspection && names.some(name => !name.endsWith(".json"))) {
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected store has an unresolved write claim or unknown record entry.");
    }
    const ids = names
      .filter((name) => name.endsWith(".json"))
      .map((name) => name.slice(0, -".json".length))
      .sort();
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000);
    const start = input.cursor === undefined ? 0 : ids.indexOf(input.cursor);
    const slice = ids.slice(start < 0 ? 0 : start, (start < 0 ? 0 : start) + limit);
    const records: StorageRecord[] = [];
    for (const id of slice) {
      const held = this.read(input.kind, id);
      if (held !== undefined) {
        records.push(this.toRecord(input.kind, id, held));
      } else if (this.inspection) throw createPrologueError("STORAGE_CONFLICT", "A record disappeared during verification.");
    }
    const next = ids[(start < 0 ? 0 : start) + limit];
    return next === undefined ? { records } : { records, cursor: next };
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.read(input.kind, input.id);
    if (held?.secure === undefined) {
      throw createPrologueError("STORAGE_NOT_FOUND", "This record has no encrypted body.");
    }
    if (this.inspection) existingDirectory(this.keyRoot);
    let partial: Buffer | undefined, final: Buffer | undefined, plaintext: Buffer | undefined;
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.secretKey(),
        Buffer.from(held.secure.iv, "base64"),
      );
      decipher.setAuthTag(Buffer.from(held.secure.tag, "base64"));
      partial = decipher.update(Buffer.from(held.secure.body, "base64"));
      final = decipher.final();
      plaintext = Buffer.concat([partial, final]);
      return new Uint8Array(plaintext);
    } catch {
      // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
      throw createPrologueError(
        "STORAGE_ENCRYPTION_UNAVAILABLE",
        "The encrypted body did not authenticate against the Host key.",
      );
    } finally {
      partial?.fill(0); final?.fill(0); plaintext?.fill(0);
    }
  }
}
