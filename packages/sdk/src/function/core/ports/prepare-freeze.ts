import type { ExactRef } from "../../../kernel/identity.js";
import type { ProductFunctionPrepareFreezeResourceV1 } from "../domain/prepare-freeze-plan.js";

export type { ProductFunctionPrepareFreezeResourceV1 } from "../domain/prepare-freeze-plan.js";

export type ProductFunctionPrepareFreezableKindV1 = "product-function" | "contract";

export interface ProductFunctionPrepareFreezeOnlyPortV1<
  K extends ProductFunctionPrepareFreezableKindV1,
  Receipt = unknown,
> {
  freeze(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly operationRef: ExactRef<"operation">;
    readonly resources: K extends "product-function"
      ? readonly [ProductFunctionPrepareFreezeResourceV1<"product-function">]
      : readonly [
          ProductFunctionPrepareFreezeResourceV1<"contract">,
          ProductFunctionPrepareFreezeResourceV1<"contract">,
        ];
    readonly capabilityContextDigest: `sha256:${string}`;
    readonly idempotencyKey: string;
  }): Promise<Receipt>;
}

export interface ProductFunctionPrepareReadOnlyPortV1<Receipt = unknown> {
  readBundle(input: {
    readonly bundleRef: ExactRef<"frozen-resource-bundle">;
    readonly expectedReceiptDigest: `sha256:${string}`;
    readonly sessionRef: ExactRef<"session">;
    readonly operationRef: ExactRef<"operation">;
    readonly capabilityContextDigest: `sha256:${string}`;
  }): Promise<Receipt>;
}
