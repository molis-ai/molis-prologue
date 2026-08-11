# ITEM-18 Character 计划

本文件定义交付方法；实时状态、目标里程碑和关闭证据只以 ../../development/ssot.md 为准。

## 1. 目标

提供版本化 Character 管理、人格元数据、Prompt/model/Skill/Tool/MCP/Memory 精确绑定、Agent execution profile、TaskBoard assignment 与可关闭 Character 的 default executor；运行中永不因注册表更新或删除静默漂移。Character 是 Agent 的持久执行档案，不新建 AgentType 实体。

## 2. 范围

包含 Character CRUD/version、safe list/get、绑定关系更新、execution snapshot、TaskBoard 多 Character assignment、可选内置 catalog 与 default executor。

不包含 Prompt 产品内容、角色 UI、Memory/Skill/Tool/MCP 各域实现、真正并行多 Agent调度。

## 3. 契约依赖

- ITEM-06：统一 Admin CRUD/CAS/owner。
- ITEM-07：Agent StartInput 与 frozen resolution。
- ITEM-09：TaskBoard assignment。
- ITEM-17：Subagent 与多 Character 执行编排。
- 绑定目标由 ITEM-03、19、20、21、14 提供 exact refs；本 Item 不拥有其写入。

## 4. 待冻结决策

D-10 决定 P0 多 Character 只要求 Board/assignment 和可串行独立上下文，P1 才要求同工程真并行。Character Contract 不应暗示并行能力。

## 5. 未来文件落点

| 职责 | 文件 |
|---|---|
| Character domain | packages/sdk/src/character/domain/character.ts、bindings.ts、executor-snapshot.ts |
| application | packages/sdk/src/character/application/character-service.ts、executor-resolver.ts |
| repository port | packages/sdk/src/character/ports/character-repository.ts |
| public facade | packages/sdk/src/public/character/index.ts、types.ts |
| catalog adapter | packages/sdk/src/character/adapters/builtin-catalog.ts |
| composition | packages/sdk/src/composition/character-module.ts |
| Mock | packages/sdk/src/testing/mock-character-registry.ts |
| tests | packages/sdk/test/item-18/ |

## 6. Actions

| Action | 工作 | 产出 | 验证 |
|---|---|---|---|
| SUMMARY-ITEM-18-001 | 定义 Character snapshot、metadata、prompt ref、bindings 与 invariants | domain/public types | schema/value object tests |
| SUMMARY-ITEM-18-002 | 实现 CRUD/version/list/get 与 CAS/owner | application/repository | Admin shared contract suite |
| SUMMARY-ITEM-18-003 | 实现绑定 add/remove/replace 与目标 exact-ref validation | binding service | stale/deleted target tests |
| SUMMARY-ITEM-18-004 | 实现 executor resolution，冻结所有间接依赖 fingerprint | resolver | run snapshot no-drift tests |
| SUMMARY-ITEM-18-005 | 实现 default executor，不创建伪 Character | composition | Character module disabled E2E |
| SUMMARY-ITEM-18-006 | 接入 TaskBoard assignment/Subagent envelope | orchestration integration | 多 Character 串行 fixture |
| SUMMARY-ITEM-18-007 | 实现可选 catalog 与安全 metadata/redaction | adapter | opt-in、无产品默认角色测试 |
| SUMMARY-ITEM-18-008 | 建 Runtime/Mock parity、consumer example 和 API Report | testing/docs | CRUD+run consumer |

建议实现命令：

    pnpm --filter @prologue/sdk test -- item-18
    pnpm --filter @prologue/sdk test:contract -- character
    pnpm --filter @prologue/sdk test:integration -- character-agent

## 7. 测试矩阵

- create/update/delete/get/list、owner、CAS、stable cursor。
- model/Skill/Tool/MCP/Memory binding 的 exact refs。
- 运行开始后 registry update/delete 的 snapshot stability。
- default executor 与 module disabled。
- 多 Character TaskBoard assignment 和 P1 并行边界。
- prompt/description/绑定 metadata 的可见性与 redaction。

## 8. 退出门

- Character 是唯一写入 owner；Agent Tool/Admin 不产生第二存储。
- 每次执行冻结 Character 和全部绑定 exact refs/fingerprint。
- 删除运行中引用不会切换 latest；现有 Run 用冻结 snapshot或明确失败。
- 关闭 Character 后完整 Agent 路径仍成立。
- catalog 完全 opt-in，不携带产品默认人格。
- Runtime/Mock parity、Admin Contract、Agent consumer 与 API Report 通过。

## 9. 冻结执行规范

本节替代第 3～6 节摘要作为派发依据；catalog 独立于 P0 registry/resolution Gate。

### 9.1 精确前置 Contract

- `CTR-ITEM-03-003`：exact model resolution receipt。
- `CTR-ITEM-06-001`、`CTR-ITEM-06-002`、`CTR-ITEM-06-003`、`CTR-ITEM-06-004`、`CTR-ITEM-06-005`、`CTR-ITEM-06-006`、`CTR-ITEM-06-007`：Admin CRUD/CAS/list/freeze/attachment/conformance。
- `CTR-ITEM-07-001`、`CTR-ITEM-07-002`、`CTR-ITEM-07-005`：Start validation/resolution/explain。
- `CTR-ITEM-09-001`、`CTR-ITEM-09-002`：TaskBoard assignment/query。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010`：permission intersection/consumer/version。
- `CTR-ITEM-14-001`、`CTR-ITEM-14-011`、`CTR-ITEM-14-012`：Tool exact binding/consumer/version。
- `CTR-ITEM-17-001`、`CTR-ITEM-17-002`、`CTR-ITEM-17-003`、`CTR-ITEM-17-004`、`CTR-ITEM-17-005`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`、`CTR-ITEM-17-013`：Subagent assignment/result/synthesis/consumer/version。
- binding adapters 分别消费 `CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-20-007`、`CTR-ITEM-20-008`、`CTR-ITEM-21-005`、`CTR-ITEM-21-007`、`CTR-ITEM-21-008`；缺失域 capability 时 exact binding validation fail closed。

### 9.2 owner 与 deny

ITEM-18 独占 `packages/sdk/src/character/**`、`packages/sdk/src/public/character/**`、`packages/sdk/src/composition/character-module.ts`、`packages/sdk/src/testing/character-test-kit.ts`、`packages/sdk/test/item-18/**`。Prompt 内容仍归 App：本 Item 只保存 `ExactRef<"prompt-template">`，通过 `CharacterPromptSourcePort` 解析到 immutable content fingerprint/ResultResource ref，不拥有 prompt repository。

Deny：共享真相源、其他 registry/domain、App prompt/UI/角色文案、并行 scheduler、consumer 代码、未登记 vendor。共享 root export 由 ITEM-01 owner 合入。

### 9.3 稳定 fixtures

| ID | Path | Source/sensitivity | 验收测试 |
|---|---|---|---|
| `FX-ITEM-18-001` | `packages/sdk/test/item-18/fixtures/character-crud-v1.json` | synthetic；无敏感 | CRUD/CAS/list cursor/Runtime owner exact snapshots |
| `FX-ITEM-18-002` | `packages/sdk/test/item-18/fixtures/binding-matrix-v1.json` | synthetic exact refs；无敏感 | model/prompt/Skill/Tool/MCP/Memory exists/stale/denied closed matrix |
| `FX-ITEM-18-003` | `packages/sdk/test/item-18/fixtures/resolution-race-v1.json` | generated race | update/delete vs start：完整旧 snapshot 或明确失败，无 partial/latest |
| `FX-ITEM-18-004` | `packages/sdk/test/item-18/fixtures/default-executor-v1.json` | synthetic | disabled/enabled resolution；registry 永无伪 Character |
| `FX-ITEM-18-005` | `packages/sdk/test/item-18/fixtures/catalog-v1.json` | hand-authored provenance/license/digest | opt-in exact entry；invalid/offline/stale/denied 零 registry write |
| `FX-ITEM-18-006` | `packages/sdk/test/item-18/fixtures/redaction-v1.json` | canary prompt/path；sensitive-test | list/event/error/API report 无正文/secret |
| `FX-ITEM-18-007` | `packages/sdk/test/item-18/fixtures/execution-profile-v1.json` | synthetic effort/sandbox/profile refs | Character/Start/Runtime/parent/Host/Policy 优先级、unsupported zero dispatch、no escalation |
| `FX-ITEM-18-008` | `packages/sdk/test/item-18/fixtures/profile-presets-v1.json` | project-owned preset descriptors | default/worker/explorer exact fingerprints；Character CRUD count=0；explorer 不新增 root/network/write |

Fixtures 均 project-owned；catalog fixture 只含原创 metadata，不复制第三方 persona。

### 9.4 原子 Actions

| Action | Input | 单一 output/owner | Deny/failure/handoff |
|---|---|---|---|
| `ACT-ITEM-18-001` | `CTR-ITEM-18-001`、`CTR-ITEM-18-002`、`CTR-ITEM-18-003`、`CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`、`CTR-ITEM-18-007`、`CTR-ITEM-18-008`、`CTR-ITEM-18-009`、`CTR-ITEM-18-010`、`FX-ITEM-18-001`、`FX-ITEM-18-002` | `packages/sdk/src/character/domain/types.ts`、`packages/sdk/src/character/domain/reducer.ts`；ITEM-18 | 无 I/O；prompt/binding/state不完整即 contract_review |
| `ACT-ITEM-18-002` | `ACT-ITEM-18-001`、`CTR-ITEM-06-001`、`CTR-ITEM-06-002`、`CTR-ITEM-06-003`、`CTR-ITEM-06-006`、`CTR-ITEM-06-007` | `packages/sdk/src/character/ports/character-repository.ts`、`packages/sdk/src/character/ports/prompt-source.ts`、`packages/sdk/src/character/ports/binding-resolver.ts`；ITEM-18 | 不暴露 foreign repository/callback；Port 变更交 `维护者` |
| `ACT-ITEM-18-003` | `ACT-ITEM-18-001`、`ACT-ITEM-18-002`、`FX-ITEM-18-001` | `packages/sdk/src/character/application/character-service.ts`；ITEM-18 | CAS 前失败零写；commit 后 event 缺失只补 event |
| `ACT-ITEM-18-004` | `ACT-ITEM-18-003`、`CTR-ITEM-18-003`、`FX-ITEM-18-002` | `packages/sdk/src/character/application/character-binding-service.ts`；ITEM-18 | 全绑定 preflight 后单 revision commit；任一 stale/deny 零 partial binding |
| `ACT-ITEM-18-005` | `ACT-ITEM-18-004`、`CTR-ITEM-07-001`、`CTR-ITEM-07-002`、`CTR-ITEM-07-004`、`CTR-ITEM-12-002`、`FX-ITEM-18-003` | `packages/sdk/src/character/application/executor-resolver.ts`、`packages/sdk/src/character/application/executor-resolution-receipt.ts`；ITEM-18 | resolution cancel/timeout 不创建 Run；commit 后不重读 latest |
| `ACT-ITEM-18-006` | `ACT-ITEM-18-005`、`CTR-ITEM-18-005`、`FX-ITEM-18-004` | `packages/sdk/src/character/adapters/default-executor.ts`；ITEM-18 | 不写 Character registry、不制造 ID |
| `ACT-ITEM-18-007` | `ACT-ITEM-18-005`、`CTR-ITEM-09-001`、`CTR-ITEM-09-003`、`CTR-ITEM-17-001`、`CTR-ITEM-17-005` | `packages/sdk/src/character/adapters/assignment-projector.ts`；ITEM-18 | 不写 Board/child state；调度失败不改 Character |
| `ACT-ITEM-18-008` | `CTR-ITEM-18-011`、`CTR-ITEM-18-007`、`FX-ITEM-18-005` | `packages/sdk/src/character/adapters/builtin-catalog.ts`；ITEM-18 | 默认未装配；resolve 只读；install 委托普通 create，license/digest 不合格 fail closed |
| `ACT-ITEM-18-009` | `ACT-ITEM-18-003`、`ACT-ITEM-18-004`、`ACT-ITEM-18-005`、`ACT-ITEM-18-006`、`ACT-ITEM-18-007`、`ACT-ITEM-18-008` | `packages/sdk/src/public/character/index.ts`、`packages/sdk/src/public/character/types.ts`、`packages/sdk/src/composition/character-module.ts`；ITEM-18 | 无 prompt正文/foreign implementation；共享 barrel 交 ITEM-01 |
| `ACT-ITEM-18-010` | `ACT-ITEM-18-009`、`CTR-ITEM-18-008`、`CTR-ITEM-18-009`、`FX-ITEM-18-001`、`FX-ITEM-18-002`、`FX-ITEM-18-003`、`FX-ITEM-18-004`、`FX-ITEM-18-005`、`FX-ITEM-18-006` | `packages/sdk/src/testing/character-test-kit.ts`、`packages/sdk/test/item-18/{domain,crud,binding,resolver,default-executor,assignment,catalog,redaction,parity}.test.ts`、`packages/sdk/test/item-18/completion.test.ts`；ITEM-18 | Mock 不自动创建 binding/catalog；执行者→维护者，unresolved 必须空 |
| `ACT-ITEM-18-011` | `C-09`、`CTR-ITEM-18-012`、`CTR-ITEM-07-006`、`CTR-ITEM-12-002`、`FX-ITEM-18-007` | `packages/sdk/src/character/domain/execution-profile.ts`、`packages/sdk/src/character/application/execution-profile-resolver.ts`、`packages/sdk/test/item-18/execution-profile.test.ts`；ITEM-18 | unsupported 零 Run/model dispatch；不写 ITEM-07 resolver；不扩 parent/Host/Policy |
| `ACT-ITEM-18-012` | `C-06/R-11`、`CTR-ITEM-18-013`、`CTR-ITEM-01-010`、`FX-ITEM-18-008` | `packages/sdk/src/character/adapters/builtin-execution-profiles.ts`、`packages/sdk/test/item-18/profile-presets.test.ts`；ITEM-18 | presets immutable/versioned；无 durable Character；无第三 evaluator |

### 9.5 精确验证

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-18-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-18/domain.test.ts","packages/sdk/test/item-18/crud.test.ts","packages/sdk/test/item-18/binding.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-18-001`、`CTR-ITEM-18-002`、`CTR-ITEM-18-003`、`CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`、`CTR-ITEM-18-007`；`BEH-ITEM-18-001`、`BEH-ITEM-18-002`、`BEH-ITEM-18-003`、`BEH-ITEM-18-004`、`BEH-ITEM-18-005`、`BEH-ITEM-18-006`、`BEH-ITEM-18-007`；Git/CI test result |
| `VAL-ITEM-18-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-18/resolver.test.ts","packages/sdk/test/item-18/default-executor.test.ts","packages/sdk/test/item-18/assignment.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-18-003`、`CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`、`CTR-ITEM-18-007`、`CTR-ITEM-18-008`、`CTR-ITEM-18-009`、`CTR-ITEM-18-010`；`BEH-ITEM-18-003`、`BEH-ITEM-18-004`、`BEH-ITEM-18-005`、`BEH-ITEM-18-006`、`BEH-ITEM-18-007`、`BEH-ITEM-18-008`、`BEH-ITEM-18-009`、`BEH-ITEM-18-010`、`BEH-ITEM-18-012`、`BEH-ITEM-18-013`、`BEH-ITEM-18-015`；Git/CI test result |
| `VAL-ITEM-18-003` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-18/catalog.test.ts","packages/sdk/test/item-18/redaction.test.ts","packages/sdk/test/item-18/parity.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-18-008`、`CTR-ITEM-18-011`；`BEH-ITEM-18-007`、`BEH-ITEM-18-011`、`BEH-ITEM-18-014`；Git/CI test result |
| `VAL-ITEM-18-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | public/port/API types；Git/CI test result |
| `VAL-ITEM-18-005` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-18/execution-profile.test.ts","packages/sdk/test/item-18/preset-character.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-18-012`、`CTR-ITEM-18-013`；`BEH-ITEM-18-016`～`018`；`C-09/R-11` exact execution profile、preset pinning、unavailable fail-fast、compatibility and fallback policy | Git/CI test result |

### 9.6 失败与交接

Registry/binding commit 前失败零 mutation；commit 后 audit/event 可补发。已经冻结的 executor snapshot 不回滚、不解析新 revision；依赖无法恢复时稳定失败。catalog 选择只读，create 失败不留半 Character。public type、prompt owner、binding delete policy、default executor、catalog 安全边界改变立即 `contract_review`。

执行者 handoff：scoped diff、fixture digests、VAL receipts、API report、Admin conformance、consumer trace、Runtime/Mock parity、redaction、无未决问题；维护者复核。WO 设计未完成时不开始实现。

### 9.7 Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| Character availability/version binding | `reshape` | `CTR-ITEM-18-001`、`CTR-ITEM-18-002`、`CTR-ITEM-18-003`、`CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`、`CTR-ITEM-18-007`、`CTR-ITEM-18-008`、`CTR-ITEM-18-009`、`CTR-ITEM-18-010`、`BEH-ITEM-18-012`；补齐所有 target exact availability/fingerprint preflight |
| default executor / assignment | `reshape` | `CTR-ITEM-18-004`、`CTR-ITEM-18-005`、`CTR-ITEM-18-006`；无伪 Character，Run snapshot不漂移 |
| optional catalog | `reshape` | `CTR-ITEM-18-011`、`BEH-ITEM-18-011`；opt-in/provenance/license/no latest |
| frozen replacement / collaboration assignment / synthesis | `reshape` | `CTR-ITEM-09-001`、`CTR-ITEM-09-002`、`CTR-ITEM-17-005`、`CTR-ITEM-17-013` → `BEH-ITEM-18-015`；replacement 仅影响新 resolution，Character 不拥有 Board/Synthesis |

只排除 Character Studio、头像/文案/UI、Shell composition 与产品 persona DTO；Character resolution/version/availability 是 runtime capability，不能 drop。
