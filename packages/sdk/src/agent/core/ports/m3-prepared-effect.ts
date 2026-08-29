import type {
  M3PreparedEffectHandleV1,
  M3PreparedEffectInspectResultV1,
} from "../domain/m3-prepared-effect.js";

export type M3PreparedEffectPrepareErrorCodeV1 =
  | "EFFECT_INVALID"
  | "EFFECT_ALREADY_EXISTS"
  | "IDEMPOTENCY_CONFLICT"
  | "EFFECT_STALE_REVISION";

export type M3PreparedEffectPrepareResultV1 =
  | Readonly<{ status: "ok"; handle: M3PreparedEffectHandleV1 }>
  | Readonly<{ status: "error"; code: M3PreparedEffectPrepareErrorCodeV1 }>;

export type M3PreparedEffectSourceV1 = Readonly<{
  prepare(input: unknown): Promise<M3PreparedEffectPrepareResultV1>;
  inspect(input: unknown): Promise<M3PreparedEffectInspectResultV1>;
}>;
