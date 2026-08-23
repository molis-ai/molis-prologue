import type { ModelResolutionService } from "../application/resolve-model.js";

export type ResolveModelInput = Parameters<ModelResolutionService["resolve"]>[0];
export type ModelResolutionReceipt = Awaited<
  ReturnType<ModelResolutionService["resolve"]>
>;

export interface ModelResolutionP0ApiV1 {
  resolve(input: ResolveModelInput): Promise<ModelResolutionReceipt>;
}
