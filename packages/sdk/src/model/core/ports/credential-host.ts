import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import type { SecretIngress } from "../../../kernel/core/index.js";

/**
 * Internal application Port for one-way credential secret operations.
 * Not exported from any public SDK package entrypoint.
 *
 * Production adapter (WO-ITEM-03-006) maps this to accepted SecureContentHostPort.
 * This module only freezes the closed surface; no Host I/O lives here.
 */
export interface CredentialHostPort {
  writeSecret(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secret: SecretIngress;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    secureContentRef: ExactRef<"secure-content">;
    /** Domain-separated digest over safe SecureContent receipt fields; not a secret fingerprint. */
    receiptDigest: `sha256:${string}`;
  }>>;

  authorizeUse(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secureContentRef: ExactRef<"secure-content">;
    purpose: "provider_auth";
    requestDigest: `sha256:${string}`;
  }>): Promise<Readonly<{
    credentialUseTokenRef: string;
    expiresAtMs: number;
    receiptDigest: `sha256:${string}`;
  }>>;

  destroySecret(input: Readonly<{
    owner: OwnerScope;
    credentialRef: ExactRef<"credential">;
    secureContentRef: ExactRef<"secure-content">;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    keyDestroyed: true;
    cleanup: "pending" | "complete";
    receiptDigest: `sha256:${string}`;
  }>>;
}
