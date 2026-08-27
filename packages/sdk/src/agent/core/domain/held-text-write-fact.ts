import type { ExactRef } from "../../../kernel/identity.js";

export type HeldTextWriteFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "held-text-write-v1";
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly snapshotRef: ExactRef<"checkpoint-snapshot">;
  readonly status: "written";
}>;

export type HeldTextWriteFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HeldTextWriteFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "proposalRef",
  "snapshotRef",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "rootRef",
  "baseFingerprint",
  "nextFingerprint",
  "text",
  "bytes",
  "path",
  "lease",
  "execute",
  "writeIdempotencyKey",
  "checkpointId",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "ref",
  "textHash",
  "textLength",
  "nextLogicalSize",
  "operationRef",
  "patch",
  "touch",
  "queue",
  "grant",
] as const);
const SNAPSHOT_VERSION = "held-text-write-v1" as const;
const PROPOSAL_KIND = "patch-proposal" as const;
const SNAPSHOT_KIND = "checkpoint-snapshot" as const;
const PROPOSAL_ID_PREFIX = "proposal:";
const SNAPSHOT_ID_PREFIX = "snapshot:";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HeldTextWriteFactResultV1 {
  return Object.freeze({ status: "error" as const, code: "PATCH_INVALID" as const });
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

function readTypedRef<K extends "patch-proposal" | "checkpoint-snapshot">(
  input: unknown,
  kind: K,
  prefix: string,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, kind) || !isExactId(id) || !id.startsWith(prefix)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind, id, revision: 1 as const });
}

export function validateHeldTextWriteFactV1(input: unknown): HeldTextWriteFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (!Object.is(root.get("snapshotVersion"), SNAPSHOT_VERSION)) return invalid();
    const proposalRef = readTypedRef(root.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_ID_PREFIX);
    if (!proposalRef) return invalid();
    const snapshotRef = readTypedRef(root.get("snapshotRef"), SNAPSHOT_KIND, SNAPSHOT_ID_PREFIX);
    if (!snapshotRef) return invalid();
    if (!Object.is(root.get("status"), "written")) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        proposalRef,
        snapshotRef,
        status: "written" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
