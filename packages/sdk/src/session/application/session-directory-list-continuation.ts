import { compileSessionDirectoryContinuationPageV1 } from "../domain/session-directory-continuation-page.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/session-directory-entry.js";

export type SessionDirectoryListContinuationValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryListContinuationCallResultV1 =
  | SessionDirectoryListContinuationValueV1
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID";
    }>;

export type SessionDirectoryListContinuationApiV1 = Readonly<{
  readonly listContinuation: (raw: unknown) => SessionDirectoryListContinuationCallResultV1;
}>;

export type SessionDirectoryListContinuationBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryListContinuationApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "entries"] as const);
const CALL_KEYS = Object.freeze(["schemaVersion", "query", "cursor"] as const);
const FORBIDDEN = Object.freeze(["list", "title", "Date", "token"] as const);

function failBind(): SessionDirectoryListContinuationBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function failCall(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryListContinuationCallResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function captureEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  return Object.freeze(value.slice());
}

export function bindSessionDirectoryListContinuationV1(
  input: unknown,
): SessionDirectoryListContinuationBindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const captured = captureEntries(root.get("entries"));
    if (!captured) return failBind();
    const listContinuation = (
      raw: unknown,
    ): SessionDirectoryListContinuationCallResultV1 => {
      try {
        const call = readClosed(raw, CALL_KEYS);
        if (!call) return failCall("SESSION_INVALID");
        if (call.get("schemaVersion") !== 1) return failCall("SESSION_INVALID");
        const page = compileSessionDirectoryContinuationPageV1({
          schemaVersion: 1,
          query: call.get("query"),
          cursor: call.get("cursor"),
          entries: captured,
        });
        if (page.status !== "ok") return page;
        const seen = new Set<string>();
        for (const item of page.value.items) {
          const key = `${item.ref.kind}\0${item.ref.id}\0${item.ref.revision}`;
          if (seen.has(key)) return failCall("SESSION_INVALID");
          seen.add(key);
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          items: page.value.items,
        });
      } catch {
        return failCall("SESSION_INVALID");
      }
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ listContinuation }),
    });
  } catch {
    return failBind();
  }
}
