import type { ProductFunctionRunOpenV1 } from "../domain/function-run.js";
import type { ProductFunctionPrepareSourceErrorValueV1 } from "../core/domain/prepare-source-error.js";
import type { ExactRef } from "../../kernel/identity.js";

export type { ProductFunctionRunOpenV1 } from "../domain/function-run.js";

export type ProductFunctionRunValueV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly executeIntent: Readonly<{
    readonly phase: "execute";
    readonly operationRef: ExactRef<"operation">;
    readonly attemptRef: ExactRef<"attempt">;
    readonly connectTimeoutMs: number;
    readonly idleTimeoutMs: number;
    readonly totalTimeoutMs: number;
  }>;
  readonly open: ProductFunctionRunOpenV1;
}>;

export type ProductFunctionRunResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: ProductFunctionRunValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly error: ProductFunctionPrepareSourceErrorValueV1;
    }>;

export interface ProductFunctionRunPort {
  run(input: unknown): Promise<ProductFunctionRunResultV1>;
}
