import type { ExactRef } from "../../kernel/identity.js";
import type { SessionDirectoryEntryValueV1 } from "../domain/session-directory-entry.js";
import { compileSessionDirectorySourceObservationV1 } from "../ports/session-directory-source.js";

export type SessionDirectorySourceEntryResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryEntryValueV1;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: "SESSION_INVALID" | "SESSION_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "ref", "observation"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze(["title", "cursor", "Date"] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function fail(
  code: "SESSION_INVALID" | "SESSION_NOT_FOUND",
): SessionDirectorySourceEntryResultV1 {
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

function isInt(value: unknown, minimum: number, maximum: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Object.is(value, -0) &&
    value >= minimum &&
    value <= maximum
  );
}

function isSessionId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ID_PATTERN.test(value) &&
    TEXT_ENCODER.encode(value).byteLength >= 1 &&
    TEXT_ENCODER.encode(value).byteLength <= 256
  );
}

function readSessionRef(value: unknown): ExactRef<"session"> | undefined {
  const root = readClosed(value, REF_KEYS, []);
  if (!root) return undefined;
  const kind = root.get("kind");
  const id = root.get("id");
  const revision = root.get("revision");
  if (kind !== "session" || !isSessionId(id) || !isInt(revision, 1, 2147483647)) {
    return undefined;
  }
  return Object.freeze({ kind: "session" as const, id, revision });
}

function sameRef(left: ExactRef<"session">, right: ExactRef<"session">): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

export function compileSessionDirectorySourceEntryV1(
  input: unknown,
): SessionDirectorySourceEntryResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return fail("SESSION_INVALID");
    if (root.get("schemaVersion") !== 1) return fail("SESSION_INVALID");
    const observation = compileSessionDirectorySourceObservationV1(root.get("observation"));
    if (observation.status !== "ok") return fail("SESSION_INVALID");
    const ref = readSessionRef(root.get("ref"));
    if (!ref) return fail("SESSION_INVALID");
    const session = observation.value.session;
    if (session.state === "purged" || !sameRef(ref, session.ref)) {
      return fail("SESSION_NOT_FOUND");
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: session.ref,
        state: session.state,
        persistence: session.persistence,
        tags: Object.freeze([]) as readonly [],
        favorite: false as const,
        createdAtMs: session.createdAtMs,
        updatedAtMs: session.updatedAtMs,
        lastActivityAtMs: observation.value.lastActivityAtMs,
        operationCounts: observation.value.operationCounts,
      }),
    });
  } catch {
    return fail("SESSION_INVALID");
  }
}
