import { encodeCanonicalJsonValueV1 } from "../../../kernel/canonical-json.js";
import type { ExactRef } from "../../../kernel/identity.js";
import { sha256Digest } from "../../../kernel/sha256.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "./resolution-receipt.js";

const UTF8 = new TextEncoder();
const DIGEST_TAG = "prologue-m3-agent-loop-v1\0";
const RUN_KEY_TAG = "prologue-m3-agent-run-idempotency-v1\0";
const TURN_DIGEST_TAG = "prologue-m3-agent-turn-v1\0";
const TURN_SETTLE_DIGEST_TAG = "prologue-m3-agent-turn-settle-v1\0";
const TURN_CONTINUE_DIGEST_TAG = "prologue-m3-agent-continue-v1\0";

export type M3AgentLoopHandleV1 = Readonly<{
  schemaVersion: 1;
  kind: "m3-agent-loop";
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: "prepared";
  toolCallRef: ExactRef<"tool-call">;
  handleDigest: `sha256:${string}`;
}>;

function copyExactRef<K extends string>(ref: ExactRef<K>): ExactRef<K> {
  return Object.freeze({ kind: ref.kind, id: ref.id, revision: ref.revision });
}

export function computeM3AgentRunIdempotencyKeyV1(input: Readonly<{
  idempotencyKey: string;
  bootstrapDigest: `sha256:${string}`;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-run-idempotency",
      idempotencyKey: input.idempotencyKey,
      bootstrapDigest: input.bootstrapDigest,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(RUN_KEY_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

export function computeM3AgentTurnHandleDigestV1(input: Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  activeTurnRef: ExactRef<"agent-turn">;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-turn",
      runRef: copyExactRef(input.runRef),
      sessionRef: copyExactRef(input.sessionRef),
      operationRef: copyExactRef(input.operationRef),
      activeTurnRef: copyExactRef(input.activeTurnRef),
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(TURN_DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

export function computeM3AgentTurnSettleHandleDigestV1(input: Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  settledTurnRef: ExactRef<"agent-turn">;
  outcome: "completed" | "failed" | "cancelled";
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-turn-settle",
      runRef: copyExactRef(input.runRef),
      sessionRef: copyExactRef(input.sessionRef),
      operationRef: copyExactRef(input.operationRef),
      settledTurnRef: copyExactRef(input.settledTurnRef),
      outcome: input.outcome,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(TURN_SETTLE_DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

export function computeM3AgentContinueHandleDigestV1(input: Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  turnRef: ExactRef<"agent-turn">;
  turnIdempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-continue",
      runRef: copyExactRef(input.runRef),
      sessionRef: copyExactRef(input.sessionRef),
      operationRef: copyExactRef(input.operationRef),
      turnRef: copyExactRef(input.turnRef),
      turnIdempotencyKey: input.turnIdempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") return undefined;
  const prefix = UTF8.encode(TURN_CONTINUE_DIGEST_TAG);
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return sha256Digest(combined);
}

export function computeM3AgentLoopHandleDigestV1(input: Readonly<{
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  toolCallRef: ExactRef<"tool-call">;
  bootstrapDigest: `sha256:${string}`;
  toolCallHandleDigest: `sha256:${string}`;
  idempotencyKey: string;
}>): `sha256:${string}` | undefined {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-agent-loop",
      runRef: copyExactRef(input.runRef),
      sessionRef: copyExactRef(input.sessionRef),
      operationRef: copyExactRef(input.operationRef),
      toolCallRef: copyExactRef(input.toolCallRef),
      bootstrapDigest: input.bootstrapDigest,
      toolCallHandleDigest: input.toolCallHandleDigest,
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
