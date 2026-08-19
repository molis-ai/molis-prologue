# WO-ITEM-30-001-A Surface/lock 闭包 Domain（5/442/289，无 live HEAD）

> 本页是 ACT-ITEM-30-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-30-017、以及两份已入库 JSON。不得从 001 整页 freezeSnapshot、Ruby live auditor、015/016、Host 或四消费者仓库补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-30` / `ACT-ITEM-30-001` 切片 `30-001-A` / `CTR-ITEM-30-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2` 后定点修 groupId 唯一/排序 + mutation 分派；Blocker/P1=`0/0`；focused 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M8` |
| 覆盖 | 纯 Domain `closeAdeptifySurfaceInventoryV1`：已捕获 surface + lock 值 → 冻结 5/442/289 闭包。**不覆盖** live git HEAD、API Report 复算、WO 投影、recipe、Host |
| 已完成前置 | 无产品代码前置。只读 leftover `CTR-ITEM-30-004` JSON 半边与两份 migration JSON |
| 直接后继 | 001 整页仍 blocked。不得把 30-001 / 30-002 / 30-015 / 30-016 标 ready |
| 隔离 | `none` |
| 迁移分类 | `全新实现` 组合闭包；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 已入库 5/442/289 surface JSON + 四消费者 lock JSON 内部闭包 | **closed**（本页） |
| `02` Adeptify / 四消费者 live HEAD、dirty、目标 revision | **out of scope**（roadmap：Elsewhere lock `ebd723…` vs HEAD `3ddfb1…`；确认目标 revision 前 consumer-source audit 保持 blocked） |
| `03` pinned API Report 复算、CTR 目录存在性、WO-008～011 投影 | **out of scope**（001 / 002 leftover） |
| `04` `CTR-ITEM-30-015/016` recipe、detached worktree、live Host、双写 cutover | **out of scope** |
| `05` 001 整页 / 002 整页 / classify 微函数 | **out of scope** |

本页关闭 leftover ACT-001 的 **已捕获 JSON 闭包半边**。freezeSnapshot、external evidence verifier、Ruby `git rev-parse` 仍开。不得发明第二份 surface/lock 拷贝，不得新建 `migration/schemas` / `migration/manifests` / evidence manifest。

## 1. 功能与目标

给 ITEM-30 一条同步 Domain 组合闭包：调用方注入两份 **已经是值** 的 JSON，合法则交出冻结计数对象；非法则稳定错误。Domain **不读路径、不 git、不 Host**。`repositoryPath` / `repositoryRoot` 只当不透明字符串，禁止 `readFile` / `rev-parse`。

唯一事实源仍是：

- `docs/items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json`
- `docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json`

测试适配器可读这两份文件；Domain 只收 `unknown` 值。禁止把 289 个符号抄进第二份 golden。

### 1.1 非目标

live HEAD / dirty；API Report 字节复算；Nexus 248；VENDOR 复制；compat adapter；data/cutover；015/016；改四消费者仓库；classify 单字段微 WO；`packages/sdk/**` public export。

## 2. 必要背景与系统边界

leftover ACT-001 把 snapshot + schema/validator + external verifier 捆在一页。外国 blocker（consumer HEAD lock、目标 revision、live Host、双写）挡住整页 ready。两份 JSON 与 5/442/289 闭包已经是设计捕获，不依赖 live checkout。

Ruby `audit-adeptify-sdk-surface.rb` / `audit-consumer-source-lock.rb` 仍是 live auditor，本刀不替换、不双写第二套 HEAD 真相。ITEM-01 禁止额外 specs/artifacts/manifests：类型落在 TS，不新建 schema 目录。

ITEM-30 独占 `packages/adeptify-compat/**`。本刀可创建该包的 **private Domain + focused test**，`exports` 为空，不依赖 `@prologue/sdk` / `@adeptify/*`。

## 3. 架构位置与调用链

```text
test adapter readFile 两份已入库 JSON
→ closeAdeptifySurfaceInventoryV1({ surfaceDisposition, consumerSourceLock })
   → wrapper 闭集
   → surface 5 入口 / 442 行 / 289 名 / 28 group 唯一分配
   → lock 双 role + 四 consumer production import 可迁移
   → 跨文件 revision pin 相等
→ frozen 计数对象 | 稳定错误
```

无 I/O、无 Promise、无 `Date`、无 `node:fs` / `child_process` / git。不 import `packages/sdk/**`。不走 `MigrationInventoryPort.freezeSnapshot`。

### 3.1 只读 leftover 输入

两份 migration JSON；plan 锁定 revision：Adeptify current `02401953a1a0bcf0962a35b8ad7382fb6529e621`、Nexus `409f9ff2efb1b8748aeff363757e4fcfd7c71271`、Elsewhere `ebd723d0c14b4925b475939fc797decb29bb31b2`、Pocket Museum `606cf6b9062dc0c82082af16fa6f17954ecf90dd`、Collision `4e631dfb9264e9df83b3f906dd1bde3c73bb4058`、Flyleaf `979ece14263947702c1bd58e90d3d3a4907941a4`。禁止占用 `FX-ITEM-30-001`～`017`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-30-adeptify-compat-migration/contract.md
docs/items/ITEM-30-adeptify-compat-migration/behavior.md
docs/items/ITEM-30-adeptify-compat-migration/plan.md
docs/items/ITEM-30-adeptify-compat-migration/README.md
docs/items/ITEM-30-adeptify-compat-migration/work-orders/WO-ITEM-30-001.md
docs/items/ITEM-30-adeptify-compat-migration/work-orders/WO-ITEM-30-001-A.md
packages/adeptify-compat/package.json
packages/adeptify-compat/src/domain/surface-inventory.ts
packages/adeptify-compat/test/fixtures/surface-inventory.v1.json
packages/adeptify-compat/test/surface-inventory.test.ts
```

禁止改 001 / 002 / 015 / 016 整页页首为 ready；禁止改 `scripts/migration/*.rb`；禁止改四消费者仓库；禁止新建 `migration/schemas/**`、`migration/manifests/**`、`specs/**`、evidence manifest；禁止把 289 符号复制进 fixture。

`package.json`：`name=@prologue/adeptify-compat`，`private=true`，`type=module`，**无 `exports`**，无 runtime 依赖。

wrapper 闭集：`surfaceDisposition`、`consumerSourceLock`。禁止键：`apiReportText`、`repositoryPath`、`repositoryRoot`、`head`、`git`、`path`、`execute`、`callback`、`catalog`、`recipe`、`tarball`、`digest`、`fs`。

数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-30-017

**Surface：** `packages/adeptify-compat/src/domain/surface-inventory.ts#closeAdeptifySurfaceInventoryV1`。无 public export。

**输入 / 输出：** closed `{ surfaceDisposition, consumerSourceLock }` → frozen

```ts
{
  schemaVersion: 1,
  entrypointCount: 5,
  exportedRowCount: 442,
  uniqueSymbolCount: 289,
  groupCount: 28,
  sourceBaselineCount: 2,
  consumerIds: ["collision", "elsewhere", "flyleaf", "pocket-museum"],
  unclassifiedCount: 0,
  duplicateAssignmentCount: 0,
  unmigratableConsumerSymbolCount: 0,
  consumerProductionImportCount: number // 四消费者 productionImports 声明条数之和
}
```

成功 `{ status:"ok", value }`，递归 freeze。失败 `{ status:"error", code }`，不回显绝对路径、revision 正文以外的 source line。

**稳定错误：** `MIGRATION_ENTRY_INVALID`、`MIGRATION_DISPOSITION_INVALID`、`MIGRATION_MECHANISM_INVALID`、`MIGRATION_SURFACE_DUPLICATE`、`MIGRATION_EXPORT_UNCLASSIFIED`、`MIGRATION_CONSUMER_SYMBOL_UNMAPPED`、`MIGRATION_SOURCE_ROLE_MISMATCH`、`MIGRATION_MANIFEST_STALE`。本切片不发 `MIGRATION_SOURCE_NOT_FOUND` / `MIGRATION_SOURCE_DIRTY` / `MIGRATION_REVISION_MISMATCH` / `MIGRATION_TARGET_*` / `CONSUMER_*` / `CUTOVER_*`。

**Mock / 消费方：** focused `FX-ITEM-30-018` + 测试适配器注入的两份 live JSON。后继 001 freezeSnapshot / 002 live inventory。Memory ≠ Host。Ruby auditor 不是本切片消费者。

**版本：** `1`。live HEAD / API Report 复算 / WO 投影 / 015/016 / 001 整页进入本切片为 breaking。

inner 闭集与枚举以当前两份 JSON 为准：

- surface `schemaVersion` 必须是字符串 `"1.0.0"`；lock `schemaVersion` 必须是数字 `1`
- surface root：`schemaVersion, capturedAt, source, entrypoints, groups, closure`
- lock root：`schemaVersion, capturedAt, sourceBaselines, consumers`
- `entrypoints.length === 5 === closure.expectedEntrypoints`；`sum(exportedSymbols) === 442 === closure.expectedExportedRows`；groups 唯一符号数 `=== 289 === closure.expectedUniqueSymbols`；`groups.length === 28 === closure.expectedGroupCount`；`closure.unclassifiedSymbols/duplicateGroupAssignments/consumerSymbolsWithoutMigration === 0`
- 每个 unique symbol 恰好一个 group；groupId/symbols/sourceEntrypoints/target* 必须 canonical-sorted、无重复
- disposition ∈ `vendor|reshape|app-owned|drop`；functionalCoverage ∈ `equivalent|expanded|superseded-for-safety|product-owned`；canonicalExposure ∈ `public|public-subpath|internal-port|test-only|none`；migrationMechanism ∈ `canonical|consumer-compat|none`
- `drop` 必须 `migrationMechanism=none` 且 `canonicalExposure=none` 且 `consumerCompatEligible=false` 且 `functionalCoverage=superseded-for-safety`；`consumerCompatEligible=true` 禁止 `none` exposure/mechanism
- lock 恰好两个 sourceBaseline，role 恰好 `current-sdk-host-migration` 与 `frozen-nexus-capability-mine`；current revision 与 surface `source.currentRevision` 及 current pin 三等；nexus revision 与 surface `source.baselineRevision` 及 nexus pin 三等
- consumers 恰好四 id（排序后等于输出 `consumerIds`）；各 `revision` 等于 §3.1 pin；`productionImports[].symbols` ⊆ group symbols，且所在 group 可迁移
- CTR/BEH/Item id 只验 `CTR-ITEM-xx-yyy` / `BEH-ITEM-xx-yyy` / `ITEM-xx` 文法与组内排序唯一，**不**查 docs 目录（CTR-003 leftover）
- `externalExecution` 必须存在且为 ordinary object，本切片不解释 argv/Host

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network、crash journal——Domain 无 I/O。无 `Date`。不 persist。不 git。不双写。并发 N/A：同步纯函数，无共享可变状态。

错误码选择：wrapper/缺键/extra-key/乱序/非法 schemaVersion/非法 id 文法 → `MIGRATION_ENTRY_INVALID`；disposition 与 coverage/eligible 组合非法 → `MIGRATION_DISPOSITION_INVALID`；mechanism 字面或 drop/compat 组合非法 → `MIGRATION_MECHANISM_INVALID`；同一 symbol 多个 group → `MIGRATION_SURFACE_DUPLICATE`；唯一符号数或 closure 与 5/442/289/28 不等 → `MIGRATION_EXPORT_UNCLASSIFIED`；consumer symbol 缺失或落在不可迁移 group → `MIGRATION_CONSUMER_SYMBOL_UNMAPPED`；role 集不等于双基线 → `MIGRATION_SOURCE_ROLE_MISMATCH`；跨文件或 pin revision 不等 → `MIGRATION_MANIFEST_STALE`。

## 7. 验收

`surface-inventory.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-30-018",contractVersion:1,cases:[...]}`。cases 只描述 **mutation**（对 live 值的定点改写），禁止内嵌 289 符号拷贝。测试适配器先读两份 migration JSON，再应用 mutation，再调用 Domain。

至少：

| id | 组合 | 期望 |
|---|---|---|
| `happy-live` | 无 mutation | ok；5/442/289/28；unclassified/duplicate/unmigratable=0；consumerIds 四字面 |
| `extra-key` | wrapper 加 `git` | `MIGRATION_ENTRY_INVALID` |
| `four-entrypoints` | pop 一个 entrypoint | `MIGRATION_EXPORT_UNCLASSIFIED` |
| `duplicate-symbol` | 把同一 symbol 写入两个 group | `MIGRATION_SURFACE_DUPLICATE` |
| `consumer-unmapped` | 某 productionImport 增加 `TauriInvoke` | `MIGRATION_CONSUMER_SYMBOL_UNMAPPED` |
| `role-mix` | 两个 baseline role 都改成 `consumer` | `MIGRATION_SOURCE_ROLE_MISMATCH` |
| `revision-stale` | surface `currentRevision` 改一字符 | `MIGRATION_MANIFEST_STALE` |
| `drop-compat` | 某 drop group `consumerCompatEligible=true` | `MIGRATION_DISPOSITION_INVALID` |

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/adeptify-compat/test/surface-inventory.test.ts
git diff --check -- packages/adeptify-compat/src/domain/surface-inventory.ts packages/adeptify-compat/test/fixtures/surface-inventory.v1.json packages/adeptify-compat/test/surface-inventory.test.ts packages/adeptify-compat/package.json
```

DoD：仅本切片；fs/git/Host=0；001 / 002 / 015 / 016 整页仍 blocked；review Blocker/P1=0；无第二份 289 拷贝。

## 8. 失败与恢复

需要 live HEAD、API Report 复算、docs catalog、recipe/Host，或把 30-001 / 30-002 / 30-015 / 30-016 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 建 private 包 + Domain + FX-018 mutation fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 002 / 015 / 016 整页页首。
