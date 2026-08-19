import {
  bindSessionDirectoryArchiveV1,
  type SessionDirectoryArchiveApiV1,
} from "./session-directory-archive.js";
import {
  bindSessionDirectoryGetV1,
  type SessionDirectoryGetApiV1,
} from "./session-directory-get.js";

export type SessionDirectoryApplicationV1 = Readonly<{
  readonly getDirectoryEntry: SessionDirectoryGetApiV1["getDirectoryEntry"];
  readonly setArchiveState: SessionDirectoryArchiveApiV1["setArchiveState"];
}>;

export type SessionDirectoryApplicationBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryApplicationV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "source", "sessions"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date", "cursor", "token"] as const);

function fail(): SessionDirectoryApplicationBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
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

export function bindSessionDirectoryApplicationV1(
  input: unknown,
): SessionDirectoryApplicationBindResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const getBind = bindSessionDirectoryGetV1({
      schemaVersion: 1,
      source: root.get("source"),
    });
    if (getBind.status !== "ok") return fail();
    const archiveBind = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions: root.get("sessions"),
    });
    if (archiveBind.status !== "ok") return fail();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        getDirectoryEntry: getBind.value.getDirectoryEntry,
        setArchiveState: archiveBind.value.setArchiveState,
      }),
    });
  } catch {
    return fail();
  }
}
