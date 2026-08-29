import type { M3AgentLoopHandleV1 } from "../domain/m3-agent-loop.js";

export type M3AgentLoopErrorCodeV1 =
  | "AGENT_INPUT_INVALID"
  | "AGENT_START_DENIED"
  | "AGENT_START_TIMEOUT"
  | "IDEMPOTENCY_CONFLICT";

export type M3AgentLoopResultV1 =
  | Readonly<{ status: "ok"; handle: M3AgentLoopHandleV1 }>
  | Readonly<{ status: "error"; code: M3AgentLoopErrorCodeV1 }>;

export type M3AgentLoopSourceV1 = Readonly<{
  start(input: unknown): Promise<M3AgentLoopResultV1>;
}>;
