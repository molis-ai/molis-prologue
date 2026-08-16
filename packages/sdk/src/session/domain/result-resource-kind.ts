export type ResultResourceKindV1 = "text" | "binary" | "json" | "multimodal" | "evidence";

export type ResultResourceKindValueV1 = Readonly<{
  readonly kind: ResultResourceKindV1;
}>;

export type ResultResourceKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ResultResourceKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const KINDS = Object.freeze(["text", "binary", "json", "multimodal", "evidence"] as const);
const ROOT_KEYS = Object.freeze(["kind"] as const);
const FORBIDDEN = Object.freeze([
  "purpose",
  "digest",
  "fingerprint",
  "callback",
  "execute",
  "body",
  "path",
  "bytes",
] as const);

function invalid(): ResultResourceKindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RESOURCE_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is ResultResourceKindV1 {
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

export function classifyResultResourceKindV1(input: unknown): ResultResourceKindResultV1 {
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
