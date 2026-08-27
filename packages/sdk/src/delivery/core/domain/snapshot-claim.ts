import type { ExactRef } from "../../../kernel/identity.js";
import {
  validateDeliverySnapshotAttemptV1,
  type DeliverySnapshotAttemptResultV1,
  type DeliverySnapshotAttemptV1,
} from "./snapshot-attempt.js";

export type DeliverySnapshotClaimV1 = Readonly<{
  readonly envelope: DeliverySnapshotAttemptV1["envelope"];
  readonly state: DeliverySnapshotAttemptV1["state"];
  readonly revision: DeliverySnapshotAttemptV1["revision"];
  readonly dispatchAttempt: DeliverySnapshotAttemptV1["dispatchAttempt"];
  readonly terminalReceiptRef: ExactRef<"delivery-receipt">;
}>;

export type DeliverySnapshotClaimResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DeliverySnapshotClaimV1 }>
  | Extract<DeliverySnapshotAttemptResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "envelope",
  "state",
  "revision",
  "dispatchAttempt",
  "terminalReceiptRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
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
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const RECEIPT_KIND = "delivery-receipt";

function invalid(): DeliverySnapshotClaimResultV1 {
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

function readTerminalReceiptRef(input: unknown): ExactRef<"delivery-receipt"> | undefined {
  const values = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!values || values.size !== 3) return undefined;
  const kind = values.get("kind");
  const id = values.get("id");
  const revision = values.get("revision");
  if (kind !== RECEIPT_KIND || !isExactId(id) || !isExactRevision(revision)) return undefined;
  return Object.freeze({ kind: RECEIPT_KIND, id, revision });
}

export function validateDeliverySnapshotClaimV1(
  input: unknown,
): DeliverySnapshotClaimResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 5) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const attempted = validateDeliverySnapshotAttemptV1(
      Object.freeze({
        envelope: root.get("envelope"),
        state: root.get("state"),
        revision: root.get("revision"),
        dispatchAttempt: root.get("dispatchAttempt"),
      }),
    );
    if (attempted.status === "error") return attempted;
    const terminalReceiptRef = readTerminalReceiptRef(root.get("terminalReceiptRef"));
    if (!terminalReceiptRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        envelope: attempted.value.envelope,
        state: attempted.value.state,
        revision: attempted.value.revision,
        dispatchAttempt: attempted.value.dispatchAttempt,
        terminalReceiptRef,
      }),
    });
  } catch {
    return invalid();
  }
}
