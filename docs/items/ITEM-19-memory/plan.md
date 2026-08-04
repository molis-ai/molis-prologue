# ITEM-19 Memory 实施计划

## 目标与边界

本 Item 交付 Memory 的唯一写入服务、完整 Admin CRUD、分域召回、安全上下文注入和保留策略，覆盖 MEM-01～MEM-07（含 MEM-02b、MEM-06b）、ADM-05。Memory 保存的是可版本化条目，不保存可变实现对象；Agent 只能通过 query 与 prepareInjection 使用 Memory，不能绕过服务直接写仓储。

纳入范围：

- owner / app / character / session 四类 scope；owner/app 身份由 Runtime 派生，character/session exact ref 必须与 Runtime OwnerScope 相交。
- create / update / delete / get / list / query；export、自动提取和向量检索作为可插拔 P1 能力。
- 默认安全注入模板、预算裁剪、来源引用与 Artifact ExactRef。
- TTL、保留策略、key-first purge 以及删除回执。

不纳入：强制向量数据库、后台静默提取长期记忆、Memory UI、跨人 scope。

## 依赖

- ITEM-02：Host storage、SecureContent、Capability receipt。
- ITEM-06：ExactRef、OwnerScope、registry/list/CAS 约定。
- ITEM-11：ContextPack、预算、压缩与 ignore 规则。
- ITEM-23 在 MEM-07 上反向消费 Memory 的 Artifact ref；Memory 本身不得导入 Artifact repository。

## 可执行 Actions

| Action | 工作 | 未来文件落点 | 验收证据 |
|---|---|---|---|
| SUMMARY-ITEM-19-001 | 定义 MemoryEntry、MemoryScope、RetentionPolicy、QuerySpec 与 immutable snapshot | packages/sdk/src/memory/domain/memory.ts | domain 单测覆盖 scope 与 revision |
| SUMMARY-ITEM-19-002 | 定义 MemoryRepository、MemorySearchPort、MemoryCryptoPort；能力缺失显式返回 unavailable | packages/sdk/src/memory/ports/*.ts | port contract test |
| SUMMARY-ITEM-19-003 | 实现唯一写入 owner：CRUD、CAS、purge、稳定分页 | packages/sdk/src/memory/application/memory-service.ts | CRUD/CAS/restart 测试 |
| SUMMARY-ITEM-19-004 | 实现 query 合并、去重、稳定排序、限额和可选全文/向量 capability | packages/sdk/src/memory/application/memory-query-service.ts | deterministic query fixture |
| SUMMARY-ITEM-19-005 | 实现 safe injection：按预算输出片段或 ResultResourceRef，不输出未授权正文 | packages/sdk/src/memory/application/memory-injection-service.ts | ContextPack contract test |
| SUMMARY-ITEM-19-006 | 接入 Host storage/encryption adapter；保留策略扫描使用 lease | packages/sdk/src/memory/adapters/host-memory-repository.ts | failure/restart/lease test |
| SUMMARY-ITEM-19-007 | 暴露 runtime.memory 与 @prologue/sdk/memory；禁止 deep import | packages/sdk/src/public/memory.ts、packages/sdk/src/composition/memory.ts | API report 与 exports test |
| SUMMARY-ITEM-19-008 | 建立同合同 deterministic mock、时钟和检索 fixture | packages/sdk/src/testing/memory.ts | Runtime/Mock parity suite |
| SUMMARY-ITEM-19-009 | 串联 five-domains example：显式写入、召回、注入、删除 | examples/five-domains/src/memory.ts | example smoke 与无 Adeptify 扫描 |
| SUMMARY-ITEM-19-010 | 实现 opt-in extraction candidate→explicit accept/reject；默认零长期写入 | packages/sdk/src/memory/application/memory-extraction-service.ts | no-silent-write/consent/policy-drift tests |
| SUMMARY-ITEM-19-011 | 实现版本化 export manifest、redaction 与 restart/idempotent replay | packages/sdk/src/memory/application/memory-export-service.ts | manifest digest/omit/no-secret tests |

## 测试与失败注入

未来测试落点：

- packages/sdk/test/memory/memory-service.test.ts
- packages/sdk/test/memory/memory-query.contract.test.ts
- packages/sdk/test/memory/memory-injection.test.ts
- packages/sdk/test/memory/memory-recovery.test.ts
- packages/sdk/test/memory/memory-mock-parity.test.ts
- packages/sdk/test/public/memory-api-report.test.ts

必须注入：CAS 冲突、加密能力缺失、分页 cursor 失效、query 超时、purge 中崩溃、并发 retention lease、oversize 内容和跨 owner 访问。

## 退出门

- contract.md 的 Runtime 与 Mock 合同均有实现和同一套 contract tests。
- behavior.md 全部场景通过，未知写入结果进入 reconciliation_required，绝不自动重放。
- 默认配置不会从对话或模型输出静默写长期 Memory。
- list/query 稳定排序、有界 limit、opaque cursor；正文和敏感 metadata 不进入普通事件。
- package exports 与 API Report 只暴露 public facade；包扫描无 Adeptify 依赖或路径引用。

## 冻结执行规范

本节替代“依赖/Actions/测试”的摘要作为唯一派发依据。

### 精确前置 Contract

- `CTR-ITEM-02-001`、`CTR-ITEM-02-003`、`CTR-ITEM-02-004`、`CTR-ITEM-02-005`、`CTR-ITEM-02-007`：Runtime-derived owner、CAS/lease/SecureContent/migration。
- `CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-04-006`、`CTR-ITEM-04-007`：Operation/event/ResultResource/purge/recovery。
- `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-006`：exact Call/Run/Turn/lane availability、retry linkage 与 read-only replay；仅供 harvest provenance 消费。
- `CTR-ITEM-06-001`、`CTR-ITEM-06-002`、`CTR-ITEM-06-003`、`CTR-ITEM-06-004`、`CTR-ITEM-06-005`、`CTR-ITEM-06-006`、`CTR-ITEM-06-007`：Admin CRUD/CAS/list/freeze/conformance。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：canonical Effect/recovery/consumer/version。
- `CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-005`、`CTR-ITEM-11-009`、`CTR-ITEM-11-010`：ContextPack budget/compaction/consumer/version。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010`：Policy/Host/consumer/version。
- `CTR-ITEM-24-005`、`CTR-ITEM-24-009`：redaction/evidence。
- Artifact relation only：`CTR-ITEM-23-003`、`CTR-ITEM-23-004`、`CTR-ITEM-23-007`、`CTR-ITEM-23-012`；ITEM-19 只保存 Memory outgoing exact ref/relation fact，ITEM-23 仍是 Artifact entity/status 唯一 owner。
- export/import handoff only：`CTR-ITEM-27-007`、`CTR-ITEM-27-011`、`CTR-ITEM-27-012` 与 `CTR-ITEM-30-008`、`CTR-ITEM-30-009`、`CTR-ITEM-30-010`；不让 Memory export 自行 import。

### owner 与 deny

ITEM-19 独占 `packages/sdk/src/memory/**`、`packages/sdk/src/public/memory.ts`、`packages/sdk/src/composition/memory-module.ts`、`packages/sdk/src/testing/memory-test-kit.ts`、`packages/sdk/test/item-19/**`、`examples/five-domains/src/memory.ts`。Artifact/Context/AppData/Host/foreign index 只经窄 Port；owner/app/principal 永远由 Runtime 注入，public method 无 owner override。

Deny：共享真相源、其他 Item owner、后台默认 extraction、consumer UI、raw index/SQL/path/secret、跨 owner import、未登记 vendor。

### 稳定 fixtures

| ID | Path | Source/sensitivity | Oracle |
|---|---|---|---|
| `FX-ITEM-19-001` | `packages/sdk/test/item-19/fixtures/crud-scope-v1.json` | synthetic；无敏感 | owner/app/character/session exact scope、CAS、stable page |
| `FX-ITEM-19-002` | `packages/sdk/test/item-19/fixtures/query-ranking-v1.json` | generated seed `memory-rank-v1` | score desc→updatedAt desc→id asc；explicit capability fail/auto fallback receipt |
| `FX-ITEM-19-003` | `packages/sdk/test/item-19/fixtures/injection-budget-v1.json` | synthetic content refs；无敏感 | owner/policy过滤、去重、预算裁剪、untrusted fragment |
| `FX-ITEM-19-004` | `packages/sdk/test/item-19/fixtures/purge-index-crash-v1.json` | generated crash schedule | journal/content/index/key-first 各窗口 terminal/reconcile 唯一 |
| `FX-ITEM-19-005` | `packages/sdk/test/item-19/fixtures/extraction-consent-v1.json` | synthetic refs；无敏感 | default writes=0；policy/consent/hash/currentRevision 全复验 |
| `FX-ITEM-19-006` | `packages/sdk/test/item-19/fixtures/export-v1.json` | synthetic secure/tombstone/denied refs；sensitive-test | complete content-addressed manifest、omit/redact reasons、无 secret/root/index/cursor |
| `FX-ITEM-19-007` | `packages/sdk/test/item-19/fixtures/redaction-v1.json` | canary secret/path/PII；sensitive-test | event/error/trace 零 canary |
| `FX-ITEM-19-008` | `packages/sdk/test/item-19/fixtures/artifact-relation-v1.json` | synthetic exact Memory/Artifact refs、permission/status drift；无敏感 | create/remove CAS、active/stale/deleted/revoked projection、injection/export omission、no Artifact write/no second owner |

均 project-owned；fixture semantic/oracle 变化创建新版本。

### 原子 Actions

| Action | Input | 单一 output/owner | Deny/failure/handoff |
|---|---|---|---|
| `ACT-ITEM-19-001` | `CTR-ITEM-19-001`、`CTR-ITEM-19-002`、`CTR-ITEM-19-003`、`CTR-ITEM-19-004`、`CTR-ITEM-19-005`、`CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-19-008`、`CTR-ITEM-19-009`、`CTR-ITEM-19-010`、`FX-ITEM-19-001` | `packages/sdk/src/memory/domain/types.ts`、`packages/sdk/src/memory/domain/reducer.ts`；ITEM-19 | 纯逻辑；scope/state/version变化 contract_review |
| `ACT-ITEM-19-002` | `ACT-ITEM-19-001`、`CTR-ITEM-02-001`、`CTR-ITEM-02-003`、`CTR-ITEM-02-004`、`CTR-ITEM-02-005`、`CTR-ITEM-04-005`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005` | `packages/sdk/src/memory/ports/memory-repository.ts`、`packages/sdk/src/memory/ports/memory-search.ts`、`packages/sdk/src/memory/ports/memory-content.ts`；ITEM-19 | 无 raw store/index/secret read；capability truth closed |
| `ACT-ITEM-19-003` | `ACT-ITEM-19-001`、`ACT-ITEM-19-002`、`FX-ITEM-19-001`、`FX-ITEM-19-004` | `packages/sdk/src/memory/application/memory-service.ts`、`packages/sdk/src/memory/application/memory-purge-service.ts`；ITEM-19 | CAS 前零写；purge/index unknown 用 canonical Effect=`reconciliation-required`，不重放 |
| `ACT-ITEM-19-004` | `ACT-ITEM-19-002`、`ACT-ITEM-19-003`、`CTR-ITEM-19-004`、`FX-ITEM-19-002` | `packages/sdk/src/memory/application/memory-query-service.ts`；ITEM-19 | partial result 不发布完整 page；cancel 返回安全 cursor |
| `ACT-ITEM-19-005` | `ACT-ITEM-19-004`、`CTR-ITEM-11-001`、`CTR-ITEM-11-002`、`CTR-ITEM-11-005`、`FX-ITEM-19-003` | `packages/sdk/src/memory/application/memory-injection-service.ts`；ITEM-19 | 只读；未授权正文不读取，oversize 用 ResultResourceRef |
| `ACT-ITEM-19-006` | `ACT-ITEM-19-002`、`ACT-ITEM-19-003`、`CTR-ITEM-02-004`、`CTR-ITEM-02-005`、`FX-ITEM-19-004` | `packages/sdk/src/memory/adapters/host-memory-repository.ts`、`packages/sdk/src/memory/adapters/host-memory-index.ts`；ITEM-19 | index commit 不成为第二 entry owner；lease lost 禁提交 |
| `ACT-ITEM-19-007` | `ACT-ITEM-19-003`、`CTR-ITEM-19-009`、`CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`FX-ITEM-19-005` | `packages/sdk/src/memory/application/memory-extraction-service.ts`；ITEM-19 | prepare 写 candidate 非长期 Memory；accept 才委托 ACT-003；默认/缺 consent writes=0 |
| `ACT-ITEM-19-008` | `ACT-ITEM-19-003`、`CTR-ITEM-19-010`、`CTR-ITEM-24-005`、`CTR-ITEM-24-009`、`FX-ITEM-19-006` | `packages/sdk/src/memory/application/memory-export-service.ts`；ITEM-19 | staging failure/cancel 不 publish；export 不授予访问、不实现 import |
| `ACT-ITEM-19-009` | `ACT-ITEM-19-003`、`ACT-ITEM-19-004`、`ACT-ITEM-19-005`、`ACT-ITEM-19-006`、`ACT-ITEM-19-007`、`ACT-ITEM-19-008` | `packages/sdk/src/public/memory.ts`、`packages/sdk/src/composition/memory-module.ts`；ITEM-19 | public 无 owner/raw repository/index；shared barrel 交 ITEM-01 |
| `ACT-ITEM-19-010` | `ACT-ITEM-19-009`、`CTR-ITEM-19-005`、`FX-ITEM-19-001`、`FX-ITEM-19-002`、`FX-ITEM-19-003`、`FX-ITEM-19-004`、`FX-ITEM-19-005`、`FX-ITEM-19-006`、`FX-ITEM-19-007` | `packages/sdk/src/testing/memory-test-kit.ts`、`packages/sdk/test/item-19/{domain,crud,query-injection,extraction,export,recovery,parity,redaction}.test.ts`；ITEM-19 | Mock capability 必须显式，不虚报 encryption/vector/crash durability |
| `ACT-ITEM-19-011` | `ACT-ITEM-19-010`、`CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-24-009` | `examples/five-domains/src/memory.ts`、`packages/sdk/test/item-19/evidence/completion-manifest.json`；ITEM-19 | 只 public exports；无 Adeptify/deep import；Sol 审查 unresolved=[] |
| `ACT-ITEM-19-012` | `ACT-ITEM-19-003`、`CTR-ITEM-19-011`、`CTR-ITEM-23-003`、`CTR-ITEM-23-004`、`CTR-ITEM-23-007`、`CTR-ITEM-23-012`、`FX-ITEM-19-008` | `packages/sdk/src/memory/application/memory-artifact-relation-service.ts`、`packages/sdk/src/memory/ports/artifact-relation-status-port.ts`、`packages/sdk/test/item-19/artifact-relation.test.ts`；ITEM-19 | relation write只经Memory service/CAS；Artifact port只读status/permission；stale/deleted/revoked不silent latest或读取正文，remove/delete不修改Artifact |

### 精确验证

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-19-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-19/domain.test.ts","packages/sdk/test/item-19/crud.test.ts","packages/sdk/test/item-19/query-injection.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-19/VAL-ITEM-19-001.json"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-19-001`、`CTR-ITEM-19-002`、`CTR-ITEM-19-003`、`CTR-ITEM-19-004`、`CTR-ITEM-19-005`、`CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-19-008`；`BEH-ITEM-19-001`、`BEH-ITEM-19-002`、`BEH-ITEM-19-003`、`BEH-ITEM-19-004`、`BEH-ITEM-19-005`、`BEH-ITEM-19-006`、`BEH-ITEM-19-007`、`BEH-ITEM-19-008`；`artifacts/evidence/item-19/VAL-ITEM-19-001.json` |
| `VAL-ITEM-19-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-19/extraction.test.ts","packages/sdk/test/item-19/export.test.ts","packages/sdk/test/item-19/recovery.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-19/VAL-ITEM-19-002.json"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-19-008`、`CTR-ITEM-19-009`、`CTR-ITEM-19-010`；`BEH-ITEM-19-008`、`BEH-ITEM-19-009`、`BEH-ITEM-19-010`、`BEH-ITEM-19-011`、`BEH-ITEM-19-012`、`BEH-ITEM-19-014`；`artifacts/evidence/item-19/VAL-ITEM-19-002.json` |
| `VAL-ITEM-19-003` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-19/parity.test.ts","packages/sdk/test/item-19/redaction.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-19/VAL-ITEM-19-003.json"]` | `/Users/yijunwang/code/prologue` | 180s | `[0]` | `CTR-ITEM-19-003`、`CTR-ITEM-19-004`、`CTR-ITEM-19-005`、`CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-19-008`；`BEH-ITEM-19-005`、`BEH-ITEM-19-007`、`BEH-ITEM-19-008`、`BEH-ITEM-19-012`、`BEH-ITEM-19-013`；`artifacts/evidence/item-19/VAL-ITEM-19-003.json` |
| `VAL-ITEM-19-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | public/port/API types；`artifacts/evidence/item-19/VAL-ITEM-19-004.command.json` |
| `VAL-ITEM-19-005` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-19/artifact-relation.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-19/VAL-ITEM-19-005.json"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-19-011`、`BEH-ITEM-19-015`；MEM-07 relation lifecycle/permission/stale-deleted-revoked/no second owner；`artifacts/evidence/item-19/VAL-ITEM-19-005.json` |

### 失败与交接

本地 entry commit 前失败可丢弃 staging；commit 后 index/event 失败用独立 receipt/repair，不回滚 entry。purge/外部 index dispatch unknown 不可回滚或自动重放。export 只原子 publish manifest/ref；extraction candidate 可过期/拒绝，accept 后沿 CRUD receipt 对账。scope、Runtime owner、query ordering、extraction consent、export schema/public/Port变化立即 `contract_review`。

Luna Max handoff 必含 scoped diff、fixture digests、全部 VAL receipts、API report、parity/capability manifest、crash/export/redaction evidence、consumer scan、unresolved=[]；Sol XHigh 复核。Luna 不可用不派发。

### Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| Memory CRUD/query/injection | `reshape` | `CTR-ITEM-19-001`、`CTR-ITEM-19-002`、`CTR-ITEM-19-003`、`CTR-ITEM-19-004`、`CTR-ITEM-19-005`、`CTR-ITEM-19-006`、`CTR-ITEM-19-007`、`CTR-ITEM-19-008`；Runtime-derived owner、exact scope、capability truth |
| explicit Harvest/extraction | `reshape` | `CTR-ITEM-19-009`、`BEH-ITEM-19-009`、`BEH-ITEM-19-011`；默认零写，candidate→consent→accept 唯一入口 |
| exact Run/Turn/Iteration/Call harvest provenance | `reshape` | `CTR-ITEM-03-004`、`CTR-ITEM-03-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-006` → `BEH-ITEM-19-014`；Memory 不建立执行/availability 第二 owner |
| export/replay/recovery | `reshape` | `CTR-ITEM-19-010`、`BEH-ITEM-19-010`、`BEH-ITEM-19-012`；content-addressed manifest 与 unknown index reconcile |
| Memory→Artifact outgoing relation | `reshape` | `CTR-ITEM-19-011`、`BEH-ITEM-19-015`；Memory relation fact 单 writer，Artifact status/permission 只读投影，stale/deleted/revoked fail closed且不建立第二 Artifact owner |

只排除 Nexus memory UI、产品标签/视图 DTO、Shell 自动化 wiring；通用 explicit harvest/provenance/retention/recovery 不能 drop。
