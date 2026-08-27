import type { ExactRef } from "../../../kernel/identity.js";

export type StrategyResolutionLocatorV1 = Readonly<{
  readonly ref: ExactRef<"strategy-resolution">;
  readonly refinementAvailable: boolean;
}>;

export type StrategyResolutionPortErrorCodeV1 =
  | "STRATEGY_REGISTRY_INVALID"
  | "STRATEGY_UNAVAILABLE";

export type StrategyResolutionPortResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: StrategyResolutionLocatorV1 }>
  | Readonly<{ readonly status: "error"; readonly code: StrategyResolutionPortErrorCodeV1 }>;

export type StrategyResolutionPortV1 = Readonly<{
  readonly resolve: (input: unknown) => StrategyResolutionPortResultV1;
}>;
