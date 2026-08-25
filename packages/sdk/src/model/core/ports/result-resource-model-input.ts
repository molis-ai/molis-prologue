import type { ExactRef } from "../../../kernel/identity.js";

export interface ResultResourceUseBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

export interface ResultResourceUseBindingPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: `sha256:${string}`;
  }>>;
}
