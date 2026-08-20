import {
  validateDeliverySnapshotCoreV1,
  type DeliverySnapshotCoreResultV1,
  type DeliverySnapshotCoreV1,
} from "./snapshot-core.js";

export type DeliveryMutationReceiptCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshot: DeliverySnapshotCoreV1;
  readonly replayed: boolean;
}>;

export type DeliveryMutationReceiptCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryMutationReceiptCoreV1 }>
  | Extract<DeliverySnapshotCoreResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "snapshot", "replayed"] as const);
const SNAPSHOT_KEYS = Object.freeze(["envelope", "state", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "commandFingerprint",
  "beforeRevision",
  "eventRefs",
  "dispatchAttempt",
  "terminalReceiptRef",
  "hopCount",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const SNAPSHOT_FORBIDDEN = Object.freeze([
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

function invalid(): DeliveryMutationReceiptCoreResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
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

export function validateDeliveryMutationReceiptCoreV1(
  input: unknown,
): DeliveryMutationReceiptCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const schemaVersion = root.get("schemaVersion");
    if (schemaVersion !== 1) return invalid();
    const nested = readClosedOwn(root.get("snapshot"), SNAPSHOT_KEYS, SNAPSHOT_FORBIDDEN);
    if (!nested || nested.size !== 3) return invalid();
    for (const key of SNAPSHOT_KEYS) {
      if (!nested.has(key)) return invalid();
    }
    const snapshot = validateDeliverySnapshotCoreV1(
      Object.freeze({
        envelope: nested.get("envelope"),
        state: nested.get("state"),
        revision: nested.get("revision"),
      }),
    );
    if (snapshot.status === "error") return snapshot;
    const replayed = root.get("replayed");
    if (typeof replayed !== "boolean") return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshot: snapshot.value,
        replayed,
      }),
    });
  } catch {
    return invalid();
  }
}
