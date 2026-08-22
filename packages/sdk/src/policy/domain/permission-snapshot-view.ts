import {
  computePermissionSnapshotContentHashV1,
  type PermissionSnapshotContentHashValueV1,
  type PermissionSnapshotValueV1,
} from "./permission-snapshot-hash.js";

type PermissionSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: PermissionSnapshotContentHashValueV1["ref"];
  readonly hash: PermissionSnapshotContentHashValueV1["hash"];
  readonly value: PermissionSnapshotValueV1;
}>;

export type PermissionSnapshotViewResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "hash",
  "value",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "candidateRef",
  "contentHash",
  "contextRef",
  "current",
  "owner",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "fence",
] as const);

function invalid(): PermissionSnapshotViewResultV1 {
  return Object.freeze({ status: "error" as const, code: "SNAPSHOT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function sameRef(
  computed: PermissionSnapshotContentHashValueV1["ref"],
  claimed: unknown,
): boolean {
  const values = readClosed(claimed, REF_KEYS, FORBIDDEN);
  if (!values || values.size !== REF_KEYS.length) return false;
  return (
    values.get("kind") === computed.kind &&
    values.get("id") === computed.id &&
    values.get("revision") === computed.revision
  );
}

export function validatePermissionSnapshotV1(
  input: unknown,
): PermissionSnapshotViewResultV1 {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || root.get("schemaVersion") !== 1) {
    return invalid();
  }
  if (root.get("snapshotVersion") !== "permission-snapshot-v1") {
    return invalid();
  }
  const hashed = computePermissionSnapshotContentHashV1(Object.freeze({
    schemaVersion: 1,
    value: root.get("value"),
  }));
  if (hashed.status !== "ok") {
    return invalid();
  }
  if (hashed.value.hash !== root.get("hash") || !sameRef(hashed.value.ref, root.get("ref"))) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      snapshotVersion: "permission-snapshot-v1" as const,
      ref: hashed.value.ref,
      hash: hashed.value.hash,
      value: root.get("value") as PermissionSnapshotValueV1,
    }),
  });
}
