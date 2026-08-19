import {
  bindSessionDirectoryListContinuationV1,
  type SessionDirectoryListContinuationApiV1,
} from "./session-directory-list-continuation.js";
import {
  bindSessionDirectoryListFirstPageV1,
  type SessionDirectoryListFirstPageApiV1,
} from "./session-directory-list-first-page.js";

export type SessionDirectoryListPagesV1 = Readonly<{
  readonly listFirstPage: SessionDirectoryListFirstPageApiV1["listFirstPage"];
  readonly listContinuation: SessionDirectoryListContinuationApiV1["listContinuation"];
}>;

export type SessionDirectoryListPagesBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryListPagesV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "entries"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date", "token"] as const);

function fail(): SessionDirectoryListPagesBindResultV1 {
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

export function bindSessionDirectoryListPagesV1(
  input: unknown,
): SessionDirectoryListPagesBindResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail();
    if (root.get("schemaVersion") !== 1) return fail();
    const entries = root.get("entries");
    const firstBind = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries,
    });
    if (firstBind.status !== "ok") return fail();
    const continuationBind = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries,
    });
    if (continuationBind.status !== "ok") return fail();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        listFirstPage: firstBind.value.listFirstPage,
        listContinuation: continuationBind.value.listContinuation,
      }),
    });
  } catch {
    return fail();
  }
}
