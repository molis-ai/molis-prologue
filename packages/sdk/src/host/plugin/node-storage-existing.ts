import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createPrologueError, isPrologueError } from "../../kernel/core/index.js";
import { assertStorageSegment } from "../core/storage-contract.js";
import { directoryIdentity, readInspectionFile, rootDirectory, storageChanged, type InspectionDirectory } from "./node-storage-inspection-files.js";
import { assertStoredEnvelope, type NodeStorageReadAccess, type StoredEnvelope } from "./node-storage-reader.js";

/** Existing-only custody for recovery owners; the ordinary storage object has no close lifecycle. */
export class NodeExistingStorage implements NodeStorageReadAccess {
  readonly claims = new Set<string>();
  private readonly root: InspectionDirectory;
  private key: Buffer | undefined;
  private closed = false;

  constructor(root: string) {
    this.root = rootDirectory(root);
    this.secretKey();
  }

  private assertOpen(): InspectionDirectory {
    if (this.closed) throw createPrologueError("RUNTIME_NOT_READY", "This recovery storage is closed.");
    const held = rootDirectory(this.root.path), original = this.root.identity, current = held.identity;
    // Explicit writes may create records/ and change the root link count; root replacement remains forbidden.
    if (original === undefined || current === undefined || original.dev !== current.dev || original.ino !== current.ino
      || original.mode !== current.mode) storageChanged();
    return held;
  }

  secretKey(): Buffer {
    const root = this.assertOpen();
    if (this.key !== undefined) return this.key;
    const held = readInspectionFile(join(root.path, "storage.key"), [root],
      "STORAGE_ENCRYPTION_UNAVAILABLE", "STORAGE_ENCRYPTION_UNAVAILABLE");
    if (held.bytes.byteLength !== 32) {
      held.bytes.fill(0);
      throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The original storage key is unavailable.");
    }
    this.key = held.bytes;
    return this.key;
  }

  directory(kind: string): string {
    this.assertOpen();
    const records = join(this.root.path, "records"), dir = join(records, assertStorageSegment(kind, "kind"));
    try {
      directoryIdentity(records);
      if (directoryIdentity(dir).identity !== undefined
        && readdirSync(dir).some(name => name.endsWith(".json.cas") && !this.claims.has(join(dir, name)))) throw new Error();
    } catch { throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "The recovery store has an unresolved write claim or invalid directory."); }
    return dir;
  }

  read(kind: string, id: string): StoredEnvelope | undefined {
    const dir = this.directory(kind), path = join(dir, `${assertStorageSegment(id, "id")}.json`);
    let bytes: Buffer | undefined;
    try {
      bytes = readInspectionFile(path, [this.assertOpen(), directoryIdentity(join(this.root.path, "records")), directoryIdentity(dir)],
        "STORAGE_RECONCILE_REQUIRED", "STORAGE_NOT_FOUND").bytes;
      const held: unknown = JSON.parse(bytes.toString("utf8"));
      assertStoredEnvelope(held);
      if (held.tombstoned && held.secure !== undefined) throw new Error();
      return held;
    } catch (error) {
      if (isPrologueError(error)) { if (error.code === "STORAGE_NOT_FOUND") return undefined; throw error; }
      throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "A stored record could not be decoded for recovery.");
    } finally { bytes?.fill(0); }
  }

  close(): void { this.closed = true; this.key?.fill(0); this.key = undefined; }
}
