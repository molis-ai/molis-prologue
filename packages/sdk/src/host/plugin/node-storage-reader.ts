import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, realpathSync, writeSync } from "node:fs";
import { join } from "node:path";
import { NodeIndexedRecords } from "./node-indexed-records.js";
import { createPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, isPlainRecord, type HostStorage, type StorageListPage, type StorageRecord, type StorageObservation, type StorageObservationReader } from "../core/storage-contract.js";

/** 磁盘上的记录形状。App 看不到这个，它是 Host 的内部事实。 */
export interface StoredEnvelope {
  readonly version: number;
  readonly updatedAtMs: number;
  readonly metadata: Record<string, unknown>;
  readonly tombstoned: boolean;
  /** 加密正文：随机 IV、AES-GCM 认证标签和密文，都用 base64。 */
  readonly secure?: { readonly iv: string; readonly tag: string; readonly body: string };
}

/** Current envelopes include legitimate empty ciphertext and retained-cipher tombstones. */
export function assertStoredEnvelope(value: unknown): asserts value is StoredEnvelope {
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

/** Internal Host read boundary; the caller owns its lifetime, ordinary storage does not. */
export interface NodeStorageReadAccess {
  secretKey(): Buffer;
  directory(kind: string): string;
  read(kind: string, id: string): StoredEnvelope | undefined;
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

/** The public projection is shared; inspection never returns the internal envelope. */
export function toStorageRecord(kind: string, id: string, envelope: StoredEnvelope): StorageRecord {
  return {
    kind, id, version: envelope.version, updatedAtMs: envelope.updatedAtMs,
    metadata: envelope.metadata, hasSecureBody: envelope.secure !== undefined, tombstoned: envelope.tombstoned,
  };
}

/** Authenticate with the same AEAD while wiping all temporary plaintext buffers. */
export function decryptStoredBody(secure: NonNullable<StoredEnvelope["secure"]>, key: Buffer): Uint8Array {
  let partial: Buffer | undefined, final: Buffer | undefined, plaintext: Buffer | undefined;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(secure.iv, "base64"));
    decipher.setAuthTag(Buffer.from(secure.tag, "base64"));
    partial = decipher.update(Buffer.from(secure.body, "base64"));
    final = decipher.final();
    plaintext = Buffer.concat([partial, final]);
    return new Uint8Array(plaintext);
  } finally {
    partial?.fill(0); final?.fill(0); plaintext?.fill(0);
  }
}

/** Ordinary Node record reading and key custody, with no inspection lifecycle. */
export class NodeStorageReader implements Pick<HostStorage, "get" | "list" | "readSecure"> {
  private key: Buffer | undefined;

  protected indexed: NodeIndexedRecords | undefined;
  private indexedClosed = false;
  constructor(protected readonly root: string, private readonly access?: NodeStorageReadAccess,
    private readonly indexedOptions?: { readonly writable: boolean }) {}

  mountMemory(kinds: readonly [string, string]): void {
    if (this.indexedClosed) throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This Node storage has ended and cannot be mounted again.");
    if (this.indexedOptions === undefined) {
      if (existsSync(join(this.root, "records.sqlite"))) throw createPrologueError("STORAGE_UNAVAILABLE", "This store requires an explicit supported indexed format.");
      return;
    }
    this.indexed ??= new NodeIndexedRecords(this.root, this.indexedOptions.writable, () => { this.access?.secretKey(); });
    this.indexed.mount(kinds);
  }
  closeIndexed(): void { this.indexedClosed = true; this.indexed?.close(); }
  storageFiles(kind: string, id: string): readonly string[] {
    if (this.indexed?.owns(kind)) return this.indexed.material(kind, id);
    return this.read(kind, id) === undefined ? [] : [`records/${assertStorageSegment(kind, "kind")}/${assertStorageSegment(id, "id")}.json`];
  }
  observations(kind: string): StorageObservationReader | undefined {
    const indexed = this.indexed;
    if (!indexed?.owns(kind)) return undefined;
    const observation = (ids: readonly string[], bytes: readonly (Buffer | undefined)[], previous?: StorageObservation,
      oldBytes?: readonly (Buffer | undefined)[]): StorageObservation => {
      const positions = new Map<string, number>(), oldPositions = new Map<string, number>();
      ids.forEach((id, index) => { if (!positions.has(id)) positions.set(id, index); });
      previous?.ids.forEach((id, index) => { if (!oldPositions.has(id)) oldPositions.set(id, index); });
      const records = bytes.map((raw, i) => {
        if (raw === undefined) return undefined;
        const oldIndex = oldPositions.get(ids[i]!);
        if (oldIndex !== undefined && oldBytes?.[oldIndex]?.equals(raw)) return previous!.records[oldIndex];
        const record = toStorageRecord(kind, ids[i]!, indexed.decode(raw));
        return Object.freeze({ ...record, metadata: Object.freeze(record.metadata) });
      });
      const result: StorageObservation = Object.freeze({ ids, records: Object.freeze(records),
        cost: Object.freeze({ metadataReads: ids.length }),
        readSecure: (id: string) => {
          indexed.assertReadable();
          const index = positions.get(id), raw = index === undefined ? undefined : bytes[index];
          if (raw === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "This observed record has no encrypted body.");
          const held = indexed.decode(raw);
          if (held.secure === undefined) throw createPrologueError("STORAGE_NOT_FOUND", "This observed record has no encrypted body.");
          try { return decryptStoredBody(held.secure, this.secretKey()); }
          catch { throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key."); }
        },
        refresh: async (requested: readonly string[]) => {
          const selected = Object.freeze([...requested]);
          if (selected.some(id => !positions.has(id))) throw createPrologueError("STORAGE_KEY_INVALID", "Refresh cannot discover an unissued identity.");
          const fresh = indexed.capture(kind, selected);
          return observation(selected, fresh, result, bytes);
        },
      });
      return result;
    };
    return {
      assertCurrent: () => indexed.assertReadable(),
      capture: async requested => { const ids = Object.freeze([...requested]); return observation(ids, indexed.capture(kind, ids)); },
      page: async input => {
        const after = input.cursor === undefined ? undefined : decodeCursor(this.root, kind, input.cursor, () => this.secretKey());
        const limit = Math.min(Math.max(input.limit, 1), 1000), page = indexed.page(kind, limit, after), last = page.ids.at(-1);
        return { observation: observation(Object.freeze(page.ids), page.bytes),
          ...(page.more && last !== undefined ? { cursor: encodeCursor(this.root, kind, last, this.secretKey()) } : {}),
          cost: { scanned: page.ids.length, directoryEntries: 0, directoryEnumerations: 0, directoryTraversal: "bounded", metadataReads: page.ids.length } };
      },
    };
  }

  /**
   * 加密密钥由 Host 保管。文件权限压到仅本人可读；拿不到密钥就抛，
   * **绝不退成明文**——那是完成门明确禁止的降级。
   */
  protected secretKey(): Buffer {
    if (this.access !== undefined) return this.access.secretKey();
    if (this.key !== undefined) {
      return this.key;
    }
    const path = join(this.root, KEY_FILE);
    try {
      if (existsSync(path)) {
        const held = readFileSync(path);
        if (held.byteLength !== KEY_BYTES) {
          held.fill(0);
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

  protected dir(kind: string): string {
    return this.access?.directory(kind) ?? join(this.root, "records", assertStorageSegment(kind, "kind"));
  }

  protected file(kind: string, id: string): string {
    return join(this.dir(kind), `${assertStorageSegment(id, "id")}.json`);
  }

  protected read(kind: string, id: string): StoredEnvelope | undefined {
    if (this.indexed?.owns(kind)) return this.indexed.read(kind, id);
    if (this.access !== undefined) return this.access.read(kind, id);
    const path = this.file(kind, id);
    try {
      const held: unknown = JSON.parse(readFileSync(path, "utf8"));
      return held as StoredEnvelope;
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return undefined;
      throw createPrologueError(
        "STORAGE_RECONCILE_REQUIRED",
        "A stored record could not be decoded; it needs to be reconciled by hand.",
      );
    }
  }

  async get(input: { kind: string; id: string }): Promise<StorageRecord | undefined> {
    const held = this.read(input.kind, input.id);
    return held === undefined ? undefined : toStorageRecord(input.kind, input.id, held);
  }
  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const observer = this.observations(input.kind);
    if (observer !== undefined) {
      const page = await observer.page({ limit: input.limit ?? 100, ...(input.cursor === undefined ? {} : { cursor: input.cursor }) });
      return { records: page.observation.records.filter((record): record is StorageRecord => record !== undefined), cost: page.cost,
        ...(page.cursor === undefined ? {} : { cursor: page.cursor }) };
    }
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
        records.push(toStorageRecord(input.kind, id, held));
      } else if (this.access !== undefined) throw createPrologueError("STORAGE_CONFLICT", "A record disappeared during recovery inspection.");
    }
    const last = slice.at(-1);
    return ids.length <= slice.length || last === undefined ? { records, cost }
      : { records, cost, cursor: encodeCursor(this.root, input.kind, last, this.secretKey()) };
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.read(input.kind, input.id);
    if (held?.secure === undefined) {
      throw createPrologueError("STORAGE_NOT_FOUND", "This record has no encrypted body.");
    }
    try {
      return decryptStoredBody(held.secure, this.secretKey());
    } catch {
      // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
      throw createPrologueError(
        "STORAGE_ENCRYPTION_UNAVAILABLE",
        "The encrypted body did not authenticate against the Host key.",
      );
    }
  }
}
