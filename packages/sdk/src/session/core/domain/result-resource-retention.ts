import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Bytes, sha256Digest } from "../../../kernel/sha256.js";
import type {
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "./result-resource.js";
import { validateResultResourceRetentionControl } from "./result-resource.js";

export interface ResultResourceKeyDestructionProof {
  readonly ref: ExactRef<"result-resource">;
  readonly manifestDigest: Sha256Digest;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
}

const ENCODER = new TextEncoder();
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
const MAX_REVISION = 2_147_483_647;
const MAX_EXPIRES_AT_MS = 8_640_000_000_000_000;
const RETENTION_VALUE_DOMAIN = "prologue-result-resource-retention-value-v1";
const SET_RETENTION_DOMAIN = "prologue-result-resource-set-retention-input-v1";
const PURGE_INPUT_DOMAIN = "prologue-result-resource-purge-input-v1";
const GC_CANDIDATE_DOMAIN = "prologue-result-resource-gc-candidate-key-v1";
const REASON_BINDING_DOMAIN = "prologue-result-resource-reason-binding-v1";
const SCOPE_DOMAIN = "prologue-result-resource-gc-scope-v1";

function invalid(): never {
  throw new TypeError("RESOURCE_INVALID");
}

function reconcile(): never {
  throw new TypeError("RECONCILIATION_REQUIRED");
}

function isSafeInteger(input: unknown, minimum: number, maximum: number): input is number {
  return typeof input === "number" && Number.isInteger(input) && !Object.is(input, -0) && input >= minimum && input <= maximum;
}

function isDigest(input: unknown): input is Sha256Digest {
  return typeof input === "string" && DIGEST.test(input);
}

const STAGE_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;

function isStageId(input: unknown): input is string {
  return typeof input === "string" && STAGE_ID.test(input);
}

function frameBytes(bytes: Uint8Array): Uint8Array {
  const output = new Uint8Array(4 + bytes.byteLength);
  output[0] = (bytes.byteLength >>> 24) & 0xff;
  output[1] = (bytes.byteLength >>> 16) & 0xff;
  output[2] = (bytes.byteLength >>> 8) & 0xff;
  output[3] = bytes.byteLength & 0xff;
  output.set(bytes, 4);
  return output;
}

function frameUtf8(value: string): Uint8Array {
  return frameBytes(ENCODER.encode(value));
}

function concatFrames(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function digestFrames(parts: readonly Uint8Array[]): Sha256Digest {
  return sha256Digest(concatFrames(parts));
}

function decimal(value: number): string {
  if (!isSafeInteger(value, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  return value.toString(10);
}

function copyRef<K extends string>(input: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: input.kind, id: input.id, revision: input.revision });
}

function copyRetention(input: ResultResourceRetention): ResultResourceRetention {
  if (input.kind === "until") {
    if (!isSafeInteger(input.expiresAtMs, 0, MAX_EXPIRES_AT_MS)) return invalid();
    return Object.freeze({ kind: "until", expiresAtMs: input.expiresAtMs });
  }
  if (input.kind === "session" || input.kind === "pinned") return Object.freeze({ kind: input.kind });
  return invalid();
}

function retentionEqual(left: ResultResourceRetention, right: ResultResourceRetention): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "until" && right.kind === "until") return left.expiresAtMs === right.expiresAtMs;
  return true;
}

function refsEqual<K extends string>(left: ExactRef<K>, right: ExactRef<K>): boolean {
  return left.kind === right.kind && left.id === right.id && left.revision === right.revision;
}

function base32Lower(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

export function encodeExactResourceRef(ref: ExactRef<"result-resource">): string {
  return `${ref.kind}:${ref.id}:${decimal(ref.revision)}`;
}

export function encodeExactSessionRef(ref: ExactRef<"session">): string {
  return `${ref.kind}:${ref.id}:${decimal(ref.revision)}`;
}

export function computeResultResourceRetentionValueDigest(retention: ResultResourceRetention): Sha256Digest {
  const copied = copyRetention(retention);
  return digestFrames([
    frameUtf8(RETENTION_VALUE_DOMAIN),
    frameUtf8(copied.kind),
    frameUtf8(copied.kind === "until" ? decimal(copied.expiresAtMs) : "-"),
  ]);
}

export function computeResultResourceSetRetentionFingerprint(input: Readonly<{
  ref: ExactRef<"result-resource">;
  expectedRetentionRevision: number;
  retention: ResultResourceRetention;
}>): Sha256Digest {
  if (!isSafeInteger(input.expectedRetentionRevision, 1, MAX_REVISION)) return invalid();
  return digestFrames([
    frameUtf8(SET_RETENTION_DOMAIN),
    frameUtf8(encodeExactResourceRef(input.ref)),
    frameUtf8(decimal(input.expectedRetentionRevision)),
    frameUtf8(computeResultResourceRetentionValueDigest(input.retention)),
  ]);
}

export function computeExplicitReasonBindingDigest(): Sha256Digest {
  return digestFrames([frameUtf8(REASON_BINDING_DOMAIN), frameUtf8("")]);
}

export function computeExpiredReasonBindingDigest(input: Readonly<{
  retentionRevision: number;
  expiresAtMs: number;
  scanAtMs: number;
}>): Sha256Digest {
  if (!isSafeInteger(input.retentionRevision, 1, MAX_REVISION)) return invalid();
  if (!isSafeInteger(input.expiresAtMs, 0, MAX_EXPIRES_AT_MS) || !isSafeInteger(input.scanAtMs, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  return digestFrames([
    frameUtf8(REASON_BINDING_DOMAIN),
    frameUtf8("expired-gc"),
    frameUtf8(decimal(input.retentionRevision)),
    frameUtf8(decimal(input.expiresAtMs)),
    frameUtf8(decimal(input.scanAtMs)),
  ]);
}

export function computeSessionPurgeReasonBindingDigest(impactDigest: Sha256Digest): Sha256Digest {
  if (!isDigest(impactDigest)) return invalid();
  return digestFrames([frameUtf8(REASON_BINDING_DOMAIN), frameUtf8("session-purge"), frameUtf8(impactDigest)]);
}

export function computeOrphanReasonBindingDigest(input: Readonly<{
  stageCommandFingerprint: Sha256Digest;
  producerFenceDigest: Sha256Digest;
  eligibilityDigest: Sha256Digest;
}>): Sha256Digest {
  if (!isDigest(input.stageCommandFingerprint) || !isDigest(input.producerFenceDigest) || !isDigest(input.eligibilityDigest)) return invalid();
  return digestFrames([
    frameUtf8(REASON_BINDING_DOMAIN),
    frameUtf8("orphan-gc"),
    frameUtf8(input.stageCommandFingerprint),
    frameUtf8(input.producerFenceDigest),
    frameUtf8(input.eligibilityDigest),
  ]);
}

export function computeResultResourcePurgeFingerprint(input: Readonly<{
  ref: ExactRef<"result-resource">;
  expectedRetentionRevision: number;
  reason: "explicit" | "expired-gc" | "session-purge" | "orphan-gc";
  reasonBindingDigest: Sha256Digest;
}>): Sha256Digest {
  if (!isSafeInteger(input.expectedRetentionRevision, 1, MAX_REVISION) || !isDigest(input.reasonBindingDigest)) return invalid();
  return digestFrames([
    frameUtf8(PURGE_INPUT_DOMAIN),
    frameUtf8(encodeExactResourceRef(input.ref)),
    frameUtf8(decimal(input.expectedRetentionRevision)),
    frameUtf8(input.reason),
    frameUtf8(input.reasonBindingDigest),
  ]);
}

export function computeResultResourceOrphanPurgeFingerprint(input: Readonly<{
  stageRef: string;
  reasonBindingDigest: Sha256Digest;
}>): Sha256Digest {
  if (!isStageId(input.stageRef) || !isDigest(input.reasonBindingDigest)) return invalid();
  return digestFrames([
    frameUtf8(PURGE_INPUT_DOMAIN),
    frameUtf8(input.stageRef),
    frameUtf8("1"),
    frameUtf8("orphan-gc"),
    frameUtf8(input.reasonBindingDigest),
  ]);
}

export function computeResultResourceGcScopeDigest(scope: Readonly<{ kind: "owner" }> | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>): Sha256Digest {
  return digestFrames([
    frameUtf8(SCOPE_DOMAIN),
    frameUtf8(scope.kind),
    frameUtf8(scope.kind === "session" ? encodeExactSessionRef(scope.sessionRef) : "-"),
  ]);
}

export function computeResultResourceGcCandidateKey(input: Readonly<{
  scopeDigest: Sha256Digest;
  candidateKind: "cleanup-pending" | "expired-published" | "releasable-orphan";
  candidateIdentity: string;
  eligibilityDigest: Sha256Digest;
}>): string {
  if (!isDigest(input.scopeDigest) || !isDigest(input.eligibilityDigest) || typeof input.candidateIdentity !== "string") return invalid();
  const digest = sha256Bytes(concatFrames([
    frameUtf8(GC_CANDIDATE_DOMAIN),
    frameUtf8(input.scopeDigest),
    frameUtf8(input.candidateKind),
    frameUtf8(input.candidateIdentity),
    frameUtf8(input.eligibilityDigest),
  ]));
  return base32Lower(digest);
}

function copyAvailable(control: Extract<ResultResourceRetentionControlV1, { state: "available" }>): Extract<ResultResourceRetentionControlV1, { state: "available" }> {
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(control.ref),
    sessionRef: copyRef(control.sessionRef),
    manifestDigest: control.manifestDigest,
    retentionRevision: control.retentionRevision,
    retention: copyRetention(control.retention),
    updatedAtMs: control.updatedAtMs,
    state: "available" as const,
  });
}

export function proposeResultResourceRetentionMutation(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  expectedRetentionRevision: number;
  target: ResultResourceRetention;
  sampledAtMs: number;
  commandFingerprint: Sha256Digest;
}>): Readonly<{
  applied: boolean;
  expectedRetentionRevision: number;
  next: ResultResourceRetentionControlV1;
}> {
  const current = validateResultResourceRetentionControl(input.current);
  if (current.state !== "available") return invalid();
  if (!isSafeInteger(input.expectedRetentionRevision, 1, MAX_REVISION) || input.expectedRetentionRevision !== current.retentionRevision) return invalid();
  if (!isSafeInteger(input.sampledAtMs, 0, Number.MAX_SAFE_INTEGER) || !isDigest(input.commandFingerprint)) return invalid();
  const target = copyRetention(input.target);
  if (current.retention.kind === "until" && current.retention.expiresAtMs <= input.sampledAtMs) return invalid();
  if (target.kind === "until" && target.expiresAtMs <= input.sampledAtMs) return invalid();
  if (retentionEqual(current.retention, target)) {
    return Object.freeze({
      applied: false,
      expectedRetentionRevision: current.retentionRevision,
      next: copyAvailable(current),
    });
  }
  if (current.retentionRevision === MAX_REVISION) return reconcile();
  return Object.freeze({
    applied: true,
    expectedRetentionRevision: current.retentionRevision,
    next: Object.freeze({
      schemaVersion: 1 as const,
      ref: copyRef(current.ref),
      sessionRef: copyRef(current.sessionRef),
      manifestDigest: current.manifestDigest,
      retentionRevision: current.retentionRevision + 1,
      retention: target,
      updatedAtMs: input.sampledAtMs,
      state: "available" as const,
    }),
  });
}

export function acceptResultResourceKeyDestruction(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  proof: ResultResourceKeyDestructionProof;
  acceptedAtMs: number;
}>): ResultResourceRetentionControlV1 {
  const current = validateResultResourceRetentionControl(input.current);
  if (current.state !== "purging") return invalid();
  const proof = input.proof;
  if (!proof || proof.keyDestroyed !== true || !isDigest(proof.manifestDigest) || !isDigest(proof.purgeGuardDigest) || !isDigest(proof.destructionReceiptDigest)) return invalid();
  if (!refsEqual(current.ref, proof.ref) || current.manifestDigest !== proof.manifestDigest || current.purgeGuardDigest !== proof.purgeGuardDigest) return invalid();
  if (!isSafeInteger(input.acceptedAtMs, 0, Number.MAX_SAFE_INTEGER)) return invalid();
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(current.ref),
    sessionRef: copyRef(current.sessionRef),
    manifestDigest: current.manifestDigest,
    retentionRevision: current.retentionRevision,
    retention: copyRetention(current.retention),
    updatedAtMs: current.updatedAtMs,
    state: "purged" as const,
    purgeCommandFingerprint: current.purgeCommandFingerprint,
    purgeGuardDigest: current.purgeGuardDigest,
    keyDestroyed: true as const,
    cleanup: "pending" as const,
    purgedAtMs: input.acceptedAtMs,
  });
}

export function acceptResultResourceCleanup(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  cleanup: "pending" | "complete";
}>): ResultResourceRetentionControlV1 {
  const current = validateResultResourceRetentionControl(input.current);
  if (current.state !== "purged") return invalid();
  if (input.cleanup !== "pending" && input.cleanup !== "complete") return invalid();
  if (current.cleanup === "complete") {
    return Object.freeze({
      schemaVersion: 1 as const,
      ref: copyRef(current.ref),
      sessionRef: copyRef(current.sessionRef),
      manifestDigest: current.manifestDigest,
      retentionRevision: current.retentionRevision,
      retention: copyRetention(current.retention),
      updatedAtMs: current.updatedAtMs,
      state: "purged" as const,
      purgeCommandFingerprint: current.purgeCommandFingerprint,
      purgeGuardDigest: current.purgeGuardDigest,
      keyDestroyed: true as const,
      cleanup: "complete" as const,
      purgedAtMs: current.purgedAtMs,
    });
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    ref: copyRef(current.ref),
    sessionRef: copyRef(current.sessionRef),
    manifestDigest: current.manifestDigest,
    retentionRevision: current.retentionRevision,
    retention: copyRetention(current.retention),
    updatedAtMs: current.updatedAtMs,
    state: "purged" as const,
    purgeCommandFingerprint: current.purgeCommandFingerprint,
    purgeGuardDigest: current.purgeGuardDigest,
    keyDestroyed: true as const,
    cleanup: input.cleanup,
    purgedAtMs: current.purgedAtMs,
  });
}
