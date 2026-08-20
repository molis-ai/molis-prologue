import {
  validateCheckpointSnapshotCoreV1,
  type CheckpointSnapshotCoreResultV1,
  type CheckpointSnapshotCoreV1,
} from "./snapshot-core.js";

export type CheckpointSnapshotTimeV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotCoreV1["schemaVersion"];
  readonly ref: CheckpointSnapshotCoreV1["ref"];
  readonly sessionRef: CheckpointSnapshotCoreV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotCoreV1["operationRef"];
  readonly rootRef: CheckpointSnapshotCoreV1["rootRef"];
  readonly revision: CheckpointSnapshotCoreV1["revision"];
  readonly createdAt: string;
}>;

export type CheckpointSnapshotTimeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotTimeV1 }>
  | Extract<CheckpointSnapshotCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "rootRef",
  "revision",
  "createdAt",
] as const);
const FORBIDDEN = Object.freeze([
  "state",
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
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): CheckpointSnapshotTimeResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

export function validateCheckpointSnapshotTimeV1(input: unknown): CheckpointSnapshotTimeResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const snap = validateCheckpointSnapshotCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        sessionRef: root.get("sessionRef"),
        operationRef: root.get("operationRef"),
        rootRef: root.get("rootRef"),
        revision: root.get("revision"),
      }),
    );
    if (snap.status === "error") return snap;
    const createdAt = root.get("createdAt");
    if (!isIdentityString(createdAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: snap.value.schemaVersion,
        ref: snap.value.ref,
        sessionRef: snap.value.sessionRef,
        operationRef: snap.value.operationRef,
        rootRef: snap.value.rootRef,
        revision: snap.value.revision,
        createdAt,
      }),
    });
  } catch {
    return invalid();
  }
}
