import type { ExactRef } from "../../../kernel/identity.js";
import { decodeExactRefV1 } from "../../../kernel/core/index.js";

export type OperationRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"operation"> }>
  | Readonly<{ readonly status: "invalid" }>;

function invalidVerdict(): OperationRefValidationResult {
  return Object.freeze({ status: "invalid" as const });
}

export function validateOperationRef(input: unknown): OperationRefValidationResult {
  try {
    const decoded = decodeExactRefV1(input, "operation");
    if (decoded.status !== "ok") {
      return invalidVerdict();
    }
    return Object.freeze({
      status: "valid" as const,
      ref: Object.freeze({ ...decoded.value }),
    });
  } catch {
    return invalidVerdict();
  }
}
