# ITEM-22 Plugin / Extension 合同

## 合同版本

Contract version: 1.1.0-rc.1。公开 surface 位于 `runtime.plugins`；本地 Plugin manifest 与 Catalog package-draft schema 独立演进。D-18 已冻结：SDK 只拥有 package-source ingestion，不拥有 marketplace。

## 公共类型草案

~~~ts
type PluginManifest = {
  schemaVersion: "1"; // leftover 钉恰好 "1"；P0 Domain validatePluginManifestIdentityV1
  id: string; // leftover 钉 identity UTF-8 1..256，不发明 ExactRef 正则；P0 Domain validatePluginManifestIdentityV1
  version: string; // leftover 钉 identity UTF-8 1..256
  skills: readonly ExactRef<"skill">[];
  mcpServers: readonly ExactRef<"mcp-server">[];
  hooks: readonly ExactRef<"hook">[];
  dynamicTools?: readonly DynamicToolDeclaration[];
  requiredSecrets?: readonly PluginSecretRequirement[];
  requestedPermissions: PermissionDeclaration;
};

type PluginSecretRequirement = {
  id: string; // leftover 钉 UTF-8 1..256；P0 Domain validatePluginSecretRequirementV1
  source: { skillRef: ExactRef<"skill">; requirementId: string } | { kind: "plugin" }; // P0 Domain validatePluginSecretRequirementV1；未知形 PLUGIN_INVALID_MANIFEST
  kind: "environment" | "credential-file"; // P0 Domain classifyPluginSecretKindV1({ kind })；未知字面 PLUGIN_INVALID_MANIFEST
  injectionName: string; // leftover 钉 UTF-8 1..256，不发明 path 文法
  required: boolean;
  setupHintCode: string; // leftover 钉 UTF-8 1..256
};

type PluginInstallIntent = {
  ref: ExactRef<"plugin-install-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="plugin-install-intent"；install intent 核心信封 P0 Domain validatePluginInstallIntentCoreV1：闭集恰好 { ref, policyRevision, expiresAt }。不得调用 ID。禁止独立 { ref }
  contentHash: string; // 001-TICKET extra；公式未钉，禁止发明 digest
  manifestHash: string; // 001-TICKET extra
  dependencyHash: string; // 001-TICKET extra
  permissionDiff: PermissionDiff; // 001-TICKET extra；键未钉
  policyRevision: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 number
  expiresAt: string; // leftover 钉 identity UTF-8 1..256；不是 Date
};
~~~

## 条款

### CTR-ITEM-22-001 — input

runtime.plugins 提供 inspect、prepareInstall、acceptInstall、enable、disable、update、list、getEffectivePermissions、uninstall。prepare 输入为 local source opaque ref、Runtime 派生的 owner fingerprint 与 idempotencyKey；public command 不接受 owner override。accept 需要未过期 intent、确认的 permissionDiffHash。生命周期 mutation 需要 exact plugin ref 与 expectedRevision。

### CTR-ITEM-22-002 — output

inspect 返回 manifest/provenance/hash、依赖诊断和 permission diff，不改变状态。accept 返回 immutable PluginSnapshot 与 activation receipt。enable/disable/uninstall 返回 lifecycle receipt；getEffectivePermissions 返回 requested、granted、denied、hardDenied、source attribution 和 policy revision。

### CTR-ITEM-22-003 — error

稳定错误码至少包括 PLUGIN_INVALID_MANIFEST、PLUGIN_SOURCE_DENIED、PLUGIN_DEPENDENCY_MISSING、PLUGIN_HASH_MISMATCH、PLUGIN_PERMISSION_DENIED、PLUGIN_INTENT_EXPIRED、PLUGIN_REVISION_CONFLICT、PLUGIN_ACTIVATION_FAILED、PLUGIN_IN_USE、PLUGIN_SETUP_REQUIRED、PLUGIN_SECRET_REQUIREMENT_CONFLICT、CATALOG_SOURCE_UNAVAILABLE、CATALOG_DRAFT_INVALID、PLUGIN_RECONCILIATION_REQUIRED。错误不回显包正文、路径、secret/binding value 或 handler stack；setup error 只含 Plugin/requirement exact ref、kind/status 与 setupHintCode。

### CTR-ITEM-22-004 — trust 与 delegation

Plugin 自身没有 execute、storage、network、process 或 secret API。其 Skill/MCP/Hook/Tool refs 在启用时由对应 service 解析并冻结；实际调用继续走各域 policy/approval。requestedPermissions 只是申请，effective permissions 必须经 deny-first evaluator，hard deny 不可关闭。

`requiredSecrets` 只聚合 Plugin 自身与其 exact Skill dependencies 的 opaque setup requirements，不能包含 value、absolute path、credential ref 或 resolver callback。相同 injectionName 若 kind/owner/requirement 不一致则 prepare=fail closed；一致声明去重并进入 permission/setup diff。inspect/prepare 可以报告 `configured | missing | denied | unavailable`（P1 Domain `classifyPluginSecretSetupStatusV1({ status })`；未知字面 `PLUGIN_INVALID_MANIFEST`），但 accept/install/enable 不注入 secret。只有实际 Skill/Tool invocation 才把 frozen requirement fingerprint 交 ITEM-13 Host-only injection；Plugin loader、handler 与 installer永远不可读回 binding/value/path。required missing 可以允许 package 保持 `installed-disabled`，但 enable/调用对应 capability 必须 `PLUGIN_SETUP_REQUIRED`/`SKILL_SETUP_REQUIRED` 且 dispatch=0。

### CTR-ITEM-22-005 — dynamic tool

DynamicToolDeclaration 只声明 schema、effect class、timeout 和权限；可执行 handler 由可信 App/ExtensionLoaderPort 以 declaration hash 注册。handler 不随 manifest 自动 eval。注册成功后产生普通 exact Tool snapshot，由 Tool broker 执行；Plugin disable 阻止新 resolution，但不改写已冻结 Run。

### CTR-ITEM-22-006 — mock

createPluginTestKit 提供虚拟 local source、deterministic hashes、fake registries/loader 与激活 crash points，复用生产 parser、permission diff、dependency resolver 和 lifecycle reducer。Mock 未注入 handler/Host capability 时不得把 dynamic Tool 标为 executable。

### CTR-ITEM-22-007 — consumer

消费者为第三方 App Admin、Runtime composition、Agent/Character capability resolution 与各 domain registry。消费者只读取 PluginSnapshot/effective permission receipt；Plugin installer 不直接写 Skill/MCP/Hook/Tool repository，而调用它们的 application use-case。

### CTR-ITEM-22-008 — version

Plugin update 创建新 exact revision并重新计算全部依赖与权限 diff；不得沿用旧 approval。增加可选 manifest 字段为 minor，改变权限含义、默认启用行为或 lifecycle 语义为 major。正在运行的 invocation 继续使用冻结 snapshot 或显式失败。

### CTR-ITEM-22-009 — CatalogSourcePort / inert PackageDraft（PL-03）

P0 `PluginSourcePort` 接受 Host 签发的 opaque local directory/archive ref 或 exact fixed-git worktree+commit ref；不接受 raw path、branch latest、可执行 object 或 lifecycle script。P1 `CatalogSourcePort` 只定义 `capabilities/inspect/fetch`：输入 exact source descriptor、package locator、expected digest、byte/deadline budget 与 opaque authorization ref；输出 immutable `PackageDraft`，包含 bounded bytes/ResultResourceRef、content/manifest/dependency digest、provenance、license、signature/attestation facts、source revision 与 fetch receipt。

SDK reference adapter 固定为 static signed HTTPS index + exact immutable package locator；每次 redirect/DNS/MIME/bytes/signature 都过 Host/Policy。它没有 search ranking、账号、评分、计费、publish/unpublish、visibility、推荐或商店 UI。`PackageDraft` 永远 inert：必须重新经过 local parser、PackageScanPort/signature gate、permission diff 与 `prepareInstall/acceptInstall`；它不能授予权限、注册 Skill/MCP/Hook/Tool 或携带 handler object。P2 生态 adapter 在 App/独立包实现同一 port，不创建第二 registry/market owner。fetch terminal unknown 进入 reconciliation-required，不自动重抓。

### CTR-ITEM-22-010 — public facade 与 ports

```ts
type PluginLifecycleState =
  | "installed-disabled"
  | "enabled"
  | "disabled"
  | "uninstalled"
  | "reconciliation-required"; // P0 Domain classifyPluginLifecycleStateV1({ state })；未知字面 PLUGIN_INVALID_MANIFEST

interface PluginFacade {
  inspect(input: PluginInspectInput): Promise<PluginInspection>;
  prepareInstall(input: PluginPrepareInstallInput): Promise<PluginInstallIntent>;
  acceptInstall(input: PluginAcceptInstallInput): Promise<PluginMutationReceipt>;
  enable(input: PluginLifecycleInput): Promise<PluginMutationReceipt>;
  disable(input: PluginLifecycleInput): Promise<PluginMutationReceipt>;
  update(input: PluginPrepareUpdateInput): Promise<PluginInstallIntent>;
  uninstall(input: PluginLifecycleInput): Promise<PluginMutationReceipt>;
  get(ref: ExactRef<"plugin">): Promise<PluginSnapshot>;
  list(input: PluginListQuery): Promise<PluginPage>;
  getEffectivePermissions(ref: ExactRef<"plugin">): Promise<PluginPermissionReceipt>;
}

interface PluginSourcePort {
  inspect(input: { sourceRef: OpaquePluginSourceRef; limits: PluginReadLimits }): Promise<PluginSourceSnapshot>;
  readFile(input: PluginSourceRead): Promise<BoundedBytes>;
}

interface ExtensionLoaderPort {
  resolveHandler(input: {
    pluginRef: ExactRef<"plugin">;
    declarationRef: ExactRef<"dynamic-tool-declaration">;
    declarationHash: string;
  }): Promise<DynamicToolHandlerBinding | PluginCapabilityUnavailable>;
}

interface CatalogSourcePort {
  capabilities(input: CatalogSourceCapabilityInput): Promise<CatalogSourceCapabilityReceipt>;
  inspect(input: CatalogSourceInspectInput): Promise<CatalogPackageDescriptor>;
  fetch(input: CatalogSourceFetchInput): Promise<PackageDraft>;
}
```

Public input 不接受 owner/app/principal、filesystem path、loader object、remote credential、secret binding 或 arbitrary callback；Runtime 派生 OwnerScope，App composition 只可通过可信 `ExtensionLoaderPort` 注入 handler。Plugin source limits 固定 file count、per-file/total bytes、archive depth/ratio、symlink/device policy；解析器只接受 UTF-8 manifest 与明确可读资源，不执行脚本。

### CTR-ITEM-22-011 — install state、atomicity 与 activation truth

prepare intent 绑定 owner/source/content/manifest/dependency/permission/policy fingerprints、expiry 与 action；accept 前全部重读复验。唯一持久状态流为 `installed-disabled→enabled↔disabled→uninstalled`，任意可变态可在未知 activation Effect 时进入 `reconciliation-required`；uninstalled terminal，同一 package 重新安装产生新 exact plugin revision。Plugin registry commit 与 Skill/MCP/Hook/Tool attachment 不是跨 repository 原子事务：先持久化 installed-disabled，逐项用 application use-case 激活并记录 receipt，全部成功后 CAS enabled；任何已知失败保持 disabled，未知则 reconcile。

disable/uninstall 阻止新 resolution；已冻结 Run 只使用其 snapshot/handler binding 或显式 `PLUGIN_IN_USE`/capability unavailable。卸载不能删除属于 Skill/MCP/Hook/Tool owner 的共享资源，只移除 attachment/binding。

### CTR-ITEM-22-012 — dynamic Tool effect、Catalog 安全与 P2 adapter

Dynamic Tool effect 只能为 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；缺失/冲突为 `unknown`，handler 不能改写。handler 输入/输出经 ITEM-14 schema/budget/ResultResource，外部副作用经 ITEM-10；Plugin 无 execute。Catalog inspect/fetch 不等于 install，fetch 是可审计 network Effect，terminal unknown 必须 `PLUGIN_RECONCILIATION_REQUIRED`。

Catalog descriptor/draft/ref kinds 全部 lower-kebab，例如 `catalog-source-descriptor`、`package-draft`。ITEM-22 唯一拥有 port 与 inert draft/import gate；ITEM-26 可提供 remote execution/transport/attestation ADR，但不定义 market、registry、publish API 或第二 port。改变 trust、permission、activation/rollback、dynamic Tool effect/handler、Catalog provenance/recovery 属 major/security review。

## CTR-ITEM-22-013 Plugin secret-kind domain（001-D）

`WO-ITEM-22-001-D` 已验收 `classifyPluginSecretKindV1` 的两字面。不实现 source 或 Host 注入。

- **Surface：** `packages/sdk/src/plugin/core/domain/secret-kind.ts#classifyPluginSecretKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-22-009`。后继 001-A manifest。
- **版本：** `1`。source/Host 注入/001-A 整页进入本切片为 breaking。

## CTR-ITEM-22-014 Plugin secret setup-status domain（001-E）

`WO-ITEM-22-001-E` 已验收 `classifyPluginSecretSetupStatusV1` 的四字面。不实现 Host 注入或 fingerprint。

- **Surface：** `packages/sdk/src/plugin/core/domain/secret-setup-status.ts#classifyPluginSecretSetupStatusV1`。无 public export。
- **输入 / 输出：** closed `{ status }` → frozen `{ status }`。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-22-010`。后继 001-A setup report。
- **版本：** `1`。Host 注入/fingerprint/001-A 整页进入本切片为 breaking。

## CTR-ITEM-22-015 Plugin lifecycle-state domain（001-F）

`WO-ITEM-22-001-F` 已验收 `classifyPluginLifecycleStateV1` 的五字面。不实现转移表或 Host 注入。

- **Surface：** `packages/sdk/src/plugin/core/domain/lifecycle-state.ts#classifyPluginLifecycleStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-22-011`。后继 001-A lifecycle reducer。
- **版本：** `1`。转移表/Host 注入/001-A 整页进入本切片为 breaking。

## CTR-ITEM-22-016 PluginSecretRequirement 信封 domain（001-REQ）

`WO-ITEM-22-001-REQ` 冻结 `validatePluginSecretRequirementV1`：闭集六键。必须调用 001-D。不解数组冲突。不 persist。不注入。

- **Surface：** `packages/sdk/src/plugin/core/domain/secret-requirement.ts#validatePluginSecretRequirementV1`。无 public export。
- **输入 / 输出：** closed `{ id, source, kind, injectionName, required, setupHintCode }` → frozen 信封。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-22-012`。001-D 回归。后继 requiredSecrets 数组。
- **版本：** `1`。数组冲突 / Host 注入 / persist / 标 001-A ready 为 breaking。

## CTR-ITEM-22-017 PluginManifest 身份信封 domain（001-ID）

`WO-ITEM-22-001-ID` 冻结 `validatePluginManifestIdentityV1`：闭集 `{ schemaVersion, id, version }`。`schemaVersion` leftover 钉 `"1"`。`id`/`version` leftover 钉 identity。不解 requiredSecrets 数组长度/冲突 / persist。不调用 001-D/E/F/REQ。

- **Surface：** `packages/sdk/src/plugin/core/domain/manifest-identity.ts#validatePluginManifestIdentityV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion, id, version }` → frozen identity。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-22-013`。不要冻 001-A 整页。
- **版本：** `1`。requiredSecrets 数组冲突 / persist / 调用 001-D/E/F/REQ / 标 001-A ready 为 breaking。

## CTR-ITEM-22-018 Plugin install intent 核心信封 domain（001-TICKET）

`WO-ITEM-22-001-TICKET` 冻结 `validatePluginInstallIntentCoreV1`：闭集 `{ ref, policyRevision, expiresAt }`。`ref` leftover 钉 ExactRef `"plugin-install-intent"`。`policyRevision` leftover 钉 identity。`expiresAt` leftover 钉 identity。hashes / `permissionDiff` extra。不解 Date / digest / persist。不调用 ID / REQ。不发明 `PLUGIN_INTENT_INVALID`。

- **Surface：** `packages/sdk/src/plugin/core/domain/install-intent.ts#validatePluginInstallIntentCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_INTENT_INVALID` / `PLUGIN_INTENT_EXPIRED`。
- **Mock / 消费方：** focused `FX-ITEM-22-014`。001-ID 回归。不要冻 001-A 整页。
- **版本：** `1`。digest / permissionDiff / Date / persist / 独立 `{ ref }` / 两键 `{ ref, policyRevision }` / 调用 ID / 标 001-A ready 为 breaking。

## CTR-ITEM-22-019 Plugin module-local core（011）

`WO-ITEM-22-011` 把已验收 Domain 收入 `plugin/core/{domain,index.ts}`。不改变 Domain 分类/信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/plugin/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-22/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。
