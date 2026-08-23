export type CancelOperationInput = unknown;
export type OperationMutationReceipt = unknown;
export type OperationSnapshot = unknown;
export type PrepareOperationInput = unknown;

export interface OperationP0ApiV1 {
  prepare(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  cancel(input: unknown): Promise<unknown>;
}
