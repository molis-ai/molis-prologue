import {
  compileSessionDirectoryContinuationPageV1,
  compileSessionDirectoryFirstPageV1,
} from "../domain/page.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/entry.js";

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

const sessionDirectoryListFirstPageRootKeys = Object.freeze(["schemaVersion", "entries"] as const);
const sessionDirectoryListFirstPageForbidden = Object.freeze(["list", "cursor", "title", "Date", "token"] as const);

function sessionDirectoryListFirstPageFailBind(): SessionDirectoryListFirstPageBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectoryListFirstPageFailCall(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED",
): SessionDirectoryListFirstPageCallResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryListFirstPageIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryListFirstPageReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryListFirstPageRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryListFirstPageForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryListFirstPageIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryListFirstPageRootKeys) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function sessionDirectoryListFirstPageCaptureEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  return Object.freeze(value.slice());
}

export function bindSessionDirectoryListFirstPageV1(
  input: unknown,
): SessionDirectoryListFirstPageBindResultV1 {
  try {
    const root = sessionDirectoryListFirstPageReadClosed(input);
    if (!root) return sessionDirectoryListFirstPageFailBind();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryListFirstPageFailBind();
    const captured = sessionDirectoryListFirstPageCaptureEntries(root.get("entries"));
    if (!captured) return sessionDirectoryListFirstPageFailBind();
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
          if (seen.has(key)) return sessionDirectoryListFirstPageFailCall("SESSION_INVALID");
          seen.add(key);
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          items: first.value.items,
        });
      } catch {
        return sessionDirectoryListFirstPageFailCall("SESSION_INVALID");
      }
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ listFirstPage }),
    });
  } catch {
    return sessionDirectoryListFirstPageFailBind();
  }
}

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

const sessionDirectoryListContinuationRootKeys = Object.freeze(["schemaVersion", "entries"] as const);
const sessionDirectoryListContinuationCallKeys = Object.freeze(["schemaVersion", "query", "cursor"] as const);
const sessionDirectoryListContinuationForbidden = Object.freeze(["list", "title", "Date", "token"] as const);

function sessionDirectoryListContinuationFailBind(): SessionDirectoryListContinuationBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectoryListContinuationFailCall(
  code: "SESSION_INVALID" | "SESSION_FILTER_UNSUPPORTED" | "CURSOR_INVALID",
): SessionDirectoryListContinuationCallResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
  });
}

function sessionDirectoryListContinuationIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryListContinuationReadClosed(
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
        (sessionDirectoryListContinuationForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryListContinuationIsDataDescriptor(descriptor) ||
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

function sessionDirectoryListContinuationCaptureEntries(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  return Object.freeze(value.slice());
}

export function bindSessionDirectoryListContinuationV1(
  input: unknown,
): SessionDirectoryListContinuationBindResultV1 {
  try {
    const root = sessionDirectoryListContinuationReadClosed(input, sessionDirectoryListContinuationRootKeys);
    if (!root) return sessionDirectoryListContinuationFailBind();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryListContinuationFailBind();
    const captured = sessionDirectoryListContinuationCaptureEntries(root.get("entries"));
    if (!captured) return sessionDirectoryListContinuationFailBind();
    const listContinuation = (
      raw: unknown,
    ): SessionDirectoryListContinuationCallResultV1 => {
      try {
        const call = sessionDirectoryListContinuationReadClosed(raw, sessionDirectoryListContinuationCallKeys);
        if (!call) return sessionDirectoryListContinuationFailCall("SESSION_INVALID");
        if (call.get("schemaVersion") !== 1) return sessionDirectoryListContinuationFailCall("SESSION_INVALID");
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
          if (seen.has(key)) return sessionDirectoryListContinuationFailCall("SESSION_INVALID");
          seen.add(key);
        }
        return Object.freeze({
          schemaVersion: 1 as const,
          items: page.value.items,
        });
      } catch {
        return sessionDirectoryListContinuationFailCall("SESSION_INVALID");
      }
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ listContinuation }),
    });
  } catch {
    return sessionDirectoryListContinuationFailBind();
  }
}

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

const sessionDirectoryListPagesRootKeys = Object.freeze(["schemaVersion", "entries"] as const);
const sessionDirectoryListPagesForbidden = Object.freeze(["list", "title", "Date", "token"] as const);

function sessionDirectoryListPagesFail(): SessionDirectoryListPagesBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function sessionDirectoryListPagesIsDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function sessionDirectoryListPagesReadClosed(input: unknown): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(sessionDirectoryListPagesRootKeys);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (sessionDirectoryListPagesForbidden as readonly string[]).includes(key)
      ) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !sessionDirectoryListPagesIsDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    for (const key of sessionDirectoryListPagesRootKeys) {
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
    const root = sessionDirectoryListPagesReadClosed(input);
    if (!root) return sessionDirectoryListPagesFail();
    if (root.get("schemaVersion") !== 1) return sessionDirectoryListPagesFail();
    const entries = root.get("entries");
    const firstBind = bindSessionDirectoryListFirstPageV1({
      schemaVersion: 1,
      entries,
    });
    if (firstBind.status !== "ok") return sessionDirectoryListPagesFail();
    const continuationBind = bindSessionDirectoryListContinuationV1({
      schemaVersion: 1,
      entries,
    });
    if (continuationBind.status !== "ok") return sessionDirectoryListPagesFail();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        listFirstPage: firstBind.value.listFirstPage,
        listContinuation: continuationBind.value.listContinuation,
      }),
    });
  } catch {
    return sessionDirectoryListPagesFail();
  }
}
