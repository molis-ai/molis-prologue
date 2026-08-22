export type FileMutationQueueRevokeRefV1 = Readonly<{
  readonly kind: "file-mutation-queue-item";
  readonly id: string;
  readonly revision: 1;
}>;

export type FileMutationQueueRevokeInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: FileMutationQueueRevokeRefV1;
  readonly idempotencyKey: string;
}>;

export type FileMutationQueueRevokeInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FileMutationQueueRevokeInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "QUEUE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "ref", "idempotencyKey"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "queueVersion",
  "status",
  "queuePosition",
  "proposalRef",
  "queueRef",
  "pathIdentityFingerprint",
  "rootRef",
  "operationRef",
  "expectedTargetFingerprint",
  "snapshotVersion",
  "started",
  "claim",
  "durable",
  "path",
  "lease",
  "execute",
  "touch",
  "text",
  "bytes",
] as const);
const QUEUE_ITEM_KIND = "file-mutation-queue-item" as const;
const QUEUE_ITEM_ID_PREFIX = "qitem:";
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FileMutationQueueRevokeInputResultV1 {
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

function readItemRef(input: unknown): FileMutationQueueRevokeRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, QUEUE_ITEM_KIND) || !isOwnerId(id) || !id.startsWith(QUEUE_ITEM_ID_PREFIX)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: QUEUE_ITEM_KIND, id, revision: 1 as const });
}

export function validateFileMutationQueueRevokeInputV1(
  input: unknown,
): FileMutationQueueRevokeInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    const ref = readItemRef(root.get("ref"));
    if (!ref) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isIdempotencyKey(idempotencyKey)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        ref,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
