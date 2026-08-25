import type { ExactRef } from "../../../kernel/identity.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export interface ResultResourceReadStream extends AsyncIterableIterator<Uint8Array> {
  next(): Promise<IteratorResult<Uint8Array, undefined>>;
  return(): Promise<IteratorResult<Uint8Array, undefined>>;
  [Symbol.asyncIterator](): ResultResourceReadStream;
}

export interface SessionResourceBinding {
  readonly sessionRef: ExactRef<"session">;
  readonly stateAtFence: "active" | "archived";
  readonly resourceFenceDigest: Sha256Digest;
}

export interface AttemptResourceFence {
  readonly attemptRef: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly dispatchFenceDigest: Sha256Digest;
  readonly purpose: "resource-create" | "resource-regenerate";
}

export interface ResultResourceSessionBindingPort {
  bindForResource(input: Readonly<{
    sessionRef: ExactRef<"session">;
    mode: "direct-create" | "attempt-output" | "regeneration" | "read" | "list";
  }>): Promise<SessionResourceBinding>;
}

export interface ResultResourceAttemptBindingPort {
  bindDispatchedAttempt(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    sessionRef: ExactRef<"session">;
    purpose: "resource-create" | "resource-regenerate";
    sourceRef?: ExactRef<"result-resource">;
  }>): Promise<AttemptResourceFence>;
}

export interface PreparedAttemptResourceBinding {
  readonly attemptRef: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly preparationFenceDigest: Sha256Digest;
}

export interface PreparedAttemptBindingPort {
  bindPreparedAttempt(input: Readonly<{
    attemptRef: ExactRef<"attempt">;
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
  }>): Promise<PreparedAttemptResourceBinding>;
}

export interface ResultResourceClockPort {
  sampleClock(): unknown;
}

export interface ResultResourceValidationReadPort {
  readBounded(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedManifestDigest: Sha256Digest;
    maxBytes: number;
    signal?: AbortSignal;
  }>): ResultResourceReadStream;
}
