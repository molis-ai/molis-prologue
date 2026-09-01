export type DeliveryTransitionStateV1 =
  | "queued"
  | "dispatching"
  | "delivered"
  | "accepted"
  | "rejected"
  | "responded"
  | "expired"
  | "cancelled"
  | "reconciliation_required";

export type DeliveryTransitionKindV1 =
  | "notify"
  | "request"
  | "response"
  | "handoff"
  | "status"
  | "cancel_request"
  | "inject_items";

export type DeliveryTransitionV1 = Readonly<{
  readonly from: DeliveryTransitionStateV1;
  readonly to: DeliveryTransitionStateV1;
  readonly kind: DeliveryTransitionKindV1;
}>;

export type DeliveryTransitionErrorCodeV1 = "DELIVERY_INVALID" | "DELIVERY_TRANSITION_INVALID";

export type DeliveryTransitionResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliveryTransitionV1 }>
  | Readonly<{ readonly status: "error"; readonly code: DeliveryTransitionErrorCodeV1 }>;

const STATES = Object.freeze([
  "queued",
  "dispatching",
  "delivered",
  "accepted",
  "rejected",
  "responded",
  "expired",
  "cancelled",
  "reconciliation_required",
] as const);
const KINDS = Object.freeze([
  "notify",
  "request",
  "response",
  "handoff",
  "status",
  "cancel_request",
  "inject_items",
] as const);
const ACCEPT_KINDS = Object.freeze(["request", "handoff"] as const);
const ROOT_KEYS = Object.freeze(["from", "to", "kind"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "hopCount",
  "createdAt",
  "expiresAt",
  "owner",
  "callback",
  "execute",
  "grant",
] as const);
const EDGES = Object.freeze(
  new Set<string>([
    "queued\0dispatching",
    "queued\0cancelled",
    "queued\0expired",
    "dispatching\0delivered",
    "dispatching\0rejected",
    "dispatching\0cancelled",
    "dispatching\0reconciliation_required",
    "delivered\0accepted",
    "delivered\0rejected",
    "delivered\0cancelled",
    "delivered\0expired",
    "accepted\0responded",
    "accepted\0rejected",
    "accepted\0cancelled",
    "accepted\0expired",
  ]),
);

function invalid(): DeliveryTransitionResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_INVALID" as const });
}

function illegal(): DeliveryTransitionResultV1 {
  return Object.freeze({ status: "error" as const, code: "DELIVERY_TRANSITION_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isState(value: unknown): value is DeliveryTransitionStateV1 {
  return typeof value === "string" && (STATES as readonly string[]).includes(value);
}

function isKind(value: unknown): value is DeliveryTransitionKindV1 {
  return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function isAcceptKind(value: DeliveryTransitionKindV1): boolean {
  return (ACCEPT_KINDS as readonly string[]).includes(value);
}

function needsAcceptKind(state: DeliveryTransitionStateV1): boolean {
  return state === "accepted" || state === "responded";
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

export function classifyDeliveryTransitionV1(input: unknown): DeliveryTransitionResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const from = root.get("from");
    const to = root.get("to");
    const kind = root.get("kind");
    if (!isState(from) || !isState(to) || !isKind(kind)) return invalid();
    if ((needsAcceptKind(from) || needsAcceptKind(to)) && !isAcceptKind(kind)) return illegal();
    if (!EDGES.has(`${from}\0${to}`)) return illegal();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({ from, to, kind }),
    });
  } catch {
    return invalid();
  }
}
