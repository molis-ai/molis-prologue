import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "./resolution-receipt.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-authorized-effect-v1\0";

export type M3AuthorizedEffectHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-authorized-effect";
  effectRef: ExactRef<"effect">;
  state: "authorized";
  inputHash: `sha256:${string}`;
  storeRevision: number;
  handleDigest: `sha256:${string}`;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3AuthorizedEffectHandleDigestV1(input: Readonly<{
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  storeRevision: number;
  policyReceiptRef: ExactRef<"policy-receipt">;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-effect",
      effectRef: copyExactRef(input.effectRef),
      inputHash: input.inputHash,
      storeRevision: input.storeRevision,
      authorizationSource: "policy",
      policyReceiptRef: copyExactRef(input.policyReceiptRef),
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
