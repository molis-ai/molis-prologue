import {
  validateDeliveryMutationReceiptCoreV1,
  type DeliveryMutationReceiptCoreResultV1,
} from "./mutation-receipt.js";
import {
  validateDeliverySnapshotTimedV1,
  type DeliverySnapshotTimedResultV1,
  type DeliverySnapshotTimedV1,
} from "./snapshot-timed.js";

export type DeliveryMutationReceiptTimedV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshot: DeliverySnapshotTimedV1;
  readonly replayed: boolean;
}>;

export type DeliveryMutationReceiptTimedErrorCodeV1 =
  | Extract<DeliverySnapshotTimedResultV1, { readonly status: "error" }>["code"]
  | Extract<DeliveryMutationReceiptCoreResultV1, { readonly status: "error" }>["code"];

export type DeliveryMutationReceiptTimedResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryMutationReceiptTimedV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryMutationReceiptTimedErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "snapshot", "replayed"] as const);
const FORBIDDEN = Object.freeze([
  "commandFingerprint",
  "beforeRevision",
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

function invalid(): DeliveryMutationReceiptTimedResultV1 {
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

function envelopeDraftSubset(seal: DeliverySnapshotTimedV1["envelope"]): unknown {
  if (seal.kind === "inject_items") {
    return Object.freeze({
      schemaVersion: seal.schemaVersion,
      deliveryRef: seal.deliveryRef,
      owner: seal.owner,
      source: seal.source,
      recipient: seal.recipient,
      correlationId: seal.correlationId,
      kind: "inject_items" as const,
      injectedItems: seal.injectedItems,
    });
  }
  return Object.freeze({
    schemaVersion: seal.schemaVersion,
    deliveryRef: seal.deliveryRef,
    owner: seal.owner,
    source: seal.source,
    recipient: seal.recipient,
    correlationId: seal.correlationId,
    kind: seal.kind,
    body: seal.body,
  });
}

export function validateDeliveryMutationReceiptTimedV1(
  input: unknown,
): DeliveryMutationReceiptTimedResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const span = validateDeliverySnapshotTimedV1(root.get("snapshot"));
    if (span.status === "error") return span;
    const mutation = validateDeliveryMutationReceiptCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        snapshot: Object.freeze({
          envelope: envelopeDraftSubset(span.value.envelope),
          state: span.value.state,
          revision: span.value.revision,
        }),
        replayed: root.get("replayed"),
      }),
    );
    if (mutation.status === "error") return mutation;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: mutation.value.schemaVersion,
        snapshot: span.value,
        replayed: mutation.value.replayed,
      }),
    });
  } catch {
    return invalid();
  }
}
