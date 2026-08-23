import type { CredentialP0ApiV1 } from "./credential-p0-api.js";
import type { ModelCallP0ApiV1 } from "./model-call-p0-api.js";
import type { ModelCatalogP0ApiV1 } from "./model-catalog-p0-api.js";

export type { CredentialP0ApiV1 } from "./credential-p0-api.js";
export type { ModelCallP0ApiV1 } from "./model-call-p0-api.js";
export type { ModelCatalogP0ApiV1 } from "./model-catalog-p0-api.js";

export interface ModelRuntimeP0PartialV1 {
  readonly credentials: CredentialP0ApiV1;
  readonly models: ModelCatalogP0ApiV1;
  readonly modelCalls: ModelCallP0ApiV1;
}
