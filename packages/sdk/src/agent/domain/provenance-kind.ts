export type ContextProvenanceKindV1 =
  | "explicit-resource"
  | "authorized-root"
  | "memory"
  | "transcript"
  | "rule";

export type ContextProvenanceKindValueV1 = Readonly<{
  readonly provenanceKind: ContextProvenanceKindV1;
}>;

export type ContextProvenanceKindResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextProvenanceKindValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "CONTEXT_PACK_INPUT_INVALID" }>;

const KINDS = Object.freeze([
  "explicit-resource",
  "authorized-root",
  "memory",
  "transcript",
  "rule",
] as const);
const ROOT_KEYS = Object.freeze(["provenanceKind"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "path",
  "callback",
  "execute",
  "grant",
  "rootRef",
  "resourceRefs",
  "tokens",
  "classification",
] as const);

function invalid(): ContextProvenanceKindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "CONTEXT_PACK_INPUT_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isKind(value: unknown): value is ContextProvenanceKindV1 {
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

export function classifyContextProvenanceKindV1(input: unknown): ContextProvenanceKindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const provenanceKind = root.get("provenanceKind");
    if (!isKind(provenanceKind)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ provenanceKind }),
    });
  } catch {
    return invalid();
  }
}
