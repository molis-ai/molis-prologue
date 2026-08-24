import type { ExactRef } from "../../../kernel/identity.js";

export type SandboxLeaseActiveFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly leaseVersion: "sandbox-lease-v1";
  readonly ref: ExactRef<"sandbox-lease">;
  readonly status: "active";
}>;

export type SandboxLeaseActiveFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: SandboxLeaseActiveFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "SANDBOX_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["schemaVersion", "leaseVersion", "ref", "status"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "rootRef",
  "mode",
  "expectedCapabilityDigest",
  "issuedAtMonotonicMs",
  "expiresAtMonotonicMs",
  "snapshotVersion",
  "queueVersion",
  "path",
  "execute",
  "touch",
  "started",
  "ttlMs",
  "idempotencyKey",
  "grant",
  "durable",
  "queue",
  "lease",
  "bytes",
] as const);
const LEASE_VERSION = "sandbox-lease-v1" as const;
const LEASE_KIND = "sandbox-lease" as const;
const LEASE_ID_PREFIX = "lease:";
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): SandboxLeaseActiveFactResultV1 {
  return Object.freeze({ status: "error" as const, code: "SANDBOX_INPUT_INVALID" as const });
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

function isOwnerId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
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

function readLeaseRef(input: unknown): ExactRef<"sandbox-lease"> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, LEASE_KIND) || !isOwnerId(id) || !id.startsWith(LEASE_ID_PREFIX)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: LEASE_KIND, id, revision: 1 as const });
}

export function validateSandboxLeaseActiveFactV1(input: unknown): SandboxLeaseActiveFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (!Object.is(root.get("leaseVersion"), LEASE_VERSION)) return invalid();
    const ref = readLeaseRef(root.get("ref"));
    if (!ref) return invalid();
    if (!Object.is(root.get("status"), "active")) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        leaseVersion: LEASE_VERSION,
        ref,
        status: "active" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
