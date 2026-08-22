export type QueueProposalMatchQueueRefV1 = Readonly<{
  readonly kind: "file-mutation-queue-item";
  readonly id: string;
  readonly revision: 1;
}>;

export type QueueProposalMatchProposalRefV1 = Readonly<{
  readonly kind: "patch-proposal";
  readonly id: string;
  readonly revision: 1;
}>;

export type QueueProposalMatchFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly snapshotVersion: "queue-proposal-match-v1";
  readonly queueRef: QueueProposalMatchQueueRefV1;
  readonly proposalRef: QueueProposalMatchProposalRefV1;
  readonly baseFingerprint: `sha256:${string}`;
  readonly status: "matched";
}>;

export type QueueProposalMatchFactResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: QueueProposalMatchFactV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "snapshotVersion",
  "queueRef",
  "proposalRef",
  "baseFingerprint",
  "status",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "idempotencyKey",
  "queueVersion",
  "ref",
  "queuePosition",
  "text",
  "bytes",
  "path",
  "lease",
  "execute",
  "started",
  "durable",
  "claim",
  "touch",
  "rootRef",
  "operationRef",
  "pathIdentityFingerprint",
  "expectedTargetFingerprint",
  "snapshotRef",
  "kind",
  "nextFingerprint",
  "nextLogicalSize",
  "writeIdempotencyKey",
] as const);
const EMPTY_FORBIDDEN = Object.freeze([]) as readonly string[];
const SNAPSHOT_VERSION = "queue-proposal-match-v1" as const;
const QUEUE_ITEM_KIND = "file-mutation-queue-item" as const;
const QUEUE_ITEM_ID_PREFIX = "qitem:";
const PROPOSAL_KIND = "patch-proposal" as const;
const PROPOSAL_ID_PREFIX = "proposal:";
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const STRING_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): QueueProposalMatchFactResultV1 {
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

function isOwnerId(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0")) return false;
  const size = utf8Length(value);
  return size >= 1 && size <= STRING_LIMIT;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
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

function readTypedRef<K extends "file-mutation-queue-item" | "patch-proposal">(
  input: unknown,
  kind: K,
  prefix: string,
): Readonly<{ readonly kind: K; readonly id: string; readonly revision: 1 }> | undefined {
  const ref = readClosedOwn(input, REF_KEYS, EMPTY_FORBIDDEN);
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, kind) || !isOwnerId(id) || !id.startsWith(prefix)) return undefined;
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind, id, revision: 1 as const });
}

export function validateQueueProposalMatchFactV1(input: unknown): QueueProposalMatchFactResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    if (!Object.is(root.get("snapshotVersion"), SNAPSHOT_VERSION)) return invalid();
    const queueRef = readTypedRef(root.get("queueRef"), QUEUE_ITEM_KIND, QUEUE_ITEM_ID_PREFIX);
    if (!queueRef) return invalid();
    const proposalRef = readTypedRef(root.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_ID_PREFIX);
    if (!proposalRef) return invalid();
    const baseFingerprint = root.get("baseFingerprint");
    if (!isDigest(baseFingerprint)) return invalid();
    if (!Object.is(root.get("status"), "matched")) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        snapshotVersion: SNAPSHOT_VERSION,
        queueRef,
        proposalRef,
        baseFingerprint,
        status: "matched" as const,
      }),
    });
  } catch {
    return invalid();
  }
}
