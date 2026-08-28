export interface AppDataCollectionP0ApiV1 {
  attachCollection(input: unknown): Promise<unknown>;
}

export interface AppDataRecordP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  replace(input: unknown): Promise<unknown>;
  delete(input: unknown): Promise<unknown>;
  query(input: unknown): Promise<unknown>;
}

export interface AppDataRecoveryP0ApiV1 {
  inspectRecovery(input: unknown): Promise<unknown>;
  terminalizeRecovery(input: unknown): Promise<unknown>;
  pruneRecovery(input: unknown): Promise<unknown>;
}

export interface AppDataP0PartialV1 {
  readonly collections: AppDataCollectionP0ApiV1;
  readonly records: AppDataRecordP0ApiV1;
  readonly recovery: AppDataRecoveryP0ApiV1;
}
