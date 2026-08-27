import {
  validateMemorySnapshotContentV1,
  type MemorySnapshotContentResultV1,
  type MemorySnapshotContentV1,
} from "./snapshot-content.js";

export type MemoryRetentionKeepV1 = Readonly<{ readonly kind: "keep" }>;
export type MemoryRetentionExpiresAtV1 = Readonly<{
  readonly kind: "expires-at";
  readonly expiresAt: string;
}>;
export type MemoryRetentionMaxAgeDaysV1 = Readonly<{
  readonly kind: "max-age-days";
  readonly days: number;
}>;
export type MemoryRetentionPolicyV1 =
  | MemoryRetentionKeepV1
  | MemoryRetentionExpiresAtV1
  | MemoryRetentionMaxAgeDaysV1;

export type MemorySnapshotKeepV1 = Readonly<{
  readonly schemaVersion: MemorySnapshotContentV1["schemaVersion"];
  readonly ref: MemorySnapshotContentV1["ref"];
  readonly state: MemorySnapshotContentV1["state"];
  readonly revision: MemorySnapshotContentV1["revision"];
  readonly scope: MemorySnapshotContentV1["scope"];
  readonly artifactRefs: MemorySnapshotContentV1["artifactRefs"];
  readonly createdAt: MemorySnapshotContentV1["createdAt"];
  readonly updatedAt: MemorySnapshotContentV1["updatedAt"];
  readonly tags: MemorySnapshotContentV1["tags"];
  readonly content: MemorySnapshotContentV1["content"];
  readonly retention: MemoryRetentionPolicyV1;
}>;

export type MemorySnapshotKeepResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemorySnapshotKeepV1 }>
  | Extract<MemorySnapshotContentResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "state",
  "revision",
  "scope",
  "artifactRefs",
  "createdAt",
  "updatedAt",
  "tags",
  "content",
  "retention",
] as const);
const KEEP_KEYS = Object.freeze(["kind"] as const);
const EXPIRES_KEYS = Object.freeze(["kind", "expiresAt"] as const);
const DAYS_KEYS = Object.freeze(["kind", "days"] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "kind",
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
const EMPTY_FORBIDDEN = Object.freeze([]);

function invalid(): MemorySnapshotKeepResultV1 {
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

function isSafeDays(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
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

function readRetention(input: unknown): MemoryRetentionPolicyV1 | undefined {
  const keep = readClosedOwn(input, KEEP_KEYS, EMPTY_FORBIDDEN);
  if (keep && keep.size === 1 && keep.get("kind") === "keep") {
    return Object.freeze({ kind: "keep" as const });
  }
  const expires = readClosedOwn(input, EXPIRES_KEYS, EMPTY_FORBIDDEN);
  if (expires && expires.size === 2 && expires.get("kind") === "expires-at") {
    const expiresAt = expires.get("expiresAt");
    if (!isIdentityString(expiresAt)) return undefined;
    return Object.freeze({ kind: "expires-at" as const, expiresAt });
  }
  const days = readClosedOwn(input, DAYS_KEYS, EMPTY_FORBIDDEN);
  if (days && days.size === 2 && days.get("kind") === "max-age-days") {
    const value = days.get("days");
    if (!isSafeDays(value)) return undefined;
    return Object.freeze({ kind: "max-age-days" as const, days: value });
  }
  return undefined;
}

export function validateMemorySnapshotKeepV1(input: unknown): MemorySnapshotKeepResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 11) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const body = validateMemorySnapshotContentV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        state: root.get("state"),
        revision: root.get("revision"),
        scope: root.get("scope"),
        artifactRefs: root.get("artifactRefs"),
        createdAt: root.get("createdAt"),
        updatedAt: root.get("updatedAt"),
        tags: root.get("tags"),
        content: root.get("content"),
      }),
    );
    if (body.status === "error") return body;
    const retention = readRetention(root.get("retention"));
    if (!retention) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: body.value.schemaVersion,
        ref: body.value.ref,
        state: body.value.state,
        revision: body.value.revision,
        scope: body.value.scope,
        artifactRefs: body.value.artifactRefs,
        createdAt: body.value.createdAt,
        updatedAt: body.value.updatedAt,
        tags: body.value.tags,
        content: body.value.content,
        retention,
      }),
    });
  } catch {
    return invalid();
  }
}
