# ITEM-28 DataSource / Query Plan

本文件只定义交付方法；Item、里程碑、状态与关闭证据只以 `../../development/ssot.md` 为准。

## 1. 目标与非目标

目标：冻结并实现 P1 `runtime.dataSources` / `@prologue/sdk/data-source` 合同，使 App/plugin 提供的 driver 能在 Prologue 的 owner、credential、Operation、Policy、Effect、ResultResource 与 Tool 边界内完成 registry、health、schema inspect、read-only parameterized query 和受审批 mutation。

精确覆盖：`DS-01`、`DS-02`、`DS-03`、`DS-04`、`DS-05`、`DS-06`、`DS-07`、`DS-08`、`DS-09`、`DS-10`、`AC-26`，消费场景 `S14`。

非目标：

- 不内置 Flyleaf Data/SQL 产品模型、查询 UI、数据库管理器或特定云数据库帐号体系。
- 不把 Prologue 自己的 SQLite/AtomicStore 暴露成 DataSource。
- 不允许字符串插值参数、任意 driver eval、默认 mutation、私网绕过或 credential 读回 JS。
- 不承诺任意 SQL dialect 的静态安全；driver capability/statement classification 必须进入 truth receipt，无法证明 read-only 时 fail closed。
- 不在 P0 composition 自动启用本 P1 surface。

## 2. 精确前置合同

| 前置 | 消费方式 |
|---|---|
| `CTR-ITEM-01-001`, `CTR-ITEM-01-005` | P1 subpath、testing/clean consumer |
| `CTR-ITEM-02-001`, `CTR-ITEM-02-002`, `CTR-ITEM-02-004`, `CTR-ITEM-02-005` | Runtime/Host capability、lease、opaque secret |
| `CTR-ITEM-03-002` | credential status 与 Host-only injection |
| `CTR-ITEM-04-002`, `CTR-ITEM-04-003`, `CTR-ITEM-04-004`, `CTR-ITEM-04-006` | query Operation、stream/event、ResultResource、recovery |
| `CTR-ITEM-06-001`, `CTR-ITEM-06-002`, `CTR-ITEM-06-003`, `CTR-ITEM-06-004`, `CTR-ITEM-06-005`, `CTR-ITEM-06-006`, `CTR-ITEM-06-007` | DataSource/driver registry、attachment、conformance |
| `CTR-ITEM-10-003`, `CTR-ITEM-10-004`, `CTR-ITEM-10-005` | mutation approval、dispatch fence、unknown effect |
| `CTR-ITEM-12-001`, `CTR-ITEM-12-002`, `CTR-ITEM-12-005` | network/process/target policy 与 Host assert |
| `CTR-ITEM-14-001`, `CTR-ITEM-14-002`, `CTR-ITEM-14-003` | Agent Tool adapter 与 canonical observation |
| `CTR-ITEM-21-004`, `CTR-ITEM-21-005`, `CTR-ITEM-21-006`, `CTR-ITEM-21-009`, `CTR-ITEM-21-010` | plugin/MCP-backed driver 的 transport/auth、schema snapshot、Mock 与 unknown recovery 边界 |
| `CTR-ITEM-24-001`, `CTR-ITEM-24-004`, `CTR-ITEM-24-005` | bounded event/audit/redaction |
| `CTR-ITEM-27-001`, `CTR-ITEM-27-002`, `CTR-ITEM-27-003`, `CTR-ITEM-27-008`, `CTR-ITEM-27-011`, `CTR-ITEM-27-012` | App-owned DataSource definition/attachment metadata 的 typed persistence；driver/credential 不进入 AppData 正文 |

## 3. 唯一文件 owner 与禁止触碰范围

ITEM-28 独占：

- `packages/sdk/src/data-source/**`
- `packages/sdk/src/public/data-source/**`
- `packages/sdk/src/composition/data-source-module.ts`
- `packages/sdk/src/testing/data-source-test-kit.ts`
- `packages/sdk/test/item-28/**`
- `examples/flyleaf-shaped-consumer/src/data-source-adapter.ts`

`packages/sdk/package.json`、root exports/composition、Tool registry shared files 由 ITEM-01/14 owner 集成；ITEM-28 只提供独立 module 与 registration patch evidence。禁止写 requirements/architecture/SSOT、其他 Item、consumer 产品 domain、任何真实数据库 driver/credential、Adeptify 源码或未登记 vendor 文件。

## 4. 固定 fixtures

| Fixture | Path | Oracle |
|---|---|---|
| `FX-ITEM-28-001` | `packages/sdk/test/item-28/fixtures/driver-capabilities.json` | requested/effective dialect、read/mutation/cancel/cursor truth |
| `FX-ITEM-28-002` | `packages/sdk/test/item-28/fixtures/schema-drift.json` | exact schema snapshot 在 drift 后不 silent latest |
| `FX-ITEM-28-003` | `packages/sdk/test/item-28/fixtures/parameterized-query.json` | 参数与 statement 分离；插值/多 statement/unknown classification 拒绝 |
| `FX-ITEM-28-004` | `packages/sdk/test/item-28/fixtures/stream-failures.json` | slow/cancel/disconnect/partial batch/backpressure 到唯一终态 |
| `FX-ITEM-28-005` | `packages/sdk/test/item-28/fixtures/mutation-crash.json` | approval、dispatch、receipt 与 reconciliation crash windows |
| `FX-ITEM-28-006` | `packages/sdk/test/item-28/fixtures/hostile-data.json` | schema/row/error 视不可信输入并 redacted/resource 化 |

fixtures 使用 synthetic table/rows；真实 Flyleaf driver 由 Flyleaf 拥有，只通过 conformance adapter 测试。

## 5. 原子 Actions

| Action | 单一 outcome | 前置 CTR | 输出 / 唯一 owner | 验证、失败与交接 |
|---|---|---|---|---|
| `ACT-ITEM-28-001` | 冻结 DataSource/driver/schema/query/result value objects | `CTR-ITEM-06-001`, `CTR-ITEM-06-004`, `CTR-ITEM-06-005`, `CTR-ITEM-04-002`, `CTR-ITEM-04-004` | `src/data-source/domain/**` | `FX-001/002/003`；纯 domain 无 I/O；Luna→Sol 类型/状态/version 审查 |
| `ACT-ITEM-28-002` | 实现 DataSource registry 与 driver attachment | `CTR-ITEM-03-002`, `CTR-ITEM-06-001`, `CTR-ITEM-06-002`, `CTR-ITEM-06-003`, `CTR-ITEM-06-004`, `CTR-ITEM-06-005`, `CTR-ITEM-06-006`, `CTR-ITEM-27-001`, `CTR-ITEM-27-002`, `CTR-ITEM-27-003`, `CTR-ITEM-27-008` | `src/data-source/application/data-source-registry.ts` | CRUD/reattach/CAS；AppData 只存 definition/attachment metadata；缺 attachment 只可管理不可 query |
| `ACT-ITEM-28-003` | 实现 driver capability truth、health 与 exact resolution | `CTR-ITEM-02-002`, `CTR-ITEM-12-005`, `CTR-ITEM-28-001`, `CTR-ITEM-28-002` | `src/data-source/application/data-source-resolution-service.ts` | `FX-001`；explicit driver 不可用 fail closed，不 fallback |
| `ACT-ITEM-28-004` | 实现 bounded schema inspect | `CTR-ITEM-04-002`, `CTR-ITEM-04-003`, `CTR-ITEM-04-004`, `CTR-ITEM-12-001`, `CTR-ITEM-12-002`, `CTR-ITEM-28-003` | `src/data-source/application/schema-inspection-service.ts` | `FX-002/004/006`；partial schema 不发布，timeout 保留安全 cursor/receipt |
| `ACT-ITEM-28-005` | 实现 read-only parameterized query pipeline | `CTR-ITEM-04-002`, `CTR-ITEM-04-003`, `CTR-ITEM-04-004`, `CTR-ITEM-04-006`, `CTR-ITEM-12-001`, `CTR-ITEM-12-002`, `CTR-ITEM-28-004` | `src/data-source/application/query-service.ts` | `FX-003/004/006`；unknown read classification dispatch=0；partial output orphan/reconcile |
| `ACT-ITEM-28-006` | 实现 mutation prepare/preview/confirm | `CTR-ITEM-10-003`, `CTR-ITEM-10-004`, `CTR-ITEM-10-005`, `CTR-ITEM-12-001`, `CTR-ITEM-12-002`, `CTR-ITEM-12-005`, `CTR-ITEM-28-005` | `src/data-source/application/mutation-query-service.ts` | `FX-005`；confirm 前 driver mutation=0；未知结果不重发 |
| `ACT-ITEM-28-007` | 定义并实现 driver ports 与 ResultResource sink adapter | `CTR-ITEM-02-005`, `CTR-ITEM-04-004`, `CTR-ITEM-21-004`, `CTR-ITEM-21-005`, `CTR-ITEM-21-009`, `CTR-ITEM-21-010`, `CTR-ITEM-28-003`, `CTR-ITEM-28-004`, `CTR-ITEM-28-005`, `CTR-ITEM-28-006` | `src/data-source/ports/**`, `src/data-source/adapters/result-resource-query-sink.ts` | driver conformance；credential/raw cursor/row 不泄漏；port 变化 contract review |
| `ACT-ITEM-28-008` | 实现 Agent Tool adapter | `CTR-ITEM-14-001`, `CTR-ITEM-14-002`, `CTR-ITEM-14-003`, `CTR-ITEM-28-004`, `CTR-ITEM-28-005`, `CTR-ITEM-28-006` | `src/data-source/adapters/data-source-tool-adapter.ts` | exact allowlist/policy/untrusted observation；不直调 driver |
| `ACT-ITEM-28-009` | 暴露 P1 public facade/composition | `CTR-ITEM-01-001`, `CTR-ITEM-28-001`, `CTR-ITEM-28-002`, `CTR-ITEM-28-003`, `CTR-ITEM-28-004`, `CTR-ITEM-28-005`, `CTR-ITEM-28-006`, `CTR-ITEM-28-007`, `CTR-ITEM-28-008`, `CTR-ITEM-28-009`, `CTR-ITEM-28-010` | `src/public/data-source/**`, `src/composition/data-source-module.ts` | exports/API Report；未装配时 structured unavailable；共享 export 交 ITEM-01 |
| `ACT-ITEM-28-010` | 建 TestKit、conformance 与 Flyleaf-shaped consumer | `CTR-ITEM-01-005`, `CTR-ITEM-06-007`, `CTR-ITEM-21-006`, `CTR-ITEM-27-011`, `CTR-ITEM-27-012`, `CTR-ITEM-28-001`, `CTR-ITEM-28-002`, `CTR-ITEM-28-003`, `CTR-ITEM-28-004`, `CTR-ITEM-28-005`, `CTR-ITEM-28-006`, `CTR-ITEM-28-007`, `CTR-ITEM-28-008`, `CTR-ITEM-28-009`, `CTR-ITEM-28-010`, `CTR-ITEM-28-011`, `CTR-ITEM-28-012` | testing/test/example 独占文件 | `FX-001`～`006`；Mock 不冒充 network/credential/DB；evidence 交 Sol XHigh |

若实现需要改变 query classification、Effect、安全、恢复或 shared owner，立即停止并请求 `contract_review`。

## 6. 验证命令

```text
pnpm --filter @prologue/sdk test -- item-28
pnpm --filter @prologue/sdk test:contract -- data-source
pnpm --filter @prologue/sdk test:security -- data-source
pnpm --filter @prologue/sdk api-report
pnpm --filter @prologue/sdk test:consumer -- flyleaf-data-source
```

每个 Work Order 固定 argv/cwd/timeout/exit/proves/evidence。额外扫描 raw connection string、credential、SQL interpolation、driver cursor、row正文、deep import、`@adeptify/*` 与 P0 composition 可达性。

## 7. 退出与交接门

- DS-01～10 每项有 CTR、BEH、fixture 和 evidence；`AC-26` 的 schema/query/cancel/resource/mutation/drift 全覆盖。
- 明确 driver 是 App/plugin attachment，Prologue 是 registry/query/effect owner，数据产品与数据库不归 SDK。
- read-only 无法证明时拒绝；mutation 统一走 Effect Ledger；未知 dispatch 永不自动重放。
- 大 schema/rows 只进 ResultResource，public cursor 不暴露 driver cursor，事件无 raw data/error。
- Luna Max 仅在可用且 Work Order dispatchable 时实现；Sol XHigh 审查 public/port、安全/恢复和 P1 boundary。
