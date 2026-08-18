export type SessionDirectorySortV1 = "updated_desc" | "created_desc";

export type SessionDirectorySortPrimaryV1 = "lastActivityAtMs" | "createdAtMs";

export type SessionDirectorySortPrimaryValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sort: SessionDirectorySortV1;
  readonly primary: SessionDirectorySortPrimaryV1;
  readonly direction: "descending";
}>;

export type SessionDirectorySortPrimaryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectorySortPrimaryValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "sort"] as const);
const PRIMARY = Object.freeze({
  updated_desc: "lastActivityAtMs",
  created_desc: "createdAtMs",
} as const);

function invalid(): SessionDirectorySortPrimaryResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(ROOT_KEYS);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key)) return undefined;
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isSort(value: unknown): value is SessionDirectorySortV1 {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(PRIMARY, value);
}

export function compileSessionDirectorySortPrimaryV1(
  input: unknown,
): SessionDirectorySortPrimaryResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const sort = root.get("sort");
    if (!isSort(sort)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        sort,
        primary: PRIMARY[sort],
        direction: "descending" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
