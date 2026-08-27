import type { ExactRef } from "../../../kernel/identity.js";

export type HookEventTypeP0V1 =
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "SessionStart"
  | "SessionEnd"
  | "Stop"
  | "StopFailure";

export type HookSubjectKindV1 =
  | "tool"
  | "tool-receipt"
  | "session"
  | "agent-run"
  | "turn"
  | "agent-iteration"
  | "model-call"
  | "operation"
  | "task-assignment"
  | "subagent-run";

export type HookSubjectRefV1 = ExactRef<HookSubjectKindV1>;

export type HookEventEnvelopeCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly eventRef: ExactRef<"event">;
  readonly type: HookEventTypeP0V1;
  readonly subjectRef: HookSubjectRefV1;
  readonly deadlineAt: string;
}>;

export type HookEventEnvelopeCoreErrorCodeV1 =
  | "HOOK_OUTPUT_INVALID"
  | "HOOK_EVENT_UNSUPPORTED";

export type HookEventEnvelopeCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookEventEnvelopeCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookEventEnvelopeCoreErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "eventRef",
  "type",
  "subjectRef",
  "deadlineAt",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
  "sessionRef",
  "runRef",
  "turnRef",
  "iterationRef",
  "modelCallRef",
  "operationRef",
  "safeSummary",
  "resourceRefs",
  "outcome",
  "errorCode",
  "timeoutMs",
  "handlerAttemptRef",
  "effectRef",
  "events",
  "definitionFingerprint",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const P0_EVENTS = Object.freeze([
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "SessionStart",
  "SessionEnd",
  "Stop",
  "StopFailure",
] as const);
const SUBJECT_KINDS = Object.freeze([
  "tool",
  "tool-receipt",
  "session",
  "agent-run",
  "turn",
  "agent-iteration",
  "model-call",
  "operation",
  "task-assignment",
  "subagent-run",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const EVENT_KIND = "event";

function invalid(): HookEventEnvelopeCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function unsupported(): HookEventEnvelopeCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_EVENT_UNSUPPORTED" as const });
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

function isP0Event(value: unknown): value is HookEventTypeP0V1 {
  return typeof value === "string" && (P0_EVENTS as readonly string[]).includes(value);
}

function isSubjectKind(value: unknown): value is HookSubjectKindV1 {
  return typeof value === "string" && (SUBJECT_KINDS as readonly string[]).includes(value);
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

function readSubjectRef(input: unknown): HookSubjectRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const kind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!isSubjectKind(kind) || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateHookEventEnvelopeCoreV1(
  input: unknown,
): HookEventEnvelopeCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (root.get("schemaVersion") !== 1) return invalid();
    const eventRef = readExactRef(root.get("eventRef"), EVENT_KIND);
    if (!eventRef) return invalid();
    const type = root.get("type");
    if (typeof type !== "string") return invalid();
    if (!isP0Event(type)) return unsupported();
    const subjectRef = readSubjectRef(root.get("subjectRef"));
    const deadlineAt = root.get("deadlineAt");
    if (!subjectRef || !isIdentityString(deadlineAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        eventRef,
        type,
        subjectRef,
        deadlineAt,
      }),
    });
  } catch {
    return invalid();
  }
}
