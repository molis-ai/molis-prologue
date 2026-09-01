import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateSessionForkCommandCoreV1,
  type SessionForkCommandCoreResultV1,
  type SessionForkCommandCoreV1,
} from "./fork-core.js";

export type SessionForkCommandAnchorV1 = Readonly<{
  readonly sourceSessionRef: SessionForkCommandCoreV1["sourceSessionRef"];
  readonly contextInheritance: SessionForkCommandCoreV1["contextInheritance"];
  readonly idempotencyKey: SessionForkCommandCoreV1["idempotencyKey"];
  readonly anchorEventRef: ExactRef<"event">;
}>;

export type SessionForkCommandAnchorResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SessionForkCommandAnchorV1 }>
  | Extract<SessionForkCommandCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "sourceSessionRef",
  "contextInheritance",
  "idempotencyKey",
  "anchorEventRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "all",
  "anchored",
  "wait",
  "timeoutMs",
  "afterCursors",
  "targets",
  "fingerprint",
  "digest",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
  "store",
  "journal",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const EVENT_KIND = "event";

function invalid(): SessionForkCommandAnchorResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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
    return values;
  } catch {
    return undefined;
  }
}

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateSessionForkCommandAnchorV1(
  input: unknown,
): SessionForkCommandAnchorResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const forked = validateSessionForkCommandCoreV1(
      Object.freeze({
        sourceSessionRef: root.get("sourceSessionRef"),
        contextInheritance: root.get("contextInheritance"),
        idempotencyKey: root.get("idempotencyKey"),
      }),
    );
    if (forked.status === "error") return forked;
    const anchorEventRef = readExactRef(root.get("anchorEventRef"), EVENT_KIND);
    if (!anchorEventRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        sourceSessionRef: forked.value.sourceSessionRef,
        contextInheritance: forked.value.contextInheritance,
        idempotencyKey: forked.value.idempotencyKey,
        anchorEventRef,
      }),
    });
  } catch {
    return invalid();
  }
}
