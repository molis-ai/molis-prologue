export interface OperationP0ApiV1 {
  prepare(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  cancel(input: unknown): Promise<unknown>;
}

export interface RecoveryStatusP0ApiV1 {
  inspect(input: unknown): Promise<unknown>;
}

export interface SessionP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  setArchiveState(input: unknown): Promise<unknown>;
}

export interface SessionRecoverP0PartialV1 {
  readonly sessions: SessionP0ApiV1;
  readonly operations: OperationP0ApiV1;
  readonly recovery: RecoveryStatusP0ApiV1;
}
