import {
  readClosedDataObject,
  snapshotValue,
  validateAttemptRef,
} from "../domain/attempt.js";
import { validateOperationRef } from "../domain/operation-ref.js";

const INPUT_KEYS = Object.freeze([
  "outcome",
  "facts",
  "operationRef",
  "attemptRef",
  "errorCode",
] as const);

export type ProductFunctionPreparationCancelledSignalReceipt = Readonly<{
  readonly signal: AbortSignal;
}>;

function invalid(): never {
  throw Object.freeze({
    code: "OPERATION_INVALID" as const,
    retry: "never" as const,
    recovery: "fix_input" as const,
  });
}

export function projectProductFunctionPreparationCancelledSignal(
  raw: unknown,
): ProductFunctionPreparationCancelledSignalReceipt {
  const value = readClosedDataObject(raw, INPUT_KEYS);
  if (!value) invalid();
  if (snapshotValue(value, "outcome") !== "cancelled") invalid();
  if (snapshotValue(value, "errorCode") !== "FUNCTION_CANCELLED") invalid();
  const facts = snapshotValue(value, "facts");
  if (!Array.isArray(facts) || facts.length !== 0) invalid();
  const operation = validateOperationRef(snapshotValue(value, "operationRef"));
  const attempt = validateAttemptRef(snapshotValue(value, "attemptRef"));
  if (operation.status !== "valid" || attempt.status !== "valid") invalid();
  const controller = new AbortController();
  controller.abort();
  return Object.freeze({
    signal: controller.signal,
  });
}
