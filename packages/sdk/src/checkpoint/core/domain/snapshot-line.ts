import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCheckpointSnapshotSkipV1,
  type CheckpointSnapshotSkipResultV1,
  type CheckpointSnapshotSkipV1,
} from "./snapshot-skip.js";

export type CheckpointSnapshotLineV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotSkipV1["schemaVersion"];
  readonly ref: CheckpointSnapshotSkipV1["ref"];
  readonly sessionRef: CheckpointSnapshotSkipV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotSkipV1["operationRef"];
  readonly rootRef: CheckpointSnapshotSkipV1["rootRef"];
  readonly revision: CheckpointSnapshotSkipV1["revision"];
  readonly createdAt: CheckpointSnapshotSkipV1["createdAt"];
  readonly coveredCount: CheckpointSnapshotSkipV1["coveredCount"];
  readonly excludedCount: CheckpointSnapshotSkipV1["excludedCount"];
  readonly parentCheckpointRef: ExactRef<"checkpoint">;
}>;

export type CheckpointSnapshotLineResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotLineV1 }>
  | Extract<CheckpointSnapshotSkipResultV1, { readonly status: "error" }>;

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
  "parentCheckpointRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CHECKPOINT_KIND = "checkpoint";

function invalid(): CheckpointSnapshotLineResultV1 {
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

export function validateCheckpointSnapshotLineV1(
  input: unknown,
): CheckpointSnapshotLineResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 10) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const skipped = validateCheckpointSnapshotSkipV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        sessionRef: root.get("sessionRef"),
        operationRef: root.get("operationRef"),
        rootRef: root.get("rootRef"),
        revision: root.get("revision"),
        createdAt: root.get("createdAt"),
        coveredCount: root.get("coveredCount"),
        excludedCount: root.get("excludedCount"),
      }),
    );
    if (skipped.status === "error") return skipped;
    const parentCheckpointRef = readExactRef(root.get("parentCheckpointRef"), CHECKPOINT_KIND);
    if (!parentCheckpointRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: skipped.value.schemaVersion,
        ref: skipped.value.ref,
        sessionRef: skipped.value.sessionRef,
        operationRef: skipped.value.operationRef,
        rootRef: skipped.value.rootRef,
        revision: skipped.value.revision,
        createdAt: skipped.value.createdAt,
        coveredCount: skipped.value.coveredCount,
        excludedCount: skipped.value.excludedCount,
        parentCheckpointRef,
      }),
    });
  } catch {
    return invalid();
  }
}
