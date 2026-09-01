import type { M3AuthorizedEffectHandleV1 } from "../domain/m3-authorized-effect.js";

export type M3AuthorizedEffectErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_NOT_FOUND"
  | "EFFECT_INVALID_TRANSITION"
  | "EFFECT_STALE_REVISION"
  | "EFFECT_REVISION_EXHAUSTED"
  | "IDEMPOTENCY_CONFLICT";

export type M3AuthorizedEffectResultV1 =
  | Readonly<{ status: "ok"; handle: M3AuthorizedEffectHandleV1 }>
  | Readonly<{ status: "error"; code: M3AuthorizedEffectErrorCodeV1 }>;

export type M3AuthorizedEffectSourceV1 = Readonly<{
  authorize(input: unknown): Promise<M3AuthorizedEffectResultV1>;
}>;
