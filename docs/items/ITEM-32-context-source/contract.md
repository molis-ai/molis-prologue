# ITEM-32 ContextSource 合同

## 合同版本

Contract version: 1.0.0-rc.1。公开 surface 位于 `@prologue/sdk/source`；provider protocol、source snapshot、index manifest、cursor、binding 与 checkpoint 分别版本化。ITEM-32 是 `SRC-01`～`SRC-10` 及 ContextSource repository/state machine 的唯一 owner；ITEM-23 只通过 exact ref 消费它并拥有 Artifact promotion。

## Public / Port contract

### CTR-ITEM-32-001 — provider registry 与 exact resolution（SRC-01）

```ts
type ContextSourceProviderKind = "local-file" | "local-folder" | "public-web" | "connector"; // P1 Domain classifyContextSourceProviderKindV1({ kind })；未知字面 SOURCE_INPUT_DENIED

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

Provider register/update/unregister/get/list 使用 `ExactRef<"context-source-provider">`、schema/capability revision、implementation fingerprint、provenance/license 与 expectedRevision；App/plugin 提供 adapter，SDK registry 只保存 descriptor/binding，不持久化可执行对象或暴露 repository。每次 create/refresh 冻结 provider exact ref 与 capability receipt；缺失、undetermined、disabled 或漂移 fail closed，不解析同名 latest。

### CTR-ITEM-32-002 — local file/folder intake（SRC-02）

local-file 只接受 Host 签发 `OpaqueFileRef`；local-folder 只接受 `OpaqueAuthorizedRootRef`、相对 include/exclude globs、`maxFiles 1..10000`（P1 Domain `validateContextSourceMaxFilesV1({ maxFiles })`；decode/越界 `SOURCE_INPUT_DENIED`）、`maxFileBytes 1KiB..64MiB`、`maxTotalBytes 1KiB..2GiB`、`maxDepth 0..64`（P1 Domain `validateContextSourceMaxDepthV1({ maxDepth })`；decode/越界 `SOURCE_INPUT_DENIED`）与 allowed MIME set。每个 enumerate/open/read 都重新验证 owner、root containment、file identity 与 symlink policy；拒绝 symlink/hardlink topology ambiguity、device/socket/FIFO、root escape、sensitive classification、replacement race、unsupported MIME 与 oversize。

Folder snapshot 固定 ordered entry manifest（relative safe-name hash、opaque file ref、identity、size、MIME、content digest）；public/event/error 不返回绝对路径、目录列表正文或 file handle。扫描中断返回 incomplete inspection，不能创建 ready Source revision。

### CTR-ITEM-32-003 — public web one-shot intake（SRC-03）

public-web create 只接受 `SafeWebLocator`/Host-issued endpoint ref、explicit user operation、redirect limit `0..10`（P1 Domain `validateContextSourceRedirectLimitV1({ redirectLimit })`；decode/越界 `SOURCE_INPUT_DENIED`）、byte/MIME/deadline budget。每跳 DNS/redirect 都复用 ITEM-12/14 URL policy 重验，拒绝 credential-in-URL、local/private/link-local/metadata network、协议降级、MIME/encoding/size/decompression 欺骗。默认一次 fetch；不产生 subscription、background refresh、cookie jar 或通用 HTTP handle。refresh 必须是新的显式 operation、policy 与 approval receipt。

web fetch 是 `safe_read`，网络 Effect/receipt 仍可审计；terminal unknown 进入 `SOURCE_RECONCILIATION_REQUIRED`，不得自动 refetch。正文进入 ResultResource；metadata 只含 canonical origin、redacted locator hash、MIME/bytes/digest/provenance。

### CTR-ITEM-32-004 — versioned parse/chunk/index manifest（SRC-04、SRC-05）

```ts
type ContextSourceRevisionState =
  | "staging" | "parsing" | "indexing" | "ready" | "degraded"
  | "archived" | "deleting" | "deleted" | "reconciliation-required";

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
  state: "staging" | "ready" | "quarantined"; // P1 Domain classifyContextSourceIndexManifestStateV1({ state })；未知字面 SOURCE_INPUT_DENIED
};
```

create/refresh 是 ITEM-04 Operation，阶段固定 inspect→fetch→parse→chunk→index→validate→publish。每个 chunk 有 exact ref、ordinal、content digest、bounded excerpt hash、ResultResourceRef、token/byte count 与 provenance range。全部 required chunk/index/hash/lineage 验证成功后，单一 CAS 才发布 ready manifest 并切换 currentRevision；失败、取消或崩溃继续服务旧 ready revision，staging 不可被 search/binding 读取。

parser/chunker/indexer contract revision、source content 或 policy 变化必须产生新 Source revision。坏 chunk 隔离为 quarantined；全量完整性策略下整个 revision 不发布。进度事件只含 stage/count/bytes/ref/hash。resume 只复用 fingerprint 相同且有 durable receipt 的步骤；外部 fetch unknown 不重放。

### CTR-ITEM-32-005 — summary/search/citation/ContextPack binding（SRC-06、SRC-07）

search 输入固定 exact source+revision、query canonical hash、filter、score-policy exact ref、cursor、limit `1..200`（P1 Domain `validateContextSourceSearchLimitV1({ limit })`；decode/越界 `SOURCE_INPUT_DENIED`）与 byte budget；hit 输出 source/chunk exact refs、ordinal、score、safe excerpt 或 ResultResourceRef、MIME、provenance range 与 manifest ref。cursor 绑定 owner/actor/source revision/query/filter/sort/scope/index manifest；漂移返回 `SOURCE_CURSOR_INVALID` 并要求显式 reopen。

summary 固定 source revision、summarizer/model Contract refs、selected chunks、budget 与 result digest；摘要不能冒充原文 provenance。`prepareBinding` 输出 immutable `ExactRef<"context-source-binding">`，固定 source revision、selected chunk refs/digests、citation labels、visibility/expiry/policy fingerprint。ITEM-11 在 Provider dispatch 前复验 owner、ready、archive/revoke、chunk/resource authorization 与 expiry；失败为 `SOURCE_BINDING_STALE`，Provider dispatch=0。引用呈现归 App，SDK 只给稳定 citation facts。

### CTR-ITEM-32-006 — archive/remove/delete boundary（SRC-08）

`removeBinding` 只撤销某 Context/Run 的 binding 可见性，不修改 Source、Artifact、ResultResource 或其他 binding。`archive` 阻止新 binding/refresh，保留合同允许的已授权 replay/search；恢复必须新 revision/CAS。`previewDelete` 返回 bindings、Artifact relations、manifests/chunks/resources、pending operations/checkpoints、retention/legal hold 与不可逆说明；intent 绑定 exact Source revision、影响 digest、policy/approval 与 expiry。

`confirmDelete` 复验 intent/CAS 后先撤销新读写授权与 secure-content keys，再 tombstone Source/bindings/manifests，最后恢复式清理 ciphertext/index/blob。它不删除 AppData 或 Artifact；对应 owner 必须收到独立显式命令。dispatch/cleanup unknown 进入 reconciliation-required，不报告完成。

### CTR-ITEM-32-007 — connector checkpoint/auth/health（SRC-09）

connector 使用 `SourceConnectorPort`；authorization 只为 `OpaqueAuthorizationRef`。checkpoint 固定 connector exact ref、schema/capability revision、opaque remote cursor/watermark、last-item digest、policy/authorization fingerprint 与 receipt；只有完整 fetch/page/index publish 后 CAS 前进，partial/unknown 不前移。authorization expiry/revoke、health unavailable、schema/MIME/capability drift 阻止新 fetch/publish；ready revision 保留 provenance，但新 binding 仍受 authorization/retention policy。

未知 fetch 先用 connector status/receipt 对账；无证明则 `SOURCE_RECONCILIATION_REQUIRED`，自动 refetch=0。具体 RSS/IM/database/Flyleaf/Nexus connector、remote DTO 与业务 checkpoint 归 App/plugin；SDK 只拥有通用 capability/checkpoint envelope。

### CTR-ITEM-32-008 — stable errors、Mock、consumer 与 version（SRC-10）

稳定错误至少包括 `SOURCE_PROVIDER_NOT_FOUND`、`SOURCE_CAPABILITY_UNAVAILABLE`、`SOURCE_INPUT_DENIED`、`SOURCE_ROOT_ESCAPE`、`SOURCE_FILE_REPLACED`、`SOURCE_SENSITIVE_DENIED`、`SOURCE_TOO_LARGE`、`SOURCE_MIME_UNSUPPORTED`、`SOURCE_FETCH_TIMEOUT`、`SOURCE_PARSE_FAILED`、`SOURCE_INDEX_INCOMPLETE`、`SOURCE_MANIFEST_CORRUPT`、`SOURCE_CURSOR_INVALID`、`SOURCE_BINDING_STALE`、`SOURCE_ARCHIVED`、`SOURCE_DELETE_CONFLICT`、`SOURCE_AUTH_REQUIRED`、`SOURCE_SCHEMA_DRIFT`、`SOURCE_RECONCILIATION_REQUIRED`；details 只含 refs/hash/count/class。

`createContextSourceTestKit` 复用生产 validators/reducers/cursor binding/manifest publisher，提供虚拟 Host refs、directory replacement/permission loss、中断 parser/indexer、hostile web/connector、clock/crash points。未注入真实 Host grant/network/secure-content 时相应 capability 必须 unavailable，不能伪造 OS containment/auth。

消费者为 ITEM-11 ContextPack、Agent/Function、ITEM-23 Artifact promotion、App/plugin connector 与 Flyleaf/Collision/Pocket Museum adapter；只持 snapshot/search/citation/binding/receipt refs。改变 containment、URL policy、chunk identity、cursor binding、citation truth、delete/recovery 或 public/port owner 属 breaking/security review。所有 ref kind lower-kebab。产品 Source/Library/Exhibit、标签、收藏、页面、workspace、UI 与 lifecycle 不进入 SDK 类型。

## Contract assurance catalog

| Contract | Input | Output | Stable errors | Mock / test double | Consumer | Versioning |
|---|---|---|---|---|---|---|
| CTR-ITEM-32-001～008 | exact refs、opaque Host refs、bounded query/budget、CAS/intent | immutable snapshot/manifest/cursor/binding/checkpoint/receipt 或 ResultResourceRef | `SOURCE_*` closed catalog，安全 details | production reducer/validator parity；无真实 Host/网络时 unavailable | ContextPack、Agent/Function、Artifact promotion、App/plugin adapters | provider/source/manifest/cursor/binding/checkpoint 独立版本；安全与 owner 变化 breaking |

## CTR-ITEM-32-009 ContextSource provider-kind domain（001-A）

`WO-ITEM-32-001-A` 已验收 `classifyContextSourceProviderKindV1` 的四字面。不实现 inspect/fetch 或 fingerprint。

- **Surface：** `packages/sdk/src/context-source/core/domain/provider-kind.ts#classifyContextSourceProviderKindV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-011`。后继 001 registry。
- **版本：** `1`。inspect/fetch/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-32-010 ContextSource folder maxDepth domain（001-B）

`WO-ITEM-32-001-B` 已验收 `validateContextSourceMaxDepthV1` 的 `0..64`。不实现 glob 或 walk。

- **Surface：** `packages/sdk/src/context-source/core/domain/max-depth.ts#validateContextSourceMaxDepthV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ maxDepth }` → frozen `{ maxDepth }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-012`。后继 001 folder intake。
- **版本：** `1`。glob/walk/001 整页进入本切片为 breaking。

## CTR-ITEM-32-011 ContextSource folder maxFiles domain（001-C）

`WO-ITEM-32-001-C` 已验收 `validateContextSourceMaxFilesV1` 的 `1..10000`。不实现 glob 或 walk。

- **Surface：** `packages/sdk/src/context-source/core/domain/max-files.ts#validateContextSourceMaxFilesV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ maxFiles }` → frozen `{ maxFiles }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-013`。后继 001 folder intake。
- **版本：** `1`。glob/walk/001 整页进入本切片为 breaking。

## CTR-ITEM-32-012 ContextSource web redirect-limit domain（001-D）

`WO-ITEM-32-001-D` 已验收 `validateContextSourceRedirectLimitV1` 的 `0..10`。不实现 URL、DNS 或 fetch。

- **Surface：** `packages/sdk/src/context-source/core/domain/redirect-limit.ts#validateContextSourceRedirectLimitV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ redirectLimit }` → frozen `{ redirectLimit }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-014`。后继 001 web intake。
- **版本：** `1`。URL/DNS/fetch/001 整页进入本切片为 breaking。

## CTR-ITEM-32-013 ContextSource search limit domain（001-E）

`WO-ITEM-32-001-E` 已验收 `validateContextSourceSearchLimitV1` 的 `1..200`。不实现 cursor、hash 或 filter。

- **Surface：** `packages/sdk/src/context-source/core/domain/search-limit.ts#validateContextSourceSearchLimitV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ limit }` → frozen `{ limit }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-015`。后继 001 search。
- **版本：** `1`。cursor/hash/filter/001 整页进入本切片为 breaking。

## CTR-ITEM-32-014 ContextSource index-manifest state domain（001-F）

`WO-ITEM-32-001-F` 已验收 `classifyContextSourceIndexManifestStateV1` 的三字面。不实现 revision 9 态或 publish。

- **Surface：** `packages/sdk/src/context-source/core/domain/index-manifest-state.ts#classifyContextSourceIndexManifestStateV1`，由 source-internal `core/index.ts` 投影。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SOURCE_INPUT_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-32-016`。后继 001 index publish。
- **版本：** `1`。revision 9 态/publish/001 整页进入本切片为 breaking。

## CTR-ITEM-32-015 ContextSource module-local core boundary

`WO-ITEM-32-001-CORE`把`CTR-ITEM-32-009`～`014`的六个纯Domain owner归入`packages/sdk/src/context-source/core/domain`，并由source-internal`core/index.ts`精选投影。输入、输出、稳定错误、fixture和版本不变；package public、Runtime composition与Host capability继续unavailable。旧flat path不保留兼容壳。
