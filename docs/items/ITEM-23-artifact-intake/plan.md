# ITEM-23 Artifact / Intake 实施计划

## 目标与边界

本 Item 是 `AR-01`～`AR-09`、`T-19`、`ADM-06` 的唯一 primary owner，交付通用 Artifact 类型注册表、CRUD、关系/发布状态、mutation preview-confirm-revert、Intake 候选、ResultResource Harvest 与 Agent Artifact Tool。D-05 已按推荐裁决：V1 内建 Goal/Task/Knowledge/Material/Note，同时保留 exact、可扩、未知类型 fail-closed 的注册表。

D-14 已按推荐裁决：ContextSource 的 `SRC-01`～`SRC-10`、repository/state machine/public facade 全部归 ITEM-32。ITEM-23 只通过 exact source/binding/resource refs 消费 ContextSource，并独占 Artifact promotion/write；不得读取 ITEM-32 repository 或形成双写。

Admin 与 Agent Tool 必须调用同一个 ArtifactApplicationService。大正文留在 ResultResource，Artifact 只保存 exact resource/ref 与安全索引。App 的业务对象、UI、标签、收藏、页面与生命周期不进入 SDK Artifact schema。

## 冻结依赖

- ITEM-04：Operation/Attempt、ResultResource、journal 与 recovery。
- ITEM-06：ExactRef、类型 registry、CAS、owner 与稳定列表。
- ITEM-10：prepare/confirm、one-shot approval、Effect Ledger。
- ITEM-14：Artifact Tool 的唯一 broker。
- ITEM-16：CP-04 mutation revert 与文件 checkpoint 边界。
- ITEM-19：Artifact relation 可引用 Memory ExactRef，不能导入 Memory repository。
- ITEM-32 只是 ArtifactApplicationService 的可选消费方；ITEM-23 不依赖 ITEM-32 产品代码、repository 或 Work Order，仍是 Artifact 唯一 writer。

## 测试与失败注入

注入类型冲突、relation cycle/越 owner、stale preview、content resource 过期、confirm 后崩溃、revert 与 update 并发、重复 Harvest、connector unknown 与敏感来源正文。

## 退出门

- Goal/Task/Knowledge/Material/Note 以 versioned configuration 注册；未知类型 fail closed。
- Admin 与 Artifact Tool 同输入产生同 validator、policy、error 与 receipt。
- preview 零写；confirm 绑定 preview hash、expectedRevision、policy 与 one-shot approval；revert 不宣称撤销外部副作用。
- Harvest 默认只建 candidate，不静默 publish、写 Memory 或写 ContextSource。
- Runtime/Mock parity、API Report、restart/concurrency/redaction、local-first 与无 Adeptify dependency 通过。

## 冻结执行规范

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-002`～`CTR-ITEM-02-005`、`CTR-ITEM-02-007`。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`。
- `CTR-ITEM-06-001`～`CTR-ITEM-06-007`。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`。
- `CTR-ITEM-14-001`～`CTR-ITEM-14-005`、`CTR-ITEM-14-008`～`CTR-ITEM-14-012`。
- `CTR-ITEM-16-001`～`CTR-ITEM-16-004`、`CTR-ITEM-16-009`、`CTR-ITEM-16-010`。
- `CTR-ITEM-19-001`、`CTR-ITEM-19-004`、`CTR-ITEM-19-007`、`CTR-ITEM-19-009`。
- 本 Item `CTR-ITEM-23-001`～`CTR-ITEM-23-012` 与 `BEH-ITEM-23-001`～`BEH-ITEM-23-010`。

### write owner / allowlist / denylist

ITEM-23 独占：

- `packages/sdk/src/artifact/**`、`packages/sdk/src/public/artifact.ts`、`packages/sdk/src/composition/artifact-module.ts`、`packages/sdk/src/testing/artifact-test-kit.ts`；
- `packages/sdk/test/item-23/**` 与 `examples/five-domains/src/artifact.ts`。

ITEM-32 的 `context-source/**`、Host/ResultResource/Memory/AppData repositories、Tool broker/shared roots 与 SSOT 不在 allowlist。禁止 arbitrary repository/query/path/URL/connector object、raw credential/正文/event payload、implicit sync/upload、silent latest、第二 writer、产品 DTO 与未登记 vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-23-001` | `packages/sdk/test/item-23/fixtures/artifact-types-v1.json` | hand-authored；project-owned | Goal/Task/Knowledge/Material/Note、schema/revision/publication/relation closed rules |
| `FX-ITEM-23-002` | `packages/sdk/test/item-23/fixtures/mutation-intent-v1.json` | synthetic refs | preview purity、hash/policy/expiry/CAS/revert |
| `FX-ITEM-23-003` | `packages/sdk/test/item-23/fixtures/intake-harvest-v1.json` | synthetic ResultResource | candidate-before-promote、dedupe/provenance/consent |
| `FX-ITEM-23-013` | `packages/sdk/test/item-23/fixtures/product-dto-canary-v1.json` | names-only consumer canary | Flyleaf/Nexus/Pocket product fields absent from Artifact public/storage schemas |

### 原子 Actions

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-23-001` | CTR 001～009/012、BEH 001～010、`FX-ITEM-23-001/002` | Artifact domain/types/reducers/validators；ITEM-23 | 无 I/O；built-ins 由已确认 D-05 配置，不写死不可扩 union |
| `ACT-ITEM-23-002` | `ACT-ITEM-23-001`、repository/resource/effect CTR | Artifact repository/content/checkpoint/connector ports；ITEM-23 | ports 不暴露 raw store/credential/path；owner 由 Runtime 派生 |
| `ACT-ITEM-23-003` | `ACT-ITEM-23-001/002`、`FX-ITEM-23-001` | type/CRUD/relation/publication service；ITEM-23 | schema/CAS 前零写；snapshot immutable；Admin/Tool 同 owner |
| `ACT-ITEM-23-004` | `ACT-ITEM-23-003`、`FX-ITEM-23-002` | preview/confirm/revert service；ITEM-23 | preview 零写；confirm 全 fingerprint 复验；revert 为新 mutation |
| `ACT-ITEM-23-005` | `ACT-ITEM-23-003`、`FX-ITEM-23-003` | Candidate/Intake service；ITEM-23 | candidate 不自动 promote/publish/Memory；partial content 不注册 |
| `ACT-ITEM-23-006` | `ACT-ITEM-23-005`、ResultResource CTR、`FX-ITEM-23-003` | Harvest service；ITEM-23 | resource 不可读/owner 不符零 candidate；重复返回原 receipt |
| `ACT-ITEM-23-007` | `ACT-ITEM-23-003/004/005/006`、ITEM-14 broker CTR | Artifact Tool declaration/adapter；ITEM-23 | 只委托 use-case；不直接写 repository/execute effect |
| `ACT-ITEM-23-015` | `ACT-ITEM-23-003`～`007` | Artifact facade + composition；ITEM-23 | 未装配 connector 时本地完整；root export 交 ITEM-01 |
| `ACT-ITEM-23-016` | `ACT-ITEM-23-015`、fixtures 001～003/013 | Artifact TestKit、Runtime/Mock parity、recovery evidence与 product-DTO canary；ITEM-23 | Mock 不伪造 secure content/checkpoint/external reconciliation |
| `ACT-ITEM-23-017` | `ACT-ITEM-23-015/016`、`FX-ITEM-23-013` | packed consumer + five-domain ref-only Artifact example；ITEM-23 | 无产品 DTO/deep import；不反向依赖 ContextSource 实现 |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-23-001` | `001～009/012` | `001～010` | `VAL-ITEM-23-001/006` |
| `ACT-ITEM-23-002` | `004/006/009/010/012` | `002/003/005/009/010` | `VAL-ITEM-23-001/006` |
| `ACT-ITEM-23-003` | `001～004/007/008/012` | `001/002/004/006/008/010` | `VAL-ITEM-23-001/005` |
| `ACT-ITEM-23-004` | `001～004/008/009/012` | `002～006/008` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-005` | `001～005/007/008/012` | `001～006` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-006` | `002/003/005～009/012` | `001～005/007/008` | `VAL-ITEM-23-001` |
| `ACT-ITEM-23-007` | `001～004/007/009/012` | `002/003/006/008` | `VAL-ITEM-23-001/005` |
| `ACT-ITEM-23-015` | `001～012` | `001/010` | `VAL-ITEM-23-005/006` |
| `ACT-ITEM-23-016` | `006` | `002～010` | `VAL-ITEM-23-001/005` |
| `ACT-ITEM-23-017` | `007/012` | `001/010` | `VAL-ITEM-23-005/006` |

### 精确验证命令

所有命令 cwd 固定 `/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | program + argv | timeout | Evidence |
|---|---|---:|---|
| `VAL-ITEM-23-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/artifact-domain.test.ts","packages/sdk/test/item-23/artifact-crud.test.ts","packages/sdk/test/item-23/mutation.test.ts","packages/sdk/test/item-23/intake-harvest.test.ts"]` | 360s | CTR 001～012；BEH 001～010 |
| `VAL-ITEM-23-005` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-23/local-first.test.ts","packages/sdk/test/item-23/tool-owner.test.ts","packages/sdk/test/public/artifact-package.test.ts","packages/sdk/test/architecture/artifact-product-boundary.test.ts"]` | 300s | no implicit sync/second owner/deep import/product DTO/Adeptify path |
| `VAL-ITEM-23-006` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | 120s | public/port/API typecheck receipt under Git/CI test result |

### rollback、部分提交与 执行者→维护者 handoff

Artifact snapshot 发布后 immutable，只用新 revision/tombstone/compensation；preview 可丢弃。delete/revert/mutation unknown 经 Effect Ledger 对账，无证明不重放。任何 public/port、product ownership、Artifact/ContextSource writer、recovery/Effect 或 allowlist 变化立即 `contract_review_required`。

handoff 必含 scoped diff、fixture digests、全部 VAL receipts、D-05 built-in configuration、Admin/Tool same-writer、ContextSource→Artifact promotion zero-direct-write、local-first、Runtime/Mock parity、API/package/vendor/product-DTO scan 与 `无未决问题`。WO 设计未完成时不得开始实现。

### Nexus capability mine / 产品边界

- `NXC-016 artifact-intake-harvest-mutation` → `reshape` 到 CTR 004/005/009/010/012 与 BEH 001/005/008/009。
- Nexus Context/reference/source runtime feature 归 ITEM-32；ITEM-23 仅拥有用户显式 promotion 后的 Artifact。
- `NXC-017` exact target/idempotent application command 可被 Artifact service 消费；Card renderer/copy 归 App。

Nexus UI/Shell/Library 页面、Flyleaf Source、Pocket Museum Exhibit 等产品对象为 `app-owned | drop`；产品退役不构成删除 Artifact/ContextSource 通用能力的证据。
