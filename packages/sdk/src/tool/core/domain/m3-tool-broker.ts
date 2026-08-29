import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-tool-call-v1\0";
const ID_TAG = "prologue-m3-tool-call-id-v1\0";
export const M3_TOOL_BROKER_HASH_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 65536,
  maxCanonicalBytes: 262144,
});

export type M3ToolCallHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-tool-call";
  callRef: ExactRef<"tool-call">;
  effectRef: ExactRef<"effect">;
  toolRef: ExactRef<"tool">;
  state: "prepared";
  commandKind: "execute-program";
  handleDigest: `sha256:${string}`;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function deriveM3ToolCallIdV1(idempotencyKey: string): string {
  const digest = sha256Digest(UTF8.encode(`${ID_TAG}${idempotencyKey}`));
  return `tcall.${digest.slice("sha256:".length)}`;
}

export function computeM3ToolCallHandleDigestV1(input: Readonly<{
  callRef: ExactRef<"tool-call">;
  effectRef: ExactRef<"effect">;
  toolRef: ExactRef<"tool">;
  authorizedHandleDigest: `sha256:${string}`;
  commandHandleDigest: `sha256:${string}`;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-tool-call",
      callRef: copyExactRef(input.callRef),
      effectRef: copyExactRef(input.effectRef),
      toolRef: copyExactRef(input.toolRef),
      commandKind: "execute-program",
      authorizedHandleDigest: input.authorizedHandleDigest,
      commandHandleDigest: input.commandHandleDigest,
      idempotencyKey: input.idempotencyKey,
    },
    limits: M3_TOOL_BROKER_HASH_LIMITS_V1,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}
