import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateHookEventEnvelopeSessionV1,
  type HookEventEnvelopeSessionResultV1,
  type HookEventEnvelopeSessionV1,
} from "./event-envelope-session.js";

export type HookEventEnvelopeRunV1 = Readonly<{
  readonly schemaVersion: HookEventEnvelopeSessionV1["schemaVersion"];
  readonly eventRef: HookEventEnvelopeSessionV1["eventRef"];
  readonly type: HookEventEnvelopeSessionV1["type"];
  readonly subjectRef: HookEventEnvelopeSessionV1["subjectRef"];
  readonly deadlineAt: HookEventEnvelopeSessionV1["deadlineAt"];
  readonly sessionRef: HookEventEnvelopeSessionV1["sessionRef"];
  readonly runRef: ExactRef<"agent-run">;
}>;

export type HookEventEnvelopeRunResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookEventEnvelopeRunV1 }>
  | Extract<HookEventEnvelopeSessionResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "eventRef",
  "type",
  "subjectRef",
  "deadlineAt",
  "sessionRef",
  "runRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RUN_KIND = "agent-run";

function invalid(): HookEventEnvelopeRunResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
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

export function validateHookEventEnvelopeRunV1(input: unknown): HookEventEnvelopeRunResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const session = validateHookEventEnvelopeSessionV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        eventRef: root.get("eventRef"),
        type: root.get("type"),
        subjectRef: root.get("subjectRef"),
        deadlineAt: root.get("deadlineAt"),
        sessionRef: root.get("sessionRef"),
      }),
    );
    if (session.status === "error") return session;
    const runRef = readExactRef(root.get("runRef"), RUN_KIND);
    if (!runRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: session.value.schemaVersion,
        eventRef: session.value.eventRef,
        type: session.value.type,
        subjectRef: session.value.subjectRef,
        deadlineAt: session.value.deadlineAt,
        sessionRef: session.value.sessionRef,
        runRef,
      }),
    });
  } catch {
    return invalid();
  }
}
