export type SkillSecretKindV1 = "environment" | "credential-file";

export type SkillSecretRequirementV1 = Readonly<{
  readonly id: string;
  readonly kind: SkillSecretKindV1;
  readonly injectionName: string;
  readonly required: boolean;
  readonly setupHintCode: string;
}>;

export type SkillSecretRequirementResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillSecretRequirementV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze([
  "id",
  "kind",
  "injectionName",
  "required",
  "setupHintCode",
] as const);
const FORBIDDEN = Object.freeze([
  "value",
  "path",
  "source",
  "status",
  "secret",
  "binding",
  "credentialRef",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "persist",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SkillSecretRequirementResultV1 {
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

function isSecretKind(value: unknown): value is SkillSecretKindV1 {
  return value === "environment" || value === "credential-file";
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

export function validateSkillSecretRequirementV1(
  input: unknown,
): SkillSecretRequirementResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const kind = root.get("kind");
    if (!isSecretKind(kind)) return invalid();
    const id = root.get("id");
    const injectionName = root.get("injectionName");
    const setupHintCode = root.get("setupHintCode");
    if (
      !isIdentityString(id) ||
      !isIdentityString(injectionName) ||
      !isIdentityString(setupHintCode)
    ) {
      return invalid();
    }
    const required = root.get("required");
    if (typeof required !== "boolean") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        id,
        kind,
        injectionName,
        required,
        setupHintCode,
      }),
    });
  } catch {
    return invalid();
  }
}
