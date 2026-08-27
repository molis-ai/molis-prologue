import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateDeliveryEnvelopeTtlV1,
  type DeliveryEnvelopeTtlResultV1,
  type DeliveryEnvelopeTtlV1,
} from "./envelope-ttl.js";

export type DeliveryEnvelopeParentV1 = Readonly<{
  readonly schemaVersion: DeliveryEnvelopeTtlV1["schemaVersion"];
  readonly deliveryRef: DeliveryEnvelopeTtlV1["deliveryRef"];
  readonly owner: DeliveryEnvelopeTtlV1["owner"];
  readonly source: DeliveryEnvelopeTtlV1["source"];
  readonly recipient: DeliveryEnvelopeTtlV1["recipient"];
  readonly correlationId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly parentDeliveryRef: ExactRef<"delivery">;
}>;

export type DeliveryEnvelopeParentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeParentV1 }>
  | Extract<DeliveryEnvelopeTtlResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
  "createdAt",
  "expiresAt",
  "parentDeliveryRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "kind",
  "body",
  "injectedItems",
  "context",
  "replyTo",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const DELIVERY_KIND = "delivery";

function invalid(): DeliveryEnvelopeParentResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    ID_PATTERN.test(value)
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

function readParentRef(input: unknown): ExactRef<"delivery"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== DELIVERY_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: DELIVERY_KIND, id, revision });
}

export function validateDeliveryEnvelopeParentV1(input: unknown): DeliveryEnvelopeParentResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 9) return invalid();
    for (const key of ROOT_KEYS) {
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
    const parentDeliveryRef = readParentRef(root.get("parentDeliveryRef"));
    if (!parentDeliveryRef) return invalid();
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
        parentDeliveryRef,
      }),
    });
  } catch {
    return invalid();
  }
}
