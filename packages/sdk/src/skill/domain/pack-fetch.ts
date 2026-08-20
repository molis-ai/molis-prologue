import {
  validateSkillPackExactCommitCoreV1,
  type SkillPackExactCommitCoreResultV1,
  type SkillPackExactCommitCoreV1,
} from "./pack-exact.js";

export type SkillPackFetchInputV1 = Readonly<{
  readonly exactCommit: SkillPackExactCommitCoreV1;
  readonly deadlineAt: string;
  readonly idempotencyKey: string;
}>;

export type SkillPackFetchInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillPackFetchInputV1 }>
  | Extract<SkillPackExactCommitCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["exactCommit", "deadlineAt", "idempotencyKey"] as const);
const FORBIDDEN = Object.freeze([
  "expectedDigest",
  "commitHash",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "manifest",
  "origin",
  "requestedRef",
  "abortSignal",
  "packSourceRef",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SkillPackFetchInputResultV1 {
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

export function validateSkillPackFetchInputV1(input: unknown): SkillPackFetchInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const exact = validateSkillPackExactCommitCoreV1(root.get("exactCommit"));
    if (exact.status === "error") return exact;
    const deadlineAt = root.get("deadlineAt");
    const idempotencyKey = root.get("idempotencyKey");
    if (!isIdentityString(deadlineAt) || !isIdentityString(idempotencyKey)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        exactCommit: exact.value,
        deadlineAt,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
