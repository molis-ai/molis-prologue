export type MemoryExportRedactionProfileV1 = "standard" | "private";

export type MemoryExportRedactionProfileValueV1 = Readonly<{
  readonly redactionProfile: MemoryExportRedactionProfileV1;
}>;

export type MemoryExportRedactionProfileResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryExportRedactionProfileValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

const PROFILES = Object.freeze(["standard", "private"] as const);
const ROOT_KEYS = Object.freeze(["redactionProfile"] as const);
const FORBIDDEN = Object.freeze([
  "includeContent",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "scope",
  "deadlineAt",
] as const);

function invalid(): MemoryExportRedactionProfileResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isProfile(value: unknown): value is MemoryExportRedactionProfileV1 {
  return typeof value === "string" && (PROFILES as readonly string[]).includes(value);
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

export function classifyMemoryExportRedactionProfileV1(
  input: unknown,
): MemoryExportRedactionProfileResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const redactionProfile = root.get("redactionProfile");
    if (!isProfile(redactionProfile)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ redactionProfile }),
    });
  } catch {
    return invalid();
  }
}
