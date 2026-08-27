import type {
  AppIdentity,
  ExactRef,
  OwnerScope,
} from "../kernel/identity.js";
import type { SecretIngress } from "../kernel/core/index.js";
import type { ClockPort, ClockReading } from "../kernel/clock.js";
import type {
  AtomicStorePort,
  JournalStorePort,
  LeaseStorePort,
  SchemaMigrationHostPort,
} from "../kernel/store.js";

export type { ClockPort, ClockReading } from "../kernel/clock.js";
export type {
  AtomicStorePort,
  CanonicalStoreCodec,
  CanonicalStoreData,
  JournalAppendIdentity,
  JournalAppendInspection,
  JournalAppendReceipt,
  JournalStorePort,
  LeaseSnapshot,
  LeaseStorePort,
  SchemaMigrationHostPort,
  StablePage,
  StoreCommit,
  StoreCommitReceipt,
  StoreGet,
  StoreList,
  StoredEnvelope,
} from "../kernel/store.js";

export type { ExactRef, OwnerScope } from "../kernel/identity.js";

export interface HostCapabilityRequest {
  readonly id: string;
  readonly minMajor: number;
  readonly minMinor: number;
  readonly required: boolean;
}

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: 1; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux";
  readonly capabilities: readonly Readonly<{
    id: string;
    major: number;
    minor: number;
    commandIds: readonly string[];
  }>[];
  readonly attestationRef: string;
  readonly manifestDigest: string;
}

export interface HostHandshakeRequest {
  readonly clientProtocol: Readonly<{
    min: Readonly<{ major: 1; minor: 0 }>;
    max: Readonly<{ major: 1; minor: number }>;
  }>;
  readonly app: AppIdentity;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly optionalCapabilities: readonly HostCapabilityRequest[];
}

export interface HostHandshakeReceipt {
  readonly identityProof: Readonly<{
    clientHandshakeNonce: string;
    ownerSubjectId: string;
    runtimeInstanceId: string;
    proofRef: string;
  }>;
  readonly manifest: HostCapabilityManifest;
  readonly clockBaseline: ClockReading;
  readonly negotiatedDigest: string;
}

export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  readonly clock: ClockPort;
  readonly atomicStore: AtomicStorePort;
  readonly journalStore: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly secureContent: SecureContentHostPort;
  readonly schema: SchemaMigrationHostPort;
}

export interface SecureContentDestroyReceipt {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
  readonly idempotencyKey: string;
}

export interface SecureContentHostPort {
  provisionKeyScope(input: {
    readonly owner: OwnerScope;
    readonly aad: string;
    readonly purpose: "session";
    readonly idempotencyKey: string;
  }): Promise<{
    readonly ref: ExactRef<"secure-content">;
    readonly digest: string;
  }>;
  write(input: {
    owner: OwnerScope;
    aad: string;
    secret: SecretIngress;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  authorizeUse(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    purpose: "provider_auth" | "resource_decrypt";
    requestDigest: string;
  }): Promise<{
    useTokenRef: string;
    expiresAtMs: number;
  }>;
  destroy(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<SecureContentDestroyReceipt>;
  beginStage(input: {
    owner: OwnerScope;
    aad: string;
    secret: SecretIngress;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  inspectStage(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
  }): Promise<SecureContentStageInspection>;
  publish(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  listUnpublished(input: {
    owner: OwnerScope;
    limit: number;
  }): Promise<SecureContentUnpublishedList>;
}

export type SecureContentStageState = "unpublished" | "active" | "destroyed" | "unknown";

export interface SecureContentStageInspection {
  readonly schemaVersion: 1;
  readonly state: SecureContentStageState;
  readonly ref: ExactRef<"secure-content">;
}

export interface SecureContentUnpublishedList {
  readonly schemaVersion: 1;
  readonly refs: readonly ExactRef<"secure-content">[];
}
