# ITEM-32 ContextSource 实施计划

## 目标与边界

本 Item 是 `SRC-01`～`SRC-10` 的唯一 primary owner，交付无产品 UI 的 ContextSource provider registry、本地文件/文件夹与 public-web intake、versioned parse/chunk/index、search/citation/ContextPack binding、archive/delete、connector checkpoint、Runtime/Mock parity。D-14 已按推荐裁决：这些机制从 ITEM-23 拆出，ITEM-23 仅拥有 Artifact/Intake/Harvest 与可选 promotion；两者通过 exact ref/application service 集成，不共享 repository writer。

原子 owner 映射：`SRC-01` provider，`SRC-02` local，`SRC-03` web，`SRC-04` manifest，`SRC-05` operation，`SRC-06` search，`SRC-07` citation/binding，`SRC-08` lifecycle/delete，`SRC-09` connector checkpoint，`SRC-10` Mock/hostile fixtures。

不属于本 Item：App 的 Source/Library/Exhibit/Feed 产品对象、标签/收藏/页面/workspace/UI/lifecycle；任意 authenticated HTTP handle；后台订阅；DataSource query driver；Artifact、AppData、ResultResource、event、Effect 或 Host 的第二 writer；具体 Flyleaf/Nexus/Pocket Museum connector。

## 冻结依赖与调用链

- ITEM-02：opaque file/root/network refs、SecureContent、CAS/lease/migration。
- ITEM-03/04：deadline/cancel、Operation/Attempt、ResultResource、event journal、recovery。
- ITEM-06：ExactRef、registry/CAS/owner/list shape。
- ITEM-10/12/14：Effect/Approval/reconcile、root/network/sensitive policy 与 safe-web broker。
- ITEM-11：ContextPack pre-dispatch binding validation。
- ITEM-23：Artifact promotion 的唯一 writer；ITEM-32 只提供 exact source/binding/resource refs。
- ITEM-24：安全 trace/error/evidence 投影。

唯一调用链：`App/plugin adapter → @prologue/sdk/source facade → ContextSourceApplicationService/state machine → Provider/Host/Resource Port → Host/connector → receipt/event`。若用户显式 promotion，则 `ContextSource receipt/ref → ITEM-23 ArtifactApplicationService`；ITEM-32 不直写 Artifact repository。

## 测试与失败注入

注入 provider drift、root escape、symlink/hardlink replacement、permission loss、redirect/DNS rebinding、MIME/decompression bomb、parse/index crash、bad chunk、cursor drift、binding revoke、delete cleanup crash、connector checkpoint unknown 与 Mock capability overclaim。

## 退出门

- `SRC-01`～`SRC-10` 均有 Contract、Behavior、hostile fixture、原子 Work Order 与 exact validation receipt。
- old-ready atomic publish、staging invisibility、cursor/citation truth、pre-dispatch zero-call、key-first delete、unknown no-replay 通过。
- ContextSource 与 Artifact、DataSource、App product DTO 之间无双 owner/deep import/repository sharing。
- Runtime/Mock parity、API Report、package/clean consumer、local-first zero-network、redaction 与 vendor scan 通过。

## 冻结执行规范

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-002`～`CTR-ITEM-02-005`、`CTR-ITEM-02-007`。
- `CTR-ITEM-03-003`～`CTR-ITEM-03-005`、`CTR-ITEM-03-009`。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`。
- `CTR-ITEM-06-001`～`CTR-ITEM-06-007`。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`。
- `CTR-ITEM-11-001`～`CTR-ITEM-11-005`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010`。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`。
- `CTR-ITEM-14-001`～`CTR-ITEM-14-005`、`CTR-ITEM-14-008`～`CTR-ITEM-14-012`。
- `CTR-ITEM-23-004`、`CTR-ITEM-23-005`、`CTR-ITEM-23-012`：只用于显式 Artifact promotion/same-writer boundary。
- 本 Item `CTR-ITEM-32-001`～`CTR-ITEM-32-008` 与 `BEH-ITEM-32-001`～`BEH-ITEM-32-010`。

### write owner / allowlist / denylist

ITEM-32 独占：

- `packages/sdk/src/context-source/**`；
- `packages/sdk/src/public/context-source.ts`、`packages/sdk/src/composition/context-source-module.ts`、`packages/sdk/src/testing/context-source-test-kit.ts`；
- `packages/sdk/test/item-32/**`。

shared root exports/composition、Tool adapters、Host、ResultResource、ContextPack、Artifact/AppData/DataSource repositories、产品 adapter 与 SSOT 不在 allowlist。禁止 arbitrary repository/query/path/URL/connector object、credential/正文进入 event/error、implicit sync/refresh/upload、silent latest、unbounded folder/index/search、未登记 vendor-in 与第二 writer。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-32-001` | `packages/sdk/test/item-32/fixtures/provider-capability-v1.json` | synthetic descriptors；project-owned | exact provider/capability/implementation drift |
| `FX-ITEM-32-002` | `packages/sdk/test/item-32/fixtures/local-tree-hostile-v1.json` | virtual Host tree/path canaries | containment/symlink/hardlink/device/sensitive/limits/replacement |
| `FX-ITEM-32-003` | `packages/sdk/test/item-32/fixtures/web-hostile-v1.json` | reserved addresses/redirect/MIME/decompression | one-shot URL policy、no background/network retry |
| `FX-ITEM-32-004` | `packages/sdk/test/item-32/fixtures/chunk-index-v1.json` | synthetic text/chunks | ordered chunk IDs/digests/provenance、manifest canonical bytes |
| `FX-ITEM-32-005` | `packages/sdk/test/item-32/fixtures/source-crash-v1.json` | deterministic stage faults | old ready、staging invisible、resume/unknown boundaries |
| `FX-ITEM-32-006` | `packages/sdk/test/item-32/fixtures/search-cursor-v1.json` | synthetic hits/actors | query/filter/actor/scope/revision cursor binding and drift |
| `FX-ITEM-32-007` | `packages/sdk/test/item-32/fixtures/citation-binding-v1.json` | synthetic exact refs | selected chunks/digests/expiry/revoked/stale pre-dispatch gate |
| `FX-ITEM-32-008` | `packages/sdk/test/item-32/fixtures/delete-impact-v1.json` | synthetic dependency graph | remove/archive/delete separation、key-first、cleanup resume |
| `FX-ITEM-32-009` | `packages/sdk/test/item-32/fixtures/connector-checkpoint-v1.json` | synthetic auth/cursor/pages | checkpoint after publish、auth/schema/MIME drift、unknown no-refetch |
| `FX-ITEM-32-010` | `packages/sdk/test/item-32/fixtures/product-dto-canary-v1.json` | names-only consumer canary | Flyleaf/Nexus/Pocket fields absent from public API/storage schemas |

### 原子 Actions

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-32-001` | CTR 001/004/005/006/007/008、BEH 001/004～010、`FX-ITEM-32-001/004` | domain、provider/manifest/binding ports；ITEM-32 | 无 I/O；closed state/ref/cursor/manifest 变化即 contract review |
| `ACT-ITEM-32-002` | `ACT-ITEM-32-001`、Host root/file CTR、`FX-ITEM-32-002` | local-file/folder provider adapter；ITEM-32 | 每项 containment/identity；incomplete 无 ready revision |
| `ACT-ITEM-32-003` | `ACT-ITEM-32-001`、Host URL policy、`FX-ITEM-32-003` | public-web one-shot provider；ITEM-32 | explicit operation only；unknown 不重试；无 cookie/timer/subscription |
| `ACT-ITEM-32-004` | `ACT-ITEM-32-001/002/003`、`FX-ITEM-32-004/005` | parse/chunk/index Operation + atomic publisher；ITEM-32 | staging invisible；old ready 继续；partial orphan；unknown fetch stop |
| `ACT-ITEM-32-005` | `ACT-ITEM-32-004`、ITEM-11 binding gate、`FX-ITEM-32-006/007` | summary/search/cursor/citation/binding services；ITEM-32 | exact revision；cursor drift 显式；stale 时 Provider dispatch=0 |
| `ACT-ITEM-32-006` | `ACT-ITEM-32-004/005`、`FX-ITEM-32-008` | archive/remove/preview-delete/confirm-delete；ITEM-32 | remove≠delete；key-first；不级联 AppData/Artifact；unknown reconcile |
| `ACT-ITEM-32-007` | `ACT-ITEM-32-001/004`、`FX-ITEM-32-009` | SourceConnector adapter/checkpoint/health；ITEM-32 | checkpoint 只在 publish 后；auth/drift fail closed；unknown 不 refetch |
| `ACT-ITEM-32-008` | `ACT-ITEM-32-001`～`007` | `@prologue/sdk/source` facade + module composition；ITEM-32 | 未装配 network/connector 时 local capability 完整；shared export 交 ITEM-01 |
| `ACT-ITEM-32-009` | `ACT-ITEM-32-008`、fixtures 001～009 | TestKit、Runtime/Mock parity、hostile/recovery evidence；ITEM-32 | Mock 不伪造 OS root/network/auth/secure delete |
| `ACT-ITEM-32-010` | `ACT-ITEM-32-008/009`、`FX-ITEM-32-010`、ITEM-23 promotion CTR | clean consumer/product-boundary integration；ITEM-32 | 只用 facade/exact refs；无产品 DTO/deep import/repository direct write |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-32-001` | `001/004～008` | `001/004～010` | `VAL-ITEM-32-001～003/005` |
| `ACT-ITEM-32-002` | `001/002/004/008` | `001/002/004/005/010` | `VAL-ITEM-32-001/002` |
| `ACT-ITEM-32-003` | `001/003/004/008` | `001/003～005/010` | `VAL-ITEM-32-001/002` |
| `ACT-ITEM-32-004` | `001～004/008` | `001～005/009` | `VAL-ITEM-32-001/002` |
| `ACT-ITEM-32-005` | `004/005/008` | `004～007/010` | `VAL-ITEM-32-002` |
| `ACT-ITEM-32-006` | `004～006/008` | `004/007/008/010` | `VAL-ITEM-32-002/003` |
| `ACT-ITEM-32-007` | `001/004/007/008` | `001/004/005/009/010` | `VAL-ITEM-32-003` |
| `ACT-ITEM-32-008` | `001～008` | `001/004/010` | `VAL-ITEM-32-004/005` |
| `ACT-ITEM-32-009` | `008` | `001～010` | `VAL-ITEM-32-001～004` |
| `ACT-ITEM-32-010` | `001/005/008` | `006/007/010` | `VAL-ITEM-32-004/005` |

### 精确验证命令

所有命令 cwd 固定 `/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | program + argv | timeout | Evidence |
|---|---|---:|---|
| `VAL-ITEM-32-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-32/source-provider.test.ts","packages/sdk/test/item-32/local-hostile.test.ts","packages/sdk/test/item-32/web-hostile.test.ts"]` | 360s | SRC-01～03；CTR 001～003/008；BEH 001～003 |
| `VAL-ITEM-32-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-32/source-build-recovery.test.ts","packages/sdk/test/item-32/source-search-binding.test.ts"]` | 420s | SRC-04～07；CTR 004/005/008；BEH 004～007 |
| `VAL-ITEM-32-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-32/source-delete.test.ts","packages/sdk/test/item-32/connector-checkpoint.test.ts","packages/sdk/test/item-32/parity-redaction.test.ts"]` | 360s | SRC-08～10；CTR 006～008；BEH 008～010 |
| `VAL-ITEM-32-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-32/local-first.test.ts","packages/sdk/test/public/context-source-package.test.ts","packages/sdk/test/architecture/context-source-product-boundary.test.ts"]` | 300s | no implicit sync/second owner/deep import/product DTO/Adeptify path |
| `VAL-ITEM-32-005` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | 120s | public/port/API typecheck receipt under Git/CI test result |

### rollback、部分提交与 执行者→维护者 handoff

Source snapshots/manifest 发布后 immutable，只用新 revision/tombstone/compensation；staging 可丢弃。只有完整 manifest CAS 后公开；旧 ready revision 保持可读。delete 先 revoke/key destroy，再 tombstone，blob/index cleanup 可恢复；已撤 key 不回滚为可读。connector/web unknown 先对账，无证明不重放。public/port、product ownership、containment/URL、manifest/cursor/citation/delete/recovery/Effect 或 allowlist 变化立即 `contract_review_required`。

handoff 必含 scoped diff、fixture digests、全部 VAL receipts、SRC-01～10 逐项证据、directory/web/connector hostile matrix、atomic old-ready/restart、citation pre-dispatch、delete key-first、local-first zero-network、ITEM-23 same-writer boundary、Runtime/Mock parity、API/package/vendor/product-DTO scan与 `无未决问题`。WO 设计未完成时不得开始实现。

### Nexus capability mine / 产品边界

Nexus Context/reference/intake 通用 feature → `reshape` 到 CTR 001～008 与 BEH 001～010；保留 provider exact revision、source build/search/citation/checkpoint/delete mechanism。Nexus UI/Shell/Library 页面/Source 产品对象，以及 Flyleaf Source、Pocket Museum Exhibit DTO/lifecycle 为 `app-owned | drop`；产品退休不构成删除通用 ContextSource runtime 的证据。
