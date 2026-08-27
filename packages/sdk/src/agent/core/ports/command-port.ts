import type { ExactRef } from "../../../kernel/identity.js";
import type { ExecuteProgramIntentV1 } from "../domain/execute-program-intent.js";

export type CommandIntentV1 = ExecuteProgramIntentV1;

export type HostSecretInjectionPlanV1 = Readonly<{
  readonly consumerRef: ExactRef<"skill"> | ExactRef<"plugin">;
  readonly requirementsFingerprint: `sha256:${string}`;
  readonly bindings: readonly Readonly<{
    readonly requirementId: string;
    readonly kind: "environment" | "credential-file";
    readonly injectionName: string;
    readonly bindingRef: ExactRef<"host-secret-binding">;
    readonly expectedBindingRevision: number;
  }>[];
}>;

export type AuthorizedExecutionV1<TIntent> = Readonly<{
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly intent: TIntent;
  readonly effectRef: ExactRef<"effect">;
  readonly authorizationGrantRef?: ExactRef<"authorization-grant">;
  readonly policyReceiptRef: ExactRef<"policy-receipt">;
  readonly sandboxLeaseRef: ExactRef<"sandbox-lease">;
  readonly dispatchFenceRef: ExactRef<"dispatch-fence">;
  readonly secretInjectionPlan?: HostSecretInjectionPlanV1;
  readonly canonicalInputHash: `sha256:${string}`;
  readonly idempotencyKey: string;
}>;

export type CommandCancelInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly executionRef: ExactRef<"host-execution">;
  readonly expectedRevision: number;
  readonly operationRef: ExactRef<"operation">;
  readonly idempotencyKey: string;
}>;

export type CommandOperation = "execute" | "cancel";

export type HostExecuteReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly classification: "succeeded" | "failed" | "unknown";
  readonly exitCode: number | null;
  readonly spawnCount: 0 | 1;
  readonly observedBytes: number;
  readonly retainedBytes: number;
}>;

export type CommandErrorCode =
  | "COMMAND_INTENT_INVALID"
  | "SECRET_INJECTION_UNSUPPORTED"
  | "COMMAND_EXECUTION_UNAVAILABLE"
  | "COMMAND_NOT_FOUND"
  | "COMMAND_DENIED"
  | "COMMAND_PROTOCOL_INVALID"
  | "ROOT_GRANT_REQUIRED"
  | "ROOT_GRANT_REVOKED"
  | "ROOT_REVISION_CONFLICT"
  | "ROOT_INPUT_INVALID"
  | "PATH_STALE"
  | "PATH_OUTSIDE_ROOT"
  | "PATH_UNSUPPORTED_TYPE"
  | "SANDBOX_LEASE_NOT_FOUND"
  | "SANDBOX_LEASE_EXPIRED"
  | "SANDBOX_LEASE_REVOKED"
  | "SANDBOX_ASSERT_MISMATCH"
  | "SANDBOX_PROTOCOL_INVALID"
  | "CLOCK_UNSAFE";

export type CommandError = Error & Readonly<{
  readonly name: "CommandError";
  readonly code: CommandErrorCode;
  readonly retry: "never" | "same_input" | "after_restart";
  readonly recovery: "fix_input" | "none" | "reopen_runtime" | "reauthorize" | "inspect_root" | "resume";
  readonly operation: CommandOperation;
  readonly currentRevision?: number;
}>;

export interface CommandPort {
  execute(input: AuthorizedExecutionV1<CommandIntentV1>): Promise<HostExecuteReceiptV1>;
  cancel(input: CommandCancelInputV1): Promise<never>;
}
