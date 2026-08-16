export type ContextSourceMaxFilesV1 = Readonly<{
  readonly maxFiles: number;
}>;

export type ContextSourceMaxFilesResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ContextSourceMaxFilesV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SOURCE_INPUT_DENIED" }>;

export const CONTEXT_SOURCE_MAX_FILES_MIN = 1;
export const CONTEXT_SOURCE_MAX_FILES_MAX = 10000;

const ROOT_KEYS = Object.freeze(["maxFiles"] as const);
const FORBIDDEN = Object.freeze([
  "glob",
  "maxDepth",
  "maxFileBytes",
  "maxTotalBytes",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "root",
] as const);

function invalid(): ContextSourceMaxFilesResultV1 {
  return Object.freeze({ status: "error" as const, code: "SOURCE_INPUT_DENIED" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isFilesInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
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

export function validateContextSourceMaxFilesV1(input: unknown): ContextSourceMaxFilesResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const maxFiles = root.get("maxFiles");
    if (!isFilesInteger(maxFiles)) return invalid();
    if (maxFiles < CONTEXT_SOURCE_MAX_FILES_MIN || maxFiles > CONTEXT_SOURCE_MAX_FILES_MAX) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ maxFiles }),
    });
  } catch {
    return invalid();
  }
}
