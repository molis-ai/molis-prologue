import {
  validateDeliveryEnvelopeSealV1,
  type DeliveryEnvelopeSealResultV1,
  type DeliveryEnvelopeSealV1,
} from "./envelope-seal.js";
import {
  validateDeliverySnapshotCoreV1,
  type DeliverySnapshotCoreResultV1,
  type DeliverySnapshotStateV1,
} from "./snapshot-core.js";

export type DeliverySnapshotTimedV1 = Readonly<{
  readonly envelope: DeliveryEnvelopeSealV1;
  readonly state: DeliverySnapshotStateV1;
  readonly revision: number;
}>;

export type DeliverySnapshotTimedErrorCodeV1 =
  | Extract<DeliveryEnvelopeSealResultV1, { readonly status: "error" }>["code"]
  | Extract<DeliverySnapshotCoreResultV1, { readonly status: "error" }>["code"];

export type DeliverySnapshotTimedResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliverySnapshotTimedV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliverySnapshotTimedErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["envelope", "state", "revision"] as const);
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

function invalid(): DeliverySnapshotTimedResultV1 {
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

function envelopeDraftSubset(seal: DeliveryEnvelopeSealV1): unknown {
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

export function validateDeliverySnapshotTimedV1(input: unknown): DeliverySnapshotTimedResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 3) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const seal = validateDeliveryEnvelopeSealV1(root.get("envelope"));
    if (seal.status === "error") return seal;
    const snapshot = validateDeliverySnapshotCoreV1(
      Object.freeze({
        envelope: envelopeDraftSubset(seal.value),
        state: root.get("state"),
        revision: root.get("revision"),
      }),
    );
    if (snapshot.status === "error") return snapshot;
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        envelope: seal.value,
        state: snapshot.value.state,
        revision: snapshot.value.revision,
      }),
    });
  } catch {
    return invalid();
  }
}
