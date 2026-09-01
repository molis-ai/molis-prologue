export type FileMutationQueueApplyRootRefV1 = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

export type FileMutationQueueApplyOperationRefV1 = Readonly<{
  readonly kind: "operation";
  readonly id: string;
  readonly revision: number;
}>;

export type FileMutationQueueApplyInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly rootRef: FileMutationQueueApplyRootRefV1;
  readonly pathIdentityFingerprint: `sha256:${string}`;
  readonly operationRef: FileMutationQueueApplyOperationRefV1;
  readonly expectedTargetFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type FileMutationQueueApplyInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FileMutationQueueApplyInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "QUEUE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "rootRef",
  "pathIdentityFingerprint",
  "operationRef",
  "expectedTargetFingerprint",
  "idempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "queueVersion",
  "ref",
  "status",
  "queuePosition",
  "proposalRef",
  "started",
  "durable",
  "path",
  "lease",
  "execute",
  "text",
  "bytes",
  "queueRef",
  "snapshotVersion",
  "claim",
  "touch",
] as const);
const ROOT_KIND = "authorized-root" as const;
const OPERATION_KIND = "operation" as const;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FileMutationQueueApplyInputResultV1 {
  return Object.freeze({ status: "error" as const, code: "QUEUE_INPUT_INVALID" as const });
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

function isOwnerId(value: unknown): value is string {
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

function isIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    IDEMPOTENCY_PATTERN.test(value)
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

function readShapeRef<K extends "authorized-root" | "operation">(
  input: unknown,
  kind: K,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: number }> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, kind) || !isOwnerId(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateFileMutationQueueApplyInputV1(
  input: unknown,
): FileMutationQueueApplyInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    const rootRef = readShapeRef(root.get("rootRef"), ROOT_KIND);
    if (!rootRef) return invalid();
    const pathIdentityFingerprint = root.get("pathIdentityFingerprint");
    if (!isDigest(pathIdentityFingerprint)) return invalid();
    const operationRef = readShapeRef(root.get("operationRef"), OPERATION_KIND);
    if (!operationRef) return invalid();
    const expectedTargetFingerprint = root.get("expectedTargetFingerprint");
    if (!isDigest(expectedTargetFingerprint)) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isIdempotencyKey(idempotencyKey)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        rootRef,
        pathIdentityFingerprint,
        operationRef,
        expectedTargetFingerprint,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
