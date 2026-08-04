# ITEM-23 Artifact / Intake 合同

## 合同版本

Contract version: 1.0.0-draft。公开 surface 位于 @prologue/sdk/artifact。Artifact type schema、Artifact snapshot schema 与公共 facade semver 分开版本化。

## 公共类型草案

~~~ts
type ArtifactSnapshot = {
  ref: ExactRef<"artifact">;
  owner: OwnerScope;
  typeRef: ExactRef<"artifact-type">;
  title: string;
  contentRef?: ResultResourceRef;
  fields: JsonValue;
  relations: readonly ArtifactRelation[];
  publication: "draft" | "published" | "archived";
  sourceTrace?: SourceTrace;
  createdAt: string;
  updatedAt: string;
};

type ArtifactMutationIntent = {
  ref: ExactRef<"artifact-mutation-intent">;
  artifactRef: ExactRef<"artifact">;
  expectedRevision: string;
  mutationHash: string;
  previewRef: ResultResourceRef;
  policyRevision: string;
  expiresAt: string;
};
~~~

## 条款

### CTR-ITEM-23-001 — input

runtime.artifacts 提供 types.register/get/list、create/get/update/delete/list、associate/publish/archive，以及 mutations.preview/confirm/revert、intake.create/list/promote/reject、harvest.fromResult。create/promote 要求 idempotencyKey；update/delete/confirm/revert 要求 exact ref 和 expectedRevision/intent receipt。fields 必须通过 exact type schema。

### CTR-ITEM-23-002 — output

CRUD 返回 immutable ArtifactSnapshot/receipt；list 返回稳定 cursor/filter receipt。preview 返回 MutationIntent、安全 diff 摘要和可选 ResultResourceRef，不写 Artifact。confirm 返回 before/after refs、mutation receipt 与 checkpointRef；Intake/Harvest 返回 CandidateSnapshot，promote 才返回 Artifact ref。

### CTR-ITEM-23-003 — error

稳定错误码至少包括 ARTIFACT_TYPE_UNKNOWN、ARTIFACT_SCHEMA_INVALID、ARTIFACT_NOT_FOUND、ARTIFACT_SCOPE_DENIED、ARTIFACT_REVISION_CONFLICT、ARTIFACT_RELATION_INVALID、ARTIFACT_PREVIEW_STALE、ARTIFACT_INTENT_EXPIRED、ARTIFACT_RESOURCE_UNAVAILABLE、ARTIFACT_CONNECTOR_DENIED、ARTIFACT_REVERT_CONFLICT、ARTIFACT_RECONCILIATION_REQUIRED。错误不回显正文或 connector secret。

### CTR-ITEM-23-004 — single writer 与 mutation

ArtifactApplicationService 是唯一写 owner。Admin facade、Intake promote、Harvest 与 T-19 Tool 只能调用其 use-case。confirm 复验 type schema、owner、mutationHash、expectedRevision、policy revision 与 approval；revert 是新的补偿 mutation，返回新 revision，不改写历史，也不撤销已发生的网络/命令副作用。

### CTR-ITEM-23-005 — intake / harvest

CandidateSnapshot 必须含 source kind、source exact/opaque ref、content hash、owner、capturedAt、provenance 与 consent state。Harvest 只接受可访问的 ResultResourceRef；默认 create_candidate，不直接 publish。重复 source+content hash 在同 owner 下按策略合并或返回 existing ref，并在 receipt 明示。

### CTR-ITEM-23-006 — mock

createArtifactTestKit 提供内存 CAS repository、deterministic type registry/clock/id、ResultResource fake、connector fake 与 mutation crash points。Mock 复用生产 schema validation、relation rules、preview hash、policy 和 reducer；未注入 secure content/checkpoint 时不得承诺加密或可回滚文件。

### CTR-ITEM-23-007 — consumer

消费者为第三方 App Admin、Agent Artifact Tool、ContextPack、Memory relation、Completion Evidence 和未来 connector。消费者只获取 Snapshot/Intent/Receipt/ResultResourceRef，不持有 repository 或 connector credential。

### CTR-ITEM-23-008 — version

typeRef 精确绑定 type schema revision；更新类型不能重新解释既有 Artifact。新增 optional facade 字段为 minor；改变字段验证、publication 状态或 mutation/revert 语义为 major。迁移产生可审计的新 snapshot，失败可重启。

### CTR-ITEM-23-009 — external effect

纯本地 CAS mutation 在 commit 后 completed；connector fetch、publish callback 或不可原子 content move 经 Effect Ledger。dispatch 后结果未知必须 ARTIFACT_RECONCILIATION_REQUIRED；恢复器使用 source receipt 对账，不能自动再抓取、再发布或再删除。

### CTR-ITEM-23-010 — SourceConnectorPort

Connector 是 App/plugin-owned adapter，core port 只定义 `capabilities/health/discover/fetch/checkpoint`。所有调用输入 exact connector ref、owner、opaque authorization ref、cursor/limit/byte budget/deadline/idempotencyKey；输出只含 SourceDescriptor safe metadata、opaque cursor、content `ResultResourceRef`、provenance/hash/MIME 与 fetch receipt。connector 不可取得 Artifact repository、credential 明文或自动 promote/publish 权限。discover/fetch capability 缺失、cursor drift、auth 过期、partial stream、schema/MIME/size 不合格必须 fail closed；dispatch 后未知走 Effect reconciliation，不自动 refetch。

### CTR-ITEM-23-011 — local-first / no implicit sync

V1 Artifact registry、Intake、Harvest、CRUD、query、migration 与 recovery 在未装配任何 cloud/sync/connector adapter 时必须完整可用。Core composition 禁止启动隐式上传、遥测正文、remote mirror 或 background sync；network/process capability 为零时本地路径仍通过。App 只有显式注册 connector、授权并调用对应 use-case 才能产生外部请求；receipt 必须标 requested/effective connector 与上传/下载 bytes。`ArtifactSnapshot.title/fields` 按 type sensitivity 分为 safe metadata 与 secure body/ref，list/event 默认不返回敏感 title/field 正文。

### CTR-ITEM-23-012 — public facades 与 write ownership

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

Public command 不接受 owner/app/principal、repository、connector credential、raw path 或 arbitrary source object；Runtime 派生 OwnerScope。Artifact Admin、T-19 Tool、promote、Harvest 与 ContextSource promotion 只调用 ArtifactApplicationService，不能直接写 repository。UI、Card renderer、产品 publication 流程、Flyleaf/Nexus/Pocket Museum 产品类型与生命周期不属于此 facade。

### CTR-ITEM-23-013 — ContextSource provider registry（SRC-01）

```ts
type ContextSourceProviderKind = "local-file" | "local-folder" | "public-web" | "connector";

interface ContextSourceProviderPort {
  capabilities(input: SourceProviderCapabilityInput): Promise<SourceProviderCapabilityReceipt>;
  inspect(input: SourceProviderInspectInput): Promise<SourceProviderInspection>;
  fetch(input: SourceProviderFetchInput): Promise<SourceFetchReceipt>;
  checkpoint?(input: SourceProviderCheckpointInput): Promise<SourceCheckpointReceipt>;
  health(input: SourceProviderHealthInput): Promise<SourceProviderHealthSnapshot>;
}

interface ContextSourceFacade {
  providers: SourceProviderRegistryFacade;
  create(input: ContextSourceCreateInput): Promise<ContextSourceOperationHandle>;
  get(ref: ExactRef<"context-source">): Promise<ContextSourceSnapshot>;
  list(input: ContextSourceListQuery): Promise<ContextSourcePage>;
  refresh(input: ContextSourceRefreshInput): Promise<ContextSourceOperationHandle>;
  search(input: ContextSourceSearchInput): Promise<ContextSourceSearchPage>;
  summarize(input: ContextSourceSummaryInput): Promise<ContextSourceSummaryReceipt>;
  prepareBinding(input: ContextSourceBindingInput): Promise<ContextSourceBindingReceipt>;
  archive(input: ContextSourceArchiveInput): Promise<ContextSourceMutationReceipt>;
  removeBinding(input: ContextSourceRemoveBindingInput): Promise<ContextSourceMutationReceipt>;
  previewDelete(input: ContextSourceDeletePreviewInput): Promise<ContextSourceDeleteIntent>;
  confirmDelete(input: ContextSourceDeleteConfirmInput): Promise<ContextSourceMutationReceipt>;
}
```

Provider register/update/unregister/get/list 使用 `ExactRef<"context-source-provider">`、schema/capability revision、implementation fingerprint、provenance/license 与 expectedRevision；App/plugin 提供 adapter，SDK registry 只保存 descriptor/binding，不持久化可执行对象或暴露 repository。每次 create/refresh 冻结 provider exact ref 与 capability receipt；缺失/undetermined/漂移 fail closed，不解析同名 latest。

### CTR-ITEM-23-014 — local file/folder intake（SRC-02）

local-file 只接受 Host 签发 `OpaqueFileRef`；local-folder 只接受 `OpaqueAuthorizedRootRef`、相对 include/exclude globs、`maxFiles 1..10000`、`maxFileBytes 1KiB..64MiB`、`maxTotalBytes 1KiB..2GiB`、`maxDepth 0..64`、allowed MIME set。每个 enumerate/open/read 都重新验证 owner、root containment、file identity 与 symlink policy；拒绝 symlink/hardlink topology ambiguity、device/socket/FIFO、root escape、sensitive classification、replacement race、unsupported MIME 与 oversize。

Folder snapshot 固定 ordered entry manifest（relative safe name hash、opaque file ref、identity、size、MIME、content digest）；不在 public/event/error 返回绝对路径、目录列表正文或 file handle。目录扫描中断返回 incomplete inspection，不能创建 ready Source revision。

### CTR-ITEM-23-015 — public web one-shot intake（SRC-03）

public-web create 只接受 `SafeWebLocator`/Host-issued endpoint ref、explicit user operation、redirect limit `0..10`、byte/MIME/deadline budget。它复用 ITEM-12/14 安全 URL policy：每跳 DNS/redirect 重验，拒绝 credential-in-URL、local/private/link-local/metadata network、协议降级、MIME/encoding/size/decompression 欺骗。默认只执行一次 fetch；不产生 subscription、background refresh、cookie jar 或通用 HTTP handle。后续 refresh 必须新的显式 operation/approval/policy receipt。

web fetch 为 `safe_read`，但网络 Effect/receipt 仍可审计；dispatch 后 terminal unknown 进入 `SOURCE_RECONCILIATION_REQUIRED`，不得自动 refetch。正文进入 ResultResource，public metadata 只含 canonical origin、redacted locator hash、MIME/bytes/digest/provenance。

### CTR-ITEM-23-016 — versioned parse/chunk/index manifest（SRC-04、SRC-05）

```ts
type ContextSourceRevisionState =
  | "staging"
  | "parsing"
  | "indexing"
  | "ready"
  | "degraded"
  | "archived"
  | "deleting"
  | "deleted"
  | "reconciliation-required";

type SourceIndexManifest = {
  ref: ExactRef<"source-index-manifest">;
  sourceRef: ExactRef<"context-source">;
  sourceRevision: number;
  parserRef: ExactRef<"source-parser">;
  chunkerRef: ExactRef<"source-chunker">;
  indexerRef: ExactRef<"source-indexer">;
  chunks: readonly SourceChunkDescriptor[];
  summaryRef?: ResultResourceRef;
  manifestDigest: string;
  state: "staging" | "ready" | "quarantined";
};
```

create/refresh 是 ITEM-04 Operation，阶段固定 inspect→fetch→parse→chunk→index→validate→publish。每个 chunk 有 lower-kebab `ExactRef<"source-chunk">`、ordinal、content digest、bounded excerpt hash、ResultResourceRef、token/byte count 与 provenance range。只有全部 required chunks/index entries/hash/lineage 验证成功，单一 CAS 才把 manifest 从 staging 发布 ready 并切换 Source currentRevision；失败/取消/崩溃继续服务旧 ready revision，staging 不可被 search/binding 读取。

parser/chunker/indexer contract revision、source content 或 policy 变化必须产生新 Source revision，不能就地重解释。坏 chunk 隔离为 quarantined manifest/chunk 并从结果排除；若完整性策略要求全部 chunk，则整个新 revision 不发布。进度事件只含阶段、完成/总计数、bytes、ref、hash；不含正文。resume 只复用有 durable stage receipt 的步骤；外部 fetch unknown 不重放。

### CTR-ITEM-23-017 — summary/search/citation/ContextPack binding（SRC-06、SRC-07）

search 输入固定 exact source + revision（或已冻结的 binding receipt）、query canonical hash、filter、score policy exact ref、cursor/limit `1..200` 与 byte budget；输出每 hit 的 source/chunk exact refs、ordinal、score、safe excerpt或 ResultResourceRef、MIME、provenance range与 index manifest ref。cursor cryptographically 绑定 owner/actor/source revision/query/filter/sort/scope/index manifest；任一漂移返回 `SOURCE_CURSOR_INVALID`，只给显式 reopen hint。

summary 绑定 exact source revision、summarizer/model Contract refs、selected chunks、budget 与 result digest；不能把模型摘要当原文 provenance。`prepareBinding` 输出 immutable `ExactRef<"context-source-binding">`，固定 source revision、selected chunk refs/digests、citation labels、visibility/expiry/policy fingerprint。ITEM-11 在 Provider dispatch 前复验 owner、ready/not archived/not revoked、chunks/digests、resource authorization与 expiry；stale/missing/revoked/changed 一律 `SOURCE_BINDING_STALE` 且 Provider dispatch=0。引用格式由 App 渲染，SDK 只提供 stable citation facts。

### CTR-ITEM-23-018 — archive/remove/delete boundary（SRC-08）

`removeBinding` 只撤销某 Context/Run 对 `context-source-binding` 的可见性，不修改 Source、Artifact、ResultResource 或其他 binding。`archive` 阻止新 binding/refresh，保留既有授权 replay/search；恢复 archive 必须新 revision/CAS。`previewDelete` 返回影响图：bindings、Artifact relations、published manifests/chunks/resources、pending operations/checkpoints、retention/legal holds 与不可逆说明；intent 绑定 exact Source revision、影响 digest、policy/approval、expiry。

`confirmDelete` 复验 intent/CAS 后先撤销新读写授权与 secure-content keys，再 tombstone Source/bindings/manifests，最后异步清理 ciphertext/index/blob；失败可恢复且已撤 key 的内容不可再次读取。它不删除 AppData 产品实体或 Artifact，除非它们各自 owner 收到独立显式命令。delete dispatch/cleanup unknown 为 reconciliation-required，不报告完成。

### CTR-ITEM-23-019 — connector checkpoint/auth/health（SRC-09）

connector provider 使用 `SourceConnectorPort`，authorization 只为 `OpaqueAuthorizationRef`。checkpoint 固定 connector exact ref、schema/capability revision、opaque remote cursor/watermark、last item digest、policy/authorization fingerprint 和 receipt；只有完整 fetch/page/index publish 后 CAS 前进，partial/unknown 不前移。authorization expiry/revoke、health unavailable、schema/MIME/capability drift 阻止新 fetch/publish；已冻结 ready revision 保留 provenance，但新 binding 仍受 authorization/retention policy。

未知 fetch 先用 connector status/receipt 对账；无证明则 `SOURCE_RECONCILIATION_REQUIRED`，自动 refetch=0。具体 RSS/IM/database/Flyleaf/Nexus connector、remote DTO 与业务 checkpoint 归 App/plugin；SDK 只拥有上述通用 capability/checkpoint envelope。

### CTR-ITEM-23-020 — errors、Mock、consumer、version（SRC-10）

ContextSource 稳定错误至少包括 `SOURCE_PROVIDER_NOT_FOUND`、`SOURCE_CAPABILITY_UNAVAILABLE`、`SOURCE_INPUT_DENIED`、`SOURCE_ROOT_ESCAPE`、`SOURCE_FILE_REPLACED`、`SOURCE_SENSITIVE_DENIED`、`SOURCE_TOO_LARGE`、`SOURCE_MIME_UNSUPPORTED`、`SOURCE_FETCH_TIMEOUT`、`SOURCE_PARSE_FAILED`、`SOURCE_INDEX_INCOMPLETE`、`SOURCE_MANIFEST_CORRUPT`、`SOURCE_CURSOR_INVALID`、`SOURCE_BINDING_STALE`、`SOURCE_ARCHIVED`、`SOURCE_DELETE_CONFLICT`、`SOURCE_AUTH_REQUIRED`、`SOURCE_SCHEMA_DRIFT`、`SOURCE_RECONCILIATION_REQUIRED`。details 只含 refs/hash/count/class。

`createContextSourceTestKit` 复用 production validators/reducers/cursor binding/manifest publisher，提供虚拟 Host refs、directory replacement/permission loss、中断 parser/indexer、hostile web/connector、clock/crash points；未注入真实 Host grant/network/secure-content 时相应 capability 必须 unavailable，不能伪造 OS containment/auth。消费者为 ITEM-11 ContextPack、Agent/Function、Artifact promote、App/plugin connector 与 Flyleaf/Collision/Pocket Museum adapter；它们只持 snapshot/search/citation/binding/receipt refs。

ContextSource provider protocol、source snapshot、index manifest、cursor、binding、checkpoint 分别版本化。改变 containment、URL policy、chunk identity、cursor binding、citation truth、delete/recovery 或 public/port owner 属 breaking/security review。所有 ref kind lower-kebab。Flyleaf `Source`、Nexus Source/Library、Pocket Museum Exhibit、产品标签/收藏/页面/工作区 DTO 永不成为 SDK 类型。
