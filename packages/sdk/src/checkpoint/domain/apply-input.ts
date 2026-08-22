export type CheckpointApplyInputRootRefV1 = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

export type CheckpointApplyInputPathRefV1 = Readonly<{
  readonly kind: "opaque-path";
  readonly id: string;
  readonly revision: number;
}>;

export type CheckpointApplyInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly checkpointId: string;
  readonly rootRef: CheckpointApplyInputRootRefV1;
  readonly pathRef: CheckpointApplyInputPathRefV1;
  readonly bytesHash: `sha256:${string}`;
  readonly logicalSize: number;
  readonly idempotencyKey: string;
}>;

export type CheckpointApplyInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointApplyInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "bytesHash",
  "logicalSize",
  "idempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "relativeSegments",
  "targetFingerprint",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "kind",
  "status",
  "snapshotVersion",
  "ref",
  "state",
  "bytes",
  "path",
  "execute",
  "touch",
] as const);
const ROOT_KIND = "authorized-root" as const;
const PATH_KIND = "opaque-path" as const;
const REVISION_MAX = 2147483647;
const LOGICAL_SIZE_MAX = 16777216;
const STRING_LIMIT = 256;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): CheckpointApplyInputResultV1 {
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

function isRevision(value: unknown): value is number {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function readRootRef(input: unknown): CheckpointApplyInputRootRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, ROOT_KIND) || !isOwnerPart(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: ROOT_KIND, id, revision });
}

function readPathRef(input: unknown): CheckpointApplyInputPathRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, PATH_KIND) || !isOwnerPart(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: PATH_KIND, id, revision });
}

export function validateCheckpointApplyInputV1(input: unknown): CheckpointApplyInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    const checkpointId = root.get("checkpointId");
    if (!isOwnerPart(checkpointId)) return invalid();
    const rootRef = readRootRef(root.get("rootRef"));
    if (!rootRef) return invalid();
    const pathRef = readPathRef(root.get("pathRef"));
    if (!pathRef) return invalid();
    const bytesHash = root.get("bytesHash");
    if (!isDigest(bytesHash)) return invalid();
    const logicalSize = root.get("logicalSize");
    if (!isLogicalSize(logicalSize)) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isOwnerPart(idempotencyKey)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        checkpointId,
        rootRef,
        pathRef,
        bytesHash,
        logicalSize,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
