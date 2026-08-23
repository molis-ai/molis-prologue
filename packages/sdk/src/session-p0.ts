export interface OperationP0ApiV1 {
  prepare(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  cancel(input: unknown): Promise<unknown>;
}

export interface SessionP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  setArchiveState(input: unknown): Promise<unknown>;
}
