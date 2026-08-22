export type HeadHeldTextWriteInputRootRefV1 = Readonly<{
  readonly kind: "authorized-root";
  readonly id: string;
  readonly revision: number;
}>;

export type HeadHeldTextWriteInputPathRefV1 = Readonly<{
  readonly kind: "opaque-path";
  readonly id: string;
  readonly revision: number;
}>;

export type HeadHeldTextWriteInputLeaseRefV1 = Readonly<{
  readonly kind: "sandbox-lease";
  readonly id: string;
  readonly revision: number;
}>;

export type HeadHeldTextWriteInputProposalRefV1 = Readonly<{
  readonly kind: "patch-proposal";
  readonly id: string;
  readonly revision: 1;
}>;

export type HeadHeldTextWriteInputQueueRefV1 = Readonly<{
  readonly kind: "file-mutation-queue-item";
  readonly id: string;
  readonly revision: 1;
}>;

export type HeadHeldTextWriteInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly checkpointId: string;
  readonly rootRef: HeadHeldTextWriteInputRootRefV1;
  readonly pathRef: HeadHeldTextWriteInputPathRefV1;
  readonly relativeSegments: readonly string[];
  readonly targetFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
  readonly leaseRef: HeadHeldTextWriteInputLeaseRefV1;
  readonly mode: string;
  readonly expectedCapabilityDigest: `sha256:${string}`;
  readonly proposalRef: HeadHeldTextWriteInputProposalRefV1;
  readonly writeIdempotencyKey: string;
  readonly queueRef: HeadHeldTextWriteInputQueueRefV1;
}>;

export type HeadHeldTextWriteInputResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HeadHeldTextWriteInputV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "PATCH_INVALID" }>;

const ROOT_KEYS = Object.freeze([
  "schemaVersion",
  "checkpointId",
  "rootRef",
  "pathRef",
  "relativeSegments",
  "targetFingerprint",
  "idempotencyKey",
  "leaseRef",
  "mode",
  "expectedCapabilityDigest",
  "proposalRef",
  "writeIdempotencyKey",
  "queueRef",
] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "kind",
  "status",
  "text",
  "bytes",
  "path",
  "execute",
  "touch",
  "started",
  "snapshotVersion",
  "snapshotRef",
  "ref",
  "resultIdempotencyKey",
  "grant",
  "lease",
  "queue",
] as const);
const ROOT_KIND = "authorized-root" as const;
const PATH_KIND = "opaque-path" as const;
const LEASE_KIND = "sandbox-lease" as const;
const PROPOSAL_KIND = "patch-proposal" as const;
const PROPOSAL_ID_PREFIX = "proposal:";
const QUEUE_KIND = "file-mutation-queue-item" as const;
const QUEUE_ID_PREFIX = "qitem:";
const REVISION_MAX = 2147483647;
const STRING_LIMIT = 256;
const SEGMENT_LIMIT = 256;
const SEGMENT_BYTE_LIMIT = 255;
const SEGMENT_TOTAL_LIMIT = 4096;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const WRITE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HeadHeldTextWriteInputResultV1 {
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
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT
  );
}

function isRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
  );
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isWriteIdempotencyKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= STRING_LIMIT &&
    WRITE_KEY_PATTERN.test(value)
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

function readRootRef(input: unknown): HeadHeldTextWriteInputRootRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, ROOT_KIND) || !isOwnerId(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: ROOT_KIND, id, revision });
}

function readPathRef(input: unknown): HeadHeldTextWriteInputPathRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, PATH_KIND) || !isOwnerId(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: PATH_KIND, id, revision });
}

function readLeaseRef(input: unknown): HeadHeldTextWriteInputLeaseRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, LEASE_KIND) || !isOwnerId(id) || !isRevision(revision)) return undefined;
  return Object.freeze({ kind: LEASE_KIND, id, revision });
}

function readProposalRef(input: unknown): HeadHeldTextWriteInputProposalRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, PROPOSAL_KIND) || !isOwnerId(id) || !id.startsWith(PROPOSAL_ID_PREFIX)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: PROPOSAL_KIND, id, revision: 1 as const });
}

function readQueueRef(input: unknown): HeadHeldTextWriteInputQueueRefV1 | undefined {
  const ref = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!ref || ref.size !== 3) return undefined;
  const refKind = ref.get("kind");
  const id = ref.get("id");
  const revision = ref.get("revision");
  if (!Object.is(refKind, QUEUE_KIND) || !isOwnerId(id) || !id.startsWith(QUEUE_ID_PREFIX)) {
    return undefined;
  }
  if (!Object.is(revision, 1)) return undefined;
  return Object.freeze({ kind: QUEUE_KIND, id, revision: 1 as const });
}

function readRelativeSegments(input: unknown): readonly string[] | undefined {
  if (!Array.isArray(input) || input.length < 1 || input.length > SEGMENT_LIMIT) return undefined;
  const segments: string[] = [];
  let total = 0;
  for (let index = 0; index < input.length; index += 1) {
    const item = input[index];
    if (typeof item !== "string") return undefined;
    if (item === "." || item === "..") return undefined;
    if (item.includes("\0") || item.includes("/") || item.includes("\\")) return undefined;
    const size = utf8Length(item);
    if (size < 1 || size > SEGMENT_BYTE_LIMIT) return undefined;
    total += size;
    if (total > SEGMENT_TOTAL_LIMIT) return undefined;
    segments.push(item);
  }
  return Object.freeze(segments);
}

export function validateHeadHeldTextWriteInputV1(input: unknown): HeadHeldTextWriteInputResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== ROOT_KEYS.length) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    if (!Object.is(root.get("schemaVersion"), 1)) return invalid();
    const checkpointId = root.get("checkpointId");
    if (!isOwnerId(checkpointId)) return invalid();
    const rootRef = readRootRef(root.get("rootRef"));
    if (!rootRef) return invalid();
    const pathRef = readPathRef(root.get("pathRef"));
    if (!pathRef) return invalid();
    const relativeSegments = readRelativeSegments(root.get("relativeSegments"));
    if (!relativeSegments) return invalid();
    const targetFingerprint = root.get("targetFingerprint");
    if (!isDigest(targetFingerprint)) return invalid();
    const idempotencyKey = root.get("idempotencyKey");
    if (!isOwnerId(idempotencyKey)) return invalid();
    const leaseRef = readLeaseRef(root.get("leaseRef"));
    if (!leaseRef) return invalid();
    const mode = root.get("mode");
    if (!isOwnerId(mode)) return invalid();
    const expectedCapabilityDigest = root.get("expectedCapabilityDigest");
    if (!isDigest(expectedCapabilityDigest)) return invalid();
    const proposalRef = readProposalRef(root.get("proposalRef"));
    if (!proposalRef) return invalid();
    const writeIdempotencyKey = root.get("writeIdempotencyKey");
    if (!isWriteIdempotencyKey(writeIdempotencyKey)) return invalid();
    if (writeIdempotencyKey === idempotencyKey) return invalid();
    const queueRef = readQueueRef(root.get("queueRef"));
    if (!queueRef) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        checkpointId,
        rootRef,
        pathRef,
        relativeSegments,
        targetFingerprint,
        idempotencyKey,
        leaseRef,
        mode,
        expectedCapabilityDigest,
        proposalRef,
        writeIdempotencyKey,
        queueRef,
      }),
    });
  } catch {
    return invalid();
  }
}
