import { classifySkillOriginV1, type SkillOriginV1 } from "./origin.js";

export type SkillRegisterMetaV1 = Readonly<{
  readonly origin: SkillOriginV1;
  readonly provenance: string;
  readonly licenseId: string;
  readonly idempotencyKey: string;
}>;

export type SkillRegisterMetaResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillRegisterMetaV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["origin", "provenance", "licenseId", "idempotencyKey"] as const);
const FORBIDDEN = Object.freeze([
  "manifest",
  "content",
  "contentRef",
  "timeoutMs",
  "requiredSecrets",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "latest",
  "sourceRef",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SkillRegisterMetaResultV1 {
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

export function validateSkillRegisterMetaV1(input: unknown): SkillRegisterMetaResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const originResult = classifySkillOriginV1(Object.freeze({ origin: root.get("origin") }));
    if (originResult.status === "error") return originResult;
    const provenance = root.get("provenance");
    const licenseId = root.get("licenseId");
    const idempotencyKey = root.get("idempotencyKey");
    if (
      !isIdentityString(provenance) ||
      !isIdentityString(licenseId) ||
      !isIdentityString(idempotencyKey)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        origin: originResult.value.origin,
        provenance,
        licenseId,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
