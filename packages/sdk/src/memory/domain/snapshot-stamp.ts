import {
  validateMemorySnapshotTimeV1,
  type MemorySnapshotTimeResultV1,
  type MemorySnapshotTimeV1,
} from "./snapshot-time.js";

export type MemorySnapshotStampV1 = Readonly<{
  readonly schemaVersion: MemorySnapshotTimeV1["schemaVersion"];
  readonly ref: MemorySnapshotTimeV1["ref"];
  readonly state: MemorySnapshotTimeV1["state"];
  readonly revision: MemorySnapshotTimeV1["revision"];
  readonly scope: MemorySnapshotTimeV1["scope"];
  readonly artifactRefs: MemorySnapshotTimeV1["artifactRefs"];
  readonly createdAt: MemorySnapshotTimeV1["createdAt"];
  readonly updatedAt: string;
}>;

export type MemorySnapshotStampResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemorySnapshotStampV1 }>
  | Extract<MemorySnapshotTimeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "scope",
  "artifactRefs",
  "createdAt",
  "updatedAt",
] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "kind",
  "content",
  "tags",
  "retention",
  "inputFingerprint",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "queryFingerprint",
  "cursor",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): MemorySnapshotStampResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

export function validateMemorySnapshotStampV1(input: unknown): MemorySnapshotStampResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const timed = validateMemorySnapshotTimeV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        scope: root.get("scope"),
        artifactRefs: root.get("artifactRefs"),
        createdAt: root.get("createdAt"),
      }),
    );
    if (timed.status === "error") return timed;
    const updatedAt = root.get("updatedAt");
    if (!isIdentityString(updatedAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: timed.value.schemaVersion,
        ref: timed.value.ref,
        state: timed.value.state,
        revision: timed.value.revision,
        scope: timed.value.scope,
        artifactRefs: timed.value.artifactRefs,
        createdAt: timed.value.createdAt,
        updatedAt,
      }),
    });
  } catch {
    return invalid();
  }
}
