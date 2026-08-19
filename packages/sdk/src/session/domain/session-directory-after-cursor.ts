import { compileSessionDirectoryCursorWindowV1 } from "./session-directory-cursor-window.js";
import { compileSessionDirectoryEntryV1 } from "./session-directory-entry.js";
import { compileSessionDirectorySortPrimaryV1 } from "./session-directory-sort-primary.js";

export type SessionDirectoryAfterCursorRelationV1 = "before" | "equal" | "after";

export type SessionDirectoryAfterCursorValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly relation: SessionDirectoryAfterCursorRelationV1;
}>;

export type SessionDirectoryAfterCursorResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryAfterCursorValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "CURSOR_INVALID";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "cursor", "observation"] as const);
const FORBIDDEN = Object.freeze(["title", "token", "Date"] as const);

function fail(
  code: "SESSION_INVALID" | "CURSOR_INVALID",
): SessionDirectoryAfterCursorResultV1 {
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

export function classifySessionDirectoryAfterCursorV1(
  input: unknown,
): SessionDirectoryAfterCursorResultV1 {
  try {
    const root = readClosed(input);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const cursorResult = compileSessionDirectoryCursorWindowV1(root.get("cursor"));
    if (cursorResult.status !== "ok") return fail("CURSOR_INVALID");
    const observationResult = compileSessionDirectoryEntryV1(root.get("observation"));
    if (observationResult.status !== "ok") return fail("SESSION_INVALID");
    const sortResult = compileSessionDirectorySortPrimaryV1({
      schemaVersion: 1,
      sort: cursorResult.value.sort,
    });
    if (sortResult.status !== "ok") return fail("SESSION_INVALID");
    const primary = sortResult.value.primary;
    const observedPrimary = observationResult.value[primary];
    const lastPrimaryAtMs = cursorResult.value.lastPrimaryAtMs;
    const lastSessionId = cursorResult.value.lastSessionId;
    const lastRevision = cursorResult.value.lastRevision;
    const observedId = observationResult.value.ref.id;
    const observedRevision = observationResult.value.ref.revision;
    let relation: SessionDirectoryAfterCursorRelationV1;
    if (observedPrimary !== lastPrimaryAtMs) {
      relation = observedPrimary < lastPrimaryAtMs ? "after" : "before";
    } else if (observedId !== lastSessionId) {
      relation = observedId > lastSessionId ? "after" : "before";
    } else if (observedRevision !== lastRevision) {
      relation = observedRevision < lastRevision ? "after" : "before";
    } else {
      relation = "equal";
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        relation,
      }),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
