import type { ExactRef } from "../../../kernel/identity.js";

export type ParentLinkValueV1 = Readonly<{
  readonly parentSessionRef: ExactRef<"session">;
  readonly parentOperationRef: ExactRef<"operation">;
  readonly assignmentRef: ExactRef<"task-assignment">;
}>;

export type ParentLinkResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ParentLinkValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SUBAGENT_ASSIGNMENT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "parentSessionRef",
  "parentOperationRef",
  "assignmentRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "frozenResolutionFingerprint",
  "effectiveCapabilityFingerprint",
  "budget",
  "callback",
  "execute",
  "grant",
  "path",
  "latest",
  "owner",
  "childRef",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): ParentLinkResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SUBAGENT_ASSIGNMENT_INVALID" as const,
  });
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
    utf8Length(value) <= 256 &&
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function validateParentLinkV1(input: unknown): ParentLinkResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    const parentSessionRef = readExactRef(root.get("parentSessionRef"), "session");
    const parentOperationRef = readExactRef(root.get("parentOperationRef"), "operation");
    const assignmentRef = readExactRef(root.get("assignmentRef"), "task-assignment");
    if (!parentSessionRef || !parentOperationRef || !assignmentRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        parentSessionRef,
        parentOperationRef,
        assignmentRef,
      }),
    });
  } catch {
    return invalid();
  }
}
