import {
  validateDeliveryEnvelopeJoinV1,
  type DeliveryEnvelopeJoinResultV1,
  type DeliveryEnvelopeJoinV1,
} from "./envelope-join.js";

export type DeliveryEnvelopeContextV1 = Readonly<{
  readonly schemaVersion: DeliveryEnvelopeJoinV1["schemaVersion"];
  readonly deliveryRef: DeliveryEnvelopeJoinV1["deliveryRef"];
  readonly owner: DeliveryEnvelopeJoinV1["owner"];
  readonly source: DeliveryEnvelopeJoinV1["source"];
  readonly recipient: DeliveryEnvelopeJoinV1["recipient"];
  readonly correlationId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly replyTo: DeliveryEnvelopeJoinV1["replyTo"];
  readonly parentDeliveryRef: DeliveryEnvelopeJoinV1["parentDeliveryRef"];
  readonly context: Readonly<{ readonly labels: Readonly<Record<string, string>> }>;
}>;

export type DeliveryEnvelopeContextResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeContextV1 }>
  | Extract<DeliveryEnvelopeJoinResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "createdAt",
  "expiresAt",
  "replyTo",
  "parentDeliveryRef",
  "context",
] as const);
const CONTEXT_KEYS = Object.freeze(["labels"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "kind",
  "body",
  "injectedItems",
  "labels",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([] as const);
const LABEL_MAX = 16;
const KEY_LIMIT = 64;
const VALUE_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): DeliveryEnvelopeContextResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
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

function isBoundedText(value: unknown, min: number, max: number): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= min &&
    utf8Length(value) <= max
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

function readLabels(input: unknown): Readonly<Record<string, string>> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const keys = Reflect.ownKeys(input);
    if (keys.length > LABEL_MAX) return undefined;
    const frozen: Record<string, string> = {};
    for (const key of keys) {
      if (typeof key !== "string" || !isBoundedText(key, 1, KEY_LIMIT)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      if (!isBoundedText(descriptor.value, 1, VALUE_LIMIT)) return undefined;
      frozen[key] = descriptor.value;
    }
    return Object.freeze(frozen);
  } catch {
    return undefined;
  }
}

function readContext(
  input: unknown,
): Readonly<{ readonly labels: Readonly<Record<string, string>> }> | undefined {
  const nested = readClosedOwn(input, CONTEXT_KEYS, EMPTY_FORBIDDEN);
  if (!nested || nested.size !== 1) return undefined;
  const labels = readLabels(nested.get("labels"));
  if (!labels) return undefined;
  return Object.freeze({ labels });
}

export function validateDeliveryEnvelopeContextV1(
  input: unknown,
): DeliveryEnvelopeContextResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 11) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const joined = validateDeliveryEnvelopeJoinV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        deliveryRef: root.get("deliveryRef"),
        owner: root.get("owner"),
        source: root.get("source"),
        recipient: root.get("recipient"),
        correlationId: root.get("correlationId"),
        createdAt: root.get("createdAt"),
        expiresAt: root.get("expiresAt"),
        replyTo: root.get("replyTo"),
        parentDeliveryRef: root.get("parentDeliveryRef"),
      }),
    );
    if (joined.status === "error") return joined;
    const context = readContext(root.get("context"));
    if (!context) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: joined.value.schemaVersion,
        deliveryRef: joined.value.deliveryRef,
        owner: joined.value.owner,
        source: joined.value.source,
        recipient: joined.value.recipient,
        correlationId: joined.value.correlationId,
        createdAt: joined.value.createdAt,
        expiresAt: joined.value.expiresAt,
        replyTo: joined.value.replyTo,
        parentDeliveryRef: joined.value.parentDeliveryRef,
        context,
      }),
    });
  } catch {
    return invalid();
  }
}
