export type WritePathRootRefV1 = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

export type WritePathFactKindV1 = "file" | "absent-leaf";

export type WritePathFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "write-path-v1";
  readonly rootRef: WritePathRootRefV1;
  readonly kind: WritePathFactKindV1;
  readonly status: "asserted";
}>;

export type WritePathFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: WritePathFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "snapshotVersion", "rootRef", "kind", "status"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "relativeSegments",
  "leaseRef",
  "mode",
  "targetFingerprint",
  "expectedCapabilityDigest",
  "idempotencyKey",
  "ref",
  "textHash",
  "textLength",
  "operationRef",
  "baseFingerprint",
  "patch",
  "text",
  "path",
  "lease",
  "execute",
  "touch",
  "queue",
  "queueRef",
  "proposalRef",
  "grant",
  "bytes",
] as const);
const SNAPSHOT_VERSION = "write-path-v1" as const;
const ROOT_KIND = "authorized-root" as const;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): WritePathFactResultV1 {
  return Object.freeze({ status: "error" as const, code: "PATCH_INVALID" as const });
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

function isKind(value: unknown): value is WritePathFactKindV1 {
  return Object.is(value, "file") || Object.is(value, "absent-leaf");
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

function readRootRef(input: unknown): WritePathRootRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, ROOT_KIND) || !isOwnerId(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: ROOT_KIND, id, revision });
}

export function validateWritePathFactV1(input: unknown): WritePathFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (!Object.is(root.get("snapshotVersion"), SNAPSHOT_VERSION)) return invalid();
    const rootRef = readRootRef(root.get("rootRef"));
    if (!rootRef) return invalid();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalid();
    if (!Object.is(root.get("status"), "asserted")) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        rootRef,
        kind,
        status: "asserted" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
