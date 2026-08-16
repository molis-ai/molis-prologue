export type ContextSourceRedirectLimitV1 = Readonly<{
  readonly redirectLimit: number;
}>;

export type ContextSourceRedirectLimitResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextSourceRedirectLimitV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SOURCE_INPUT_DENIED" }>;

export const CONTEXT_SOURCE_REDIRECT_LIMIT_MIN = 0;
export const CONTEXT_SOURCE_REDIRECT_LIMIT_MAX = 10;

const ROOT_KEYS = Object.freeze(["redirectLimit"] as const);
const FORBIDDEN = Object.freeze([
  "url",
  "locator",
  "mime",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "deadline",
] as const);

function invalid(): ContextSourceRedirectLimitResultV1 {
  return Object.freeze({ status: "error" as const, code: "SOURCE_INPUT_DENIED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isRedirectInteger(value: unknown): value is number {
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

export function validateContextSourceRedirectLimitV1(
  input: unknown,
): ContextSourceRedirectLimitResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const redirectLimit = root.get("redirectLimit");
    if (!isRedirectInteger(redirectLimit)) return invalid();
    if (
      redirectLimit < CONTEXT_SOURCE_REDIRECT_LIMIT_MIN ||
      redirectLimit > CONTEXT_SOURCE_REDIRECT_LIMIT_MAX
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ redirectLimit }),
    });
  } catch {
    return invalid();
  }
}
