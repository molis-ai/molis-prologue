import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateHookEventEnvelopeCallV1,
  type HookEventEnvelopeCallResultV1,
  type HookEventEnvelopeCallV1,
} from "./event-envelope-call.js";

export type HookEventEnvelopeOperationV1 = Readonly<{
  readonly schemaVersion: HookEventEnvelopeCallV1["schemaVersion"];
  readonly eventRef: HookEventEnvelopeCallV1["eventRef"];
  readonly type: HookEventEnvelopeCallV1["type"];
  readonly subjectRef: HookEventEnvelopeCallV1["subjectRef"];
  readonly deadlineAt: HookEventEnvelopeCallV1["deadlineAt"];
  readonly sessionRef: HookEventEnvelopeCallV1["sessionRef"];
  readonly runRef: HookEventEnvelopeCallV1["runRef"];
  readonly turnRef: HookEventEnvelopeCallV1["turnRef"];
  readonly iterationRef: HookEventEnvelopeCallV1["iterationRef"];
  readonly modelCallRef: HookEventEnvelopeCallV1["modelCallRef"];
  readonly operationRef: ExactRef<"operation">;
}>;

export type HookEventEnvelopeOperationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookEventEnvelopeOperationV1 }>
  | Extract<HookEventEnvelopeCallResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "eventRef",
  "type",
  "subjectRef",
  "deadlineAt",
  "sessionRef",
  "runRef",
  "turnRef",
  "iterationRef",
  "modelCallRef",
  "operationRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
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
const OPERATION_KIND = "operation";

function invalid(): HookEventEnvelopeOperationResultV1 {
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

export function validateHookEventEnvelopeOperationV1(
  input: unknown,
): HookEventEnvelopeOperationResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 11) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const call = validateHookEventEnvelopeCallV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        eventRef: root.get("eventRef"),
        type: root.get("type"),
        subjectRef: root.get("subjectRef"),
        deadlineAt: root.get("deadlineAt"),
        sessionRef: root.get("sessionRef"),
        runRef: root.get("runRef"),
        turnRef: root.get("turnRef"),
        iterationRef: root.get("iterationRef"),
        modelCallRef: root.get("modelCallRef"),
      }),
    );
    if (call.status === "error") return call;
    const operationRef = readExactRef(root.get("operationRef"), OPERATION_KIND);
    if (!operationRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: call.value.schemaVersion,
        eventRef: call.value.eventRef,
        type: call.value.type,
        subjectRef: call.value.subjectRef,
        deadlineAt: call.value.deadlineAt,
        sessionRef: call.value.sessionRef,
        runRef: call.value.runRef,
        turnRef: call.value.turnRef,
        iterationRef: call.value.iterationRef,
        modelCallRef: call.value.modelCallRef,
        operationRef,
      }),
    });
  } catch {
    return invalid();
  }
}
