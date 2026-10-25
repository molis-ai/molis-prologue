import { readdirSync, realpathSync, type BigIntStats } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, isPlainRecord, type StorageListPage, type StorageRecord } from "../core/storage-contract.js";
import { assertDirectories, assertFileIdentity, directoryIdentity, readInspectionFile, storageChanged, type InspectionDirectory } from "./node-storage-inspection-files.js";
import { decryptStoredBody, toStorageRecord, type StoredEnvelope } from "./node-storage-reader.js";

function rootDirectory(root: string, allowMissing = false): InspectionDirectory {
  try {
    if (!isAbsolute(root)) throw new Error();
    const held = directoryIdentity(root);
    if (held.identity === undefined) {
      if (!allowMissing) throw new Error();
      return held;
    }
    const canonical = directoryIdentity(realpathSync(root));
    if (held.identity.dev !== canonical.identity?.dev || held.identity.ino !== canonical.identity.ino) storageChanged();
    return canonical;
  } catch (error) {
    if (isPrologueError(error)) throw error;
    throw createPrologueError("STORAGE_UNAVAILABLE", "Verification requires a safe absolute directory location.");
  }
}

/** Current envelopes include legitimate empty ciphertext and retained-cipher tombstones. */
function assertEnvelope(value: unknown): asserts value is StoredEnvelope {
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

interface KindInventory {
  readonly directory: InspectionDirectory;
  readonly names: readonly string[];
  readonly ids: readonly string[];
}

/** One-operation custody and enumeration; never part of an ordinary Host storage object. */
export class NodeStorageInspection {
  private readonly root: InspectionDirectory;
  private readonly keyRoot: InspectionDirectory;
  private readonly records: InspectionDirectory;
  private readonly kinds = new Map<string, KindInventory>();
  private readonly files = new Map<string, BigIntStats>();
  private key: Buffer | undefined;
  private keyIdentity: BigIntStats | undefined;
  private closed = false;

  constructor(storageRoot: string, keyRoot: string) {
    this.root = rootDirectory(storageRoot);
    this.keyRoot = rootDirectory(keyRoot, true);
    try {
      this.records = directoryIdentity(join(this.root.path, "records"));
      const archivedSegment = (value: string, field: "kind" | "id"): string => {
        try { return assertStorageSegment(value, field); }
        catch (error) {
          if (!isPrologueError(error) || error.code !== "STORAGE_KEY_INVALID") throw error;
          throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected store has an invalid kind or record name.");
        }
      };
      for (const kind of this.names(this.records)) {
        archivedSegment(kind, "kind");
        const directory = directoryIdentity(join(this.records.path, kind));
        if (directory.identity === undefined) storageChanged();
        const names = this.names(directory);
        if (names.some(name => !name.endsWith(".json"))) throw new Error();
        const ids = names.map(name => archivedSegment(name.slice(0, -5), "id"));
        this.kinds.set(kind, { directory, names, ids });
      }
      assertDirectories([this.root, this.records]);
    } catch (error) {
      if (isPrologueError(error)) throw error;
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The inspected store has invalid entries or unresolved write claims.");
    }
  }

  private names(directory: InspectionDirectory): readonly string[] {
    assertDirectories([directory]);
    return directory.identity === undefined ? [] : readdirSync(directory.path).sort();
  }

  private assertOpen(): void {
    if (this.closed) throw createPrologueError("RUNTIME_NOT_READY", "This storage inspection is closed.");
  }

  recordKinds(): readonly string[] { this.assertOpen(); return [...this.kinds.keys()]; }

  private read(kind: string, id: string): StoredEnvelope {
    this.assertOpen();
    const inventory = this.kinds.get(kind);
    if (inventory === undefined) storageChanged();
    const path = join(inventory.directory.path, `${assertStorageSegment(id, "id")}.json`);
    const { bytes, identity } = readInspectionFile(path, [this.root, this.records, inventory.directory],
      "STORAGE_RECONCILE_REQUIRED", "STORAGE_CONFLICT", this.files.get(path));
    try {
      const held: unknown = JSON.parse(bytes.toString("utf8"));
      assertEnvelope(held);
      this.files.set(path, identity);
      return held;
    } catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded for verification."); }
    finally { bytes.fill(0); }
  }

  /** Frozen positions stay private and never mint a metadata-only store's key. */
  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    this.assertOpen();
    const inventory = this.kinds.get(input.kind);
    if (inventory === undefined) storageChanged();
    const start = input.cursor === undefined ? 0 : inventory.ids.indexOf(input.cursor);
    if (start < 0) storageChanged();
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 1000), records: StorageRecord[] = [];
    for (const id of inventory.ids.slice(start, start + limit)) records.push(toStorageRecord(input.kind, id, this.read(input.kind, id)));
    const next = inventory.ids[start + limit];
    return next === undefined ? { records } : { records, cursor: next };
  }

  private secretKey(): Buffer {
    if (this.keyRoot.identity === undefined) throw createPrologueError("STORAGE_UNAVAILABLE", "A sealed record requires its original key-root directory.");
    assertDirectories([this.keyRoot]);
    if (this.key !== undefined) return this.key;
    const held = readInspectionFile(join(this.keyRoot.path, "storage.key"), [this.keyRoot],
      "STORAGE_ENCRYPTION_UNAVAILABLE", "STORAGE_ENCRYPTION_UNAVAILABLE");
    if (held.bytes.byteLength !== 32) {
      held.bytes.fill(0);
      throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The original storage key is unavailable.");
    }
    this.key = held.bytes; this.keyIdentity = held.identity;
    return this.key;
  }

  async readSecure(input: { kind: string; id: string }): Promise<Uint8Array> {
    const held = this.read(input.kind, input.id);
    if (held.secure === undefined) storageChanged();
    const key = this.secretKey();
    try { return decryptStoredBody(held.secure, key); }
    catch { throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The encrypted body did not authenticate against the Host key."); }
  }

  assertStable(): void {
    this.assertOpen();
    try {
      assertDirectories([this.root, this.records, this.keyRoot]);
      if (JSON.stringify(this.names(this.records)) !== JSON.stringify([...this.kinds.keys()])) storageChanged();
      for (const inventory of this.kinds.values()) if (JSON.stringify(this.names(inventory.directory)) !== JSON.stringify(inventory.names)) storageChanged();
      for (const [path, identity] of this.files) assertFileIdentity(path, identity);
      if (this.keyIdentity !== undefined) assertFileIdentity(join(this.keyRoot.path, "storage.key"), this.keyIdentity);
    } catch { storageChanged(); }
  }

  close(): void { this.closed = true; this.key?.fill(0); this.key = undefined; }
}
