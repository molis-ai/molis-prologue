import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateDeliveryEnvelopeLinkV1,
  type DeliveryEnvelopeLinkResultV1,
  type DeliveryEnvelopeLinkV1,
} from "./envelope-link.js";

export type DeliveryEnvelopeJoinV1 = Readonly<{
  readonly schemaVersion: DeliveryEnvelopeLinkV1["schemaVersion"];
  readonly deliveryRef: DeliveryEnvelopeLinkV1["deliveryRef"];
  readonly owner: DeliveryEnvelopeLinkV1["owner"];
  readonly source: DeliveryEnvelopeLinkV1["source"];
  readonly recipient: DeliveryEnvelopeLinkV1["recipient"];
  readonly correlationId: DeliveryEnvelopeLinkV1["correlationId"];
  readonly createdAt: DeliveryEnvelopeLinkV1["createdAt"];
  readonly expiresAt: DeliveryEnvelopeLinkV1["expiresAt"];
  readonly replyTo: DeliveryEnvelopeLinkV1["replyTo"];
  readonly parentDeliveryRef: ExactRef<"delivery">;
}>;

export type DeliveryEnvelopeJoinResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeJoinV1 }>
  | Extract<DeliveryEnvelopeLinkResultV1, { readonly status: "error" }>;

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
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "kind",
  "body",
  "injectedItems",
  "context",
  "labels",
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

function invalid(): DeliveryEnvelopeJoinResultV1 {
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

function readExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validateDeliveryEnvelopeJoinV1(input: unknown): DeliveryEnvelopeJoinResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 10) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const link = validateDeliveryEnvelopeLinkV1(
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
      }),
    );
    if (link.status === "error") return link;
    const parentDeliveryRef = readExactRef(root.get("parentDeliveryRef"), DELIVERY_KIND);
    if (!parentDeliveryRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: link.value.schemaVersion,
        deliveryRef: link.value.deliveryRef,
        owner: link.value.owner,
        source: link.value.source,
        recipient: link.value.recipient,
        correlationId: link.value.correlationId,
        createdAt: link.value.createdAt,
        expiresAt: link.value.expiresAt,
        replyTo: link.value.replyTo,
        parentDeliveryRef,
      }),
    });
  } catch {
    return invalid();
  }
}
