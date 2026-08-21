import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type PendingResponseReceiptOutcomeV1 = "accepted" | "rejected" | "deferred";

export type PendingResponseReceiptCoreV1 = Readonly<{
  readonly ref: ExactRef<"pending-response-receipt">;
  readonly pendingRef: ExactRef<"pending">;
  readonly responseRevision: number;
  readonly outcome: PendingResponseReceiptOutcomeV1;
  readonly operationRef: ExactRef<"operation">;
}>;

export type PendingResponseReceiptCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PendingResponseReceiptCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PENDING_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "pendingRef",
  "responseRevision",
  "outcome",
  "operationRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "decision",
  "effectRef",
  "respondedAt",
  "fingerprint",
  "grantRef",
  "denialRef",
  "adjustedEffectRef",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const OUTCOMES = Object.freeze(["accepted", "rejected", "deferred"] as const);
const REVISION_MAX = 2147483647;
const RECEIPT_KIND = "pending-response-receipt";
const PENDING_KIND = "pending";
const OPERATION_KIND = "operation";

function invalid(): PendingResponseReceiptCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

function isOutcome(value: unknown): value is PendingResponseReceiptOutcomeV1 {
  return typeof value === "string" && (OUTCOMES as readonly string[]).includes(value);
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
  const closed = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!closed || closed.size !== 3) return undefined;
  try {
    return validateExactRef(
      Object.freeze({
        kind: closed.get("kind"),
        id: closed.get("id"),
        revision: closed.get("revision"),
      }),
      kind,
    );
  } catch {
    return undefined;
  }
}

export function validatePendingResponseReceiptCoreV1(
  input: unknown,
): PendingResponseReceiptCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const ref = readExactRef(root.get("ref"), RECEIPT_KIND);
    const pendingRef = readExactRef(root.get("pendingRef"), PENDING_KIND);
    const operationRef = readExactRef(root.get("operationRef"), OPERATION_KIND);
    const responseRevision = root.get("responseRevision");
    const outcome = root.get("outcome");
    if (
      !ref ||
      !pendingRef ||
      !operationRef ||
      !isExactRevision(responseRevision) ||
      !isOutcome(outcome)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref,
        pendingRef,
        responseRevision,
        outcome,
        operationRef,
      }),
    });
  } catch {
    return invalid();
  }
}
