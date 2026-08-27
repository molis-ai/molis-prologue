import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateCheckpointSnapshotCoverV1,
  type CheckpointSnapshotCoverResultV1,
  type CheckpointSnapshotCoverV1,
} from "./snapshot-cover.js";

export type CheckpointSnapshotJoinV1 = Readonly<{
  readonly schemaVersion: CheckpointSnapshotCoverV1["schemaVersion"];
  readonly ref: CheckpointSnapshotCoverV1["ref"];
  readonly sessionRef: CheckpointSnapshotCoverV1["sessionRef"];
  readonly operationRef: CheckpointSnapshotCoverV1["operationRef"];
  readonly rootRef: CheckpointSnapshotCoverV1["rootRef"];
  readonly revision: CheckpointSnapshotCoverV1["revision"];
  readonly createdAt: CheckpointSnapshotCoverV1["createdAt"];
  readonly coveredCount: CheckpointSnapshotCoverV1["coveredCount"];
  readonly parentCheckpointRef: ExactRef<"checkpoint">;
}>;

export type CheckpointSnapshotJoinResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointSnapshotJoinV1 }>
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
  "parentCheckpointRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "excludedCount",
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

function invalid(): CheckpointSnapshotJoinResultV1 {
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

export function validateCheckpointSnapshotJoinV1(
  input: unknown,
): CheckpointSnapshotJoinResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const cover = validateCheckpointSnapshotCoverV1(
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
    if (cover.status === "error") return cover;
    const parentCheckpointRef = readExactRef(root.get("parentCheckpointRef"), CHECKPOINT_KIND);
    if (!parentCheckpointRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: cover.value.schemaVersion,
        ref: cover.value.ref,
        sessionRef: cover.value.sessionRef,
        operationRef: cover.value.operationRef,
        rootRef: cover.value.rootRef,
        revision: cover.value.revision,
        createdAt: cover.value.createdAt,
        coveredCount: cover.value.coveredCount,
        parentCheckpointRef,
      }),
    });
  } catch {
    return invalid();
  }
}
