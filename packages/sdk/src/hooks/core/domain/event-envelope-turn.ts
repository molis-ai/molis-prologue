import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateHookEventEnvelopeRunV1,
  type HookEventEnvelopeRunResultV1,
  type HookEventEnvelopeRunV1,
} from "./event-envelope-run.js";

export type HookEventEnvelopeTurnV1 = Readonly<{
  readonly schemaVersion: HookEventEnvelopeRunV1["schemaVersion"];
  readonly eventRef: HookEventEnvelopeRunV1["eventRef"];
  readonly type: HookEventEnvelopeRunV1["type"];
  readonly subjectRef: HookEventEnvelopeRunV1["subjectRef"];
  readonly deadlineAt: HookEventEnvelopeRunV1["deadlineAt"];
  readonly sessionRef: HookEventEnvelopeRunV1["sessionRef"];
  readonly runRef: HookEventEnvelopeRunV1["runRef"];
  readonly turnRef: ExactRef<"turn">;
}>;

export type HookEventEnvelopeTurnResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookEventEnvelopeTurnV1 }>
  | Extract<HookEventEnvelopeRunResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "eventRef",
  "type",
  "subjectRef",
  "deadlineAt",
  "sessionRef",
  "runRef",
  "turnRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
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
const TURN_KIND = "turn";

function invalid(): HookEventEnvelopeTurnResultV1 {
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

export function validateHookEventEnvelopeTurnV1(input: unknown): HookEventEnvelopeTurnResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const run = validateHookEventEnvelopeRunV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        eventRef: root.get("eventRef"),
        type: root.get("type"),
        subjectRef: root.get("subjectRef"),
        deadlineAt: root.get("deadlineAt"),
        sessionRef: root.get("sessionRef"),
        runRef: root.get("runRef"),
      }),
    );
    if (run.status === "error") return run;
    const turnRef = readExactRef(root.get("turnRef"), TURN_KIND);
    if (!turnRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: run.value.schemaVersion,
        eventRef: run.value.eventRef,
        type: run.value.type,
        subjectRef: run.value.subjectRef,
        deadlineAt: run.value.deadlineAt,
        sessionRef: run.value.sessionRef,
        runRef: run.value.runRef,
        turnRef,
      }),
    });
  } catch {
    return invalid();
  }
}
