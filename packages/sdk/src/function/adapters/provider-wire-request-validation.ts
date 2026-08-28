import { validateProviderWireRequest } from "../../model/core/index.js";
import type { RunPreparedAttemptProviderWireRequestValidationResultV1, RunPreparedAttemptProviderWireRequestValidationDependencyPort } from "../core/ports/run-prepared-attempt-dependencies.js";

function validate(input: unknown): RunPreparedAttemptProviderWireRequestValidationResultV1<ReturnType<typeof validateProviderWireRequest>> {
  try {
    const value = validateProviderWireRequest(input);
    return Object.freeze({ status: "ok" as const, value, bodyDigest: value.bodyDigest });
  } catch {
    return Object.freeze({ status: "error" as const });
  }
}

export function createProviderWireRequestValidationAdapterV1(): RunPreparedAttemptProviderWireRequestValidationDependencyPort<ReturnType<typeof validateProviderWireRequest>> {
  return Object.freeze({ validate });
}
