import type { ExactRef } from "../../kernel/identity.js";
import { sha256Digest } from "../../kernel/sha256.js";
import type {
  OperationAcceptedClockV1,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
} from "./operation-repository.js";
import { encodeOperationStoredRecordV1 } from "./operation-repository.js";
import type { ResultResourceUseBinding } from "./resource-prerequisites.js";
import type {
  ResourceReferenceTxnError,
  ResourceReferenceTxnPort,
} from "../../storage/resource-reference-txn.js";

export type {
  ResourceReferenceTxnError,
  ResourceReferenceTxnPort,
} from "../../storage/resource-reference-txn.js";

export type ResourceUsePurposeV1 =
  | "model-input"
  | "function-input"
  | "tool-input"
  | "artifact-read"
  | "export";

export type ResourceUseStateV1 = "open" | "closed";

export interface ResourceUseRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly purpose: ResourceUsePurposeV1;
  readonly useGuardDigest: `sha256:${string}`;
  readonly batchGuardDigest: `sha256:${string}`;
  readonly state: ResourceUseStateV1;
}

export interface ResourceUseInspectPort {
  inspectOpen(ref: ExactRef<"result-resource">): Promise<"none" | "in-use">;
}

export interface OperationDispatchResourceUseV1 {
  readonly purpose: ResourceUsePurposeV1;
  readonly bindings: readonly ResultResourceUseBinding[];
  readonly batchGuardDigest: `sha256:${string}`;
}

export interface OperationDispatchUseFenceInput {
  readonly expectedAggregateRevision: number;
  readonly nextAggregate: OperationStoredRecordV1;
  readonly resourceUse: OperationDispatchResourceUseV1;
  readonly acceptedClock: OperationAcceptedClockV1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly sessionRef: ExactRef<"session">;
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
}

export interface OperationDispatchUseFencePort {
  commitDispatchedWithUse(input: Readonly<OperationDispatchUseFenceInput>): Promise<Readonly<{
    envelope: OperationStoredEnvelope;
    opened: number;
  }>>;
}

export interface OperationDispatchUseCloseInput {
  readonly expectedAggregateRevision: number;
  readonly nextAggregate: OperationStoredRecordV1;
  readonly acceptedClock: OperationAcceptedClockV1;
  readonly attemptRef: ExactRef<"attempt">;
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
}

const AGGREGATE_KIND = "operation.aggregate";
const CODEC_ID = "prologue.operation.aggregate";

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
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    return undefined;
  }
  const refKind = ownData(input, "kind");
  const id = ownData(input, "id");
  const revision = ownData(input, "revision");
  if (refKind !== kind || typeof id !== "string" || typeof revision !== "number") {
    return undefined;
  }
  return Object.freeze({ kind, id, revision });
}

export function mapResourceReferenceTxnError(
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
      kind: AGGREGATE_KIND,
      id: record.operation.ref.id,
      revision,
    }),
    ownerDigest: namespaceDigest,
    valueDigest: sha256Digest(bytes),
    record,
  });
}

export function createOperationDispatchUseFence(input: Readonly<{
  txn: ResourceReferenceTxnPort;
  namespaceDigest: `sha256:${string}`;
}>): OperationDispatchUseFencePort & ResourceUseInspectPort & {
  closeAttemptUses(input: Readonly<OperationDispatchUseCloseInput>): Promise<OperationStoredEnvelope>;
} {
  const txn = input.txn;
  const namespaceDigest = input.namespaceDigest;
  const commit = ownData(txn, "commitDispatchedWithUse");
  const close = ownData(txn, "closeAttemptUses");
  const inspect = ownData(txn, "inspectOpen");
  if (typeof commit !== "function" || typeof close !== "function" || typeof inspect !== "function") {
    throw Object.freeze({
      name: "ResourceReferenceTxnError",
      code: "RUNTIME_OPTIONS_INVALID",
      retryable: false,
      recovery: "none",
      safeContext: Object.freeze({}),
    });
  }
  const capturedCommit = commit as ResourceReferenceTxnPort["commitDispatchedWithUse"];
  const capturedClose = close as ResourceReferenceTxnPort["closeAttemptUses"];
  const capturedInspect = inspect as ResourceReferenceTxnPort["inspectOpen"];

  return Object.freeze({
    async commitDispatchedWithUse(command) {
      const bytes = encodeOperationStoredRecordV1(command.nextAggregate);
      const result = await capturedCommit.call(txn, Object.freeze({
        aggregate: Object.freeze({
          id: command.nextAggregate.operation.ref.id,
          expectedRevision: command.expectedAggregateRevision,
          codecId: CODEC_ID,
          codecVersion: 1 as const,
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

    async closeAttemptUses(command) {
      const bytes = encodeOperationStoredRecordV1(command.nextAggregate);
      const result = await capturedClose.call(txn, Object.freeze({
        attemptRef: command.attemptRef,
        idempotencyKey: command.idempotencyKey,
        inputFingerprint: command.inputFingerprint,
        acceptedClock: command.acceptedClock,
        aggregate: Object.freeze({
          id: command.nextAggregate.operation.ref.id,
          expectedRevision: command.expectedAggregateRevision,
          codecId: CODEC_ID,
          codecVersion: 1 as const,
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

    async inspectOpen(ref) {
      const result = await capturedInspect.call(txn, Object.freeze({ ref }));
      if (result.status === "error") {
        throw mapResourceReferenceTxnError(result.error, {});
      }
      return result.state;
    },
  });
}
