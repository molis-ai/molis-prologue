import type { ExactRef } from "../../../kernel/identity.js";
import type {
  OperationDispatchResourceUseV1,
} from "./result-resource-use.js";
import type {
  OperationAcceptedClockV1,
  OperationStoredEnvelope,
  OperationStoredRecordV1,
} from "./operation-repository.js";

export interface OperationDispatchUseFencePort {
  commitDispatchedWithUse(input: Readonly<{
    expectedAggregateRevision: number;
    nextAggregate: OperationStoredRecordV1;
    resourceUse: OperationDispatchResourceUseV1;
    acceptedClock: OperationAcceptedClockV1;
    attemptRef: ExactRef<"attempt">;
    sessionRef: ExactRef<"session">;
    idempotencyKey: string;
    inputFingerprint: `sha256:${string}`;
  }>): Promise<Readonly<{
    envelope: OperationStoredEnvelope;
    opened: number;
  }>>;
  closeAttemptUses(input: Readonly<{
    expectedAggregateRevision: number;
    nextAggregate: OperationStoredRecordV1;
    acceptedClock: OperationAcceptedClockV1;
    attemptRef: ExactRef<"attempt">;
    idempotencyKey: string;
    inputFingerprint: `sha256:${string}`;
  }>): Promise<OperationStoredEnvelope>;
}
