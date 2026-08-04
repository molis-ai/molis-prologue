# ITEM-22 Plugin / Extension 合同

## 合同版本

Contract version: 1.0.0-draft。公开 surface 位于 runtime.plugins；本地 Plugin manifest schemaVersion 独立演进。远程市场 port 为 P2 internal contract，不属于 V1 public export。

## 公共类型草案

~~~ts
type PluginManifest = {
  schemaVersion: "1";
  id: string;
  version: string;
  skills: readonly ExactRef<"skill">[];
  mcpServers: readonly ExactRef<"mcp-server">[];
  hooks: readonly ExactRef<"hook">[];
  dynamicTools?: readonly DynamicToolDeclaration[];
  requestedPermissions: PermissionDeclaration;
};

type PluginInstallIntent = {
  ref: ExactRef<"plugin-install-intent">;
  contentHash: string;
  manifestHash: string;
  dependencyHash: string;
  permissionDiff: PermissionDiff;
  policyRevision: string;
  expiresAt: string;
};
~~~

## 条款

### CTR-ITEM-22-001 — input

runtime.plugins 提供 inspect、prepareInstall、acceptInstall、enable、disable、update、list、getEffectivePermissions、uninstall。prepare 输入为 local source opaque ref、Runtime 派生的 owner fingerprint 与 idempotencyKey；public command 不接受 owner override。accept 需要未过期 intent、确认的 permissionDiffHash。生命周期 mutation 需要 exact plugin ref 与 expectedRevision。

### CTR-ITEM-22-002 — output

inspect 返回 manifest/provenance/hash、依赖诊断和 permission diff，不改变状态。accept 返回 immutable PluginSnapshot 与 activation receipt。enable/disable/uninstall 返回 lifecycle receipt；getEffectivePermissions 返回 requested、granted、denied、hardDenied、source attribution 和 policy revision。

### CTR-ITEM-22-003 — error

稳定错误码至少包括 PLUGIN_INVALID_MANIFEST、PLUGIN_SOURCE_DENIED、PLUGIN_DEPENDENCY_MISSING、PLUGIN_HASH_MISMATCH、PLUGIN_PERMISSION_DENIED、PLUGIN_INTENT_EXPIRED、PLUGIN_REVISION_CONFLICT、PLUGIN_ACTIVATION_FAILED、PLUGIN_IN_USE、PLUGIN_REMOTE_UNAVAILABLE、PLUGIN_RECONCILIATION_REQUIRED。错误不回显包正文、路径、secret 或 handler stack。

### CTR-ITEM-22-004 — trust 与 delegation

Plugin 自身没有 execute、storage、network、process 或 secret API。其 Skill/MCP/Hook/Tool refs 在启用时由对应 service 解析并冻结；实际调用继续走各域 policy/approval。requestedPermissions 只是申请，effective permissions 必须经 deny-first evaluator，hard deny 不可关闭。

### CTR-ITEM-22-005 — dynamic tool

DynamicToolDeclaration 只声明 schema、effect class、timeout 和权限；可执行 handler 由可信 App/ExtensionLoaderPort 以 declaration hash 注册。handler 不随 manifest 自动 eval。注册成功后产生普通 exact Tool snapshot，由 Tool broker 执行；Plugin disable 阻止新 resolution，但不改写已冻结 Run。

### CTR-ITEM-22-006 — mock

createPluginTestKit 提供虚拟 local source、deterministic hashes、fake registries/loader 与激活 crash points，复用生产 parser、permission diff、dependency resolver 和 lifecycle reducer。Mock 未注入 handler/Host capability 时不得把 dynamic Tool 标为 executable。

### CTR-ITEM-22-007 — consumer

消费者为第三方 App Admin、Runtime composition、Agent/Character capability resolution 与各 domain registry。消费者只读取 PluginSnapshot/effective permission receipt；Plugin installer 不直接写 Skill/MCP/Hook/Tool repository，而调用它们的 application use-case。

### CTR-ITEM-22-008 — version

Plugin update 创建新 exact revision并重新计算全部依赖与权限 diff；不得沿用旧 approval。增加可选 manifest 字段为 minor，改变权限含义、默认启用行为或 lifecycle 语义为 major。正在运行的 invocation 继续使用冻结 snapshot 或显式失败。

### CTR-ITEM-22-009 — remote boundary

`RemotePluginCatalogPort` 是远程市场唯一 owner，冻结 `search/list/resolve/fetch` 与 `publish.prepare/publish.commit/unpublish` 的 P2 contract。读取输出必须含 immutable digest、provenance、signature/attestation、license、visibility 与 catalog revision；publish intent 绑定 exact local plugin snapshot、content/manifest/dependency hashes、publisher identity、license/visibility、policy revision、expiry/idempotencyKey，commit 经 Effect Ledger 返回 remote immutable ref/receipt。远端 metadata 不能授予权限，fetch 后仍走本地 inspect/prepareInstall；publish dispatch 后未知不自动重发。

V1 production composition 对所有 remote method 没有 adapter，稳定返回 `PLUGIN_REMOTE_UNAVAILABLE`，不产生网络请求或假 share URL；Mock 只能测试 port contract/unavailable。任何 production adapter 须由 ITEM-26 ADR、远端身份/签名/threat model 与独立 release gate 解锁，不得新增第二 `RemotePluginMarketPort`。

### CTR-ITEM-22-010 — public facade 与 ports

```ts
type PluginLifecycleState =
  | "installed-disabled"
  | "enabled"
  | "disabled"
  | "uninstalled"
  | "reconciliation-required";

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

interface RemotePluginCatalogPort {
  search(input: RemotePluginSearch): Promise<RemotePluginPage>;
  list(input: RemotePluginList): Promise<RemotePluginPage>;
  resolve(input: RemotePluginResolve): Promise<RemotePluginDescriptor>;
  fetch(input: RemotePluginFetch): Promise<RemotePluginFetchReceipt>;
  preparePublish(input: RemotePluginPublishPrepare): Promise<RemotePluginPublishIntent>;
  commitPublish(input: RemotePluginPublishCommit): Promise<RemotePluginPublishReceipt>;
  unpublish(input: RemotePluginUnpublish): Promise<RemotePluginPublishReceipt>;
}
```

Public input 不接受 owner/app/principal、filesystem path、loader object、remote credential 或 arbitrary callback；Runtime 派生 OwnerScope，App composition 只可通过可信 `ExtensionLoaderPort` 注入 handler。Plugin source limits 固定 file count、per-file/total bytes、archive depth/ratio、symlink/device policy；解析器只接受 UTF-8 manifest 与明确可读资源，不执行脚本。

### CTR-ITEM-22-011 — install state、atomicity 与 activation truth

prepare intent 绑定 owner/source/content/manifest/dependency/permission/policy fingerprints、expiry 与 action；accept 前全部重读复验。唯一持久状态流为 `installed-disabled→enabled↔disabled→uninstalled`，任意可变态可在未知 activation Effect 时进入 `reconciliation-required`；uninstalled terminal，同一 package 重新安装产生新 exact plugin revision。Plugin registry commit 与 Skill/MCP/Hook/Tool attachment 不是跨 repository 原子事务：先持久化 installed-disabled，逐项用 application use-case 激活并记录 receipt，全部成功后 CAS enabled；任何已知失败保持 disabled，未知则 reconcile。

disable/uninstall 阻止新 resolution；已冻结 Run 只使用其 snapshot/handler binding 或显式 `PLUGIN_IN_USE`/capability unavailable。卸载不能删除属于 Skill/MCP/Hook/Tool owner 的共享资源，只移除 attachment/binding。

### CTR-ITEM-22-012 — dynamic Tool effect、安全与 remote P2

Dynamic Tool effect 只能为 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；缺失/冲突为 `unknown`，handler 不能改写。handler 输入/输出经 ITEM-14 schema/budget/ResultResource，外部副作用经 ITEM-10；Plugin 无 execute。remote fetch 不等于 install，publish/unpublish 是 `mutating_external`，dispatch 后 unknown 必须 `PLUGIN_RECONCILIATION_REQUIRED`。

远程 descriptor/ref kinds 全部 lower-kebab，例如 `remote-plugin-descriptor`、`remote-plugin-publication`；remote catalog port 文件和 Contract 唯一 owner 为 ITEM-22。ITEM-26 只可添加 transport/attestation ADR，不能再定义 port、registry 或 V1 export。改变 trust、permission、activation/rollback、dynamic Tool effect/handler、remote publish recovery 属 major/security review。
