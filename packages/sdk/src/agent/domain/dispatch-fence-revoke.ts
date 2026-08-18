import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { DispatchFenceSnapshotV1 } from "./dispatch-fence-intent.js";

export type InspectDispatchFenceInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"dispatch-fence">;
}>;

export type RevokeDispatchFenceInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"dispatch-fence">;
  readonly idempotencyKey: string;
}>;

export type FenceRevokeErrorCodeV1 = "FENCE_INPUT_INVALID" | "FENCE_MISMATCH";

export type InspectDispatchFenceInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: InspectDispatchFenceInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FENCE_INPUT_INVALID" }>;

export type RevokeDispatchFenceInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RevokeDispatchFenceInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FENCE_INPUT_INVALID" }>;

export type RevokeDispatchFenceSnapshotResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: DispatchFenceSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: FenceRevokeErrorCodeV1 }>;

const INSPECT_KEYS = Object.freeze(["schemaVersion", "ref"] as const);
const REVOKE_KEYS = Object.freeze(["schemaVersion", "ref", "idempotencyKey"] as const);
const SNAPSHOT_REVOKE_KEYS = Object.freeze([
  "schemaVersion",
  "snapshot",
  "ref",
  "idempotencyKey",
] as const);
const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "fenceVersion",
  "ref",
  "effectRef",
  "effectRevision",
  "inputHash",
  "status",
] as const);
const FORBIDDEN = Object.freeze([
  "permissionSnapshotHash",
  "identityFingerprint",
  "requestFingerprint",
  "execute",
  "path",
  "origin",
  "fetch",
  "grant",
  "lease",
  "executorRef",
  "fencedAt",
] as const);
const INPUT_HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalidInput(): InspectDispatchFenceInputResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "FENCE_INPUT_INVALID" as const,
  });
}

function invalidRevokeInput(): RevokeDispatchFenceInputResultV1 {
  return invalidInput() as RevokeDispatchFenceInputResultV1;
}

function invalidSnapshot(code: FenceRevokeErrorCodeV1): RevokeDispatchFenceSnapshotResultV1 {
  return Object.freeze({
    status: "error" as const,
    code,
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

function isEffectRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= 2147483647
  );
}

function isInputHash(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && INPUT_HASH_PATTERN.test(value);
}

function isIdempotencyKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= 256 && IDEMPOTENCY_PATTERN.test(value);
}

function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, expectedKind);
  } catch {
    return undefined;
  }
}

function readFenceRef(input: unknown): ExactRef<"dispatch-fence"> | undefined {
  const ref = readRef(input, "dispatch-fence");
  if (!ref || ref.revision !== 1) return undefined;
  return ref;
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readSnapshot(input: unknown): DispatchFenceSnapshotV1 | undefined {
  const root = readClosedOwn(input, SNAPSHOT_KEYS);
  if (!root || root.size !== 7 || root.get("schemaVersion") !== 1) return undefined;
  if (root.get("fenceVersion") !== "dispatch-fence-v1") return undefined;
  const ref = readFenceRef(root.get("ref"));
  const effectRef = readRef(root.get("effectRef"), "effect");
  const effectRevision = root.get("effectRevision");
  const inputHash = root.get("inputHash");
  const status = root.get("status");
  if (
    !ref ||
    !effectRef ||
    !isEffectRevision(effectRevision) ||
    !isInputHash(inputHash) ||
    effectRevision !== effectRef.revision ||
    (status !== "active" && status !== "revoked")
  ) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    fenceVersion: "dispatch-fence-v1" as const,
    ref,
    effectRef,
    effectRevision,
    inputHash,
    status,
  });
}

export function compileInspectDispatchFenceInputV1(
  input: unknown,
): InspectDispatchFenceInputResultV1 {
  const root = readClosedOwn(input, INSPECT_KEYS);
  if (!root || root.size !== 2 || root.get("schemaVersion") !== 1) return invalidInput();
  const ref = readFenceRef(root.get("ref"));
  if (!ref) return invalidInput();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      ref,
    }),
  });
}

export function compileRevokeDispatchFenceInputV1(
  input: unknown,
): RevokeDispatchFenceInputResultV1 {
  const root = readClosedOwn(input, REVOKE_KEYS);
  if (!root || root.size !== 3 || root.get("schemaVersion") !== 1) return invalidRevokeInput();
  const ref = readFenceRef(root.get("ref"));
  const idempotencyKey = root.get("idempotencyKey");
  if (!ref || !isIdempotencyKey(idempotencyKey)) return invalidRevokeInput();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      ref,
      idempotencyKey,
    }),
  });
}

export function revokeDispatchFenceSnapshotV1(
  input: unknown,
): RevokeDispatchFenceSnapshotResultV1 {
  const root = readClosedOwn(input, SNAPSHOT_REVOKE_KEYS);
  if (!root || root.size !== 4 || root.get("schemaVersion") !== 1) {
    return invalidSnapshot("FENCE_INPUT_INVALID");
  }
  const compiled = compileRevokeDispatchFenceInputV1(Object.freeze({
    schemaVersion: 1,
    ref: root.get("ref"),
    idempotencyKey: root.get("idempotencyKey"),
  }));
  if (compiled.status !== "ok") return invalidSnapshot("FENCE_INPUT_INVALID");
  const snapshot = readSnapshot(root.get("snapshot"));
  if (!snapshot) return invalidSnapshot("FENCE_INPUT_INVALID");
  if (!sameRef(snapshot.ref, compiled.value.ref)) return invalidSnapshot("FENCE_MISMATCH");
  if (snapshot.status === "revoked") {
    return Object.freeze({
      status: "ok" as const,
      value: snapshot,
    });
  }
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      fenceVersion: "dispatch-fence-v1" as const,
      ref: snapshot.ref,
      effectRef: snapshot.effectRef,
      effectRevision: snapshot.effectRevision,
      inputHash: snapshot.inputHash,
      status: "revoked" as const,
    }),
  });
}
