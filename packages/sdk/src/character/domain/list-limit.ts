export type CharacterListLimitV1 = Readonly<{
  readonly limit: number;
}>;

export type CharacterListLimitResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: CharacterListLimitV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CHARACTER_INPUT_INVALID" }>;

export const CHARACTER_LIST_LIMIT_MIN = 1;
export const CHARACTER_LIST_LIMIT_MAX = 200;

const ROOT_KEYS = Object.freeze(["limit"] as const);
const FORBIDDEN = Object.freeze([
  "cursor",
  "fingerprint",
  "owner",
  "callback",
  "execute",
  "grant",
  "draft",
  "bindings",
] as const);

function invalid(): CharacterListLimitResultV1 {
  return Object.freeze({ status: "error" as const, code: "CHARACTER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isLimitInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function validateCharacterListLimitV1(input: unknown): CharacterListLimitResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const limit = root.get("limit");
    if (!isLimitInteger(limit)) return invalid();
    if (limit < CHARACTER_LIST_LIMIT_MIN || limit > CHARACTER_LIST_LIMIT_MAX) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ limit }),
    });
  } catch {
    return invalid();
  }
}
