import {
  validatePendingResponseReceiptCoreV1,
  type PendingResponseReceiptCoreResultV1,
  type PendingResponseReceiptCoreV1,
} from "./pending-response-receipt.js";

export type PendingResponseReceiptTimedV1 = Readonly<{
  readonly ref: PendingResponseReceiptCoreV1["ref"];
  readonly pendingRef: PendingResponseReceiptCoreV1["pendingRef"];
  readonly responseRevision: PendingResponseReceiptCoreV1["responseRevision"];
  readonly outcome: PendingResponseReceiptCoreV1["outcome"];
  readonly operationRef: PendingResponseReceiptCoreV1["operationRef"];
  readonly respondedAt: string;
}>;

export type PendingResponseReceiptTimedResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PendingResponseReceiptTimedV1 }>
  | Extract<PendingResponseReceiptCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "ref",
  "pendingRef",
  "responseRevision",
  "outcome",
  "operationRef",
  "respondedAt",
] as const);
const FORBIDDEN = Object.freeze([
  "decision",
  "effectRef",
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
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PendingResponseReceiptTimedResultV1 {
  return Object.freeze({ status: "error" as const, code: "PENDING_INVALID" as const });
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

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

export function validatePendingResponseReceiptTimedV1(
  input: unknown,
): PendingResponseReceiptTimedResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validatePendingResponseReceiptCoreV1(
      Object.freeze({
        ref: root.get("ref"),
        pendingRef: root.get("pendingRef"),
        responseRevision: root.get("responseRevision"),
        outcome: root.get("outcome"),
        operationRef: root.get("operationRef"),
      }),
    );
    if (core.status === "error") return core;
    const respondedAt = root.get("respondedAt");
    if (!isIdentityString(respondedAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        ref: core.value.ref,
        pendingRef: core.value.pendingRef,
        responseRevision: core.value.responseRevision,
        outcome: core.value.outcome,
        operationRef: core.value.operationRef,
        respondedAt,
      }),
    });
  } catch {
    return invalid();
  }
}
