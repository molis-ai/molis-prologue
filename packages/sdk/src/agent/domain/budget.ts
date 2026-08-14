export interface AgentBudget {
  maxIterations: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxCostMicrounits?: number;
  wallTimeMs: number;
}

export type AgentBudgetDimension =
  | "maxIterations"
  | "maxInputTokens"
  | "maxOutputTokens"
  | "maxCostMicrounits"
  | "wallTimeMs";

export const AGENT_BUDGET_DECLARED_ORDER = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "maxCostMicrounits",
  "wallTimeMs",
] as const satisfies readonly AgentBudgetDimension[]);

export const AGENT_BUDGET_REQUIRED_ORDER = Object.freeze([
  "maxIterations",
  "maxInputTokens",
  "maxOutputTokens",
  "wallTimeMs",
] as const satisfies readonly AgentBudgetDimension[]);

const BOUNDS: Readonly<Record<AgentBudgetDimension, Readonly<{ min: number; max: number }>>> = Object.freeze({
  maxIterations: Object.freeze({ min: 1, max: 256 }),
  maxInputTokens: Object.freeze({ min: 1, max: 2_000_000 }),
  maxOutputTokens: Object.freeze({ min: 1, max: 2_000_000 }),
  maxCostMicrounits: Object.freeze({ min: 0, max: Number.MAX_SAFE_INTEGER }),
  wallTimeMs: Object.freeze({ min: 1_000, max: 86_400_000 }),
});

export function isAgentBudgetDimension(value: string): value is AgentBudgetDimension {
  return Object.prototype.hasOwnProperty.call(BOUNDS, value);
}

export function agentBudgetBounds(dimension: AgentBudgetDimension): Readonly<{ min: number; max: number }> {
  return BOUNDS[dimension];
}

/**
 * Returns the Contract bound to report when `value` is not an in-range integer.
 * `-0`, non-integers and values below min use the dimension minimum.
 */
export function agentBudgetViolatedLimit(dimension: AgentBudgetDimension, value: unknown): number | undefined {
  const bounds = BOUNDS[dimension];
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    Number.isInteger(value) &&
    value >= bounds.min &&
    value <= bounds.max
  ) {
    return undefined;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > bounds.max) {
    return bounds.max;
  }
  return bounds.min;
}

export function agentBudgetHostExceeded(inputValue: number, hostValue: number): boolean {
  return inputValue > hostValue;
}
