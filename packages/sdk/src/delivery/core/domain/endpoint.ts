import type { ExactRef } from "../../../kernel/identity.js";

export type DeliveryEndpointV1 =
  | Readonly<{ readonly kind: "session"; readonly ref: ExactRef<"session"> }>
  | Readonly<{
      readonly kind: "agent-run";
      readonly ref: ExactRef<"agent-run">;
      readonly sessionRef: ExactRef<"session">;
    }>;

export type DeliveryEndpointErrorCodeV1 = "DELIVERY_INVALID" | "DELIVERY_REF_INVALID";

export type DeliveryEndpointResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryEndpointV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryEndpointErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["endpoint"] as const);
const SESSION_KEYS = Object.freeze(["kind", "ref"] as const);
const RUN_KEYS = Object.freeze(["kind", "ref", "sessionRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "owner",
  "appId",
  "hopCount",
  "fingerprint",
  "callback",
  "execute",
  "grant",
  "path",
  "createdAt",
] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): DeliveryEndpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function refInvalid(): DeliveryEndpointResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_REF_INVALID" as const });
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
    utf8Length(value) <= 256 &&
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

function readExactRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== expectedKind || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: expectedKind, id, revision });
}

export function validateDeliveryEndpointV1(input: unknown): DeliveryEndpointResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1 || !root.has("endpoint")) return invalid();
    const raw = root.get("endpoint");
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return invalid();
    const kindDescriptor = Object.getOwnPropertyDescriptor(raw, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true
    ) {
      return invalid();
    }
    const kind = kindDescriptor.value;
    if (kind === "session") {
      const endpoint = readClosedOwn(raw, SESSION_KEYS);
      if (!endpoint || endpoint.size !== 2) return invalid();
      const ref = readExactRef(endpoint.get("ref"), "session");
      if (!ref) return refInvalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind: "session" as const, ref }),
      });
    }
    if (kind === "agent-run") {
      const endpoint = readClosedOwn(raw, RUN_KEYS);
      if (!endpoint || endpoint.size !== 3) return invalid();
      const ref = readExactRef(endpoint.get("ref"), "agent-run");
      if (!ref) return refInvalid();
      const sessionRef = readExactRef(endpoint.get("sessionRef"), "session");
      if (!sessionRef) return refInvalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({ kind: "agent-run" as const, ref, sessionRef }),
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}
