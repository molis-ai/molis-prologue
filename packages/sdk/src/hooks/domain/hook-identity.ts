export type HookIdentityValueV1 = Readonly<{
  readonly id: string;
  readonly version: string;
  readonly priority: number;
}>;

export type HookIdentityResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookIdentityValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "HOOK_OUTPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["id", "version", "priority"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "events",
  "handler",
  "filter",
  "timeoutMs",
  "retrySafety",
  "deliveryKey",
  "registrationSequence",
  "capabilityIsland",
] as const);
const TEXT_ENCODER = new TextEncoder();
const STRING_LIMIT = 256;

function invalid(): HookIdentityResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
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

function isSafeInt(value: unknown): value is number {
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

export function validateHookIdentityV1(input: unknown): HookIdentityResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    const id = root.get("id");
    const version = root.get("version");
    const priority = root.get("priority");
    if (!isIdentityString(id) || !isIdentityString(version) || !isSafeInt(priority)) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ id, version, priority }),
    });
  } catch {
    return invalid();
  }
}
