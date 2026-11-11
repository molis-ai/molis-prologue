import { lstatSync, readdirSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment, type StorageListPage, type StorageRecord } from "../core/storage-contract.js";
import { assertDirectories, assertFileIdentity, directoryIdentity, readInspectionFile, rootDirectory, storageChanged, type InspectionDirectory } from "./node-storage-inspection-files.js";
import { NodeIndexedRecords, recoveryCloseFailure } from "./node-indexed-records.js";
import { assertStoredEnvelope, decryptStoredBody, toStorageRecord, type StoredEnvelope } from "./node-storage-reader.js";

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
  private readonly indexed: NodeIndexedRecords | undefined;
  private readonly indexedKinds: readonly string[];
  private readonly indexedIdentity: BigIntStats | undefined;
  private readonly captured = new Map<string, Buffer>();
  private key: Buffer | undefined;
  private keyIdentity: BigIntStats | undefined;
  private closed = false;

  constructor(storageRoot: string, keyRoot: string) {
    this.root = rootDirectory(storageRoot);
    this.indexed = this.hasIndexedFiles()
      ? new NodeIndexedRecords(this.root.path, false) : undefined;
    try {
      this.indexedKinds = this.indexed?.inspectionKinds() ?? [];
      this.indexedIdentity = this.indexed === undefined ? undefined : lstatSync(this.indexed.path, { bigint: true });
      this.keyRoot = rootDirectory(keyRoot, true);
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
        if (this.indexedKinds.includes(kind)) throw new Error();
        const directory = directoryIdentity(join(this.records.path, kind));
        if (directory.identity === undefined) storageChanged();
        const names = this.names(directory);
        if (names.some(name => !name.endsWith(".json"))) throw new Error();
        const ids = names.map(name => archivedSegment(name.slice(0, -5), "id"));
        this.kinds.set(kind, { directory, names, ids });
      }
      assertDirectories([this.root, this.records]);
    } catch (error) {
      try { this.close(); }
      catch {
        const close = async (): Promise<void> => {
          try { this.close(); } catch { throw recoveryCloseFailure(close); }
        };
        throw recoveryCloseFailure(close);
      }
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

  private hasIndexedFiles(): boolean {
    return ["", "-journal", "-wal", "-shm"].some(suffix => lstatSync(join(this.root.path, "records.sqlite" + suffix), { throwIfNoEntry: false }) !== undefined);
  }

  recordKinds(): readonly string[] { this.assertOpen(); return [...this.kinds.keys(), ...this.indexedKinds]; }

  private read(kind: string, id: string): StoredEnvelope {
    this.assertOpen();
    if (this.indexed?.owns(kind)) {
      const bytes = this.indexed.capture(kind, [id])[0], observed = this.captured.get(JSON.stringify([kind, id]));
      if (bytes === undefined || observed === undefined || !bytes.equals(observed)) storageChanged();
      return this.indexed.decode(bytes);
    }
    const inventory = this.kinds.get(kind);
    if (inventory === undefined) storageChanged();
    const path = join(inventory.directory.path, `${assertStorageSegment(id, "id")}.json`);
    const { bytes, identity } = readInspectionFile(path, [this.root, this.records, inventory.directory],
      "STORAGE_RECONCILE_REQUIRED", "STORAGE_CONFLICT", this.files.get(path));
    try {
      const held: unknown = JSON.parse(bytes.toString("utf8"));
      assertStoredEnvelope(held);
      this.files.set(path, identity);
      return held;
    } catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded for verification."); }
    finally { bytes.fill(0); }
  }

  /** Frozen positions stay private and never mint a metadata-only store's key. */
  async list(input: { kind: string; limit?: number; cursor?: string }): Promise<StorageListPage> {
    this.assertOpen();
    if (this.indexed?.owns(input.kind)) {
      const page = this.indexed.page(input.kind, Math.min(Math.max(input.limit ?? 100, 1), 1000), input.cursor);
      for (const raw of this.captured.values()) raw.fill(0); this.captured.clear();
      const records = page.ids.map((id, index) => {
        const raw = page.bytes[index]!; this.captured.set(JSON.stringify([input.kind, id]), raw);
        return toStorageRecord(input.kind, id, this.indexed!.decode(raw));
      });
      return { records, ...(page.more ? { cursor: page.ids.at(-1)! } : {}) };
    }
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
      if (this.indexed !== undefined) {
        if (JSON.stringify(this.indexed.inspectionKinds()) !== JSON.stringify(this.indexedKinds)) storageChanged();
        assertFileIdentity(this.indexed.path, this.indexedIdentity!);
      } else if (this.hasIndexedFiles()) storageChanged();
      if (this.keyIdentity !== undefined) assertFileIdentity(join(this.keyRoot.path, "storage.key"), this.keyIdentity);
    } catch { storageChanged(); }
  }

  close(): void { this.closed = true; this.indexed?.close(); for (const bytes of this.captured.values()) bytes.fill(0); this.captured.clear(); this.key?.fill(0); this.key = undefined; }
}
