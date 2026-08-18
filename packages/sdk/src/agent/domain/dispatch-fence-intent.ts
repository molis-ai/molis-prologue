import { validateExactRef } from "../../kernel/admin/exact-ref.js";
import type { ExactRef } from "../../kernel/identity.js";

export type IssueDispatchFenceIntentV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly inputHash: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type DispatchFenceStatusV1 = "active" | "revoked";

export type DispatchFenceSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly fenceVersion: "dispatch-fence-v1";
  readonly ref: ExactRef<"dispatch-fence">;
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly inputHash: `sha256:${string}`;
  readonly status: DispatchFenceStatusV1;
}>;

export type FenceDomainErrorCodeV1 =
  | "FENCE_INPUT_INVALID"
  | "FENCE_REVOKED"
  | "FENCE_MISMATCH";

export type IssueDispatchFenceIntentResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: IssueDispatchFenceIntentV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "FENCE_INPUT_INVALID" }>;

export type AssertDispatchFenceActiveResultV1 =
  | Readonly<{ readonly status: "ok" }>
  | Readonly<{ readonly status: "error"; readonly code: FenceDomainErrorCodeV1 }>;

export const FENCE_EFFECT_REVISION_MIN = 1;
export const FENCE_EFFECT_REVISION_MAX = 2147483647;

const ISSUE_KEYS = Object.freeze([
  "schemaVersion",
  "effectRef",
  "effectRevision",
  "inputHash",
  "idempotencyKey",
] as const);
const ASSERT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshot",
  "effectRef",
  "effectRevision",
  "inputHash",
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

function invalidIssue(): IssueDispatchFenceIntentResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "FENCE_INPUT_INVALID" as const,
  });
}

function invalidAssert(code: FenceDomainErrorCodeV1): AssertDispatchFenceActiveResultV1 {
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
    value >= FENCE_EFFECT_REVISION_MIN &&
    value <= FENCE_EFFECT_REVISION_MAX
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

function isFenceStatus(value: unknown): value is DispatchFenceStatusV1 {
  return value === "active" || value === "revoked";
}

function readRef<K extends string>(input: unknown, expectedKind: K): ExactRef<K> | undefined {
  try {
    return validateExactRef(input, expectedKind);
  } catch {
    return undefined;
  }
}

function sameRef<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function readTriple(source: ReadonlyMap<string, unknown>): Readonly<{
  readonly effectRef: ExactRef<"effect">;
  readonly effectRevision: number;
  readonly inputHash: `sha256:${string}`;
}> | undefined {
  const effectRef = readRef(source.get("effectRef"), "effect");
  const effectRevision = source.get("effectRevision");
  const inputHash = source.get("inputHash");
  if (
    !effectRef ||
    !isEffectRevision(effectRevision) ||
    !isInputHash(inputHash) ||
    effectRevision !== effectRef.revision
  ) {
    return undefined;
  }
  return Object.freeze({ effectRef, effectRevision, inputHash });
}

export function compileIssueDispatchFenceIntentV1(
  input: unknown,
): IssueDispatchFenceIntentResultV1 {
  const root = readClosedOwn(input, ISSUE_KEYS);
  if (!root || root.size !== 5 || root.get("schemaVersion") !== 1) return invalidIssue();
  const triple = readTriple(root);
  const idempotencyKey = root.get("idempotencyKey");
  if (!triple || !isIdempotencyKey(idempotencyKey)) return invalidIssue();
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({
      schemaVersion: 1 as const,
      effectRef: triple.effectRef,
      effectRevision: triple.effectRevision,
      inputHash: triple.inputHash,
      idempotencyKey,
    }),
  });
}

function readSnapshot(input: unknown): DispatchFenceSnapshotV1 | undefined {
  const root = readClosedOwn(input, SNAPSHOT_KEYS);
  if (!root || root.size !== 7 || root.get("schemaVersion") !== 1) return undefined;
  if (root.get("fenceVersion") !== "dispatch-fence-v1") return undefined;
  const ref = readRef(root.get("ref"), "dispatch-fence");
  const triple = readTriple(root);
  const status = root.get("status");
  if (!ref || !triple || !isFenceStatus(status)) return undefined;
  return Object.freeze({
    schemaVersion: 1 as const,
    fenceVersion: "dispatch-fence-v1" as const,
    ref,
    effectRef: triple.effectRef,
    effectRevision: triple.effectRevision,
    inputHash: triple.inputHash,
    status,
  });
}

export function assertDispatchFenceActiveV1(
  input: unknown,
): AssertDispatchFenceActiveResultV1 {
  const root = readClosedOwn(input, ASSERT_KEYS);
  if (!root || root.size !== 5 || root.get("schemaVersion") !== 1) {
    return invalidAssert("FENCE_INPUT_INVALID");
  }
  const snapshot = readSnapshot(root.get("snapshot"));
  const expected = readTriple(root);
  if (!snapshot || !expected) return invalidAssert("FENCE_INPUT_INVALID");
  if (snapshot.status === "revoked") return invalidAssert("FENCE_REVOKED");
  if (
    !sameRef(snapshot.effectRef, expected.effectRef) ||
    snapshot.effectRevision !== expected.effectRevision ||
    snapshot.inputHash !== expected.inputHash
  ) {
    return invalidAssert("FENCE_MISMATCH");
  }
  return Object.freeze({ status: "ok" as const });
}
