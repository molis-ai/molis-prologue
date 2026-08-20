import {
  validateDeliveryEnvelopeShapeV1,
  type DeliveryBodyV1,
  type DeliveryEnvelopeShapeErrorCodeV1,
  type DeliveryInjectionItemV1,
  type DeliveryKindV1,
} from "./envelope-shape.js";
import {
  validateDeliveryEnvelopeTtlV1,
  type DeliveryEnvelopeTtlResultV1,
  type DeliveryEnvelopeTtlV1,
} from "./envelope-ttl.js";

export type DeliveryEnvelopeSealV1 = DeliveryEnvelopeTtlV1 &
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

export type DeliveryEnvelopeSealErrorCodeV1 =
  | Extract<DeliveryEnvelopeTtlResultV1, { readonly status: "error" }>["code"]
  | DeliveryEnvelopeShapeErrorCodeV1;

export type DeliveryEnvelopeSealResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeSealV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEnvelopeSealErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "createdAt",
  "expiresAt",
  "kind",
  "body",
  "injectedItems",
] as const);
const TTL_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "createdAt",
  "expiresAt",
] as const);
const REQUIRED_KEYS = Object.freeze([...TTL_KEYS, "kind"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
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

function invalid(): DeliveryEnvelopeSealResultV1 {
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

export function validateDeliveryEnvelopeSealV1(input: unknown): DeliveryEnvelopeSealResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root) return invalid();
    for (const key of REQUIRED_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const ttl = validateDeliveryEnvelopeTtlV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        deliveryRef: root.get("deliveryRef"),
        owner: root.get("owner"),
        source: root.get("source"),
        recipient: root.get("recipient"),
        correlationId: root.get("correlationId"),
        createdAt: root.get("createdAt"),
        expiresAt: root.get("expiresAt"),
      }),
    );
    if (ttl.status === "error") return ttl;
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
          schemaVersion: ttl.value.schemaVersion,
          deliveryRef: ttl.value.deliveryRef,
          owner: ttl.value.owner,
          source: ttl.value.source,
          recipient: ttl.value.recipient,
          correlationId: ttl.value.correlationId,
          createdAt: ttl.value.createdAt,
          expiresAt: ttl.value.expiresAt,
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
        schemaVersion: ttl.value.schemaVersion,
        deliveryRef: ttl.value.deliveryRef,
        owner: ttl.value.owner,
        source: ttl.value.source,
        recipient: ttl.value.recipient,
        correlationId: ttl.value.correlationId,
        createdAt: ttl.value.createdAt,
        expiresAt: ttl.value.expiresAt,
        kind: shape.value.kind,
        body,
      }),
    });
  } catch {
    return invalid();
  }
}
