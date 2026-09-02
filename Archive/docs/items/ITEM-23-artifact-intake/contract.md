# ITEM-23 Artifact / Intake 合同

## 合同版本

Contract version: 1.1.0-rc.1。公开 surface 位于 `@prologue/sdk/artifact`。Artifact type schema、snapshot schema 与 facade semver 分别版本化。D-05 built-in type set 和 D-14 owner split 已冻结。

## 公共类型

```ts
type ArtifactSnapshot = {
  ref: ExactRef<"artifact">; // leftover 钉闭集 { kind, id, revision }；kind==="artifact"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；snapshot ref 信封 P0 Domain validateArtifactSnapshotRefV1。必须从四键根抽出 CORE 三键调用 validateArtifactSnapshotCoreV1，不得把 ref 喂给 CORE
  owner: OwnerScope; // leftover 钉闭集 { appId, ownerSubjectId }；二者 identity leftover UTF-8 1..256，无 NUL / unpaired surrogate；不是 ExactRef。snapshot owner 信封 P0 Domain validateArtifactSnapshotOwnerV1。必须从五键根抽出 REF 四键调用 validateArtifactSnapshotRefV1，不得把 owner 喂给 REF
  typeRef: ExactRef<"artifact-type">;
  title: string;
  contentRef?: ResultResourceRef; // leftover 钉 ExactRef<"result-resource"> 三键；kind==="result-resource"；snapshot contentRef 信封 P0 Domain validateArtifactSnapshotAssetV1：闭集恰好 { typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }。必须抽出 STAMP 七键调用 validateArtifactSnapshotStampV1，不得把 contentRef 喂给 STAMP。禁止独立 { contentRef }。禁止缺 contentRef 缺省退回 STAMP。fields extra
  fields: JsonValue;
  relations: readonly ArtifactRelation[];
  publication: "draft" | "published" | "archived"; // P0 Domain classifyArtifactPublicationV1({ publication })；未知字面 ARTIFACT_SCHEMA_INVALID。snapshot 核心信封 P0 Domain validateArtifactSnapshotCoreV1
  sourceTrace?: SourceTrace;
  createdAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。snapshot 时间戳信封 P0 Domain validateArtifactSnapshotStampV1：闭集恰好 { typeRef, title, publication, ref, owner, createdAt, updatedAt }。必须抽出 OWNER 五键调用 validateArtifactSnapshotOwnerV1，不得把 createdAt/updatedAt 喂给 OWNER
  updatedAt: string; // leftover 钉 identity UTF-8 1..256；不解先后比较 / ISO
};

type ArtifactMutationIntent = {
  ref: ExactRef<"artifact-mutation-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="artifact-mutation-intent"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；mutation 核心信封 P0 Domain validateArtifactMutationIntentCoreV1：闭集恰好 { ref, artifactRef, expectedRevision }。不得调用 OWNER/REF/CORE。禁止独立 { ref }
  artifactRef: ExactRef<"artifact">; // leftover 钉三键 kind==="artifact"；同一 id/revision leftover
  expectedRevision: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 number；不是 ExactRef 正则。CAS 冲突码不属本刀
  mutationHash: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；本刀本地检查；公式未钉，禁止发明 digest；mutation intent JOIN+mutationHash 信封 P0 Domain validateArtifactMutationIntentHashV1：闭集恰好 JOIN 五键 + mutationHash。必须抽出 JOIN 五键调用 validateArtifactMutationIntentJoinV1，不得把 mutationHash 喂给 JOIN。禁止独立 { mutationHash }。禁止 wrapping JOIN leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 dual-required。缺 mutationHash 不得退回 JOIN。persist extra。expiresAt extra。不算 digest
  previewRef: ResultResourceRef; // leftover 钉 ExactRef<"result-resource"> 三键；kind==="result-resource"；mutation intent previewRef 信封 P0 Domain validateArtifactMutationIntentPreviewV1：闭集恰好 { ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }。必须抽出 EXPIRE 五键调用 validateArtifactMutationIntentExpiryV1，不得把 previewRef 喂给 EXPIRE。禁止独立 { previewRef }。禁止缺 previewRef 缺省退回 EXPIRE。mutationHash extra。POLICY+previewRef 信封 P0 Domain validateArtifactMutationIntentJoinV1：闭集恰好 POLICY 四键 + previewRef。JOIN 抽出 POLICY，不是 wrapping POLICY leftover-pin expiresAt。必须抽出 POLICY 四键调用 validateArtifactMutationIntentPolicyV1，不得把 previewRef 喂给 POLICY。禁止独立 { previewRef }。禁止抽出 EXPIRE/PREVIEW。禁止 wrapping POLICY leftover-pin expiresAt。禁止 wrapping EXPIRE leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 wrapping INTENT leftover-pin policyRevision。禁止 wrapping INTENT leftover-pin previewRef。禁止 dual-required。缺 previewRef 不得退回 POLICY。expiresAt extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收
  policyRevision: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 number。policyRevision 信封 P0 Domain validateArtifactMutationIntentPolicyV1。必须从四键根抽出 INTENT 三键调用 validateArtifactMutationIntentCoreV1，不得把 policyRevision 喂给 INTENT
  expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。mutation intent expiresAt 信封 P0 Domain validateArtifactMutationIntentExpiryV1：闭集恰好 { ref, artifactRef, expectedRevision, policyRevision, expiresAt }。必须抽出 POLICY 四键调用 validateArtifactMutationIntentPolicyV1，不得把 expiresAt 喂给 POLICY。不解 Date 先后比较，不发明 ARTIFACT_INTENT_EXPIRED
};
```

## 条款

### CTR-ITEM-23-001 — input

`runtime.artifacts` 提供 types.register/get/list、create/get/update/delete/list、associate/publish/archive、mutations.preview/confirm/revert、intake.create/list/promote/reject、harvest.fromResult。create/promote 要求 idempotencyKey；update/delete/confirm/revert 要求 exact ref 和 expectedRevision/intent receipt。fields 必须通过 exact type schema。内建 type 配置为 Goal/Task/Knowledge/Material/Note；未知 type fail closed，但注册表允许 App 以 exact schema revision 扩展。

### CTR-ITEM-23-002 — output

CRUD 返回 immutable ArtifactSnapshot/receipt；list 返回稳定 cursor/filter receipt。preview 返回 MutationIntent、安全 diff 摘要与可选 ResultResourceRef，且写入数为零。confirm 返回 before/after refs、mutation receipt 与 checkpointRef；Intake/Harvest 返回 CandidateSnapshot，promote 才返回 Artifact ref。

### CTR-ITEM-23-003 — stable errors

稳定错误至少包括 `ARTIFACT_TYPE_UNKNOWN`、`ARTIFACT_SCHEMA_INVALID`、`ARTIFACT_NOT_FOUND`、`ARTIFACT_SCOPE_DENIED`、`ARTIFACT_REVISION_CONFLICT`、`ARTIFACT_RELATION_INVALID`、`ARTIFACT_PREVIEW_STALE`、`ARTIFACT_INTENT_EXPIRED`、`ARTIFACT_RESOURCE_UNAVAILABLE`、`ARTIFACT_CONNECTOR_DENIED`、`ARTIFACT_REVERT_CONFLICT`、`ARTIFACT_RECONCILIATION_REQUIRED`。details 不回显正文、路径或 connector secret。

### CTR-ITEM-23-004 — single writer 与 mutation

ArtifactApplicationService 是唯一 writer。Admin facade、Intake promote、Harvest、T-19 Tool 与 ITEM-32 ContextSource promotion 只能调用其 use-case。confirm 复验 type schema、owner、mutationHash、expectedRevision、policy revision 与 approval；revert 是新补偿 mutation，返回新 revision，不改历史，也不宣称撤销网络/命令副作用。

### CTR-ITEM-23-005 — intake / harvest

CandidateSnapshot 必须含 source kind、source exact/opaque ref、content hash、owner、capturedAt、provenance 与 consent state。Harvest 只接受可访问 ResultResourceRef，默认 `create_candidate`，不直接 publish。重复 source+content hash 在同 owner 下按策略合并或返回 existing ref，并在 receipt 明示。来自 ITEM-32 的 promotion 只接受 exact source/binding/resource receipt，不读取 ContextSource repository。

### CTR-ITEM-23-006 — Mock / test double

`createArtifactTestKit` 提供内存 CAS repository、deterministic type registry/clock/id、ResultResource fake、connector fake 与 mutation crash points。Mock 复用生产 schema validation、relation rules、preview hash、policy 与 reducer；未注入 secure content/checkpoint 时不得承诺加密或文件可回滚。

### CTR-ITEM-23-007 — consumer

消费者为第三方 App Admin、Agent Artifact Tool、ContextPack、Memory relation、Completion Evidence、ITEM-32 promotion 与未来 connector。消费者只获取 Snapshot/Intent/Receipt/ResultResourceRef，不持有 repository、credential 或另一领域的 writable entity。

### CTR-ITEM-23-008 — versioning

typeRef 精确绑定 type schema revision；更新类型不能重解释既有 Artifact。新增 optional facade 字段为 minor；改变字段验证、publication 状态、built-in type compatibility 或 mutation/revert 语义为 major。迁移产生可审计新 snapshot，失败可重启。

### CTR-ITEM-23-009 — external effect / recovery

纯本地 CAS mutation 在 commit 后 completed；connector fetch、publish callback 或不可原子 content move 经 Effect Ledger。dispatch 后结果未知必须 `ARTIFACT_RECONCILIATION_REQUIRED`；恢复器使用 source receipt 对账，不能自动再抓取、再发布或再删除。

### CTR-ITEM-23-010 — ArtifactSourceConnectorPort

Artifact intake connector 是 App/plugin-owned adapter，port 只定义 `capabilities/health/discover/fetch/checkpoint`。输入 exact connector ref、owner、opaque authorization ref、cursor/limit/byte budget/deadline/idempotencyKey；输出仅 SourceDescriptor safe metadata、opaque cursor、ResultResourceRef、provenance/hash/MIME 与 fetch receipt。connector 不可取得 Artifact repository、credential 明文或自动 promote/publish 权限。capability 缺失、cursor drift、auth 过期、partial stream、schema/MIME/size 不合格 fail closed；dispatch unknown 走 Effect reconciliation，不自动 refetch。该 port 是 Artifact candidate intake，不是 ITEM-32 ContextSource provider/checkpoint owner。

### CTR-ITEM-23-011 — local-first / no implicit sync

Artifact registry、Intake、Harvest、CRUD、query、migration/recovery 在未装配 cloud/sync/connector 时完整可用。Core composition 禁止隐式上传、遥测正文、remote mirror 或 background sync；network/process capability 为零时本地路径仍通过。只有显式注册 connector、授权并调用 use-case 才产生外部请求；receipt 标 requested/effective connector 与 bytes。title/fields 按 sensitivity 分为 safe metadata 与 secure body/ref，list/event 默认不返回敏感正文。

### CTR-ITEM-23-012 — public facade 与 write ownership

```ts
interface ArtifactFacade {
  types: ArtifactTypeFacade;
  create(input: ArtifactCreateInput): Promise<ArtifactMutationReceipt>;
  get(ref: ExactRef<"artifact">): Promise<ArtifactSnapshot>;
  update(input: ArtifactUpdateInput): Promise<ArtifactMutationReceipt>;
  delete(input: ArtifactDeleteInput): Promise<ArtifactMutationReceipt>;
  list(input: ArtifactListQuery): Promise<ArtifactPage>;
  associate(input: ArtifactRelationInput): Promise<ArtifactMutationReceipt>;
  publish(input: ArtifactPublicationInput): Promise<ArtifactMutationReceipt>;
  archive(input: ArtifactPublicationInput): Promise<ArtifactMutationReceipt>;
  mutations: ArtifactMutationFacade;
  intake: ArtifactIntakeFacade;
  harvest: ArtifactHarvestFacade;
}

interface ArtifactRepositoryPort {
  create(input: ArtifactCreateRecord): Promise<ArtifactMutationReceipt>;
  compareAndSet(input: ArtifactMutationRecord): Promise<ArtifactMutationReceipt>;
  tombstone(input: ArtifactDeleteRecord): Promise<ArtifactMutationReceipt>;
  get(ref: ExactRef<"artifact">): Promise<ArtifactSnapshot | undefined>;
  list(input: ArtifactRepositoryQuery): Promise<ArtifactPage>;
}
```

Public command 不接受 owner/app/principal、repository、credential、raw path 或 arbitrary source object；Runtime 派生 OwnerScope。Admin、T-19 Tool、promote、Harvest 与 ContextSource promotion 只调用 ArtifactApplicationService。UI、Card renderer、产品 publication 流程与 Flyleaf/Nexus/Pocket Museum 产品类型/lifecycle 不属于 facade。

### CTR-ITEM-23-013 Artifact publication domain（001-C）

`WO-ITEM-23-001-C` 已验收 `classifyArtifactPublicationV1` 的三字面。不实现转移表或 persist。

- **Surface：** `packages/sdk/src/artifact/core/domain/publication.ts#classifyArtifactPublicationV1`。无 public export。
- **输入 / 输出：** closed `{ publication }` → frozen `{ publication }`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-014`。后继 003 publication mutation。
- **版本：** `1`。转移表/persist/001-A 整页进入本切片为 breaking。

### CTR-ITEM-23-014 Artifact snapshot 核心信封 domain（001-CORE）

`WO-ITEM-23-001-CORE` 冻结 `validateArtifactSnapshotCoreV1`：闭集 `{ typeRef, title, publication }`。必须调用 001-C。`typeRef` leftover 钉 ExactRef artifact-type。`title` leftover 钉 identity。不解 fields / persist。

- **Surface：** `packages/sdk/src/artifact/core/domain/snapshot-core.ts#validateArtifactSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed `{ typeRef, title, publication }` → frozen core。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-015`。001-C 回归。不要冻 001-A 整页。
- **版本：** `1`。转移表 / fields / persist / 标 001-A ready 为 breaking。

### CTR-ITEM-23-015 Artifact snapshot ref 信封 domain（001-REF）

`WO-ITEM-23-001-REF` 冻结 `validateArtifactSnapshotRefV1`：闭集 `{ typeRef, title, publication, ref }`。必须调用 CORE。`ref` leftover 钉 ExactRef `"artifact"`。不解 fields / persist / owner / contentRef。不发明 `ARTIFACT_REF_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/snapshot-ref.ts#validateArtifactSnapshotRefV1`。无 public export。
- **输入 / 输出：** closed `{ typeRef, title, publication, ref }` → frozen `{ typeRef, title, publication, ref }`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_REF_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-016`。001-CORE 回归。不要冻 001-A 整页。
- **版本：** `1`。转移表 / fields / persist / 独立 `{ ref }` / 标 001-A ready 为 breaking。

### CTR-ITEM-23-016 Artifact snapshot owner 信封 domain（001-OWNER）

`WO-ITEM-23-001-OWNER` 冻结 `validateArtifactSnapshotOwnerV1`：闭集 `{ typeRef, title, publication, ref, owner }`。必须调用 REF。`owner` leftover 钉 identity `{ appId, ownerSubjectId }`。不解 fields / persist / contentRef。不发明 `ARTIFACT_OWNER_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/snapshot-owner.ts#validateArtifactSnapshotOwnerV1`。无 public export。
- **输入 / 输出：** closed `{ typeRef, title, publication, ref, owner }` → frozen `{ typeRef, title, publication, ref, owner }`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_OWNER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-017`。001-REF 回归。不要冻 001-A 整页。
- **版本：** `1`。转移表 / fields / persist / 独立 `{ owner }` / 整包喂 REF / 标 001-A ready 为 breaking。

### CTR-ITEM-23-017 Artifact mutation intent 核心信封 domain（001-INTENT）

`WO-ITEM-23-001-INTENT` 冻结 `validateArtifactMutationIntentCoreV1`：闭集 `{ ref, artifactRef, expectedRevision }`。`ref` leftover 钉 ExactRef `"artifact-mutation-intent"`。`artifactRef` leftover 钉 ExactRef `"artifact"`。`expectedRevision` leftover 钉 identity string。`mutationHash` / `previewRef` / `policyRevision` / `expiresAt` extra。不解 persist。不调用 OWNER。不发明 `ARTIFACT_INTENT_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-core.ts#validateArtifactMutationIntentCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_INTENT_INVALID` / `ARTIFACT_PREVIEW_STALE` / `ARTIFACT_INTENT_EXPIRED` / `ARTIFACT_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-23-018`。001-OWNER 回归。不要冻 001-A 整页。
- **版本：** `1`。mutationHash / persist / 独立 `{ ref }` / 调用 OWNER / 把 `expectedRevision` 改成 number / 标 001-A ready 为 breaking。

### CTR-ITEM-23-018 Artifact mutation intent policyRevision 信封 domain（001-POLICY）

`WO-ITEM-23-001-POLICY` 冻结 `validateArtifactMutationIntentPolicyV1`：闭集 `{ ref, artifactRef, expectedRevision, policyRevision }`。必须抽出 INTENT 三键。`policyRevision` leftover 钉 identity string。`mutationHash` / `expiresAt` extra。`previewRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收。extra-preview 仍为本刀 extra。不解 persist。不调用 OWNER。不发明 `ARTIFACT_POLICY_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-policy.ts#validateArtifactMutationIntentPolicyV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_POLICY_INVALID` / `ARTIFACT_INTENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-019`。001-INTENT 回归。不要冻 001-A 整页。
- **版本：** `1`。mutationHash / persist / 独立 `{ policyRevision }` / 整包喂 INTENT / 把 `policyRevision` 改成 number / 标 001-A ready 为 breaking。

## CTR-ITEM-23-019 Artifact snapshot 时间戳信封 domain（001-STAMP）

`WO-ITEM-23-001-STAMP` 冻结 `validateArtifactSnapshotStampV1`：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt }`。必须抽出 OWNER 五键。`createdAt` / `updatedAt` leftover 钉 identity string。`fields` / `contentRef` extra。不解 Date / persist。不调用 REF / CORE。不发明 `ARTIFACT_STAMP_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/snapshot-stamp.ts#validateArtifactSnapshotStampV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen 同七键。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_STAMP_INVALID` / `ARTIFACT_OWNER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-020`。001-OWNER 回归。不要冻 001-A 整页。
- **版本：** `1`。Date 解析 / fields / persist / 独立 `{ createdAt }` / 整包喂 OWNER / 标 001-A ready 为 breaking。

## CTR-ITEM-23-020 Artifact mutation intent expiresAt 信封 domain（001-EXPIRE）

`WO-ITEM-23-001-EXPIRE` 冻结 `validateArtifactMutationIntentExpiryV1`：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt }`。必须抽出 POLICY 四键。`expiresAt` leftover 钉 identity。`mutationHash` / `previewRef` extra。不解 Date / persist。不调用 INTENT / OWNER / STAMP。不发明 `ARTIFACT_INTENT_EXPIRED`。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-expiry.ts#validateArtifactMutationIntentExpiryV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 POLICY 原样码。本切片不发 `ARTIFACT_INTENT_EXPIRED`。
- **Mock / 消费方：** focused `FX-ITEM-23-021`。001-POLICY 回归。不要冻 001-A 整页。
- **版本：** `1`。Date 比较 / mutationHash / persist / 独立 `{ expiresAt }` / 整包喂 POLICY / 调用 INTENT / 标 001-A ready 为 breaking。

## CTR-ITEM-23-021 Artifact snapshot contentRef 信封 domain（001-ASSET）

`WO-ITEM-23-001-ASSET` 冻结 `validateArtifactSnapshotAssetV1`：闭集 `{ typeRef, title, publication, ref, owner, createdAt, updatedAt, contentRef }`。必须抽出 STAMP 七键。`contentRef` leftover 钉 ExactRef `"result-resource"`。`fields` extra。不解 Date / persist / fields schema。不调用 OWNER / REF / CORE / EXPIRE。不发明 `ARTIFACT_ASSET_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/snapshot-asset.ts#validateArtifactSnapshotAssetV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen STAMP 七键 + `contentRef`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 STAMP 原样码。本切片不发 `ARTIFACT_ASSET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-022`。001-STAMP 回归。不要冻 001-A 整页。
- **版本：** `1`。fields / persist / Date / 独立 `{ contentRef }` / 整包喂 STAMP / 缺 contentRef 缺省退回 STAMP / 标 001-A ready 为 breaking。

## CTR-ITEM-23-022 Artifact mutation intent previewRef 信封 domain（001-PREVIEW）

`WO-ITEM-23-001-PREVIEW` 冻结 `validateArtifactMutationIntentPreviewV1`：闭集 `{ ref, artifactRef, expectedRevision, policyRevision, expiresAt, previewRef }`。必须抽出 EXPIRE 五键。`previewRef` leftover 钉 ExactRef `"result-resource"`。`mutationHash` extra。不解 Date / persist / digest。不调用 POLICY / INTENT / ASSET。不发明 `ARTIFACT_PREVIEW_INVALID`。缺 `previewRef` 不得退回 EXPIRE。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-preview.ts#validateArtifactMutationIntentPreviewV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen EXPIRE 五键 + `previewRef`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 EXPIRE 原样码。本切片不发 `ARTIFACT_PREVIEW_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-023`。001-EXPIRE 回归。不要冻 001-A 整页。
- **版本：** `1`。mutationHash / persist / Date / 独立 `{ previewRef }` / 整包喂 EXPIRE / 缺 previewRef 缺省退回 EXPIRE / 标 001-A ready 为 breaking。

## CTR-ITEM-23-023 Artifact mutation intent POLICY+previewRef 信封 domain（001-JOIN）

`WO-ITEM-23-001-JOIN` 冻结 `validateArtifactMutationIntentJoinV1`：闭集 POLICY 四键 + `previewRef`。必须抽出 POLICY 四键调用 `validateArtifactMutationIntentPolicyV1`。`previewRef` leftover 钉 ExactRef `"result-resource"`。EXPIRE 已 leftover 钉 POLICY+expiresAt 兄弟信封；JOIN 抽出 POLICY，不是 wrapping POLICY leftover-pin expiresAt。PREVIEW wrapping EXPIRE leftover-pin previewRef 是另一闭集，不得重冻。不解 persist / Date / digest。不调用 EXPIRE / PREVIEW / INTENT / OWNER / STAMP / ASSET / kernel `validateExactRef`。不发明 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID` / `ARTIFACT_POLICY_INVALID`。缺 `previewRef` 不得退回 POLICY。POLICY 合法四键对本刀非法。本刀合法五键对 POLICY 非法。EXPIRE 合法五键对本刀非法。PREVIEW 合法六键对本刀非法。禁止 wrapping POLICY leftover-pin expiresAt。禁止 wrapping EXPIRE leftover-pin previewRef。禁止 wrapping PREVIEW leftover-pin mutationHash。禁止 wrapping INTENT leftover-pin policyRevision。禁止 wrapping INTENT leftover-pin previewRef。禁止 dual-required。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-join.ts#validateArtifactMutationIntentJoinV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen POLICY 成功值 + `previewRef`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 POLICY 原样码。本切片不发 `ARTIFACT_JOIN_INVALID` / `ARTIFACT_PREVIEW_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-024`。001-POLICY 回归。不要冻 001-A 整页。
- **版本：** `1`。mutationHash / persist / Date / leftover 钉 expiresAt / wrapping POLICY leftover-pin expiresAt / wrapping EXPIRE leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / wrapping INTENT leftover-pin previewRef / 独立 `{ previewRef }` / 整包喂 POLICY / 缺 previewRef 退回 POLICY / 抽出 EXPIRE/PREVIEW / dual-required / 重冻 EXPIRE / 重冻 PREVIEW / 标 001-A ready 为 breaking。后继 `CTR-ITEM-23-025` **不** supersede 本条 previewRef leftover-pin。

## CTR-ITEM-23-025 Artifact mutation intent JOIN+mutationHash 信封 domain（001-HASH）

`WO-ITEM-23-001-HASH` 冻结 `validateArtifactMutationIntentHashV1`：闭集 JOIN 五键 + `mutationHash`。必须抽出 JOIN 五键。`mutationHash` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。不解 persist / fields。不发明 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。

- **Surface：** `packages/sdk/src/artifact/core/domain/mutation-intent-hash.ts#validateArtifactMutationIntentHashV1`。无 public export。
- **输入 / 输出：** closed `{ ref, artifactRef, expectedRevision, policyRevision, previewRef, mutationHash }` → frozen JOIN 成功值 + identity `mutationHash`。
- **稳定错误：** `ARTIFACT_SCHEMA_INVALID` 及 JOIN 原样码。本切片不发 `ARTIFACT_HASH_INVALID` / `ARTIFACT_DIGEST_INVALID` / `ARTIFACT_JOIN_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-23-025`。JOIN 回归。不要冻 001-A 整页。
- **版本：** `1`。digest tag / persist / wrapping JOIN leftover-pin previewRef / wrapping PREVIEW leftover-pin mutationHash / 独立 `{ mutationHash }` / 整包喂 JOIN / 缺 mutationHash 退回 JOIN / 标 001-A ready 为 breaking。

## CTR-ITEM-23-024 Artifact module-local core（018）

`WO-ITEM-23-018` 把已验收 Domain 收入 `artifact/core/{domain,index.ts}`。不改变 publication/snapshot/mutation-intent 信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/artifact/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-23/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## Contract assurance catalog

| Contract | Input | Output | Stable errors | Mock / test double | Consumer | Versioning |
|---|---|---|---|---|---|---|
| CTR-ITEM-23-001～012 | exact type/entity/resource/source refs、CAS/intent/idempotency | immutable snapshot/candidate/intent/receipt/ResultResourceRef | `ARTIFACT_*` closed catalog | production schema/reducer parity | Admin、Tool、ContextPack、Memory、ITEM-32 promotion | type/snapshot/facade 分离；validation/state/owner 变化 breaking |
