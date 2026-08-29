import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import {
  RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  createAgentResolutionError,
  type AgentResolutionError,
  type AgentResolutionReceiptV1,
} from "./resolution-receipt.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-start-bootstrap-v1\0";

export type M3StartBootstrapRequestV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-start-bootstrap";
  receipt: AgentResolutionReceiptV1;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
  compositionRef: ExactRef<"agent-resolution-receipt">;
  receiptFingerprint: `sha256:${string}`;
  bootstrapDigest: `sha256:${string}`;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3StartBootstrapDigestV1(input: Readonly<{
  receiptRef: ExactRef<"agent-resolution-receipt">;
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
  receiptFingerprint: `sha256:${string}`;
}>): `sha256:${string}` | AgentResolutionError {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-start-bootstrap",
      receiptRef: copyExactRef(input.receiptRef),
      sessionRef: copyExactRef(input.sessionRef),
      idempotencyKey: input.idempotencyKey,
      receiptFingerprint: input.receiptFingerprint,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") {
    return createAgentResolutionError({
      code: "AGENT_INPUT_INVALID",
      reasonCode: "canonical_encode_failed",
      field: "/input",
    });
  }
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}
