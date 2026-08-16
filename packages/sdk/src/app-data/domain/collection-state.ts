export type AppDataCollectionStateV1 =
  | "registered"
  | "migration_required"
  | "migrating"
  | "ready"
  | "ready_with_quarantine"
  | "failed"
  | "purging"
  | "reconciliation_required"
  | "purged";

export type AppDataCollectionStateValueV1 = Readonly<{
  readonly collectionState: AppDataCollectionStateV1;
}>;

export type AppDataCollectionStateResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AppDataCollectionStateValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "APP_DATA_COLLECTION_INVALID" }>;

const STATES = Object.freeze([
  "registered",
  "migration_required",
  "migrating",
  "ready",
  "ready_with_quarantine",
  "failed",
  "purging",
  "reconciliation_required",
  "purged",
] as const);
const ROOT_KEYS = Object.freeze(["collectionState"] as const);
const FORBIDDEN = Object.freeze([
  "state",
  "dataClass",
  "quarantinePolicy",
  "collectionId",
  "fingerprint",
  "callback",
  "execute",
  "schema",
  "digest",
] as const);

function invalid(): AppDataCollectionStateResultV1 {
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

function isState(value: unknown): value is AppDataCollectionStateV1 {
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

export function classifyAppDataCollectionStateV1(
  input: unknown,
): AppDataCollectionStateResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const collectionState = root.get("collectionState");
    if (!isState(collectionState)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ collectionState }),
    });
  } catch {
    return invalid();
  }
}
