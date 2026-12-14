import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { createNodeHost, type NodeHostOptions } from "../../src/node.js";
import type { HostStorage } from "../../src/host/core/index.js";

/**
 * The same Node Host whose storage offers no observation reads. Exercises the plain `get` / `list` / `readSecure`
 * path that Hosts without observations (Tauri, `MemoryStorage`) take; the Node Host itself observes every kind.
 */
export function withoutObservations<T extends { storage: HostStorage }>(host: T): T {
  const inner = host.storage;
  const storage: HostStorage = {
    get: (input) => inner.get(input),
    list: (input) => inner.list(input),
    readSecure: (input) => inner.readSecure(input),
    // Install observation/fault hooks on the actual writer. A guarded Node commit
    // reaches these same methods after its final check, including lost receipts.
    get commit() { return inner.commit.bind(inner); },
    set commit(write: HostStorage["commit"]) { inner.commit = write; },
    get commitBatch() { return inner.commitBatch.bind(inner); },
    set commitBatch(write: HostStorage["commitBatch"]) { inner.commitBatch = write; },
    ...(inner.commitGuarded === undefined ? {} : { commitGuarded: (inputs: Parameters<NonNullable<HostStorage["commitGuarded"]>>[0], assertCurrent: () => void) => inner.commitGuarded!(inputs, assertCurrent) }),
    remove: (input) => inner.remove(input),
    purge: (input) => inner.purge(input),
    discard: (input) => inner.discard(input),
  };
  Object.defineProperty(host, "storage", { value: storage, writable: true, enumerable: true, configurable: true });
  return host;
}

/**
 * A Node Host whose storage is a fresh temporary directory. Without `storageRoot` the Host falls back to the person's own
 * `~/.prologue/store/<platform>-node`, so a test run would leave records in the real home (Molis BL-1077).
 */
export function testNodeHost(options: NodeHostOptions = {}) {
  return createNodeHost({ ...options, storageRoot: options.storageRoot ?? mkdtempSync(join(tmpdir(), "prologue-test-store-")) });
}

function storedRows(root: string): { kind: string; id: string; envelope: Buffer }[] {
  if (!existsSync(join(root, "records.sqlite"))) return [];
  // Read without leaving a trace: immutable when every committed page is already in the main file.
  const uri = pathToFileURL(join(root, "records.sqlite")); uri.searchParams.set("mode", "ro");
  if (!existsSync(join(root, "records.sqlite-wal"))) uri.searchParams.set("immutable", "1");
  const db = new DatabaseSync(uri.href, { readOnly: true });
  try {
    return db.prepare("SELECT kind,id,envelope FROM records ORDER BY kind,id").all()
      .map((row) => ({ kind: String(row.kind), id: String(row.id), envelope: Buffer.from(row.envelope as Uint8Array) }));
  } finally { db.close(); }
}

/**
 * Every committed record in a Node store (keyed `records:<kind>/<id>`) plus every other file's bytes (keyed by relative path).
 * Read-only "nothing was written" checks compare this, not raw bytes: SQLite's WAL bookkeeping
 * (`-wal` / `-shm`) changes on reads, the committed rows do not.
 */
export function storeSnapshot(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name), key = relative(root, path);
      if (entry.isDirectory()) { result[key] = "directory"; walk(path); }
      else if (!entry.name.startsWith("records.sqlite")) result[key] = readFileSync(path).toString("base64");
    }
  };
  walk(root);
  for (const row of storedRows(root)) result[`records:${row.kind}/${row.id}`] = row.envelope.toString("base64");
  return result;
}

/** The stored secure bodies, decoded from base64: what someone reading the disk sees of record contents. */
export function storedBodies(root: string): string {
  return storedRows(root).map((row) => {
    const envelope = JSON.parse(row.envelope.toString("utf8")) as { secure?: { body: string } };
    return envelope.secure === undefined ? "" : Buffer.from(envelope.secure.body, "base64").toString("latin1");
  }).join("\n");
}
