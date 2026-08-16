export type MemoryTagsV1 = Readonly<{
  readonly tags: readonly string[];
}>;

export type MemoryTagsResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: MemoryTagsV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "MEMORY_INVALID_INPUT" }>;

export const MEMORY_TAGS_MAX_COUNT = 64;
export const MEMORY_TAG_MAX_UTF8 = 128;

const ROOT_KEYS = Object.freeze(["tags"] as const);
const FORBIDDEN = Object.freeze([
  "content",
  "fingerprint",
  "cursor",
  "owner",
  "callback",
  "execute",
  "grant",
] as const);
const TEXT_ENCODER = new TextEncoder();

function invalid(): MemoryTagsResultV1 {
  return Object.freeze({ status: "error" as const, code: "MEMORY_INVALID_INPUT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isTag(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0")) return false;
  return TEXT_ENCODER.encode(value).byteLength <= MEMORY_TAG_MAX_UTF8;
}

function isDenseArray(value: unknown): value is readonly unknown[] {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
  }
  return true;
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

export function validateMemoryTagsV1(input: unknown): MemoryTagsResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const raw = root.get("tags");
    if (!isDenseArray(raw) || raw.length > MEMORY_TAGS_MAX_COUNT) return invalid();
    const tags: string[] = [];
    for (let index = 0; index < raw.length; index += 1) {
      const tag = raw[index];
      if (!isTag(tag)) return invalid();
      tags.push(tag);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ tags: Object.freeze(tags) }),
    });
  } catch {
    return invalid();
  }
}
