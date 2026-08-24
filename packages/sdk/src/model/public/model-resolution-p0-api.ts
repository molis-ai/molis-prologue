import type { ModelResolutionService } from "../core/index.js";

export type ResolveModelInput = Parameters<ModelResolutionService["resolve"]>[0];
export type ModelResolutionReceipt = Awaited<
  ReturnType<ModelResolutionService["resolve"]>
>;

export interface ModelResolutionP0ApiV1 {
  resolve(input: ResolveModelInput): Promise<ModelResolutionReceipt>;
}
