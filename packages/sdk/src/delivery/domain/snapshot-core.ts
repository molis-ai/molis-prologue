import {
  validateDeliveryEnvelopeDraftV1,
  type DeliveryEnvelopeDraftErrorCodeV1,
  type DeliveryEnvelopeDraftV1,
} from "./envelope-draft.js";

export type DeliverySnapshotStateV1 =
  | "queued"
  | "dispatching"
  | "delivered"
  | "accepted"
  | "rejected"
  | "responded"
  | "expired"
  | "cancelled"
  | "reconciliation_required";

export type DeliverySnapshotCoreV1 = Readonly<{
  readonly envelope: DeliveryEnvelopeDraftV1;
  readonly state: DeliverySnapshotStateV1;
  readonly revision: number;
}>;

export type DeliverySnapshotCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliverySnapshotCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEnvelopeDraftErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["envelope", "state", "revision"] as const);
const STATES = Object.freeze([
  "queued",
  "dispatching",
  "delivered",
  "accepted",
  "rejected",
  "responded",
  "expired",
  "cancelled",
  "reconciliation_required",
] as const);
const FORBIDDEN = Object.freeze([
  "dispatchAttempt",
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
const REVISION_MAX = 2147483647;

function invalid(): DeliverySnapshotCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is DeliverySnapshotStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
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

export function validateDeliverySnapshotCoreV1(input: unknown): DeliverySnapshotCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const envelope = validateDeliveryEnvelopeDraftV1(root.get("envelope"));
    if (envelope.status === "error") return envelope;
    const state = root.get("state");
    const revision = root.get("revision");
    if (!isState(state) || !isExactRevision(revision)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        envelope: envelope.value,
        state,
        revision,
      }),
    });
  } catch {
    return invalid();
  }
}
