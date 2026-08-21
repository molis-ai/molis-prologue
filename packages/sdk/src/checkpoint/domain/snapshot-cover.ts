import {
  validateCheckpointSnapshotTimeV1,
  type CheckpointSnapshotTimeResultV1,
  type CheckpointSnapshotTimeV1,
} from "./snapshot-time.js";

export type CheckpointSnapshotCoverV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotTimeV1["schemaVersion"];
  readonly ref: CheckpointSnapshotTimeV1["ref"];
  readonly sessionRef: CheckpointSnapshotTimeV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotTimeV1["operationRef"];
  readonly rootRef: CheckpointSnapshotTimeV1["rootRef"];
  readonly revision: CheckpointSnapshotTimeV1["revision"];
  readonly createdAt: CheckpointSnapshotTimeV1["createdAt"];
  readonly coveredCount: number;
}>;

export type CheckpointSnapshotCoverResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotCoverV1 }>
  | Extract<CheckpointSnapshotTimeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "rootRef",
  "revision",
  "createdAt",
  "coveredCount",
] as const);
const FORBIDDEN = Object.freeze([
  "parentCheckpointRef",
  "state",
  "manifestFingerprint",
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
const COUNT_MAX = 2147483647;

function invalid(): CheckpointSnapshotCoverResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isCoveredCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= COUNT_MAX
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

export function validateCheckpointSnapshotCoverV1(
  input: unknown,
): CheckpointSnapshotCoverResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const timed = validateCheckpointSnapshotTimeV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        sessionRef: root.get("sessionRef"),
        operationRef: root.get("operationRef"),
        rootRef: root.get("rootRef"),
        revision: root.get("revision"),
        createdAt: root.get("createdAt"),
      }),
    );
    if (timed.status === "error") return timed;
    const coveredCount = root.get("coveredCount");
    if (!isCoveredCount(coveredCount)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: timed.value.schemaVersion,
        ref: timed.value.ref,
        sessionRef: timed.value.sessionRef,
        operationRef: timed.value.operationRef,
        rootRef: timed.value.rootRef,
        revision: timed.value.revision,
        createdAt: timed.value.createdAt,
        coveredCount,
      }),
    });
  } catch {
    return invalid();
  }
}
