import type { ExactRef } from "../../../kernel/identity.js";

export type StagedPatchFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "staged-patch-v1";
  readonly proposalRef: ExactRef<"patch-proposal">;
  readonly snapshotRef: ExactRef<"checkpoint-snapshot">;
  readonly baseFingerprint: `sha256:${string}`;
  readonly nextFingerprint: `sha256:${string}`;
  readonly nextLogicalSize: number;
  readonly status: "staged";
}>;

export type StagedPatchFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StagedPatchFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "proposalRef",
  "snapshotRef",
  "baseFingerprint",
  "nextFingerprint",
  "nextLogicalSize",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "rootRef",
  "text",
  "bytes",
  "path",
  "lease",
  "execute",
  "writeIdempotencyKey",
  "idempotencyKey",
  "ref",
  "patch",
  "touch",
  "queue",
  "grant",
  "textHash",
  "textLength",
  "operationRef",
  "queueRef",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([]) as readonly string[];
const SNAPSHOT_VERSION = "staged-patch-v1" as const;
const PROPOSAL_KIND = "patch-proposal" as const;
const PROPOSAL_ID_PREFIX = "proposal:";
const SNAPSHOT_KIND = "checkpoint-snapshot" as const;
const SNAPSHOT_ID_PREFIX = "snapshot:";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const LOGICAL_SIZE_MAX = 1048576;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): StagedPatchFactResultV1 {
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

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isNextLogicalSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= LOGICAL_SIZE_MAX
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

function readExactRef<K extends string>(
  input: unknown,
  kind: K,
  idPrefix: string,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, EMPTY_FORBIDDEN);
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id) || !id.startsWith(idPrefix)) return undefined;
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind, id, revision: 1 as const });
}

export function validateStagedPatchFactV1(input: unknown): StagedPatchFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (!Object.is(root.get("snapshotVersion"), SNAPSHOT_VERSION)) return invalid();
    const proposalRef = readExactRef(root.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_ID_PREFIX);
    const snapshotRef = readExactRef(root.get("snapshotRef"), SNAPSHOT_KIND, SNAPSHOT_ID_PREFIX);
    const baseFingerprint = root.get("baseFingerprint");
    const nextFingerprint = root.get("nextFingerprint");
    const nextLogicalSize = root.get("nextLogicalSize");
    if (
      !proposalRef ||
      !snapshotRef ||
      !isDigest(baseFingerprint) ||
      !isDigest(nextFingerprint) ||
      !isNextLogicalSize(nextLogicalSize)
    ) {
      return invalid();
    }
    if (!Object.is(root.get("status"), "staged")) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        proposalRef,
        snapshotRef,
        baseFingerprint,
        nextFingerprint,
        nextLogicalSize,
        status: "staged" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
