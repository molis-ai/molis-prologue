export interface CredentialP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  replace(input: unknown): Promise<unknown>;
  inspect(ref: unknown): Promise<unknown>;
  delete(input: unknown): Promise<unknown>;
}

export interface ModelCatalogP0ApiV1 {
  create(input: unknown): Promise<unknown>;
  update(input: unknown): Promise<unknown>;
  delete(input: unknown): Promise<unknown>;
  get(ref: unknown): Promise<unknown>;
  list(input: unknown): unknown;
  getPurposeBinding(purpose: unknown): Promise<unknown>;
  bindPurpose(input: unknown): Promise<unknown>;
  clearPurposeBinding(input: unknown): Promise<unknown>;
}

export interface ModelCallP0ApiV1 {
  start(input: unknown): Promise<unknown>;
}

export interface ModelResolutionP0ApiV1 {
  resolve(input: unknown): Promise<unknown>;
}

export interface ModelRuntimeP0PartialV1 {
  readonly credentials: CredentialP0ApiV1;
  readonly models: ModelCatalogP0ApiV1;
  readonly modelCalls: ModelCallP0ApiV1;
}
