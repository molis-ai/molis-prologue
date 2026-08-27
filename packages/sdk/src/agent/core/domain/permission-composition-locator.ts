import type { ExactRef } from "../../../kernel/identity.js";

export type PermissionCompositionLocatorV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly compositionRef: ExactRef<"agent-resolution-receipt">;
}>;

export type PermissionCompositionLocatorResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PermissionCompositionLocatorV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOLUTION_RECEIPT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "compositionRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotRef",
  "executionPermissionSnapshotRef",
  "current",
  "currentRef",
  "contextRef",
  "runRef",
  "parent",
  "issue",
  "owner",
  "execute",
  "path",
  "ref",
  "sessionRef",
  "value",
  "candidateRef",
  "contentHash",
  "relationRevision",
] as const);
const KIND = "agent-resolution-receipt" as const;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PermissionCompositionLocatorResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOLUTION_RECEIPT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[],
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

function utf8Len(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return typeof value === "string" && utf8Len(value) >= 1 && utf8Len(value) <= 256 && ID_PATTERN.test(value);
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

function decodeRef(input: unknown): ExactRef<"agent-resolution-receipt"> | undefined {
  const values = readClosed(input, REF_KEYS, FORBIDDEN);
  if (!values || values.size !== REF_KEYS.length) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: KIND, id, revision });
}

export function validatePermissionCompositionLocatorV1(
  input: unknown,
): PermissionCompositionLocatorResultV1 {
  const root = readClosed(input, ROOT_KEYS, FORBIDDEN);
  if (!root || root.size !== ROOT_KEYS.length || !Object.is(root.get("schemaVersion"), 1)) {
    return invalid();
  }
  const compositionRef = decodeRef(root.get("compositionRef"));
  if (!compositionRef) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      compositionRef,
    }),
  });
}
