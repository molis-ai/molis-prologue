import { createRuntime, PACKAGE_NAME } from "@prologue/sdk";
import type { M3AgentRuntimeP0V1 } from "@prologue/sdk/agent";
import type { M3PolicyRuntimeP0V1 } from "@prologue/sdk/permissions";
import type { M3ToolRuntimeP0V1 } from "@prologue/sdk/tool";

void PACKAGE_NAME;
void createRuntime;

type AgentKey = keyof M3AgentRuntimeP0V1;
const AGENT_KEYS: readonly AgentKey[] = ["activate", "continue", "control", "prepare", "settle", "start"];
void AGENT_KEYS;
type ToolKey = keyof M3ToolRuntimeP0V1;
const TOOL_KEYS: readonly ToolKey[] = ["prepare"];
void TOOL_KEYS;
type PolicyKey = keyof M3PolicyRuntimeP0V1;
const POLICY_KEYS: readonly PolicyKey[] = ["evaluate"];
void POLICY_KEYS;

export const SMOKE = "minimal-agent" as const;
