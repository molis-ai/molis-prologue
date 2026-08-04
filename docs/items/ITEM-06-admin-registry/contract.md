# ITEM-06 Admin Registry Contracts

Contract version：`1.0.0-rc.1`；command/query/freeze/attachment/conformance schemas：`1`。

## Typed primitives 与 exact methods

```ts
export type DeletePolicy =
  | "preserve_frozen_snapshot"
  | "revoke_on_next_use"
  | "deny_while_referenced";

export type AdminResourceState = "active" | "disabled" | "tombstoned";

export interface AdminCreateInput<K extends string, Definition> {
  readonly resourceId: string;
  readonly definition: Readonly<Definition>;
  readonly idempotencyKey: string;
}

export interface AdminUpdateInput<K extends string, Patch> {
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly patch: Readonly<Patch>;
  readonly idempotencyKey: string;
}

export interface AdminDeleteInput<K extends string> {
  readonly ref: ExactRef<K>;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface AdminListInput<Filter> {
  readonly filter: Readonly<Filter>;
  readonly limit: number;
  readonly cursor?: string;
}

export interface AdminSnapshot<K extends string, T> {
  readonly ref: ExactRef<K>;
  readonly owner: OwnerScope;
  readonly state: AdminResourceState;
  readonly fingerprint: string;
  readonly value: Readonly<T>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AdminMutationReceipt<K extends string, T = never> {
  readonly ref: ExactRef<K>;
  readonly snapshot: AdminSnapshot<K, T>;
  readonly commandFingerprint: string;
  readonly changedFieldsDigest: string;
  readonly idempotencyReplay: boolean;
}

export interface AdminDeleteReceipt<K extends string> {
  readonly previousRef: ExactRef<K>;
  readonly tombstoneRef: ExactRef<K>;
  readonly policy: DeletePolicy;
  readonly referenceCountAtCommit: number;
  readonly commandFingerprint: string;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly idempotencyReplay: boolean;
}

export interface FreezeExactInput<K extends string> {
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly resources: readonly Readonly<{
    ref: ExactRef<K>;
    expectedFingerprint: string;
  }>[];
  readonly capabilityContextDigest: string;
  readonly idempotencyKey: string;
}

export interface FrozenResourceReceipt<K extends string, Definition> {
  readonly bundleRef: ExactRef<"frozen-resource-bundle">;
  readonly resources: readonly Readonly<{
    snapshot: AdminSnapshot<K, Definition>;
    deletePolicy: DeletePolicy;
  }>[];
  readonly capabilityContextDigest: string;
  readonly issuedAtMs: number;
  readonly receiptDigest: string;
}

export interface ExecutableAttachmentDescriptor {
  readonly key: string;
  readonly version: string;
  readonly fingerprint: string;
}

export interface AttachmentInput<K extends string, Callback> {
  readonly ref: ExactRef<K>;
  readonly descriptor: ExecutableAttachmentDescriptor;
  readonly callback: Callback;
}

export interface AttachmentReceipt<K extends string> {
  readonly ref: ExactRef<K>;
  readonly descriptor: ExecutableAttachmentDescriptor;
  readonly runtimeInstanceId: string;
  readonly receiptDigest: string;
}

export interface TypedAdminService<
  K extends string,
  Definition,
  Patch,
  Filter,
  Summary
> {
  create(input: AdminCreateInput<K, Definition>): Promise<AdminMutationReceipt<K, Definition>>;
  update(input: AdminUpdateInput<K, Patch>): Promise<AdminMutationReceipt<K, Definition>>;
  delete(input: AdminDeleteInput<K>): Promise<AdminDeleteReceipt<K>>;
  get(ref: ExactRef<K>): Promise<AdminSnapshot<K, Definition>>;
  list(input: AdminListInput<Filter>): Promise<StablePage<Summary>>;
  freeze(input: FreezeExactInput<K>): Promise<FrozenResourceReceipt<K, Definition>>;
}

export interface ExecutableAttachmentRegistry<K extends string, Callback> {
  attach(input: AttachmentInput<K, Callback>): Promise<AttachmentReceipt<K>>;
  detach(input: { ref: ExactRef<K>; attachmentKey: string; expectedFingerprint: string }): Promise<void>;
  resolve(input: { ref: ExactRef<K>; attachmentKey: string; expectedFingerprint: string }): Callback;
}
```

```ts
export interface AdminConformanceDescriptor<K extends string> {
  readonly kind: K;
  readonly definitionSchemaVersion: string;
  readonly capabilities: readonly ("create" | "update" | "delete" | "get" | "list" | "freeze" | "attachment")[];
  readonly deletePolicy: DeletePolicy;
  readonly stableSortFields: readonly string[];
}

export interface AdminConformanceAdapter<K extends string, Definition, Patch, Filter, Summary> {
  readonly descriptor: AdminConformanceDescriptor<K>;
  readonly service: TypedAdminService<K, Definition, Patch, Filter, Summary>;
  reset(seed: string): Promise<void>;
  inspectDurableState(): Promise<Readonly<{
    snapshotDigests: readonly string[];
    tombstoneDigests: readonly string[];
    idempotencyReceiptDigests: readonly string[];
  }>>;
}

export interface AdminConformanceResult {
  readonly suiteVersion: "1";
  readonly kind: string;
  readonly seed: string;
  readonly passedContractIds: readonly string[];
  readonly passedBehaviorIds: readonly string[];
  readonly excludedHostClaims: readonly string[];
  readonly evidenceDigest: string;
}

export interface AdminError extends Error {
  readonly code:
    | "ADMIN_INPUT_INVALID" | "RESOURCE_ALREADY_EXISTS" | "RESOURCE_NOT_FOUND"
    | "REVISION_CONFLICT" | "RESOURCE_TOMBSTONED" | "RESOURCE_IN_USE"
    | "DELETE_NOT_ALLOWED" | "RESOURCE_REVOKED" | "QUERY_INVALID"
    | "CURSOR_INVALID" | "REF_STALE" | "FINGERPRINT_MISMATCH"
    | "RESOURCE_DISABLED" | "RESOLUTION_DENIED" | "ATTACHMENT_MISSING"
    | "ATTACHMENT_MISMATCH" | "ATTACHMENT_DUPLICATE" | "IDEMPOTENCY_CONFLICT"
    | "CONFORMANCE_SETUP_INVALID" | "CONTRACT_MISMATCH" | "SECURITY_CLAIM_INVALID";
  readonly kind?: string;
  readonly ref?: Readonly<{ kind: string; id: string; revision: number }>;
  readonly currentRevision?: number;
  readonly retry: "never" | "same_input" | "after_refresh";
  readonly recovery: "fix_input" | "refresh_ref" | "reattach" | "remove_references" | "contract_review";
  readonly causeRef?: string;
}
```

OwnerScope 由 Runtime 注入，不存在 public `owner/app/principal` 字段。每个 domain 必须实例化具体 Definition/Patch/Filter/Summary；禁止以 `unknown`/JSON bag 对 App 暴露。

## Mutation/query algorithms

- canonical command fingerprint 包含 resource kind、exact target、typed payload fingerprint、expectedRevision、delete policy、Runtime owner 和 idempotency key；同 key 异 fingerprint 为 `IDEMPOTENCY_CONFLICT`。
- create 使用 expectedRevision 0，生成 revision 1。update/delete 必须 exact ref revision = expectedRevision = current revision。
- update 每次生成 revision+1 immutable snapshot；delete 生成 revision+1 tombstone，只保留 kind/id/revision/previous fingerprint/delete receipt/mutation receipt ref。ITEM-24 可异步投影 audit，但 projection 不是 mutation commit 前置。
- list limit `∈ [1, 200]`；domain registration 固定 sort tuple。cursor 绑定 owner、kind、filter digest、sort、snapshot window 和 last tuple。
- freeze receipt 包含 exact snapshots/fingerprints/delete policy/permission capability digest/issuedAt；不包含 executable callback。Receipt content-addressed。

## Delete policy exact semantics

| Policy | delete command | 已签发 frozen receipt 的后续 use | 新 resolve |
|---|---|---|---|
| `preserve_frozen_snapshot` | 创建 tombstone | 只要 attachment/capability 仍满足即可继续；snapshot 不换最新 | `RESOURCE_TOMBSTONED` |
| `revoke_on_next_use` | 创建 tombstone | 已 dispatch truth 不变；下一次未 dispatch use 返回 `RESOURCE_REVOKED` | `RESOURCE_TOMBSTONED` |
| `deny_while_referenced` | reference index 非空则原子失败；空时 tombstone | 不存在活跃 reference 才能删除；已冻结 snapshot 仍可读但不可新 mutate | `RESOURCE_TOMBSTONED` |

Resource-kind policy 只允许 plan 中 registration matrix 的固定值。改变 policy 是 breaking/security review。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-06-001 | typed create/register | Runtime owner + typed definition + key；revision-1 snapshot/receipt | `ADMIN_INPUT_INVALID`、`RESOURCE_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT` | memory repo；domain Admin/ITEM-27 | command envelope 1；domain schema owns version |
| CTR-ITEM-06-002 | typed update/replace | exact ref + typed patch/replacement + expectedRevision + key；next snapshot + changed digest | `RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_TOMBSTONED`、`IDEMPOTENCY_CONFLICT` | conflict repo；domain Admin/binding | update envelope 1 |
| CTR-ITEM-06-003 | delete/unregister | exact ref/revision/key + registration-fixed policy；tombstone/impact receipt | `RESOURCE_NOT_FOUND`、`REVISION_CONFLICT`、`RESOURCE_IN_USE`、`DELETE_NOT_ALLOWED`、`RESOURCE_REVOKED` | reference index；Admin/migration/plugin | delete receipt 1 |
| CTR-ITEM-06-004 | get/list/query | exact ref 或 typed filter/sort/limit/cursor；immutable snapshot/page | `RESOURCE_NOT_FOUND`、`QUERY_INVALID`、`CURSOR_INVALID` | deterministic store；App/catalog/Agent | query envelope 1；filter additive only |
| CTR-ITEM-06-005 | freeze/resolve exact | run/session refs + exact refs + fingerprints + capability digest；content-addressed bundle | `REF_STALE`、`FINGERPRINT_MISMATCH`、`RESOURCE_DISABLED`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED` | frozen registry；Agent/Function/Character | receipt schema 1 |
| CTR-ITEM-06-006 | executable attachment | exact ref + key/version/fingerprint + callback；process-local receipt/resolve | `ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`ATTACHMENT_DUPLICATE` | scripted registry；Contract/Tool/Skill/Hook/Provider | protocol 1；callback never persisted |
| CTR-ITEM-06-007 | Admin conformance kit | typed adapter factory + kind/schema/capabilities/delete policy + seed；machine result per CTR/BEH | `CONFORMANCE_SETUP_INVALID`、`CONTRACT_MISMATCH`、`SECURITY_CLAIM_INVALID` | shared harness；12 registrations/CI | suite major 1；scenario additions minor |

## Error、安全与 version invariants

`AdminError` 固定含 code、kind、safe exact ref（若 caller 已知）、currentRevision（仅同 owner）、retry/recovery、causeRef；跨 owner get 与不存在均为相同 `RESOURCE_NOT_FOUND` 且无 current revision。

Tombstone、list、error、audit 不含 secret、prompt/body、auth metadata、callback stack、产品 entity 或裸路径。Attachment callback 只在 process memory，restart 后必需 reattach。Mock 与 production 共用 fingerprint、command reducer、cursor、delete policy 和 errors；Host-only capabilities显式 excluded。

ITEM-30 compat adapter 只能调用具体 domain application service，不能拿 `TypedAdminService` generic repository handle。ITEM-27 只把 collection definition 注册为 `app-data-collection`；App records 不属于本 registry。
