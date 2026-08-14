import { createPolicyDomainError } from "./policy.js";

export type EffectClass =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";

export function validateEffectClass(input: unknown): EffectClass {
  if (typeof input !== "string") {
    throw createPolicyDomainError({ reasonCode: "invalid_shape" });
  }
  if (
    input !== "safe_read"
    && input !== "mutating_local"
    && input !== "mutating_external"
    && input !== "user_visible_effect"
    && input !== "unknown"
  ) {
    throw createPolicyDomainError({ reasonCode: "invalid_value" });
  }
  return input;
}
