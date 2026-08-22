export type CheckpointInspectInputRefV1 = Readonly<{
  readonly kind: "checkpoint-snapshot";
  readonly id: string;
  readonly revision: 1;
}>;

export type CheckpointInspectInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: CheckpointInspectInputRefV1;
}>;

export type CheckpointInspectInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointInspectInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "idempotencyKey",
  "queueVersion",
  "status",
  "bytesHash",
  "logicalSize",
  "checkpointId",
  "rootRef",
  "pathRef",
  "state",
  "started",
  "durable",
  "path",
  "lease",
  "execute",
  "text",
  "bytes",
  "snapshotVersion",
] as const);
const SNAPSHOT_KIND = "checkpoint-snapshot" as const;
const SNAPSHOT_PREFIX = "snapshot:" as const;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): CheckpointInspectInputResultV1 {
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

function isOwnerPart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

function readSnapshotRef(input: unknown): CheckpointInspectInputRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (
    !Object.is(refKind, SNAPSHOT_KIND) ||
    !isOwnerPart(id) ||
    !id.startsWith(SNAPSHOT_PREFIX) ||
    !Object.is(revision, 1)
  ) {
    return undefined;
  }
  return Object.freeze({ kind: SNAPSHOT_KIND, id, revision: 1 as const });
}

export function validateCheckpointInspectInputV1(input: unknown): CheckpointInspectInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    const snapshotRef = readSnapshotRef(root.get("ref"));
    if (!snapshotRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref: snapshotRef,
      }),
    });
  } catch {
    return invalid();
  }
}
