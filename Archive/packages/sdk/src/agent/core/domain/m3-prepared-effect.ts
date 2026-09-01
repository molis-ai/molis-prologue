import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import type { EffectStateV1 } from "./effect.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "./resolution-receipt.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-prepared-effect-v1\0";

export type M3PreparedEffectHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-prepared-effect";
  effectRef: ExactRef<"effect">;
  state: "prepared";
  inputHash: `sha256:${string}`;
  storeRevision: number;
  handleDigest: `sha256:${string}`;
}>;

export type M3PreparedEffectInspectSnapshotV1 = Readonly<{
  schemaVersion: 1;
  originalPreparedEffectRef: ExactRef<"effect">;
  currentEffectRef: ExactRef<"effect">;
  state: EffectStateV1;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  inputHash: `sha256:${string}`;
  policyReceiptRef?: ExactRef<"policy-receipt">;
  fenceRef?: ExactRef<"dispatch-fence">;
  terminalReceiptRef?: ExactRef<"effect-receipt">;
  storeRevision: number;
}>;

export type M3PreparedEffectInspectResultV1 =
  | Readonly<{ status: "ok"; value: M3PreparedEffectInspectSnapshotV1 }>
  | Readonly<{ status: "error"; code: "EFFECT_INVALID" | "EFFECT_NOT_FOUND" }>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3PreparedEffectHandleDigestV1(input: Readonly<{
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  storeRevision: number;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-prepared-effect",
      effectRef: copyExactRef(input.effectRef),
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}
