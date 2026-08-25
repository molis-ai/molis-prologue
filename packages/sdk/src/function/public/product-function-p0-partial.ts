import type { ProductFunctionPreparePort } from "../core/application/prepare-product-function.js";

export interface ProductFunctionPrepareP0ApiV1 {
  prepare(input: Parameters<ProductFunctionPreparePort["prepare"]>[0]): Promise<unknown>;
}

export interface ProductFunctionRunP0ApiV1 {
  run(input: unknown): Promise<unknown>;
}

export interface ProductFunctionP0PartialV1 {
  readonly prepare: ProductFunctionPrepareP0ApiV1;
  readonly run: ProductFunctionRunP0ApiV1;
}
