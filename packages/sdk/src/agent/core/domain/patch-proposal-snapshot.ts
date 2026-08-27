import type { ExactRef } from "../../../kernel/identity.js";

export type PatchProposalSnapshotStatusV1 = "held" | "revoked";

export type PatchProposalSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "patch-proposal-v1";
  readonly ref: ExactRef<"patch-proposal">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly operationRef: ExactRef<"operation">;
  readonly baseFingerprint: `sha256:${string}`;
  readonly textHash: `sha256:${string}`;
  readonly textLength: number;
  readonly status: PatchProposalSnapshotStatusV1;
}>;

export type PatchProposalSnapshotResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PatchProposalSnapshotV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "ref",
  "rootRef",
  "operationRef",
  "baseFingerprint",
  "textHash",
  "textLength",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "patch",
  "text",
  "targetRef",
  "idempotencyKey",
  "path",
  "lease",
  "execute",
  "touch",
  "queue",
  "grant",
  "bytes",
  "checkpoint",
  "sessionRef",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([]) as readonly string[];
const SNAPSHOT_VERSION = "patch-proposal-v1" as const;
const PROPOSAL_KIND = "patch-proposal" as const;
const PROPOSAL_PREFIX = "proposal:";
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REVISION_MAX = 2147483647;
const MAX_TEXT = 1048576;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): PatchProposalSnapshotResultV1 {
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

function isTextLength(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 0 &&
    value <= MAX_TEXT
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isStatus(value: unknown): value is PatchProposalSnapshotStatusV1 {
  return value === "held" || value === "revoked";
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
  revisionMode: "one" | "range",
  idPrefix?: string,
): ExactRef<K> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, EMPTY_FORBIDDEN);
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (refKind !== kind || !isExactId(id)) return undefined;
  if (idPrefix !== undefined && !id.startsWith(idPrefix)) return undefined;
  if (revisionMode === "one") {
    if (!Object.is(revision, 1)) return undefined;
    return Object.freeze({ kind, id, revision: 1 as const });
  }
  if (!isExactRevision(revision)) return undefined;
  return Object.freeze({ kind, id, revision });
}

export function validatePatchProposalSnapshotV1(input: unknown): PatchProposalSnapshotResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (root.get("snapshotVersion") !== SNAPSHOT_VERSION) return invalid();
    const ref = readExactRef(root.get("ref"), PROPOSAL_KIND, "one", PROPOSAL_PREFIX);
    const rootRef = readExactRef(root.get("rootRef"), "authorized-root", "range");
    const operationRef = readExactRef(root.get("operationRef"), "operation", "range");
    const baseFingerprint = root.get("baseFingerprint");
    const textHash = root.get("textHash");
    const textLength = root.get("textLength");
    const status = root.get("status");
    if (
      !ref ||
      !rootRef ||
      !operationRef ||
      !isDigest(baseFingerprint) ||
      !isDigest(textHash) ||
      !isTextLength(textLength) ||
      !isStatus(status)
    ) {
      return invalid();
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        ref,
        rootRef,
        operationRef,
        baseFingerprint,
        textHash,
        textLength,
        status,
      }),
    });
  } catch {
    return invalid();
  }
}
