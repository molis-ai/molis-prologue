import {
  compileSessionDirectoryEntryV1,
  type SessionDirectoryEntryValueV1,
} from "./session-directory-entry.js";

export type SessionDirectoryPageUniqValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryPageUniqResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryPageUniqValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "entries"] as const);
const FORBIDDEN = Object.freeze(["title", "cursor", "token", "Date"] as const);

function fail(): SessionDirectoryPageUniqResultV1 {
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
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of ROOT_KEYS) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function readEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const entries: unknown[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true
    ) {
      return undefined;
    }
    entries.push(descriptor.value);
  }
  return entries;
}

function refKey(entry: SessionDirectoryEntryValueV1): string {
  return `${entry.ref.kind}\0${entry.ref.id}\0${entry.ref.revision}`;
}

export function compileSessionDirectoryPageUniqV1(
  input: unknown,
): SessionDirectoryPageUniqResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const rawEntries = readEntries(root.get("entries"));
    if (!rawEntries) return fail();
    const compiled: SessionDirectoryEntryValueV1[] = [];
    const seen = new Set<string>();
    for (const raw of rawEntries) {
      const entry = compileSessionDirectoryEntryV1(raw);
      if (entry.status !== "ok") return fail();
      const key = refKey(entry.value);
      if (seen.has(key)) return fail();
      seen.add(key);
      compiled.push(entry.value);
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        items: Object.freeze(compiled),
      }),
    });
  } catch {
    return fail();
  }
}
