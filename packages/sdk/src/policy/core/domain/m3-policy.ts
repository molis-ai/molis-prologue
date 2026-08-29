import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

export type M3PolicyDecisionKindV1 = "allow" | "ask" | "deny";
export type M3PolicyDecisionReasonCodeV1 =
  | "HARD_DENY_MATCHED"
  | "POLICY_RULE_DENY"
  | "POLICY_RULE_ASK"
  | "POLICY_RULE_ALLOW"
  | "POLICY_DEFAULT_DENY"
  | "POLICY_APPROVAL_DISABLED";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-policy-decision-v1\0";
export const M3_POLICY_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

export type M3PolicyDecisionHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-policy-decision";
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  decision: M3PolicyDecisionKindV1;
  reasonCode: M3PolicyDecisionReasonCodeV1;
  hard: boolean;
  targetFingerprint: `sha256:${string}`;
  handleDigest: `sha256:${string}`;
}>;

export type M3PolicyDecisionResultV1 =
  | Readonly<{ status: "ok"; handle: M3PolicyDecisionHandleV1 }>
  | Readonly<{ status: "error"; code: "POLICY_INPUT_INVALID" }>;

export type M3PolicySourceV1 = Readonly<{
  evaluate(input: unknown): Promise<M3PolicyDecisionResultV1>;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3PolicyDecisionHandleDigestV1(input: Readonly<{
  effectRef: ExactRef<"effect">;
  inputHash: `sha256:${string}`;
  preparedHandleDigest: `sha256:${string}`;
  storeRevision: number;
  decision: M3PolicyDecisionKindV1;
  reasonCode: M3PolicyDecisionReasonCodeV1;
  hard: boolean;
  targetFingerprint: `sha256:${string}`;
  hardDenyContentDigest: `sha256:${string}`;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-policy-decision",
      effectRef: copyExactRef(input.effectRef),
      inputHash: input.inputHash,
      preparedHandleDigest: input.preparedHandleDigest,
      storeRevision: input.storeRevision,
      decision: input.decision,
      reasonCode: input.reasonCode,
      hard: input.hard,
      targetFingerprint: input.targetFingerprint,
      evaluatorVersion: "policy-v1",
      hardDenyContentDigest: input.hardDenyContentDigest,
    },
    limits: M3_POLICY_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}
