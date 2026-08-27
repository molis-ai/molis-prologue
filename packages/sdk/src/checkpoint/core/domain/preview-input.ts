import type { ExactRef } from "../../../kernel/identity.js";

export type PreviewRewindConflictPolicyV1 = "fail";

export type PreviewRewindInputV1 = Readonly<{
  readonly sessionRef: ExactRef<"session">;
  readonly targetCheckpointRef: ExactRef<"checkpoint">;
  readonly expectedSessionRevision: number;
  readonly conflictPolicy: PreviewRewindConflictPolicyV1;
  readonly idempotencyKey: string;
}>;

export type PreviewRewindInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PreviewRewindInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "REWIND_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "sessionRef",
  "targetCheckpointRef",
  "expectedSessionRevision",
  "conflictPolicy",
  "idempotencyKey",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "operationRef",
  "rootRef",
  "reason",
  "targetRefs",
  "abortSignal",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const SESSION_KIND = "session";
const CHECKPOINT_KIND = "checkpoint";
const CONFLICT_FAIL = "fail";

function invalid(): PreviewRewindInputResultV1 {
  return Object.freeze({ status: "error" as const, code: "REWIND_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isIdentityString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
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

export function validatePreviewRewindInputV1(input: unknown): PreviewRewindInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const sessionRef = readExactRef(root.get("sessionRef"), SESSION_KIND);
    const targetCheckpointRef = readExactRef(root.get("targetCheckpointRef"), CHECKPOINT_KIND);
    const expectedSessionRevision = root.get("expectedSessionRevision");
    const conflictPolicy = root.get("conflictPolicy");
    const idempotencyKey = root.get("idempotencyKey");
    if (
      !sessionRef ||
      !targetCheckpointRef ||
      !isExactRevision(expectedSessionRevision) ||
      !Object.is(conflictPolicy, CONFLICT_FAIL) ||
      !isIdentityString(idempotencyKey)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        sessionRef,
        targetCheckpointRef,
        expectedSessionRevision,
        conflictPolicy: CONFLICT_FAIL,
        idempotencyKey,
      }),
    });
  } catch {
    return invalid();
  }
}
