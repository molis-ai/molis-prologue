import type { ExactRef } from "../../../kernel/identity.js";

export type FileMutationQueueStatusV1 = "queued" | "cancelled";

export type FileMutationQueueSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly queueVersion: "file-mutation-queue-v1";
  readonly ref: ExactRef<"file-mutation-queue-item">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly pathIdentityFingerprint: `sha256:${string}`;
  readonly operationRef: ExactRef<"operation">;
  readonly expectedTargetFingerprint: `sha256:${string}`;
  readonly queuePosition: number | null;
  readonly status: FileMutationQueueStatusV1;
}>;

export type FileMutationQueueSnapshotResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: FileMutationQueueSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "QUEUE_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "queueVersion",
  "ref",
  "rootRef",
  "pathIdentityFingerprint",
  "operationRef",
  "expectedTargetFingerprint",
  "queuePosition",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "path",
  "lease",
  "execute",
  "touch",
  "started",
  "claim",
  "durable",
  "proposalRef",
  "text",
  "bytes",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([]) as readonly string[];
const QUEUE_VERSION = "file-mutation-queue-v1" as const;
const QUEUE_ITEM_KIND = "file-mutation-queue-item" as const;
const QUEUE_ITEM_ID_PREFIX = "qitem:";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MAX = 2147483647;
const QUEUE_POSITION_MAX = 16384;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): FileMutationQueueSnapshotResultV1 {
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

function isQueuePosition(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= QUEUE_POSITION_MAX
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

function readExactRef<K extends string>(
  input: unknown,
  kind: K,
  revisionMode: "one" | "range",
  idPrefix?: string,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, EMPTY_FORBIDDEN);
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id)) return undefined;
  if (idPrefix !== undefined && !id.startsWith(idPrefix)) return undefined;
  if (revisionMode === "one") {
    if (!Object.is(revision, 1)) return undefined;
    return Object.freeze({ kind, id, revision: 1 as const });
  }
  if (!isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateFileMutationQueueSnapshotV1(
  input: unknown,
): FileMutationQueueSnapshotResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (root.get("queueVersion") !== QUEUE_VERSION) return invalid();
    const ref = readExactRef(root.get("ref"), QUEUE_ITEM_KIND, "one", QUEUE_ITEM_ID_PREFIX);
    const rootRef = readExactRef(root.get("rootRef"), "authorized-root", "range");
    const operationRef = readExactRef(root.get("operationRef"), "operation", "range");
    const pathIdentityFingerprint = root.get("pathIdentityFingerprint");
    const expectedTargetFingerprint = root.get("expectedTargetFingerprint");
    if (
      !ref ||
      !rootRef ||
      !operationRef ||
      !isDigest(pathIdentityFingerprint) ||
      !isDigest(expectedTargetFingerprint)
    ) {
      return invalid();
    }
    const status = root.get("status");
    const queuePosition = root.get("queuePosition");
    if (status === "queued") {
      if (!isQueuePosition(queuePosition)) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          queueVersion: QUEUE_VERSION,
          ref,
          rootRef,
          pathIdentityFingerprint,
          operationRef,
          expectedTargetFingerprint,
          queuePosition,
          status: "queued" as const,
        }),
      });
    }
    if (status === "cancelled") {
      if (!Object.is(queuePosition, null)) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: 1 as const,
          queueVersion: QUEUE_VERSION,
          ref,
          rootRef,
          pathIdentityFingerprint,
          operationRef,
          expectedTargetFingerprint,
          queuePosition: null,
          status: "cancelled" as const,
        }),
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}
