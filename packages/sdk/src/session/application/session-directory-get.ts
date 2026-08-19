import { compileSessionDirectorySourceEntryV1 } from "./session-directory-source-entry.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/session-directory-entry.js";
import type { SessionDirectorySourceGetResultV1 } from "../ports/session-directory-source.js";

export type SessionDirectoryGetErrorV1 =
  | "SESSION_INVALID"
  | "SESSION_NOT_FOUND"
  | "RUNTIME_OPTIONS_INVALID"
  | "STORAGE_CORRUPT";

export type SessionDirectoryGetResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: SessionDirectoryGetErrorV1;
    }>;

export type SessionDirectoryGetApiV1 = Readonly<{
  readonly getDirectoryEntry: (input: unknown) => Promise<SessionDirectoryGetResultV1>;
}>;

export type SessionDirectoryGetBindResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryGetApiV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "RUNTIME_OPTIONS_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "source"] as const);
const SOURCE_KEYS = Object.freeze(["get"] as const);
const GET_KEYS = Object.freeze(["ref"] as const);
const FORBIDDEN = Object.freeze(["list", "sessions", "title", "Date", "cursor", "token"] as const);
const PORT_ERROR = Object.freeze([
  "SESSION_INVALID",
  "RUNTIME_OPTIONS_INVALID",
  "STORAGE_CORRUPT",
] as const);

function failBind(): SessionDirectoryGetBindResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "RUNTIME_OPTIONS_INVALID" as const,
  });
}

function failGet(code: SessionDirectoryGetErrorV1): SessionDirectoryGetResultV1 {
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || forbidden.includes(key)) {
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

function isPortError(
  code: unknown,
): code is (typeof PORT_ERROR)[number] {
  return (
    typeof code === "string" && (PORT_ERROR as readonly string[]).includes(code)
  );
}

function readPortResult(value: unknown): SessionDirectorySourceGetResultV1 | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const statusDescriptor = Object.getOwnPropertyDescriptor(value, "status");
    if (
      statusDescriptor === undefined ||
      !isDataDescriptor(statusDescriptor) ||
      statusDescriptor.enumerable !== true
    ) {
      return undefined;
    }
    if (statusDescriptor.value === "error") {
      const codeDescriptor = Object.getOwnPropertyDescriptor(value, "code");
      if (
        codeDescriptor === undefined ||
        !isDataDescriptor(codeDescriptor) ||
        !isPortError(codeDescriptor.value)
      ) {
        return undefined;
      }
      return Object.freeze({
        status: "error" as const,
        code: codeDescriptor.value,
      });
    }
    if (statusDescriptor.value !== "ok") return undefined;
    const valueDescriptor = Object.getOwnPropertyDescriptor(value, "value");
    if (valueDescriptor === undefined || !isDataDescriptor(valueDescriptor)) {
      return undefined;
    }
    return Object.freeze({
      status: "ok" as const,
      value: valueDescriptor.value,
    }) as SessionDirectorySourceGetResultV1;
  } catch {
    return undefined;
  }
}

export function bindSessionDirectoryGetV1(
  input: unknown,
): SessionDirectoryGetBindResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return failBind();
    if (root.get("schemaVersion") !== 1) return failBind();
    const source = readClosed(root.get("source"), SOURCE_KEYS);
    if (!source) return failBind();
    const getMethod = source.get("get");
    if (typeof getMethod !== "function") return failBind();
    const sourceObject = root.get("source");
    const capturedGet = Function.prototype.bind.call(getMethod, sourceObject) as (
      request: unknown,
    ) => unknown;
    const getDirectoryEntry = async (
      raw: unknown,
    ): Promise<SessionDirectoryGetResultV1> => {
      const request = readClosed(raw, GET_KEYS);
      if (!request) return failGet("SESSION_INVALID");
      const ref = request.get("ref");
      let portRaw: unknown;
      try {
        portRaw = await capturedGet(Object.freeze({ sessionRef: ref }));
      } catch {
        return failGet("STORAGE_CORRUPT");
      }
      const portResult = readPortResult(portRaw);
      if (!portResult) return failGet("STORAGE_CORRUPT");
      if (portResult.status === "error") return failGet(portResult.code);
      if (portResult.value === null) return failGet("SESSION_NOT_FOUND");
      return compileSessionDirectorySourceEntryV1({
        schemaVersion: 1,
        ref,
        observation: portResult.value,
      });
    };
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ getDirectoryEntry }),
    });
  } catch {
    return failBind();
  }
}
