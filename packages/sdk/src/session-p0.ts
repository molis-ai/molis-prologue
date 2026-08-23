export interface EventP0ApiV1 {
  subscribe(input: unknown): unknown;
}

export interface OperationP0ApiV1 {
  prepare(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  cancel(input: unknown): Promise<unknown>;
}

export interface RecoveryStatusP0ApiV1 {
  inspect(input: unknown): Promise<unknown>;
}

export interface ResultResourceP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  read(input: unknown): unknown;
}

export interface SessionDirectoryP0ApiV1 {
  getDirectoryEntry(input: unknown): Promise<unknown>;
}

export interface SessionP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  setArchiveState(input: unknown): Promise<unknown>;
}

export interface SessionP0PartialV1 {
  readonly sessions: SessionP0ApiV1;
  readonly operations: OperationP0ApiV1;
  readonly resultResources: ResultResourceP0ApiV1;
}

export interface SessionRecoverP0PartialV1 {
  readonly sessions: SessionP0ApiV1;
  readonly operations: OperationP0ApiV1;
  readonly recovery: RecoveryStatusP0ApiV1;
}
