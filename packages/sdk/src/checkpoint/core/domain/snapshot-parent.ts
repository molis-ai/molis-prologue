import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCheckpointSnapshotTimeV1,
  type CheckpointSnapshotTimeResultV1,
  type CheckpointSnapshotTimeV1,
} from "./snapshot-time.js";

export type CheckpointSnapshotParentV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotTimeV1["schemaVersion"];
  readonly ref: CheckpointSnapshotTimeV1["ref"];
  readonly sessionRef: CheckpointSnapshotTimeV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotTimeV1["operationRef"];
  readonly rootRef: CheckpointSnapshotTimeV1["rootRef"];
  readonly revision: CheckpointSnapshotTimeV1["revision"];
  readonly createdAt: CheckpointSnapshotTimeV1["createdAt"];
  readonly parentCheckpointRef: ExactRef<"checkpoint">;
}>;

export type CheckpointSnapshotParentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotParentV1 }>
  | Extract<CheckpointSnapshotTimeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "sessionRef",
  "operationRef",
  "rootRef",
  "revision",
  "createdAt",
  "parentCheckpointRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "state",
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const CHECKPOINT_KIND = "checkpoint";

function invalid(): CheckpointSnapshotParentResultV1 {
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

export function validateCheckpointSnapshotParentV1(
  input: unknown,
): CheckpointSnapshotParentResultV1 {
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
    const parentCheckpointRef = readExactRef(root.get("parentCheckpointRef"), CHECKPOINT_KIND);
    if (!parentCheckpointRef) return invalid();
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
        parentCheckpointRef,
      }),
    });
  } catch {
    return invalid();
  }
}
