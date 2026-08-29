import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-before-mutation-checkpoint-v1\0";
export const M3_CHECKPOINT_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

export type M3CheckpointHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-before-mutation-checkpoint";
  checkpointRef: ExactRef<"checkpoint">;
  state: "capturing";
  reason: "before_mutation";
  storeRevision: number;
  handleDigest: `sha256:${string}`;
}>;

export type M3CheckpointPrepareErrorCodeV1 =
  | "CHECKPOINT_INPUT_INVALID"
  | "CHECKPOINT_INVALID_TRANSITION"
  | "IDEMPOTENCY_CONFLICT"
  | "CHECKPOINT_STALE_REVISION";

export type M3CheckpointPrepareResultV1 =
  | Readonly<{ status: "ok"; handle: M3CheckpointHandleV1 }>
  | Readonly<{ status: "error"; code: M3CheckpointPrepareErrorCodeV1 }>;

export type M3CheckpointInspectResultV1 =
  | Readonly<{
      status: "ok";
      value: Readonly<{
        record: Readonly<{ schemaVersion: 1; state: "capturing" | "ready" | "failed"; revision: number }>;
        checkpointRef: ExactRef<"checkpoint">;
        storeRevision: number;
      }>;
    }>
  | Readonly<{ status: "error"; code: "CHECKPOINT_INPUT_INVALID" | "CHECKPOINT_NOT_FOUND" }>;

export type M3CheckpointSourceV1 = Readonly<{
  prepare(input: unknown): Promise<M3CheckpointPrepareResultV1>;
  inspect(input: unknown): Promise<M3CheckpointInspectResultV1>;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3CheckpointHandleDigestV1(input: Readonly<{
  checkpointRef: ExactRef<"checkpoint">;
  storeRevision: number;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-before-mutation-checkpoint",
      checkpointRef: copyExactRef(input.checkpointRef),
      reason: "before_mutation",
      storeRevision: input.storeRevision,
      idempotencyKey: input.idempotencyKey,
    },
    limits: M3_CHECKPOINT_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}
