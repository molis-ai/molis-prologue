export type AppDataQuarantinePolicyV1 = "allow_healthy_records" | "fail_collection";

export type AppDataQuarantinePolicyValueV1 = Readonly<{
  readonly quarantinePolicy: AppDataQuarantinePolicyV1;
}>;

export type AppDataQuarantinePolicyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AppDataQuarantinePolicyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "APP_DATA_COLLECTION_INVALID" }>;

const POLICIES = Object.freeze(["allow_healthy_records", "fail_collection"] as const);
const ROOT_KEYS = Object.freeze(["quarantinePolicy"] as const);
const FORBIDDEN = Object.freeze([
  "dataClass",
  "collectionId",
  "fingerprint",
  "callback",
  "execute",
  "schema",
  "digest",
  "secureBody",
  "recordSchemaVersion",
] as const);

function invalid(): AppDataQuarantinePolicyResultV1 {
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

function isPolicy(value: unknown): value is AppDataQuarantinePolicyV1 {
  return typeof value === "string" && (POLICIES as readonly string[]).includes(value);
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

export function classifyAppDataQuarantinePolicyV1(
  input: unknown,
): AppDataQuarantinePolicyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const quarantinePolicy = root.get("quarantinePolicy");
    if (!isPolicy(quarantinePolicy)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ quarantinePolicy }),
    });
  } catch {
    return invalid();
  }
}
