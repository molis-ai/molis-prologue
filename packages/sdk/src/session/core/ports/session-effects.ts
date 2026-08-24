import type {
  ExactRef,
  OwnerScope,
} from "../../../kernel/identity.js";

export interface SessionEffectsPort {
  sampleClock(): unknown;
  provisionSessionKeyScope(input: Readonly<{
    owner: OwnerScope;
    aad: string;
    idempotencyKey: string;
  }>): Promise<unknown>;
  destroySessionKeyScope(input: Readonly<{
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<unknown>;
}
