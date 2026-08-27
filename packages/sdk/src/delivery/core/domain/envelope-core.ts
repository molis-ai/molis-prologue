import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";

import {
  validateDeliveryEndpointV1,
  type DeliveryEndpointErrorCodeV1,
  type DeliveryEndpointV1,
} from "./endpoint.js";

export type DeliveryEnvelopeCoreV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly deliveryRef: ExactRef<"delivery">;
  readonly owner: OwnerScope;
  readonly source: DeliveryEndpointV1;
  readonly recipient: DeliveryEndpointV1;
  readonly correlationId: string;
}>;

export type DeliveryEnvelopeCoreResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEnvelopeCoreV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEndpointErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "deliveryRef",
  "owner",
  "source",
  "recipient",
  "correlationId",
] as const);
const OWNER_KEYS = Object.freeze(["appId", "ownerSubjectId"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "hopCount",
  "createdAt",
  "expiresAt",
  "context",
  "kind",
  "body",
  "injectedItems",
  "replyTo",
  "parentDeliveryRef",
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

function invalid(): DeliveryEnvelopeCoreResultV1 {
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

export function validateDeliveryEnvelopeCoreV1(input: unknown): DeliveryEnvelopeCoreResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 6) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const schemaVersion = root.get("schemaVersion");
    if (schemaVersion !== 1) return invalid();
    const source = validateDeliveryEndpointV1(Object.freeze({ endpoint: root.get("source") }));
    if (source.status === "error") return source;
    const recipient = validateDeliveryEndpointV1(Object.freeze({ endpoint: root.get("recipient") }));
    if (recipient.status === "error") return recipient;
    const deliveryRef = readClosedOwn(root.get("deliveryRef"), REF_KEYS, Object.freeze([]));
    if (!deliveryRef || deliveryRef.size !== 3) return invalid();
    const refKind = deliveryRef.get("kind");
    const refId = deliveryRef.get("id");
    const revision = deliveryRef.get("revision");
    if (refKind !== DELIVERY_KIND || !isExactId(refId) || !isExactRevision(revision)) {
      return invalid();
    }
    const owner = readClosedOwn(root.get("owner"), OWNER_KEYS, Object.freeze([]));
    if (!owner || owner.size !== 2) return invalid();
    const appId = owner.get("appId");
    const ownerSubjectId = owner.get("ownerSubjectId");
    if (!isIdentityString(appId) || !isIdentityString(ownerSubjectId)) return invalid();
    const correlationId = root.get("correlationId");
    if (!isIdentityString(correlationId)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        deliveryRef: Object.freeze({
          kind: DELIVERY_KIND,
          id: refId,
          revision,
        }),
        owner: Object.freeze({
          appId,
          ownerSubjectId,
        }),
        source: source.value,
        recipient: recipient.value,
        correlationId,
      }),
    });
  } catch {
    return invalid();
  }
}
