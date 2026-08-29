import type { ExactRef } from "../../../kernel/identity.js";

export type AgentLifecycleBindingErrorCodeV1 =
  | "IDEMPOTENCY_CONFLICT"
  | "AGENT_LIFECYCLE_RELATION_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export type AgentLifecycleEventAppendErrorCodeV1 =
  | "EVENT_INVALID"
  | "EVENT_GAP"
  | "EVENT_SEQUENCE_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";

export type AgentLifecycleOperationFactCitationV1 = Readonly<{
  ref: ExactRef<"operation">;
  commandId: `sha256:${string}`;
  commandFingerprint: `sha256:${string}`;
}>;

export type AgentLifecycleDurableRelationReceiptV1 = Readonly<{
  schemaVersion: 1;
  relationToken: string;
  requestFingerprint: `sha256:${string}`;
}>;

export type AgentLifecycleOperationBindingV1 = Readonly<{
  schemaVersion: 1;
  bindingFingerprint: `sha256:${string}`;
  operationFact: AgentLifecycleOperationFactCitationV1;
  relationReceipt: AgentLifecycleDurableRelationReceiptV1;
}>;

export type AgentLifecycleOperationBindingResultV1 =
  | Readonly<{ status: "ok"; binding: AgentLifecycleOperationBindingV1 }>
  | Readonly<{ status: "error"; code: AgentLifecycleBindingErrorCodeV1 }>;

export type AgentLifecycleEventReceiptV1 = Readonly<{
  schemaVersion: 1;
  streamRef: ExactRef<"event-stream">;
  eventId: `evt_run_${string}`;
  receiptToken: string;
}>;

export type AgentLifecycleEventAppendResultV1 =
  | Readonly<{ status: "ok"; receipt: AgentLifecycleEventReceiptV1 }>
  | Readonly<{ status: "error"; code: AgentLifecycleEventAppendErrorCodeV1 }>;

export type AgentLifecycleOperationBindingPortV1 = Readonly<{
  bind(input: unknown): Promise<AgentLifecycleOperationBindingResultV1>;
}>;

export type AgentLifecycleEventPortV1 = Readonly<{
  append(intent: unknown): Promise<AgentLifecycleEventAppendResultV1>;
}>;
