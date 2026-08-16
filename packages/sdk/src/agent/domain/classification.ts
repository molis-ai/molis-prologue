export type ContextClassificationV1 = "system" | "private" | "untrusted" | "public";

export type ContextClassificationValueV1 = Readonly<{
  readonly classification: ContextClassificationV1;
}>;

export type ContextClassificationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextClassificationValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTEXT_PACK_INPUT_INVALID" }>;

const CLASSES = Object.freeze(["system", "private", "untrusted", "public"] as const);
const ROOT_KEYS = Object.freeze(["classification"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "path",
  "callback",
  "execute",
  "grant",
  "rootRef",
  "resourceRefs",
  "kind",
] as const);

function invalid(): ContextClassificationResultV1 {
  return Object.freeze({ status: "error" as const, code: "CONTEXT_PACK_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isClassification(value: unknown): value is ContextClassificationV1 {
  return typeof value === "string" && (CLASSES as readonly string[]).includes(value);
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

export function classifyContextClassificationV1(input: unknown): ContextClassificationResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const classification = root.get("classification");
    if (!isClassification(classification)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ classification }),
    });
  } catch {
    return invalid();
  }
}
