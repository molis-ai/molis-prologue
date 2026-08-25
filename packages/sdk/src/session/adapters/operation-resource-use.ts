import type { ExactRef } from "../../kernel/identity.js";
import { decodeExactRefV1 } from "../../kernel/core/index.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type { OperationDispatchUseFencePort } from "../core/ports/operation-resource-use.js";
import {
  OPERATION_AGGREGATE_KIND_V1,
  OPERATION_STORED_RECORD_CODEC_V1,
} from "./atomic-operation-repository.js";
import type {
  OperationStoredEnvelope,
  OperationStoredRecordV1,
} from "../core/ports/operation-repository.js";
import type {
  ResourceReferenceTxnError,
  ResourceReferenceTxnPort,
} from "../../storage/resource-reference-txn.js";

function ownData(input: unknown, key: string): unknown {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function copyExactRef<K extends string>(input: unknown, kind: K): ExactRef<K> | undefined {
  const decoded = decodeExactRefV1(input, kind);
  return decoded.status === "ok" ? Object.freeze({ ...decoded.value }) : undefined;
}

function mapResourceReferenceTxnError(
  error: ResourceReferenceTxnError,
  refs: Readonly<{
    operationRef?: ExactRef<"operation">;
    attemptRef?: ExactRef<"attempt">;
  }>,
): ResourceReferenceTxnError {
  const resourceRef = copyExactRef(error.safeContext.resourceRef, "result-resource");
  return Object.freeze({
    name: "ResourceReferenceTxnError",
    code: error.code,
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({
      ...(refs.operationRef ? { operationRef: Object.freeze({ ...refs.operationRef }) } : {}),
      ...(refs.attemptRef ? { attemptRef: Object.freeze({ ...refs.attemptRef }) } : {}),
      ...(resourceRef ? { resourceRef } : {}),
    }),
  });
}

function envelopeFromRecord(
  record: OperationStoredRecordV1,
  revision: number,
  namespaceDigest: `sha256:${string}`,
  bytes: Uint8Array,
): OperationStoredEnvelope {
  return Object.freeze({
    ref: Object.freeze({
      kind: OPERATION_AGGREGATE_KIND_V1,
      id: record.operation.ref.id,
      revision,
    }),
    ownerDigest: namespaceDigest,
    valueDigest: sha256Digest(bytes),
    record,
  });
}

function invalidFactory(): never {
  throw Object.freeze({
    name: "ResourceReferenceTxnError",
    code: "RUNTIME_OPTIONS_INVALID",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({}),
  });
}

export function createOperationDispatchUseFence(input: Readonly<{
  txn: ResourceReferenceTxnPort;
  namespaceDigest: `sha256:${string}`;
}>): OperationDispatchUseFencePort {
  const txn = input.txn;
  const namespaceDigest = input.namespaceDigest;
  const commit = ownData(txn, "commitDispatchedWithUse");
  const close = ownData(txn, "closeAttemptUses");
  const inspect = ownData(txn, "inspectOpen");
  if (typeof commit !== "function" || typeof close !== "function" || typeof inspect !== "function") {
    return invalidFactory();
  }
  const capturedCommit = commit as ResourceReferenceTxnPort["commitDispatchedWithUse"];
  const capturedClose = close as ResourceReferenceTxnPort["closeAttemptUses"];
  const capturedInspect = inspect as ResourceReferenceTxnPort["inspectOpen"];
  void capturedInspect;

  return Object.freeze({
    async commitDispatchedWithUse(
      command: Parameters<OperationDispatchUseFencePort["commitDispatchedWithUse"]>[0],
    ) {
      const bytes = OPERATION_STORED_RECORD_CODEC_V1.encode(command.nextAggregate);
      const result = await capturedCommit.call(txn, Object.freeze({
        aggregate: Object.freeze({
          id: command.nextAggregate.operation.ref.id,
          expectedRevision: command.expectedAggregateRevision,
          codecId: OPERATION_STORED_RECORD_CODEC_V1.codecId,
          codecVersion: OPERATION_STORED_RECORD_CODEC_V1.codecVersion,
          value: bytes,
        }),
        attemptRef: command.attemptRef,
        sessionRef: command.sessionRef,
        purpose: command.resourceUse.purpose,
        bindings: command.resourceUse.bindings,
        batchGuardDigest: command.resourceUse.batchGuardDigest,
        idempotencyKey: command.idempotencyKey,
        inputFingerprint: command.inputFingerprint,
        acceptedClock: command.acceptedClock,
      }));
      if (result.status === "error") {
        throw mapResourceReferenceTxnError(result.error, {
          operationRef: command.nextAggregate.operation.ref,
          attemptRef: command.attemptRef,
        });
      }
      if (
        result.opened < 1 ||
        result.opened > 32 ||
        result.aggregateRevision !== command.expectedAggregateRevision + 1
      ) {
        throw Object.freeze({
          name: "ResourceReferenceTxnError",
          code: "STORAGE_UNAVAILABLE",
          retryable: false,
          recovery: "none",
          safeContext: Object.freeze({
            operationRef: Object.freeze({ ...command.nextAggregate.operation.ref }),
            attemptRef: Object.freeze({ ...command.attemptRef }),
          }),
        });
      }
      return Object.freeze({
        envelope: envelopeFromRecord(
          command.nextAggregate,
          result.aggregateRevision,
          namespaceDigest,
          bytes,
        ),
        opened: result.opened,
      });
    },

    async closeAttemptUses(
      command: Parameters<OperationDispatchUseFencePort["closeAttemptUses"]>[0],
    ) {
      const bytes = OPERATION_STORED_RECORD_CODEC_V1.encode(command.nextAggregate);
      const result = await capturedClose.call(txn, Object.freeze({
        attemptRef: command.attemptRef,
        idempotencyKey: command.idempotencyKey,
        inputFingerprint: command.inputFingerprint,
        acceptedClock: command.acceptedClock,
        aggregate: Object.freeze({
          id: command.nextAggregate.operation.ref.id,
          expectedRevision: command.expectedAggregateRevision,
          codecId: OPERATION_STORED_RECORD_CODEC_V1.codecId,
          codecVersion: OPERATION_STORED_RECORD_CODEC_V1.codecVersion,
          value: bytes,
        }),
      }));
      if (result.status === "error") {
        throw mapResourceReferenceTxnError(result.error, {
          operationRef: command.nextAggregate.operation.ref,
          attemptRef: command.attemptRef,
        });
      }
      const revision = result.aggregateRevision ?? command.expectedAggregateRevision + 1;
      if (revision !== command.expectedAggregateRevision + 1) {
        throw Object.freeze({
          name: "ResourceReferenceTxnError",
          code: "STORAGE_UNAVAILABLE",
          retryable: false,
          recovery: "none",
          safeContext: Object.freeze({
            operationRef: Object.freeze({ ...command.nextAggregate.operation.ref }),
            attemptRef: Object.freeze({ ...command.attemptRef }),
          }),
        });
      }
      return envelopeFromRecord(command.nextAggregate, revision, namespaceDigest, bytes);
    },
  });
}
