export type CheckpointCaptureInputRootRefV1 = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

export type CheckpointCaptureInputPathRefV1 = Readonly<{
  readonly kind: "opaque-path";
  readonly id: string;
  readonly revision: number;
}>;

export type CheckpointCaptureInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly checkpointId: string;
  readonly rootRef: CheckpointCaptureInputRootRefV1;
  readonly pathRef: CheckpointCaptureInputPathRefV1;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type CheckpointCaptureInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CheckpointCaptureInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHECKPOINT_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "kind",
  "status",
  "snapshotVersion",
  "ref",
  "bytesHash",
  "logicalSize",
  "state",
  "bytes",
  "path",
  "execute",
  "touch",
] as const);
const ROOT_KIND = "authorized-root" as const;
const PATH_KIND = "opaque-path" as const;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const SEGMENT_LIMIT = 256;
const SEGMENT_BYTE_LIMIT = 255;
const SEGMENT_TOTAL_LIMIT = 4096;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): CheckpointCaptureInputResultV1 {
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

function readRootRef(input: unknown): CheckpointCaptureInputRootRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, ROOT_KIND) || !isOwnerPart(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: ROOT_KIND, id, revision });
}

function readPathRef(input: unknown): CheckpointCaptureInputPathRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, PATH_KIND) || !isOwnerPart(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: PATH_KIND, id, revision });
}

function readRelativeSegments(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input) || input.length < 1 || input.length > SEGMENT_LIMIT) return undefined;
  const segments: string[] = [];
  let total = 0;
  for (let index = 0; index < input.length; index += 1) {
    const item = input[index];
    if (typeof item !== "string") return undefined;
    if (item === "." || item === "..") return undefined;
    if (item.includes("\0") || item.includes("/") || item.includes("\\")) return undefined;
    const size = utf8Length(item);
    if (size < 1 || size > SEGMENT_BYTE_LIMIT) return undefined;
    total += size;
    if (total > SEGMENT_TOTAL_LIMIT) return undefined;
    segments.push(item);
  }
  return Object.freeze(segments);
}

export function validateCheckpointCaptureInputV1(input: unknown): CheckpointCaptureInputResultV1 {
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
    const relativeSegments = readRelativeSegments(root.get("relativeSegments"));
    if (!relativeSegments) return invalid();
    const targetFingerprint = root.get("targetFingerprint");
    if (!isDigest(targetFingerprint)) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isOwnerPart(idempotencyKey)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        checkpointId,
        rootRef,
        pathRef,
        relativeSegments,
        targetFingerprint,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
