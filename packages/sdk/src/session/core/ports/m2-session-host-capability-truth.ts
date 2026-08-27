import type { Sha256Digest } from "../domain/result-resource.js";

export interface M2SessionHostCapabilityV1 {
  readonly id: string;
  readonly major: 1;
  readonly minor: number;
}

export interface M2SessionHostCapabilityTruthV1 {
  readonly schemaVersion: 1;
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly capabilities: readonly M2SessionHostCapabilityV1[];
}

export interface M2SessionHostCapabilityTruthPortV1 {
  inspect(input: Readonly<{ signal?: AbortSignal }>): Promise<M2SessionHostCapabilityTruthV1>;
}
