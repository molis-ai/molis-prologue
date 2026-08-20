import {
  validateSkillDiscoveryInputV1,
  type SkillDiscoveryInputResultV1,
  type SkillDiscoveryInputV1,
} from "./discovery-input.js";

export type SkillDiscoveryDeadlineV1 = Readonly<{
  readonly sourceRef: SkillDiscoveryInputV1["sourceRef"];
  readonly ignoreSnapshotRef: SkillDiscoveryInputV1["ignoreSnapshotRef"];
  readonly maxEntries: SkillDiscoveryInputV1["maxEntries"];
  readonly maxBytes: SkillDiscoveryInputV1["maxBytes"];
  readonly deadlineAt: string;
}>;

export type SkillDiscoveryDeadlineResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillDiscoveryDeadlineV1 }>
  | Extract<SkillDiscoveryInputResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "sourceRef",
  "ignoreSnapshotRef",
  "maxEntries",
  "maxBytes",
  "deadlineAt",
] as const);
const FORBIDDEN = Object.freeze([
  "abortSignal",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "manifest",
  "origin",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SkillDiscoveryDeadlineResultV1 {
  return Object.freeze({ status: "error" as const, code: "SKILL_INVALID_MANIFEST" as const });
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

export function validateSkillDiscoveryDeadlineV1(input: unknown): SkillDiscoveryDeadlineResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const discover = validateSkillDiscoveryInputV1(
      Object.freeze({
        sourceRef: root.get("sourceRef"),
        ignoreSnapshotRef: root.get("ignoreSnapshotRef"),
        maxEntries: root.get("maxEntries"),
        maxBytes: root.get("maxBytes"),
      }),
    );
    if (discover.status === "error") return discover;
    const deadlineAt = root.get("deadlineAt");
    if (!isIdentityString(deadlineAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        sourceRef: discover.value.sourceRef,
        ignoreSnapshotRef: discover.value.ignoreSnapshotRef,
        maxEntries: discover.value.maxEntries,
        maxBytes: discover.value.maxBytes,
        deadlineAt,
      }),
    });
  } catch {
    return invalid();
  }
}
