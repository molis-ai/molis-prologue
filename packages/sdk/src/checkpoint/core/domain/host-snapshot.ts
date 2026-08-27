import type { ExactRef } from "../../../kernel/identity.js";

export type CheckpointHostSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "checkpoint-snapshot-v1";
  readonly ref: ExactRef<"checkpoint-snapshot">;
  readonly checkpointId: string;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly pathRef: ExactRef<"opaque-path">;
  readonly bytesHash: `sha256:${string}`;
  readonly logicalSize: number;
  readonly status: "ready" | "revoked";
}>;

export type CheckpointHostSnapshotResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointHostSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "checkpointId",
  "rootRef",
  "pathRef",
  "bytesHash",
  "logicalSize",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "sessionRef",
  "state",
  "createdAt",
  "parentCheckpointRef",
  "manifestFingerprint",
  "coveredCount",
  "excludedCount",
  "toolReceiptRefs",
  "effectRefs",
  "reason",
  "idempotencyKey",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "bytes",
  "lease",
  "capture",
  "list",
  "operationRef",
  "relativeSegments",
  "targetFingerprint",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MAX = 2147483647;
const LOGICAL_SIZE_MAX = 16777216;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const SNAPSHOT_VERSION = "checkpoint-snapshot-v1" as const;
const SNAPSHOT_KIND = "checkpoint-snapshot" as const;
const SNAPSHOT_ID_PREFIX = "snapshot:" as const;
const ROOT_KIND = "authorized-root" as const;
const PATH_KIND = "opaque-path" as const;

function invalid(): CheckpointHostSnapshotResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isCheckpointId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function isLogicalSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= LOGICAL_SIZE_MAX
  );
}

function isBytesHash(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isStatus(value: unknown): value is "ready" | "revoked" {
  return value === "ready" || value === "revoked";
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

function readSnapshotRef(input: unknown): ExactRef<"checkpoint-snapshot"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const kind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (
    kind !== SNAPSHOT_KIND ||
    !isExactId(id) ||
    !id.startsWith(SNAPSHOT_ID_PREFIX) ||
    !Object.is(revision, 1)
  ) {
    return undefined;
  }
  return Object.freeze({ kind: SNAPSHOT_KIND, id, revision: 1 as const });
}

export function validateCheckpointHostSnapshotV1(input: unknown): CheckpointHostSnapshotResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (root.get("snapshotVersion") !== SNAPSHOT_VERSION) return invalid();
    const ref = readSnapshotRef(root.get("ref"));
    const checkpointId = root.get("checkpointId");
    const rootRef = readExactRef(root.get("rootRef"), ROOT_KIND);
    const pathRef = readExactRef(root.get("pathRef"), PATH_KIND);
    const bytesHash = root.get("bytesHash");
    const logicalSize = root.get("logicalSize");
    const status = root.get("status");
    if (
      !ref ||
      !isCheckpointId(checkpointId) ||
      !rootRef ||
      !pathRef ||
      !isBytesHash(bytesHash) ||
      !isLogicalSize(logicalSize) ||
      !isStatus(status)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        ref,
        checkpointId,
        rootRef,
        pathRef,
        bytesHash,
        logicalSize,
        status,
      }),
    });
  } catch {
    return invalid();
  }
}
