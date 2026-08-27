import type { ExactRef } from "../../kernel/identity.js";
import type {
  CanonicalEventPage,
  OperationMutationReceipt,
  OperationSnapshot,
  PrepareAttemptInput,
  PrepareOperationInput,
  ReadCanonicalEventsInput,
  RecoveryStatusApi,
  RecoveryStatusSnapshot,
  ResultResourceReadStream,
  ResultResourceSnapshot,
  SessionCreateInput,
  SessionSnapshot,
} from "../core/index.js";

export interface M2ResultResourceHandleV1 {
  readonly snapshot: ResultResourceSnapshot;
  readonly read: (input: Readonly<{
    range?: Readonly<{ offset: number; length: number }>;
    signal?: AbortSignal;
  }>) => ResultResourceReadStream;
}

/**
 * Module-local M2 facade. The package/runtime binding remains owned by
 * WO-ITEM-01-026; this interface deliberately adds no lifecycle or Host API.
 */
export interface M2SessionRuntimeV1 {
  createSession(input: SessionCreateInput): Promise<SessionSnapshot>;
  resumeSession(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  createOperation(input: PrepareOperationInput): Promise<OperationMutationReceipt>;
  prepareAttempt(input: PrepareAttemptInput): Promise<OperationMutationReceipt>;
  inspectOperation(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  readEvents(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
  inspectResultResource(ref: ExactRef<"result-resource">): Promise<M2ResultResourceHandleV1>;
  inspectRecovery(input: Parameters<RecoveryStatusApi["inspect"]>[0]): Promise<RecoveryStatusSnapshot>;
}
