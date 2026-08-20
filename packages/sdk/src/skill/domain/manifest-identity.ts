export type SkillManifestIdentityV1 = Readonly<{
  readonly schemaVersion: "1";
  readonly id: string;
  readonly version: string;
  readonly description: string;
}>;

export type SkillManifestIdentityResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SkillManifestIdentityV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SKILL_INVALID_MANIFEST" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "id", "version", "description"] as const);
const FORBIDDEN = Object.freeze([
  "execution",
  "idempotency",
  "timeoutMs",
  "requiredSecrets",
  "trigger",
  "permissions",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "persist",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const SCHEMA_VERSION = "1";

function invalid(): SkillManifestIdentityResultV1 {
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

export function validateSkillManifestIdentityV1(input: unknown): SkillManifestIdentityResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const schemaVersion = root.get("schemaVersion");
    const id = root.get("id");
    const version = root.get("version");
    const description = root.get("description");
    if (schemaVersion !== SCHEMA_VERSION) return invalid();
    if (!isIdentityString(id) || !isIdentityString(version) || !isIdentityString(description)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: SCHEMA_VERSION,
        id,
        version,
        description,
      }),
    });
  } catch {
    return invalid();
  }
}
