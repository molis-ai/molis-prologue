import type { ExactRef } from "../../../kernel/identity.js";

export type RunRootReadStateV1 =
  | "prepared"
  | "running"
  | "waiting-input"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation-required";

export type RunRootReadInputV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
}>;

export type RunRootReadValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: RunRootReadStateV1;
}>;

export type RunRootReadErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "RUN_NOT_FOUND"
  | "STORAGE_CORRUPT"
  | "STORAGE_UNAVAILABLE";

export type RunRootReadResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: RunRootReadValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: RunRootReadErrorCodeV1 }>;

export interface RunRootReadPort {
  get(input: RunRootReadInputV1): Promise<RunRootReadResultV1>;
}
