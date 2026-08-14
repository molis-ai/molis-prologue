export type AgentExecutionMode = "plan" | "build" | "ask" | "debug";
export type RefinementMode = "off" | "on";

export const AGENT_EXECUTION_MODES = Object.freeze(["plan", "build", "ask", "debug"] as const);
export const REFINEMENT_MODES = Object.freeze(["off", "on"] as const);

export function isAgentExecutionMode(value: unknown): value is AgentExecutionMode {
  return value === "plan" || value === "build" || value === "ask" || value === "debug";
}

export function isRefinementMode(value: unknown): value is RefinementMode {
  return value === "off" || value === "on";
}
