import { persistHitlPairV1 } from "./persist-hitl-pair.js";
import { persistOrdinaryPendingRespondV1 } from "./persist-pending-respond.js";
import { persistHitlAdjustV1 } from "./persist-hitl-adjust.js";

export function respondPendingV1(input: unknown) {
  return persistOrdinaryPendingRespondV1(input);
}

export function respondHitlPendingV1(input: unknown) {
  return persistHitlPairV1(input);
}

export function adjustPreparedEffectV1(input: unknown) {
  return persistHitlAdjustV1(input);
}
