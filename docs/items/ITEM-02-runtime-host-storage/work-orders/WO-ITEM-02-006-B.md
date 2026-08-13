# WO-ITEM-02-006-B Production runtime migration catalog authority amendment

> 本 amendment 只补齐 `WO-ITEM-02-007` 消费的 current production catalog source authority；不实现 lifecycle，也不把 SQLite open-time DDL 冒充 namespace migration step。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-006-B` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-02-006`、`WO-ITEM-02-008` 均 `done/accepted` |
| 后继 | `WO-ITEM-02-007`；本 amendment 必须先 `done/accepted` |
| 迁移分类 | `借鉴 + 全新实现`：借鉴 Adeptify 的 data compatibility fail-closed 与 open-time DDL 边界；production catalog/getter/owner-namespace receipt 为全新实现 |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.26`、contract `1.0.0-rc.28`、behavior `1.0.0-rc.24` |

## 1. 功能与目标

在 `packages/sdk/src/storage/schema-migration.ts` 建立唯一 current production migration catalog authority，使 default Runtime 不再从 fixture、App input、目录发现或空数组猜 migration path。empty owner namespace 的 Host inspection 为 version `0`，而 public `AppIdentity.dataCompatibilityVersion` 最小为 `1`；因此 current catalog 恰好冻结一条 baseline compatibility row：

```ts
{
  stepId: "runtime-schema.compat-epoch:0-1",
  fromVersion: 0,
  toVersion: 1,
}
```

它只表示：在 attested owner namespace 下，由 Host 在 current lease/clock/idempotency authority 内发布 compatibility epoch `0→1`、verified step receipt 与 `schema_state.current_version=1`。它不表示建表、ALTER TABLE、业务数据转换、codec 升级或 callback 执行。当前物理 SQLite tables/columns 继续由 `SqliteStore::open` 的 open-time DDL/additive shape migration拥有。

## 2. 必要背景与系统边界

第一轮定位确认：Adeptify 没有 production runtime catalog或namespace version owner；`adeptify-migration#MigrationManager` 是进程内 callback 骨架，真实 client storage 演进位于 `client-core/rust/storage/src/sqlite/migrations.rs` 的 open-time DDL/shape repair，`dataCompatibilityVersion` 不等时只拒绝、不迁移。第二轮对照 Prologue source确认：不能复制 Adeptify test `register(1,"init")`、server auth migrations、表名或 SQL 作为本 row。

因此迁移分类固定为：getter与 exact row `全新实现`；Adeptify 只提供“物理 DDL 与 compatibility epoch 分层、版本不兼容 fail closed”的设计借鉴，不 vendor-in、不登记源码复制。

非目标：不实现 lifecycle、不修改Host/Rust/Tauri、不发明`1→2`、不执行SQL/callback、不改变public/API Report，也不把generic step ledger证明扩大为exact row已在真实Host注册。

## 3. 架构位置与调用链

```text
default createRuntime                          # WO-007，后继
→ getCurrentRuntimeMigrationCatalog()          # 本WO唯一新增authority
→ createSchemaMigrationCoordinator({host,catalog})
→ inspectAndMigrate(owner, namespace, target, lease fence, idempotency key)
→ Host inspect/apply                           # existing owner；本WO不改
→ verified receipt / stable RuntimeHostError
```

唯一生产者是`schema-migration.ts`；唯一计划消费者是同文件existing coordinator；后继default lifecycle只读调用getter。fixture、App、Host、filesystem、environment与package public surface均不是生产者。

## 4. 技术逻辑

1. source private constant冻结exact one row；getter不把constant自身交给caller。
2. 每次调用按固定key顺序构造一条fresh closed row，再构造fresh dense array，并冻结row与array。
3. existing coordinator继续负责复制/校验catalog、inspect current、规划唯一连续path及一次apply；getter不复制第二套validator或error policy。
4. `0→1`得到one-step path；same-version no-op；任何需要`1→2`的target因缺edge fail closed且零apply。
5. Host继续拥有transaction、lease/fence、idempotency、prepared/applied/verified与recovery；JS row不携带可执行行为。

## 5. Contract

### CTR-ITEM-02-007

**Surface：** `packages/sdk/src/storage/schema-migration.ts#getCurrentRuntimeMigrationCatalog`；package-internal named export，只供default Runtime composition与internal factory wiring，禁止package/public/API Report binding。

**输入 / 输出：** 输入为空。每次输出fresh frozen dense readonly array，exact一条fresh frozen closed row `{stepId:"runtime-schema.compat-epoch:0-1",fromVersion:0,toVersion:1}`；两次调用的array/row都不alias。交给accepted coordinator后，Host current `0` + target `1`只规划该step；current `1` + target `1` no-op；需要target `2+`的path不存在。

**稳定错误：** getter本身无错误分支。catalog交给accepted coordinator后，缺少`1→2`稳定`SCHEMA_PATH_UNAVAILABLE`且`host.apply=0`；本WO不增加或改写其他CTR-ITEM-02-007错误。

**Mock / 消费方：** direct consumer是existing `createSchemaMigrationCoordinator`与后继default `createRuntime`；scripted Host只验证plan/no-op/error call trace，不能冒充exact row被Rust/Tauri注册或physical DDL。fixture不是producer；internal factory可注入synthetic getter但不能改变default source。

**版本：** migration protocol `1`；current production compatibility target只到`1`。row ID/edge、增加target `2+`、可执行语义、getter copy/visibility改变都要求先修订ITEM-02 Contract。

`schema-migration.ts` 在 existing coordinator之外只新增以下 package-internal source export：

```ts
export function getCurrentRuntimeMigrationCatalog(): readonly Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>[];
```

- getter 无参数、无 I/O、无 Host call、无 environment/filesystem/fixture import；package root、public subpath、`package.json` exports、`package-info.ts` 与 API Report均不登记该 symbol。
- source private constant只含上述 exact one row。每次调用返回 fresh dense Array 与 fresh row object；row和array都 frozen，两次调用不 alias，caller mutation不改变后续结果。
- row own enumerable data keys恰好按 `stepId/fromVersion/toVersion`，沿用 existing catalog grammar。不得增加 `schemaVersion`、callback、SQL、digest、latest、Host或test metadata。
- getter 本身不接受 caller catalog，也不产生 RuntimeHostError。把结果交给 existing `createSchemaMigrationCoordinator` 后：empty `0→1`规划该 exact step；`0→2`或`1→2`为 `SCHEMA_PATH_UNAVAILABLE`且apply=0；`1→1`仍是no-op且apply=0。

current catalog protocol仍为 migration protocol `1`。getter返回普通readonly array；它本身没有错误分支，invalid path/error继续只由accepted coordinator按CTR-ITEM-02-007产生。row ID或edge变化、增加 `1→2`、改变getter/public边界都必须先修订 ITEM-02 Contract；不得为了让任意 App target通过而提前加入无Host语义的row。

## 6. 行为与边界

### 6.1 Host 真相与不扩大 claim

当前 Rust storage对任意非空step ID的实际机制是：`BEGIN IMMEDIATE` 内验证mutation clock与`schema:{namespace}` current lease fence，写 `prepared→applied→verified`，upsert `schema_state`，并保留idempotency receipt；`inspect`随后返回version `1`。step digest绑定namespace、stepId与result version；成功后的integrity digest只绑定ordered step IDs。物理DDL在打开SQLite时已完成，Host不读取JS catalog且不解释step name。

现有source同时有三项不属于本 amendment、但会阻止真实WO-007 migration happy path的错位：

1. Rust/adapter apply success的`currentVersion`仍投影input旧version，而coordinator要求target version；
2. WO-007设计acquire lease key=`runtime-schema`，Rust apply实际复验`schema:{namespace}`；
3. Rust apply fingerprint包含`leaseFence`，与Contract的higher-fence same-idempotency takeover不一致。

本 amendment 不修改、隐藏或验收这些差异；它只使catalog owner/value稳定。维护者在上述Host correction accepted前不得仅凭本WO与ITEM-01 plan validator完成，就把WO-007签为execution-ready或声称Tauri end-to-end migration可用。

### 6.2 Allowlist 与禁止范围

执行者只可修改：

```text
packages/sdk/src/storage/schema-migration.ts
packages/sdk/test/item-02/schema-migration.test.ts
```

禁止修改fixture、Rust/Tauri/adapter/lifecycle、Host Contract、package entrypoint/manifest、API Report、Item docs、roadmap、lockfile或generated/artifact/evidence/scratch。`migration-matrix-v1.json`继续只作scripted coordinator oracle，不能成为production constant来源。

## 7. 验收

`schema-migration.test.ts` 在不删减existing TEST-01～16的前提下增加：

- exact getter one-row literal、fresh/non-alias/frozen/dense/closed descriptor oracle；
- static source oracle：source exports恰好coordinator+getter，imports闭集不变，无fixture/json/fs/env discovery；
- default catalog配existing coordinator：`0→1`只发exact step，`0→2`/`1→2` path unavailable且apply=0，`1→1` no-op；expected row不得由candidate output生成；
- no-public scan：package exports、public source bindings与`package-info.ts`均不出现getter；
- caller mutation、调用receiver或Host shape不能改变source constant；不增加第二catalog owner。

必跑命令（cwd `/Users/yijunwang/code/prologue`）：

1. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/schema-migration.test.ts`
2. `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024 --types node,vitest packages/sdk/src/storage/schema-migration.ts packages/sdk/test/item-02/schema-migration.test.ts`
3. `cargo test --locked --manifest-path crates/Cargo.toml -p prologue-storage --test storage_conformance schema_steps_are_fenced_and_retained_idempotently -- --exact --test-threads=1`（只回归真实SQLite generic step/fence/idempotency机制，不宣称exact row被Host注册或端到端Tauri已通过）
4. `git diff --check -- packages/sdk/src/storage/schema-migration.ts packages/sdk/test/item-02/schema-migration.test.ts`

DoD：exact row/getter、closed copy/freeze/no-public与target边界全部通过；现有coordinator regression零删减；Cargo real storage mechanism gate通过；actual product diff只有两条allowlist path；未把三项Host错位、Adeptify skeleton或open-time DDL包装成本WO已解决。

验收结果（2026-08-14）：focused `21/21`、strict TypeScript exit `0`、Cargo exact boundary `1/1`、scoped diff-check exit `0`；fresh review Blocker/P1/P2=`0/0/1`。唯一P2是测试的source-export静态正则只统计`export function`，当前实现本身无多余export，记录later且不阻塞本WO acceptance。三项Host execution错位仍保持未解决。

## 8. 失败与恢复

若 accepted coordinator/catalog grammar、Host empty-version事实或row真实语义漂移，零写入并报告`contract_review_required`。实现失败不改变Host/schema；source amendment可直接回退。若实现需要第二row、public export、fixture读取或Host/Rust改动，停止并拆回owner correction，不扩大本WO。

## 9. 开工顺序

1. 只读取本WO、ITEM-02 CTR-007/BEH-001/006/010、`schema-migration.ts`与existing test，确认工作树中两条allowlist path的既有改动归属。
2. 先实现getter exact literal/fresh freeze，再补closed/no-public/static source oracle。
3. 用independent literal扩existing coordinator的`0→1`、same-version与target `2+`回归，不从candidate output反推expected。
4. 依次运行本页第7节四条命令，复核actual diff exact落在allowlist；不得顺手修Host。
5. handoff scoped diff、命令结果、Blocker/P1 review结论，并明确三项Host错位仍未解决；只有全部DoD通过才提交主Session验收。
