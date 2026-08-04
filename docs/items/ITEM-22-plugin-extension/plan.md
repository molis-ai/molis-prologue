# ITEM-22 Plugin / Extension 实施计划

## 目标与边界

本 Item 交付本地 Plugin manifest、inspect/permission diff、安装启停卸载、有效权限查询，以及 P1 进程内动态 Tool 注册，覆盖 PL-01～PL-05、ADM-10、SEC-13。Plugin 是 Skills、MCP exact refs、Hooks 和默认权限声明的打包单元，不拥有独立执行权或 Host handle。

P0 只支持本地来源；PL-03 远程市场仅在 ITEM-26 冻结 port。安装前不执行包内脚本，不从 manifest 自动提升权限。

## 依赖

- ITEM-06：Plugin registry、ExactRef、CAS 与 provenance。
- ITEM-12：权限求交、硬拒绝、approval receipt。
- ITEM-15：Hook registry 与权限边界。
- ITEM-20：Skill exact refs/manifest。
- ITEM-21：MCP Server exact refs。
- ITEM-14：动态 Tool 注册与统一执行 owner。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试与失败注入

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明失败注入范围。

覆盖 archive/symlink 越界、依赖缺失、权限变化、accept 前包内容漂移、激活中崩溃、disable 与 invocation 竞态、重复 install、handler 抛错和卸载残留。

## 退出门

- inspect/prepare 阶段零代码执行、零 registry mutation、零 Host 副作用。
- accept receipt 绑定 owner、plugin hash、权限 diff、依赖 exact refs 和有效 policy revision。
- Plugin 无直接 execute API；Skill、MCP、Hook、Tool 均委托各自唯一 owner。
- 远程 marketplace port 不在 V1 exports/composition，只有 ADR/architecture test。
- Runtime/Mock parity、API Report、恶意包测试和 tarball/依赖扫描通过。

## 冻结执行规范

本节冻结 local Plugin P0、dynamic Tool P1 与 remote catalog P2 的不同 gate；未来 Work Order 必须逐 Action 派发，不能把 remote production adapter 混入 V1。

### 精确前置 Contract / Behavior

- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`：Operation、ResultResource、event/recovery。
- `CTR-ITEM-06-001`～`CTR-ITEM-06-007`：ExactRef、owner registry、CAS/list/attachment。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：Effect/reconciliation。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`：deny-first permission/Host enforcement。
- `CTR-ITEM-14-001`～`CTR-ITEM-14-005`、`CTR-ITEM-14-008`～`CTR-ITEM-14-012`：唯一 Tool owner、canonical effect、schema/result/recovery。
- `CTR-ITEM-15-001`、`CTR-ITEM-15-004`、`CTR-ITEM-15-009`～`CTR-ITEM-15-012`：Hook exact binding，不由 Plugin 执行。
- `CTR-ITEM-20-001`～`CTR-ITEM-20-010` 与 `CTR-ITEM-21-001`～`CTR-ITEM-21-013`：Skill/MCP exact dependencies。
- 本 Item `CTR-ITEM-22-001`～`CTR-ITEM-22-012`、`BEH-ITEM-22-001`～`BEH-ITEM-22-014`。

### write owner / allowlist / denylist

ITEM-22 独占 `packages/sdk/src/plugin/**`、`packages/sdk/src/public/plugin.ts`、`packages/sdk/src/composition/plugin-module.ts`、`packages/sdk/src/testing/plugin-test-kit.ts`、`packages/sdk/test/item-22/**`。`packages/sdk/src/plugin/ports/remote-plugin-catalog.ts` 也是远程 catalog 唯一 port 文件；ITEM-26 只能写 ADR（由其 own allowlist），不能修改/复制此 port。

禁止 manifest eval/require/import、install/lifecycle script、raw path/credential/handler、直接写 Skill/MCP/Hook/Tool repository、第二 Tool/Effect/catalog owner、remote V1 fallback、Mock 冒充 production、UI/Shell/marketplace page/Nexus产品 DTO、未登记 vendor-in。共享 root export 由 ITEM-01 owner。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | Oracle |
|---|---|---|---|
| `FX-ITEM-22-001` | `packages/sdk/test/item-22/fixtures/manifest-v1.json` | hand-authored；project-owned | exact dependencies、permission/effect/limits canonical hash |
| `FX-ITEM-22-002` | `packages/sdk/test/item-22/fixtures/hostile-package-v1.json` | synthetic archive tree/path canary | traversal/symlink/device/bomb/script all zero execution |
| `FX-ITEM-22-003` | `packages/sdk/test/item-22/fixtures/permission-diff-v1.json` | synthetic policy vectors | requested/granted/denied/hardDenied attribution |
| `FX-ITEM-22-004` | `packages/sdk/test/item-22/fixtures/install-drift-v1.json` | synthetic revisions | content/manifest/dependency/permission/policy/expiry复验 |
| `FX-ITEM-22-005` | `packages/sdk/test/item-22/fixtures/activation-crash-v1.json` | deterministic fault schedule | installed-disabled staging、partial attachments、unknown reconcile |
| `FX-ITEM-22-006` | `packages/sdk/test/item-22/fixtures/dynamic-tool-v1.json` | synthetic declarations/handler refs | declaration hash、canonical effect、disabled/in-use semantics |
| `FX-ITEM-22-007` | `packages/sdk/test/item-22/fixtures/remote-catalog-v1.json` | synthetic signed/unsigned metadata | search/resolve/fetch/publish intent/receipt、license/attestation |
| `FX-ITEM-22-008` | `packages/sdk/test/item-22/fixtures/shared-dependency-v1.json` | synthetic graph | uninstall removes attachment only；shared resources retained |

### 原子 Actions

表内同前缀紧凑写法（如 `ACT-ITEM-22-001/002`、`FX-ITEM-22-002/003`）严格展开为多个完整 exact ID；生成 Work Order 时必须展开，斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-22-001` | 全部本 Item CTR/BEH、`FX-ITEM-22-001/003/006/007` | manifest/snapshot/intent/lifecycle/remote domain validators；ITEM-22 | 无 I/O；trust/effect/state/hash语义变化→contract review |
| `ACT-ITEM-22-002` | `ACT-ITEM-22-001`、前置 registry/policy/各域 CTR | source/repository/loader/remote catalog ports；ITEM-22 | 无 repository/raw handler/credential leakage；remote port唯一 |
| `ACT-ITEM-22-003` | `ACT-ITEM-22-001/002`、`FX-ITEM-22-002/003` | pure inspector/dependency/permission diff；ITEM-22 | inspect executions/writes/network=0；partial package不产有效 snapshot |
| `ACT-ITEM-22-004` | `ACT-ITEM-22-003`、`FX-ITEM-22-004/005` | prepare/accept install service；ITEM-22 | accept 前全 hash复验；registry先 installed-disabled；unknown不 enabled |
| `ACT-ITEM-22-005` | `ACT-ITEM-22-004`、`FX-ITEM-22-005/008` | enable/disable/update/uninstall lifecycle；ITEM-22 | CAS 单 writer；共享资源不删；partial activation receipt恢复 |
| `ACT-ITEM-22-006` | P1 gate、`ACT-ITEM-22-002/005`、`FX-ITEM-22-006` | dynamic Tool registration bridge；ITEM-22 | handler可信注入；declaration hash/effect锁定；只委托Tool broker |
| `ACT-ITEM-22-007` | `ACT-ITEM-22-002/003`、`FX-ITEM-22-002` | bounded local content-addressed source adapter；ITEM-22 | archive/path/script hostile fail closed；不执行 lifecycle script |
| `ACT-ITEM-22-008` | P2 design gate、`ACT-ITEM-22-002`、`FX-ITEM-22-007` | RemotePluginCatalogPort validators + V1 unavailable adapter；ITEM-22 | production network=0；publish unknown不重发；无假 URL |
| `ACT-ITEM-22-009` | `ACT-ITEM-22-004`～`008` | public facade/composition fragment；ITEM-22 | remote/dynamic未装配显式 unavailable；root export handoff ITEM-01 |
| `ACT-ITEM-22-010` | `ACT-ITEM-22-009`、全部 fixtures | TestKit、parity/consumer/evidence；ITEM-22 | Mock不可自称 OS/network/handler/remote production；handoff Sol |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-22-001` | `001～012` | `001～014` | `VAL-ITEM-22-001/005` |
| `ACT-ITEM-22-002` | `004/005/009/010/011/012` | `008/009/012` | `VAL-ITEM-22-001/003/005` |
| `ACT-ITEM-22-003` | `001～004/010` | `001/002/007/011` | `VAL-ITEM-22-001` |
| `ACT-ITEM-22-004` | `001～004/008/010/011` | `001～005/010/011` | `VAL-ITEM-22-001/002` |
| `ACT-ITEM-22-005` | `001～004/007/008/010/011` | `003～007/010/011/013` | `VAL-ITEM-22-002` |
| `ACT-ITEM-22-006` | `004/005/010/012` | `006/008/012` | `VAL-ITEM-22-003` |
| `ACT-ITEM-22-007` | `001/003/010/011` | `002/003/007/011` | `VAL-ITEM-22-001/002` |
| `ACT-ITEM-22-008` | `003/009/010/012` | `008/009` | `VAL-ITEM-22-003/004` |
| `ACT-ITEM-22-009` | `001/002/006～012` | `001/006/008/009/014` | `VAL-ITEM-22-003～005` |
| `ACT-ITEM-22-010` | `001～012` | `001～014` | `VAL-ITEM-22-001～005` |

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-22-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-22/domain.test.ts","packages/sdk/test/item-22/inspect.test.ts","packages/sdk/test/item-22/permission-diff.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-22/VAL-ITEM-22-001.json"]` | `/Users/yijunwang/code/prologue` | 300s | `0` | CTR 001～004/008/010～012；BEH 001/002/004/007/011 |
| `VAL-ITEM-22-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-22/lifecycle.test.ts","packages/sdk/test/item-22/recovery.test.ts","packages/sdk/test/item-22/shared-dependency.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-22/VAL-ITEM-22-002.json"]` | same | 360s | `0` | CTR 004/011；BEH 003/005/006/010/013 |
| `VAL-ITEM-22-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-22/dynamic-tool.test.ts","packages/sdk/test/item-22/remote-catalog.test.ts","packages/sdk/test/item-22/unavailable.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-22/VAL-ITEM-22-003.json"]` | same | 300s | `0` | CTR 005/009/012；BEH 008/009/012/014 |
| `VAL-ITEM-22-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-22/parity-redaction.test.ts","packages/sdk/test/public/plugin-package.test.ts","packages/sdk/test/architecture/plugin-owner.test.ts"]` | same | 240s | `0` | mock/consumer/redaction/no second owner/no deep import/Nexus product DTO |
| `VAL-ITEM-22-005` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | public/port compile receipt under `artifacts/evidence/item-22/` |

### rollback、部分提交与 Luna→Sol handoff

inspect/prepare/local-source staging 可删除；Plugin registry 一旦提交只以新 revision/lifecycle receipt补偿，不改写历史。activation 已知 partial 回到/保持 disabled，逐 attachment 反向清理；外部 handler/publish unknown 不自动 rollback/replay，进入 reconciliation。uninstall 只删除 attachment 与 plugin-owned cached bytes，先销毁 key/authorization 再清理 ciphertext/blob；共享域资源保持。

Luna handoff 必含 allowlist scoped diff、fixture digests、全部 VAL、permission diff、zero-execution inspect、activation crash matrix、shared-dependency、dynamic Tool broker delegation、remote zero-network/unavailable、API/package/vendor扫描和 `unresolved=[]`。public/port/trust/effect/lifecycle/owner 变化必须停止并由 Sol XHigh 重新冻结；Luna 不可用不得派发。

### Nexus capability mine

Nexus Skill/MCP/Hook/extension composition 归 `reshape`：对应 `CTR-ITEM-22-004`、`CTR-ITEM-22-005`、`CTR-ITEM-22-011`、`CTR-ITEM-22-012` 与 `BEH-ITEM-22-010`、`BEH-ITEM-22-012`、`BEH-ITEM-22-014`。只下沉 exact attachment、permission diff、trusted handler binding 与恢复；UI、Shell loader、marketplace view、built-in content、产品对象 owner/drop。退役不构成删除 runtime 能力的证据。
