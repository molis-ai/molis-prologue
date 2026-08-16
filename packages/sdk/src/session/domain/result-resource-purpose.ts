export type ResultResourceUsePurposeV1 =
  | "model-input"
  | "function-input"
  | "tool-input"
  | "artifact-read"
  | "export";

export type ResultResourceUsePurposeValueV1 = Readonly<{
  readonly purpose: ResultResourceUsePurposeV1;
}>;

export type ResultResourceUsePurposeResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ResultResourceUsePurposeValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "RESOURCE_INVALID" }>;

const PURPOSES = Object.freeze([
  "model-input",
  "function-input",
  "tool-input",
  "artifact-read",
  "export",
] as const);
const ROOT_KEYS = Object.freeze(["purpose"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "digest",
  "fingerprint",
  "callback",
  "execute",
  "body",
  "path",
  "bytes",
] as const);

function invalid(): ResultResourceUsePurposeResultV1 {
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

function isPurpose(value: unknown): value is ResultResourceUsePurposeV1 {
  return typeof value === "string" && (PURPOSES as readonly string[]).includes(value);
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

export function classifyResultResourceUsePurposeV1(
  input: unknown,
): ResultResourceUsePurposeResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const purpose = root.get("purpose");
    if (!isPurpose(purpose)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ purpose }),
    });
  } catch {
    return invalid();
  }
}
