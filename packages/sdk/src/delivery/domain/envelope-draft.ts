import {
  validateDeliveryEnvelopeCoreV1,
  type DeliveryEnvelopeCoreV1,
} from "./envelope-core.js";
import {
  validateDeliveryEnvelopeShapeV1,
  type DeliveryBodyV1,
  type DeliveryEnvelopeShapeErrorCodeV1,
  type DeliveryInjectionItemV1,
  type DeliveryKindV1,
} from "./envelope-shape.js";

export type DeliveryEnvelopeDraftV1 = DeliveryEnvelopeCoreV1 &
  (
    | Readonly<{
        readonly kind: Exclude<DeliveryKindV1, "inject_items">;
        readonly body: DeliveryBodyV1;
      }>
    | Readonly<{
        readonly kind: "inject_items";
        readonly injectedItems: readonly DeliveryInjectionItemV1[];
      }>
  );

export type DeliveryEnvelopeDraftErrorCodeV1 =
  | "DELIVERY_INVALID"
  | "DELIVERY_REF_INVALID"
  | DeliveryEnvelopeShapeErrorCodeV1;

export type DeliveryEnvelopeDraftResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeDraftV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEnvelopeDraftErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "kind",
  "body",
  "injectedItems",
] as const);
const CORE_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
] as const);
const REQUIRED_KEYS = Object.freeze([...CORE_KEYS, "kind"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "createdAt",
  "expiresAt",
  "context",
  "labels",
  "replyTo",
  "parentDeliveryRef",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);

function invalid(): DeliveryEnvelopeDraftResultV1 {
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

export function validateDeliveryEnvelopeDraftV1(input: unknown): DeliveryEnvelopeDraftResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    for (const key of REQUIRED_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const core = validateDeliveryEnvelopeCoreV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        deliveryRef: root.get("deliveryRef"),
        owner: root.get("owner"),
        source: root.get("source"),
        recipient: root.get("recipient"),
        correlationId: root.get("correlationId"),
      }),
    );
    if (core.status === "error") return core;
    const shapeInput: {
      kind: unknown;
      body?: unknown;
      injectedItems?: unknown;
    } = { kind: root.get("kind") };
    if (root.has("body")) shapeInput.body = root.get("body");
    if (root.has("injectedItems")) shapeInput.injectedItems = root.get("injectedItems");
    const shape = validateDeliveryEnvelopeShapeV1(Object.freeze(shapeInput));
    if (shape.status === "error") return shape;
    if (shape.value.kind === "inject_items") {
      const injectedItems = shape.value.injectedItems;
      if (injectedItems === undefined) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          schemaVersion: core.value.schemaVersion,
          deliveryRef: core.value.deliveryRef,
          owner: core.value.owner,
          source: core.value.source,
          recipient: core.value.recipient,
          correlationId: core.value.correlationId,
          kind: "inject_items" as const,
          injectedItems,
        }),
      });
    }
    const body = shape.value.body;
    if (body === undefined) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: core.value.schemaVersion,
        deliveryRef: core.value.deliveryRef,
        owner: core.value.owner,
        source: core.value.source,
        recipient: core.value.recipient,
        correlationId: core.value.correlationId,
        kind: shape.value.kind,
        body,
      }),
    });
  } catch {
    return invalid();
  }
}
