import {
  validateCheckpointSnapshotCoverV1,
  type CheckpointSnapshotCoverResultV1,
  type CheckpointSnapshotCoverV1,
} from "./snapshot-cover.js";

export type CheckpointSnapshotSkipV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotCoverV1["schemaVersion"];
  readonly ref: CheckpointSnapshotCoverV1["ref"];
  readonly sessionRef: CheckpointSnapshotCoverV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotCoverV1["operationRef"];
  readonly rootRef: CheckpointSnapshotCoverV1["rootRef"];
  readonly revision: CheckpointSnapshotCoverV1["revision"];
  readonly createdAt: CheckpointSnapshotCoverV1["createdAt"];
  readonly coveredCount: CheckpointSnapshotCoverV1["coveredCount"];
  readonly excludedCount: number;
}>;

export type CheckpointSnapshotSkipResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotSkipV1 }>
  | Extract<CheckpointSnapshotCoverResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "rootRef",
  "revision",
  "createdAt",
  "coveredCount",
  "excludedCount",
] as const);
const FORBIDDEN = Object.freeze([
  "parentCheckpointRef",
  "state",
  "manifestFingerprint",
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

function invalid(): CheckpointSnapshotSkipResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHECKPOINT_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isExcludedCount(value: unknown): value is number {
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

export function validateCheckpointSnapshotSkipV1(
  input: unknown,
): CheckpointSnapshotSkipResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const covered = validateCheckpointSnapshotCoverV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        sessionRef: root.get("sessionRef"),
        operationRef: root.get("operationRef"),
        rootRef: root.get("rootRef"),
        revision: root.get("revision"),
        createdAt: root.get("createdAt"),
        coveredCount: root.get("coveredCount"),
      }),
    );
    if (covered.status === "error") return covered;
    const excludedCount = root.get("excludedCount");
    if (!isExcludedCount(excludedCount)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: covered.value.schemaVersion,
        ref: covered.value.ref,
        sessionRef: covered.value.sessionRef,
        operationRef: covered.value.operationRef,
        rootRef: covered.value.rootRef,
        revision: covered.value.revision,
        createdAt: covered.value.createdAt,
        coveredCount: covered.value.coveredCount,
        excludedCount,
      }),
    });
  } catch {
    return invalid();
  }
}
