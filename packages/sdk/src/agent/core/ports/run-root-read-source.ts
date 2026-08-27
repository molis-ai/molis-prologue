import type { ExactRef } from "../../../kernel/identity.js";
import type { AgentRunState } from "../domain/run.js";

export interface AgentRunRootReadInputV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
}

export interface AgentRunRootViewV1 {
  readonly schemaVersion: 1;
  readonly runRef: ExactRef<"agent-run">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: AgentRunState;
}

export type AgentRunRootReadErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "RUN_NOT_FOUND"
  | "STORAGE_CORRUPT"
  | "STORAGE_UNAVAILABLE";

export type AgentRunRootReadResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: AgentRunRootViewV1 }>
  | Readonly<{
    readonly status: "error";
    readonly code: AgentRunRootReadErrorCodeV1;
  }>;

export interface AgentRunRootReadSourceV1 {
  get(input: AgentRunRootReadInputV1): Promise<AgentRunRootReadResultV1>;
}
