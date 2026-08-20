import {
  validateDeliveryEnvelopeTimeV1,
  type DeliveryEnvelopeTimeResultV1,
  type DeliveryEnvelopeTimeV1,
} from "./envelope-time.js";

export type DeliveryEnvelopeTtlV1 = Readonly<{
  readonly schemaVersion: DeliveryEnvelopeTimeV1["schemaVersion"];
  readonly deliveryRef: DeliveryEnvelopeTimeV1["deliveryRef"];
  readonly owner: DeliveryEnvelopeTimeV1["owner"];
  readonly source: DeliveryEnvelopeTimeV1["source"];
  readonly recipient: DeliveryEnvelopeTimeV1["recipient"];
  readonly correlationId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}>;

export type DeliveryEnvelopeTtlResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeTtlV1 }>
  | Extract<DeliveryEnvelopeTimeResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "createdAt",
  "expiresAt",
] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "kind",
  "body",
  "injectedItems",
  "context",
  "replyTo",
  "parentDeliveryRef",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): DeliveryEnvelopeTtlResultV1 {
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

export function validateDeliveryEnvelopeTtlV1(input: unknown): DeliveryEnvelopeTtlResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 8) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const time = validateDeliveryEnvelopeTimeV1(
      Object.freeze({
        schemaVersion: root.get("schemaVersion"),
        deliveryRef: root.get("deliveryRef"),
        owner: root.get("owner"),
        source: root.get("source"),
        recipient: root.get("recipient"),
        correlationId: root.get("correlationId"),
        createdAt: root.get("createdAt"),
      }),
    );
    if (time.status === "error") return time;
    const expiresAt = root.get("expiresAt");
    if (!isIdentityString(expiresAt)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: time.value.schemaVersion,
        deliveryRef: time.value.deliveryRef,
        owner: time.value.owner,
        source: time.value.source,
        recipient: time.value.recipient,
        correlationId: time.value.correlationId,
        createdAt: time.value.createdAt,
        expiresAt,
      }),
    });
  } catch {
    return invalid();
  }
}
