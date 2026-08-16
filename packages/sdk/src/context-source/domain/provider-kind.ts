export type ContextSourceProviderKindV1 =
  | "local-file"
  | "local-folder"
  | "public-web"
  | "connector";

export type ContextSourceProviderKindValueV1 = Readonly<{
  readonly kind: ContextSourceProviderKindV1;
}>;

export type ContextSourceProviderKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextSourceProviderKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SOURCE_INPUT_DENIED" }>;

const KINDS = Object.freeze(["local-file", "local-folder", "public-web", "connector"] as const);
const ROOT_KEYS = Object.freeze(["kind"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "url",
  "root",
  "locator",
] as const);

function invalid(): ContextSourceProviderKindResultV1 {
  return Object.freeze({ status: "error" as const, code: "SOURCE_INPUT_DENIED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is ContextSourceProviderKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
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

export function classifyContextSourceProviderKindV1(
  input: unknown,
): ContextSourceProviderKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const kind = root.get("kind");
    if (!isKind(kind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ kind }),
    });
  } catch {
    return invalid();
  }
}
