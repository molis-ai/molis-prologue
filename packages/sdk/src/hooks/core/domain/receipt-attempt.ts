import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateHookReceiptCoreV1,
  type HookReceiptCoreResultV1,
  type HookReceiptCoreV1,
} from "./receipt-core.js";

export type HookReceiptAttemptV1 = Readonly<{
  readonly schemaVersion: HookReceiptCoreV1["schemaVersion"];
  readonly ref: HookReceiptCoreV1["ref"];
  readonly hookRef: HookReceiptCoreV1["hookRef"];
  readonly sourceEventRef: HookReceiptCoreV1["sourceEventRef"];
  readonly state: HookReceiptCoreV1["state"];
  readonly replayed: HookReceiptCoreV1["replayed"];
  readonly handlerAttemptRef: ExactRef<"attempt">;
}>;

export type HookReceiptAttemptResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookReceiptAttemptV1 }>
  | Extract<HookReceiptCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "ref",
  "hookRef",
  "sourceEventRef",
  "state",
  "replayed",
  "handlerAttemptRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "deliveryKey",
  "outcome",
  "errorCode",
  "effectRef",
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
const ATTEMPT_KIND = "attempt";

function invalid(): HookReceiptAttemptResultV1 {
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

export function validateHookReceiptAttemptV1(input: unknown): HookReceiptAttemptResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 7) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const receipt = validateHookReceiptCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        ref: root.get("ref"),
        hookRef: root.get("hookRef"),
        sourceEventRef: root.get("sourceEventRef"),
        state: root.get("state"),
        replayed: root.get("replayed"),
      }),
    );
    if (receipt.status === "error") return receipt;
    const handlerAttemptRef = readExactRef(root.get("handlerAttemptRef"), ATTEMPT_KIND);
    if (!handlerAttemptRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: receipt.value.schemaVersion,
        ref: receipt.value.ref,
        hookRef: receipt.value.hookRef,
        sourceEventRef: receipt.value.sourceEventRef,
        state: receipt.value.state,
        replayed: receipt.value.replayed,
        handlerAttemptRef,
      }),
    });
  } catch {
    return invalid();
  }
}
