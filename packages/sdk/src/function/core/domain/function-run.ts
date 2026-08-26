import type { ExactRef } from "../../../kernel/identity.js";

export type ProductFunctionRunOpenStatusV1 =
  | "known_not_dispatched"
  | "dispatched"
  | "unknown";

export type ProductFunctionRunOpenV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly status: ProductFunctionRunOpenStatusV1;
  readonly dispatchReceiptRef?: ExactRef<"model-network-dispatch">;
}>;

export const PRODUCT_FUNCTION_RUN_EXECUTE_KEYS = Object.freeze([
  "schemaVersion",
  "attemptRef",
  "ref",
  "networkRequestDigest",
  "guardDigest",
  "receiptDigest",
  "dispatchFingerprint",
  "useTokenRef",
  "credentialRef",
  "sandboxLeaseRef",
  "policyReceiptRef",
  "effectRef",
  "dispatchFenceRef",
  "targetFingerprint",
  "connectTimeoutMs",
  "idleTimeoutMs",
  "totalTimeoutMs",
  "requestBodyDigest",
  "body",
] as const);

export function isProductFunctionRunOpenStatusV1(
  value: unknown,
): value is ProductFunctionRunOpenStatusV1 {
  return value === "known_not_dispatched" || value === "dispatched" || value === "unknown";
}
