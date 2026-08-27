export type AppDataClassV1 = "metadata" | "secure_content" | "mixed";

export type AppDataClassValueV1 = Readonly<{
  readonly dataClass: AppDataClassV1;
}>;

export type AppDataClassResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AppDataClassValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "APP_DATA_COLLECTION_INVALID" }>;

const CLASSES = Object.freeze(["metadata", "secure_content", "mixed"] as const);
const ROOT_KEYS = Object.freeze(["dataClass"] as const);
const FORBIDDEN = Object.freeze([
  "quarantinePolicy",
  "collectionId",
  "fingerprint",
  "callback",
  "execute",
  "schema",
  "digest",
  "secureBody",
  "recordSchemaVersion",
] as const);

function invalid(): AppDataClassResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "APP_DATA_COLLECTION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isClass(value: unknown): value is AppDataClassV1 {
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

export function classifyAppDataClassV1(input: unknown): AppDataClassResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const dataClass = root.get("dataClass");
    if (!isClass(dataClass)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ dataClass }),
    });
  } catch {
    return invalid();
  }
}
