# ITEM-02 Runtime Host Storage Contracts

Contract version：`1.0.0-rc.1`；Host protocol：`1.0`；manifest schema：`1`。

## 核心 public types

```ts
export type ExactRef<K extends string> = Readonly<{ kind: K; id: string; revision: number }>;
export type OwnerScope = Readonly<{ appId: string; ownerSubjectId: string }>;
export type RuntimeState = "starting" | "ready" | "stopping" | "stopped" | "failed";

export interface AppIdentity {
  readonly appId: string;
  readonly appVersion: string;
  readonly dataCompatibilityVersion: number;
}

export interface RuntimeIdentity {
  readonly app: AppIdentity;
  readonly ownerSubjectId: string; // 由 Host authentication 派生，不接受 public override
  readonly runtimeInstanceId: string;
  readonly namespaceDigest: string;
}

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly hostCapabilities: HostCapabilityManifest;
  readonly capabilityTruth: RuntimeCapabilityTruthReceipt;
  shutdown(input: { readonly deadlineMs: number; readonly signal?: AbortSignal }):
    Promise<ShutdownReceipt>;
}

export function createRuntime(input: {
  readonly app: AppIdentity;
  readonly host: PrologueHost;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly optionalCapabilities?: readonly HostCapabilityRequest[];
  readonly compositionPlan?: RuntimeCompositionPlan;
  readonly adapters: readonly RuntimeAdapter[];
}): Promise<Runtime>;
```

```ts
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
    id: string; major: number; minor: number; commandIds: readonly string[];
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
  readonly identityProof: Readonly<{ ownerSubjectId: string; proofRef: string }>;
  readonly manifest: HostCapabilityManifest;
  readonly negotiatedDigest: string;
}

export interface RuntimeAdapter {
  readonly adapterId: string;
  readonly version: string;
  readonly fingerprint: string;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  attach(input: Readonly<{ identity: RuntimeIdentity; host: PrologueHost }>):
    Promise<Readonly<{ adapterId: string; fingerprint: string }>>;
}
```

## Host 与 storage ports

```ts
export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  readonly atomicStore: AtomicStorePort;
  readonly journalStore: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly secureContent: SecureContentHostPort;
  readonly schema: SchemaMigrationHostPort;
}

export interface AtomicStorePort {
  get<T>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}

export interface JournalStorePort {
  append(input: { streamKey: string; expectedPhysicalOffset: bigint; bytes: Uint8Array }):
    Promise<{ streamKey: string; physicalOffset: bigint; digest: string }>;
  read(input: { streamKey: string; afterPhysicalOffset?: bigint; limit: number }):
    Promise<{ entries: readonly { physicalOffset: bigint; bytes: Uint8Array; digest: string }[]; end: boolean }>;
}

export interface LeaseStorePort {
  acquire(input: { key: string; holder: string; ttlMs: number }): Promise<LeaseSnapshot>;
  renew(input: { key: string; holder: string; fence: bigint; ttlMs: number }): Promise<LeaseSnapshot>;
  release(input: { key: string; holder: string; fence: bigint }): Promise<void>;
}

export interface SecureContentHostPort {
  write(input: {
    owner: OwnerScope; aad: string; plaintext: Uint8Array; idempotencyKey: string;
  }): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
  authorizeUse(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">; purpose: "provider_auth" | "resource_decrypt";
    requestDigest: string;
  }): Promise<{ useTokenRef: string; expiresAtMs: number }>;
  destroy(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">; expectedRevision: number; idempotencyKey: string;
  }): Promise<SecureContentDestroyReceipt>;
}
```

```ts
export interface StoreGet<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly codecVersion: number;
}

export interface StoreList<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly queryFingerprint: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly codecVersion: number;
}

export interface StoreCommit<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: Readonly<T> | null;
  readonly codecVersion: number;
  readonly idempotencyKey: string;
  readonly inputFingerprint: string;
  readonly leaseFence?: bigint;
}

export interface StoredEnvelope<T> {
  readonly ref: ExactRef<string>;
  readonly ownerDigest: string;
  readonly codecVersion: number;
  readonly value: Readonly<T>;
  readonly valueDigest: string;
}

export interface StoreCommitReceipt {
  readonly ref: ExactRef<string>;
  readonly previousRevision: number;
  readonly revision: number;
  readonly inputFingerprint: string;
  readonly valueDigest: string;
  readonly leaseFence?: bigint;
}

export interface StablePage<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
  readonly snapshotDigest: string;
}

export interface LeaseSnapshot {
  readonly key: string;
  readonly holder: string;
  readonly fence: bigint;
  readonly expiresAtMs: number;
}

export interface SecureContentDestroyReceipt {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
  readonly idempotencyKey: string;
}

export interface ShutdownReceipt {
  readonly state: "stopped" | "failed";
  readonly storageFlushed: boolean;
  readonly unfinishedOperationRefs: readonly ExactRef<"operation">[];
  readonly completedAtMs: number;
}

export interface SchemaMigrationHostPort {
  inspect(input: Readonly<{ owner: OwnerScope; namespace: string }>):
    Promise<Readonly<{ currentVersion: number; integrityDigest: string }>>;
  apply(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string; state: "prepared" | "applied" | "verified"; digest: string;
    }>[];
  }>>;
}
```

```ts
export interface RuntimeHostError extends Error {
  readonly code:
    | "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED" | "STORAGE_OPEN_FAILED"
    | "RUNTIME_FAILED" | "HOST_PROTOCOL_INCOMPATIBLE" | "HOST_MANIFEST_INVALID"
    | "HOST_CAPABILITY_MISSING" | "HOST_COMMAND_MISSING" | "NOT_FOUND"
    | "REVISION_CONFLICT" | "CURSOR_INVALID" | "STORAGE_CORRUPT"
    | "STORAGE_UNAVAILABLE" | "SEQUENCE_CONFLICT" | "LEASE_HELD" | "LEASE_LOST"
    | "CLOCK_UNSAFE" | "SECURE_CONTENT_UNAVAILABLE" | "AAD_MISMATCH"
    | "KEY_NOT_FOUND" | "PURGE_UNCERTAIN" | "IDEMPOTENCY_CONFLICT"
    | "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" | "RUNTIME_NOT_READY"
    | "SCHEMA_NEWER_THAN_RUNTIME" | "SCHEMA_PATH_UNAVAILABLE"
    | "MIGRATION_LEASE_LOST" | "MIGRATION_STEP_FAILED";
  readonly retry: "never" | "same_input" | "after_restart" | "after_capability_change";
  readonly recovery: "fix_input" | "upgrade_host" | "reopen_runtime" | "manual_storage_repair" | "reconcile_purge";
  readonly safeRef?: string;
  readonly causeRef?: string;
}
```

`JournalStorePort` 的 offset/bytes 是 Host 持久化 primitive，不是 public canonical event API。只有 ITEM-04 可以定义 event sequence/cursor/subscription/backpressure。

## 合同表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumer | Version |
|---|---|---|---|---|---|
| CTR-ITEM-02-001 | `createRuntime` / identity | 上述 input；可消费 CTR-ITEM-01-006 composition plan；成功仅返回 `state=ready` 的 Runtime + capability truth；`ownerSubjectId` 只来自 handshake attestation；public input 无 `owner/principal/subjectId` | `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`STORAGE_OPEN_FAILED`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` | MemoryHost；App composition、ITEM-27/30 | SDK SemVer；identity derivation breaking |
| CTR-ITEM-02-002 | `Host.handshake` | client range `[1.0,1.x]`、app proof、required/optional requests；返回 attested Host instance + manifest | `HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING` | manifest builder；Runtime/Tauri | protocol major；manifest schema 1 |
| CTR-ITEM-02-003 | `AtomicStorePort` | owner-bound typed key/query、`expectedRevision`、canonical bytes；返回 envelope/page/commit receipt | `NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` | CAS memory store；all repositories、ITEM-27 | envelope schema 1；capability `storage.atomic@1` |
| CTR-ITEM-02-004 | physical `JournalStorePort` / `LeaseStorePort` | exact physical offset 或 lease fence；返回 append/lease receipt | `SEQUENCE_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT` | deterministic stores；ITEM-04/10/23 | capabilities `storage.journal@1`,`storage.lease@1` |
| CTR-ITEM-02-005 | `SecureContentHostPort` | ingress/write、authorize-use、destroy；永无 plaintext read output | `SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT` | opaque fake vault；Credential/Resource/ITEM-27 | capability `secure-content@1`；cipher format 独立版本 |
| CTR-ITEM-02-006 | `runtime.shutdown` | `deadlineMs` 取 `[1,300000]`；返回 state、unfinished operation refs、storage flush receipt | `SHUTDOWN_TIMEOUT`、`SHUTDOWN_INCOMPLETE`、`RUNTIME_NOT_READY` | controllable lifecycle Host；App/process | receipt schema 1 |
| CTR-ITEM-02-007 | schema compatibility / migration | namespace、current/target integer version、ordered exact step IDs、lease fence；返回每步 receipt 和 final version | `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT` | scripted migration Host；startup/ITEM-30 | migration protocol 1；steps immutable |
| CTR-ITEM-02-008 | 多窗口/多进程 lease conformance（P1） | 两个独立 Runtime/Host client 对同 owner namespace 竞争 acquire/renew/release、takeover 与迟到 fenced mutation；返回唯一 holder/fence/clock-health receipts | `LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_UNAVAILABLE` | two-process deterministic harness；Headless/worker/mutation owner | `storage.lease@1` conformance；P1；primitive availability 本身不等于 R-09 已关闭 |

## State、error 与版本不变量

- Runtime：`starting → ready → stopping → stopped`；`starting|ready|stopping → failed`。`failed/stopped` 不可复用。
- AtomicStore create 必须 `expectedRevision=0`；update/delete 必须等于当前 revision；commit receipt 绑定 canonical input digest 与 idempotency key。
- list `limit ∈ [1, 200]`，按 `(kind,id,revision)` 稳定排序；cursor 绑定 owner、query digest、snapshot window，不能跨 query/owner 使用。
- Lease `ttlMs ∈ [1000, 300000]`；所有 mutation receipt 记录 fence；expired holder 的迟到 commit 必须失败。
- `OwnerScope` 的字段只允许 `appId + ownerSubjectId`。`principalId`/`subjectId` 不是 wire alias；public facade 不接受 `OwnerScope` command input，只有 Runtime-derived internal Port/record 可以携带它。
- `SecretIngress.plaintext` 上限 64 KiB；Host 接收后必须 zeroize transport buffer。Public error/event/evidence 不得出现 secret、AAD 原文、绝对路径或 Host raw cause。
- schema migration 是 forward-only；每个 step 持久化 `prepared → applied → verified` receipt。无法证明 applied/verified 时 namespace 不进入 ready。
- capability manifest closed entries：`storage.atomic@1`、`storage.journal@1`、`storage.lease@1`、`secure-content@1`、`clock.monotonic@1`。未来能力 additive；伪造 capability 是 `HOST_MANIFEST_INVALID`。
- `RuntimeHostError.code`、Runtime state、Host protocol major、manifest/envelope/migration schema version 都是 closed public discriminant；新增 code/state 是 additive minor，改语义或移除是 major/contract review。
