import type { ExactRef } from "../../../kernel/identity.js";

export type PermissionDigestV1 = `sha256:${string}`;

export type VerifiedPermissionSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "permission-snapshot-v1";
  readonly ref: ExactRef<"permission-snapshot">;
  readonly hash: PermissionDigestV1;
}>;

export type VerifiedPermissionSnapshotResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: VerifiedPermissionSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SNAPSHOT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "snapshotVersion", "ref", "hash"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "value",
  "candidateRef",
  "contentHash",
  "publication",
  "contextRef",
  "current",
  "verified",
  "issue",
  "owner",
  "execute",
  "path",
] as const);
const KIND = "permission-snapshot" as const;
const SNAPSHOT_VERSION = "permission-snapshot-v1" as const;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): VerifiedPermissionSnapshotResultV1 {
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

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isDigest(value: unknown): value is PermissionDigestV1 {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && utf8Len(value) >= 1 && utf8Len(value) <= 256 && ID_PATTERN.test(value);
}

function decodeRef(input: unknown): ExactRef<"permission-snapshot"> | undefined {
  const values = readClosed(input, REF_KEYS, FORBIDDEN);
  if (!values || values.size !== REF_KEYS.length) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== KIND || !isExactId(id) || !Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: KIND, id, revision: 1 as const });
}

export function validateVerifiedPermissionSnapshotV1(
  input: unknown,
): VerifiedPermissionSnapshotResultV1 {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || !Object.is(root.get("schemaVersion"), 1)) {
    return invalid();
  }
  if (root.get("snapshotVersion") !== SNAPSHOT_VERSION) return invalid();
  const ref = decodeRef(root.get("ref"));
  const hash = root.get("hash");
  if (!ref || !isDigest(hash) || hash !== ref.id) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      snapshotVersion: SNAPSHOT_VERSION,
      ref,
      hash,
    }),
  });
}
