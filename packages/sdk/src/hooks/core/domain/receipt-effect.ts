import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateHookReceiptAttemptV1,
  type HookReceiptAttemptResultV1,
  type HookReceiptAttemptV1,
} from "./receipt-attempt.js";

export type HookReceiptEffectV1 = Readonly<{
  readonly schemaVersion: HookReceiptAttemptV1["schemaVersion"];
  readonly ref: HookReceiptAttemptV1["ref"];
  readonly hookRef: HookReceiptAttemptV1["hookRef"];
  readonly sourceEventRef: HookReceiptAttemptV1["sourceEventRef"];
  readonly state: HookReceiptAttemptV1["state"];
  readonly replayed: HookReceiptAttemptV1["replayed"];
  readonly handlerAttemptRef: HookReceiptAttemptV1["handlerAttemptRef"];
  readonly effectRef: ExactRef<"effect">;
}>;

export type HookReceiptEffectResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookReceiptEffectV1 }>
  | Extract<HookReceiptAttemptResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "hookRef",
  "sourceEventRef",
  "state",
  "replayed",
  "handlerAttemptRef",
  "effectRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
  "outcome",
  "errorCode",
  "timeoutMs",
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
const EFFECT_KIND = "effect";

function invalid(): HookReceiptEffectResultV1 {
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

export function validateHookReceiptEffectV1(input: unknown): HookReceiptEffectResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const attempted = validateHookReceiptAttemptV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        hookRef: root.get("hookRef"),
        sourceEventRef: root.get("sourceEventRef"),
        state: root.get("state"),
        replayed: root.get("replayed"),
        handlerAttemptRef: root.get("handlerAttemptRef"),
      }),
    );
    if (attempted.status === "error") return attempted;
    const effectRef = readExactRef(root.get("effectRef"), EFFECT_KIND);
    if (!effectRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: attempted.value.schemaVersion,
        ref: attempted.value.ref,
        hookRef: attempted.value.hookRef,
        sourceEventRef: attempted.value.sourceEventRef,
        state: attempted.value.state,
        replayed: attempted.value.replayed,
        handlerAttemptRef: attempted.value.handlerAttemptRef,
        effectRef,
      }),
    });
  } catch {
    return invalid();
  }
}
