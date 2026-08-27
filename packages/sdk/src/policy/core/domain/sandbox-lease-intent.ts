import { decodeExactRefV1 } from "../../../kernel/core/index.js";
import type { ExactRef } from "../../../kernel/identity.js";

export type RevokeSandboxLeaseInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"sandbox-lease">;
  readonly idempotencyKey: string;
}>;

export type AssertSandboxBindingV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
}>;

export type SandboxLeaseIntentResultV1<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: "SANDBOX_INPUT_INVALID" }>;

export const SANDBOX_EFFECT_REVISION_MIN = 1;
export const SANDBOX_EFFECT_REVISION_MAX = 2147483647;

const REVOKE_KEYS = Object.freeze(["schemaVersion", "ref", "idempotencyKey"] as const);
const ASSERT_KEYS = Object.freeze([
  "schemaVersion",
  "policyReceiptRef",
  "effectRef",
  "effectRevision",
  "dispatchFenceRef",
] as const);
const FORBIDDEN = Object.freeze([
  "executorRef",
  "expectedCapabilityDigest",
  "canonicalInputHash",
  "targetFingerprint",
  "capability",
  "lease",
  "path",
  "origin",
  "execute",
  "fetch",
  "grant",
  "fencedAt",
  "apply",
  "capabilities",
] as const);
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid<T>(): SandboxLeaseIntentResultV1<T> {
  return Object.freeze({
    status: "error" as const,
    code: "SANDBOX_INPUT_INVALID" as const,
  });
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

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function isEffectRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= SANDBOX_EFFECT_REVISION_MIN &&
    value <= SANDBOX_EFFECT_REVISION_MAX
  );
}

function readRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? decoded.value : undefined;
}

export function compileRevokeSandboxLeaseInputV1(
  input: unknown,
): SandboxLeaseIntentResultV1<RevokeSandboxLeaseInputV1> {
  const root = readClosedOwn(input, REVOKE_KEYS);
  if (!root || root.size !== 3 || root.get("schemaVersion") !== 1) return invalid();
  const ref = readRef(root.get("ref"), "sandbox-lease");
  const idempotencyKey = root.get("idempotencyKey");
  if (!ref || !isIdempotencyKey(idempotencyKey)) return invalid();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      ref,
      idempotencyKey,
    }),
  });
}

export function compileAssertSandboxBindingV1(
  input: unknown,
): SandboxLeaseIntentResultV1<AssertSandboxBindingV1> {
  const root = readClosedOwn(input, ASSERT_KEYS);
  if (!root || root.size !== 5 || root.get("schemaVersion") !== 1) return invalid();
  const policyReceiptRef = readRef(root.get("policyReceiptRef"), "policy-receipt");
  const effectRef = readRef(root.get("effectRef"), "effect");
  const dispatchFenceRef = readRef(root.get("dispatchFenceRef"), "dispatch-fence");
  const effectRevision = root.get("effectRevision");
  if (
    !policyReceiptRef
    || !effectRef
    || !dispatchFenceRef
    || !isEffectRevision(effectRevision)
    || effectRevision !== effectRef.revision
  ) {
    return invalid();
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      policyReceiptRef,
      effectRef,
      effectRevision,
      dispatchFenceRef,
    }),
  });
}
