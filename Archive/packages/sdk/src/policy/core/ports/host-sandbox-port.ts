import type { ExactRef } from "../../../kernel/identity.js";
import type { SandboxModeV1 } from "../domain/sandbox-mode.js";

export type HostSandboxOperationV1 = "capabilities" | "apply" | "assert" | "revoke";

export type SandboxLeaseSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly leaseVersion: "sandbox-lease-v1";
  readonly ref: ExactRef<"sandbox-lease">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mode: SandboxModeV1;
  readonly expectedCapabilityDigest: `sha256:${string}`;
  readonly issuedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly status: "active" | "expired" | "revoked";
}>;

export type SandboxLeaseAssertFactV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly leaseVersion: "sandbox-lease-v1";
  readonly ref: ExactRef<"sandbox-lease">;
  readonly status: "active";
}>;

export type HostSandboxCapabilitiesSnapshotV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly hostSandboxVersion: "host-sandbox-v1";
  readonly osAdapter: "none";
  readonly provenBoundaries: readonly [];
}>;

export interface HostSandboxPort {
  capabilities(input: unknown): Promise<HostSandboxCapabilitiesSnapshotV1>;
  apply(input: unknown): Promise<SandboxLeaseSnapshotV1>;
  assert(input: unknown): Promise<SandboxLeaseAssertFactV1>;
  revoke(input: unknown): Promise<SandboxLeaseSnapshotV1>;
}
