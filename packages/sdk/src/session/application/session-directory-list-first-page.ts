import { compileSessionDirectoryFirstPageV1 } from "../domain/session-directory-first-page.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/session-directory-entry.js";

export type SessionDirectoryListFirstPageValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly items: readonly SessionDirectoryEntryValueV1[];
}>;

export type SessionDirectoryListFirstPageCallResultV1 =
  | SessionDirectoryListFirstPageValueV1
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED";
    }>;

export type SessionDirectoryListFirstPageApiV1 = Readonly<{
  readonly listFirstPage: (raw: unknown) => SessionDirectoryListFirstPageCallResultV1;
}>;

export type SessionDirectoryListFirstPageBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryListFirstPageApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "entries"] as const);
const FORBIDDEN = Object.freeze(["list", "cursor", "title", "Date", "token"] as const);

function failBind(): SessionDirectoryListFirstPageBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function failCall(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryListFirstPageCallResultV1 {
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

function captureEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  return Object.freeze(value.slice());
}

export function bindSessionDirectoryListFirstPageV1(
  input: unknown,
): SessionDirectoryListFirstPageBindResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const captured = captureEntries(root.get("entries"));
    if (!captured) return failBind();
    const listFirstPage = (raw: unknown): SessionDirectoryListFirstPageCallResultV1 => {
      try {
        const first = compileSessionDirectoryFirstPageV1({
          schemaVersion: 1,
          query: raw,
          entries: captured,
        });
        if (first.status !== "ok") return first;
        const seen = new Set<string>();
        for (const item of first.value.items) {
          const key = `${item.ref.kind}\0${item.ref.id}\0${item.ref.revision}`;
          if (seen.has(key)) return failCall("SESSION_INVALID");
          seen.add(key);
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          items: first.value.items,
        });
      } catch {
        return failCall("SESSION_INVALID");
      }
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ listFirstPage }),
    });
  } catch {
    return failBind();
  }
}
