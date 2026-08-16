export type AppDataRecordStateV1 = "live" | "tombstone" | "quarantined";

export type AppDataRecordStateValueV1 = Readonly<{
  readonly state: AppDataRecordStateV1;
}>;

export type AppDataRecordStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AppDataRecordStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "APP_DATA_RECORD_INVALID" }>;

const STATES = Object.freeze(["live", "tombstone", "quarantined"] as const);
const ROOT_KEYS = Object.freeze(["state"] as const);
const FORBIDDEN = Object.freeze([
  "dataClass",
  "quarantinePolicy",
  "collectionId",
  "fingerprint",
  "callback",
  "execute",
  "schema",
  "digest",
  "secureBody",
] as const);

function invalid(): AppDataRecordStateResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "APP_DATA_RECORD_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is AppDataRecordStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function classifyAppDataRecordStateV1(input: unknown): AppDataRecordStateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const state = root.get("state");
    if (!isState(state)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ state }),
    });
  } catch {
    return invalid();
  }
}
