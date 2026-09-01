import {
  validateDeliveryMutationReceiptTimedV1,
  type DeliveryMutationReceiptTimedResultV1,
  type DeliveryMutationReceiptTimedV1,
} from "./mutation-receipt-timed.js";

export type DeliveryMutationReceiptCasV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshot: DeliveryMutationReceiptTimedV1["snapshot"];
  readonly replayed: boolean;
  readonly beforeRevision: number;
}>;

export type DeliveryMutationReceiptCasResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryMutationReceiptCasV1 }>
  | Extract<DeliveryMutationReceiptTimedResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "snapshot", "replayed", "beforeRevision"] as const);
const FORBIDDEN = Object.freeze([
  "commandFingerprint",
  "eventRefs",
  "dispatchAttempt",
  "terminalReceiptRef",
  "hopCount",
  "createdAt",
  "context",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const REVISION_MAX = 2147483647;

function invalid(): DeliveryMutationReceiptCasResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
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

export function validateDeliveryMutationReceiptCasV1(
  input: unknown,
): DeliveryMutationReceiptCasResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const apply = validateDeliveryMutationReceiptTimedV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        snapshot: root.get("snapshot"),
        replayed: root.get("replayed"),
      }),
    );
    if (apply.status === "error") return apply;
    const beforeRevision = root.get("beforeRevision");
    if (!isExactRevision(beforeRevision)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: apply.value.schemaVersion,
        snapshot: apply.value.snapshot,
        replayed: apply.value.replayed,
        beforeRevision,
      }),
    });
  } catch {
    return invalid();
  }
}
