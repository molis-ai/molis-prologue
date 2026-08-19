# WO-ITEM-30-001-B 注入 catalog 的 target Contract 闭集 Domain

> 本页是 ACT-ITEM-30-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-30-018、已验收 [`001-A`](./WO-ITEM-30-001-A.md)、CTR-ITEM-30-003 leftover。这是一份可独立观察的纯 Domain 切片：先跑 001-A，再把 group 上的 exact `targetContractIds` / `targetBehaviorIds` 与**注入** catalog 求交。**不是** live HEAD。**不是** 读 `docs/`。**不是** API Report 复算。**不是** 001-A 再包一层。**不得把 30-001 / 002 / 015 / 016 整页标 ready。** 不得改 001-A 产品函数体。不得占用 `FX-ITEM-30-001`～`018`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-30` / `ACT-ITEM-30-001` 切片 `30-001-B` / `CTR-ITEM-30-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2`；定点修 `entrypointCount`/`uniqueSymbolCount` 取 001-A `value`；Blocker/P1=`0/0`；P2=`1`（001-A 后再闭 groups 的 undefined 规则更严，later）；focused 8/8 + 001-A 10/10；isolated tsc 0 |
| 优先级 / Milestone | `P0` / `M8` |
| 覆盖 | Domain `closeAdeptifyTargetContractSetV1`。**不覆盖** live git HEAD、API Report、WO 投影、recipe、Host、001 整页 |
| 已完成前置 | `WO-ITEM-30-001-A` `done/accepted`。001 整页仍 blocked |
| 直接后继 | 001 整页仍 blocked。不得把 30-001 / 002 / 015 / 016 标 ready |
| 隔离 | `none` |
| 迁移分类 | `全新实现` 注入 catalog ∩ group targets；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-A 已冻 5/442/289 闭包；CTR/BEH 只验文法、不查 docs | **closed**（本页接 catalog 存在性） |
| `02` Adeptify / 四消费者 live HEAD、dirty、目标 revision | **out of scope** |
| `03` pinned API Report 复算、WO-008～011 投影、读 `docs/items/**` | **out of scope** |
| `04` `CTR-ITEM-30-015/016` recipe、live Host、双写 | **out of scope** |
| `05` 001 / 002 整页 / classify 微函数 | **out of scope** |

本页关闭 leftover `CTR-ITEM-30-003` 的 **注入 catalog 存在性半边**。不读文件系统上的 Contract 目录。`repositoryPath` 仍当不透明字符串。

## 1. 功能与目标

给 ITEM-30 一条同步 Domain 组合闭包：调用方注入已捕获 surface/lock **值** 和一份 catalog **值**。先 `closeAdeptifySurfaceInventoryV1`；失败原样返回。成功后再把 28 个 group 声明的 exact CTR/BEH 与 catalog 求交。

- catalog 缺 revision / 空 revision = `MIGRATION_TARGET_CONTRACT_UNFROZEN`
- catalog id 含 `*` / `~` 或不合 `CTR-ITEM-xx-yyy` / `BEH-ITEM-xx-yyy` = `MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN`
- group 声明的 id 不在 catalog = `MIGRATION_TARGET_CONTRACT_MISSING`
- 001-A 失败短路，不跑求交

### 1.1 非目标

live HEAD / dirty；读 `docs/` 当 catalog；API Report 字节；WO-008～011 投影；Nexus 248；compat adapter；015/016；改四消费者仓库；改 001-A 产品；classify 单字段微 WO。

## 2. 必要背景与系统边界

001-A 明文：CTR/BEH「只验文法，**不**查 docs」（CTR-003 leftover）。CTR-003 要 exact IDs → frozen target set，错误 `MISSING` / `UNFROZEN` / `PATTERN_FORBIDDEN`。注入 catalog 值 ≠ live checkout。

ITEM-30 独占 `packages/adeptify-compat/**`。本刀只加 Domain + focused test。`exports` 仍空。不依赖 `@prologue/sdk` / `@adeptify/*`。必须调用 001-A，禁止复制 5/442/289 闭包。

001-A wrapper 禁止键含 `catalog`：本刀第三键是 `contractCatalog`，调用 001-A 时只传两键。

## 3. 架构位置与调用链

```text
closeAdeptifyTargetContractSetV1({
  surfaceDisposition, consumerSourceLock, contractCatalog
})
→ 三键闭集
→ closeAdeptifySurfaceInventoryV1({ surfaceDisposition, consumerSourceLock })
   ├─ error：原样返回
   └─ ok
→ catalog 闭集 + revision + 禁 pattern
→ groups[].targetContractIds/targetBehaviorIds ⊆ catalog
→ frozen 计数 | 稳定错误
```

无 I/O、无 Promise、无 `Date`、无 `node:fs` / git。不 import `packages/sdk/**`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-30-adeptify-compat-migration/contract.md
docs/items/ITEM-30-adeptify-compat-migration/behavior.md
docs/items/ITEM-30-adeptify-compat-migration/plan.md
docs/items/ITEM-30-adeptify-compat-migration/README.md
docs/items/ITEM-30-adeptify-compat-migration/work-orders/WO-ITEM-30-001.md
docs/items/ITEM-30-adeptify-compat-migration/work-orders/WO-ITEM-30-001-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/adeptify-compat/src/domain/target-contract-set.ts
packages/adeptify-compat/test/target-contract-set.test.ts
packages/adeptify-compat/test/fixtures/target-contract-set.v1.json
```

禁止改 001-A 产品、`scripts/migration/*.rb`、四消费者仓库、`migration/*.json` 正文、001/002/015/016 整页页首 ready、`packages/sdk/**`。禁止第二份 289 符号拷贝。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

### 4.1 wrapper / catalog

```ts
// wrapper 恰好三键
{ surfaceDisposition, consumerSourceLock, contractCatalog }

// contractCatalog 恰好三键
{
  catalogRevision: string;      // 长度 1..64；无空白 / * / ~
  contractIds: string[];        // dense、排序唯一
  behaviorIds: string[];        // dense、排序唯一
}
```

普通对象：`Object.prototype`；own enumerable data descriptor；extra / accessor / undefined-as-field / 缺键 → `MIGRATION_ENTRY_INVALID`。

`catalogRevision` 非 string 或含空白/`*`/`~` 或长度 0/大于 64 → `MIGRATION_TARGET_CONTRACT_UNFROZEN`（空/未冻）或 `MIGRATION_ENTRY_INVALID`（非 string）。本刀钉：非 string / 缺键 = `MIGRATION_ENTRY_INVALID`；string 但空或含空白/`*`/`~` 或超长 = `MIGRATION_TARGET_CONTRACT_UNFROZEN`。

catalog `contractIds` 每项必须恰好 `/^CTR-ITEM-\d{2}-\d{3}$/`，否则 `PATTERN_FORBIDDEN`。`behaviorIds` 必须恰好 `/^BEH-ITEM-\d{2}-\d{3}$/`。含 `*` / `~` 同码。

### 4.2 求交

001-A 成功后 closed-copy `surfaceDisposition.groups`（GROUP_KEYS 与 001-A 相同）。收集全部 `targetContractIds` / `targetBehaviorIds`。任一声明 id 不在对应 catalog 数组 → `MISSING`。catalog 超集合法。

成功输出冻结：

```ts
{
  schemaVersion: 1,
  catalogRevision: string,
  targetContractCount: number,  // 声明 CTR 去重后的个数
  targetBehaviorCount: number,
  missingCount: 0,
  forbiddenPatternCount: 0,
  entrypointCount: 5,
  uniqueSymbolCount: 289,
}
```

`entrypointCount` / `uniqueSymbolCount` 取 001-A `value`，证明调用了 001-A。

## 5. Contract

### CTR-ITEM-30-018

**Surface：** `packages/adeptify-compat/src/domain/target-contract-set.ts#closeAdeptifyTargetContractSetV1`。无 public export。

**输入 / 输出：** `{ surfaceDisposition, consumerSourceLock, contractCatalog }` → `{ status:"ok", value }` 或 `{ status:"error", code }`。递归 freeze。

**稳定错误：** 001-A 全部码 + `MIGRATION_TARGET_CONTRACT_MISSING` / `MIGRATION_TARGET_CONTRACT_UNFROZEN` / `MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN`。不发 `MIGRATION_SOURCE_NOT_FOUND` / `MIGRATION_REVISION_MISMATCH` / `CUTOVER_*`。

**Mock / 消费方：** focused `FX-ITEM-30-019`。测试适配器读两份已入库 JSON，**现场收集** unique CTR/BEH 组成 catalog，fixture 只写 mutation。后继 freezeSnapshot / 002。不得当 live HEAD / API Report 已通。

**版本：** `1`。读 docs catalog / live HEAD / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Store、Host、Clock、network、crash journal。无 `Date`。不 git。并发 N/A：同步纯函数。

错误优先级：wrapper 形状 → 001-A → catalog 形状 → UNFROZEN → PATTERN_FORBIDDEN → MISSING。

## 7. 验收

`target-contract-set.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-30-019",contractVersion:1,cases:[...]}`。cases 只描述 mutation。禁止内嵌 289 符号或 63/57 份 id 黄金拷贝。

至少：

| id | 组合 | 期望 |
|---|---|---|
| `happy-live` | 完整注入 catalog | ok；missing/forbidden=0；entrypointCount=5；uniqueSymbolCount=289 |
| `extra-key` | wrapper 加 `git` | `MIGRATION_ENTRY_INVALID` |
| `drop-one-contract` | catalog 删一条已声明 CTR | `MIGRATION_TARGET_CONTRACT_MISSING` |
| `catalog-wildcard` | catalog 增加 `CTR-ITEM-10-*` | `MIGRATION_TARGET_CONTRACT_PATTERN_FORBIDDEN` |
| `catalog-unfrozen` | `catalogRevision=""` | `MIGRATION_TARGET_CONTRACT_UNFROZEN` |
| `surface-short-circuit` | pop 一个 entrypoint | `MIGRATION_EXPORT_UNCLASSIFIED`（001-A 短路） |

另证：源码必须 `import { closeAdeptifySurfaceInventoryV1 }` 并调用；不得 `readFile` / `rev-parse` / `new Date`；不得改 001-A 产品。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/adeptify-compat/test/target-contract-set.test.ts packages/adeptify-compat/test/surface-inventory.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/adeptify-compat/src/domain/target-contract-set.ts packages/adeptify-compat/src/domain/surface-inventory.ts packages/adeptify-compat/test/target-contract-set.test.ts
git diff --check -- packages/adeptify-compat/src/domain/target-contract-set.ts packages/adeptify-compat/test/fixtures/target-contract-set.v1.json packages/adeptify-compat/test/target-contract-set.test.ts
```

DoD：仅本切片；fs/git/Host=0；必须调用 001-A；001 / 002 / 015 / 016 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 live HEAD、读 docs catalog、API Report、recipe/Host，或把 30-001 / 002 / 015 / 016 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready / ready`。001 整页仍 blocked。
2. 新建 Domain + FX-019 mutation fixture + focused。不改 001-A 产品。
3. 跑 §7。不得 commit。
