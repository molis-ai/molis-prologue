import {
  validateDeliverySnapshotTimedV1,
  type DeliverySnapshotTimedResultV1,
  type DeliverySnapshotTimedV1,
} from "./snapshot-timed.js";

export type DeliverySnapshotAttemptV1 = Readonly<{
  readonly envelope: DeliverySnapshotTimedV1["envelope"];
  readonly state: DeliverySnapshotTimedV1["state"];
  readonly revision: DeliverySnapshotTimedV1["revision"];
  readonly dispatchAttempt: number;
}>;

export type DeliverySnapshotAttemptResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliverySnapshotAttemptV1 }>
  | Extract<DeliverySnapshotTimedResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["envelope", "state", "revision", "dispatchAttempt"] as const);
const FORBIDDEN = Object.freeze([
  "terminalReceiptRef",
  "responseRef",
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
const COUNT_MAX = 2147483647;

function invalid(): DeliverySnapshotAttemptResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isDispatchAttempt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= COUNT_MAX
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

export function validateDeliverySnapshotAttemptV1(
  input: unknown,
): DeliverySnapshotAttemptResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const timed = validateDeliverySnapshotTimedV1(
      Object.freeze({
        envelope: root.get("envelope"),
        state: root.get("state"),
        revision: root.get("revision"),
      }),
    );
    if (timed.status === "error") return timed;
    const dispatchAttempt = root.get("dispatchAttempt");
    if (!isDispatchAttempt(dispatchAttempt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        envelope: timed.value.envelope,
        state: timed.value.state,
        revision: timed.value.revision,
        dispatchAttempt,
      }),
    });
  } catch {
    return invalid();
  }
}
