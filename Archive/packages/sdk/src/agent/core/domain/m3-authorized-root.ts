import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "./resolution-receipt.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-authorized-root-command-v1\0";

export type M3AuthorizedRootHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-authorized-root-command";
  effectRef: ExactRef<"effect">;
  checkpointRef: ExactRef<"checkpoint">;
  rootRef: ExactRef<"authorized-root">;
  state: "prepared";
  commandKind: "execute-program";
  handleDigest: `sha256:${string}`;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3AuthorizedRootHandleDigestV1(input: Readonly<{
  effectRef: ExactRef<"effect">;
  checkpointRef: ExactRef<"checkpoint">;
  rootRef: ExactRef<"authorized-root">;
  executableBasename: string;
  argv: readonly string[];
  cwdRef: ExactRef<"opaque-path">;
  timeoutMs: number;
  outputLimitBytes: number;
  inputHash: `sha256:${string}`;
  authorizedHandleDigest: `sha256:${string}`;
  checkpointHandleDigest: `sha256:${string}`;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-root-command",
      effectRef: copyExactRef(input.effectRef),
      checkpointRef: copyExactRef(input.checkpointRef),
      rootRef: copyExactRef(input.rootRef),
      commandKind: "execute-program",
      executableBasename: input.executableBasename,
      argv: input.argv,
      cwdRef: {
        ref: copyExactRef(input.cwdRef),
        rootRef: copyExactRef(input.rootRef),
      },
      timeoutMs: input.timeoutMs,
      outputLimitBytes: input.outputLimitBytes,
      inputHash: input.inputHash,
      authorizedHandleDigest: input.authorizedHandleDigest,
      checkpointHandleDigest: input.checkpointHandleDigest,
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
