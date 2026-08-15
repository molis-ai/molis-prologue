import {
  type AgentLoopDomainResultV1,
  type AgentTurnProjectionV1,
  type AgentTurnRecordV1,
  copyAgentTurnRecordV1,
  createAgentLoopErrorV1,
  okResult,
} from "./run.js";

export function decodeAgentTurnRecordV1(input: unknown): AgentLoopDomainResultV1<AgentTurnRecordV1> {
  try {
    const record = copyAgentTurnRecordV1(input);
    return record ? okResult(record) : createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}

export function projectAgentTurnV1(input: unknown): AgentLoopDomainResultV1<AgentTurnProjectionV1> {
  try {
    const record = copyAgentTurnRecordV1(input);
    if (!record) {
      return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
    }
    return okResult(Object.freeze({
      ref: Object.freeze({
        kind: "agent-turn" as const,
        id: record.id,
        revision: record.revision,
      }),
      state: record.state,
      revision: record.revision,
      ordinal: record.ordinal,
    }));
  } catch {
    return createAgentLoopErrorV1("AGENT_COMMAND_INVALID");
  }
}
