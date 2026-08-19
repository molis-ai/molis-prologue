# WO-ITEM-03-013-G Budget 只见 terminal 引用的 Usage receipt

> 本页是 ACT-ITEM-03-013 的 **013-G** 唯一开工入口。实现者只读本页、CTR-ITEM-03-056、已验收 [`013-B`](./WO-ITEM-03-013-B.md) identity、[`004-AS`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AS.md) Attempt `usageReceiptRefs`、013 leftover `BLOCK-03-013-11`。这是一份可独立观察的 **Domain** 切片：从候选 ref 里只留下已被 terminal Attempt 引用的 `usage-receipt`。**不是** `013-F`。**不是** Budget ledger / reserve。**不得把 013 / 010 / 012 / 017 / 04-011 整页标 ready。** 不得新建 `013-F` / `011-A` / `010-L`。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `044`～`047`。字母是 **`G`**。`F` 仍空。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-G` / `CTR-ITEM-03-056` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + commit 10/10 + identity 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `selectBudgetVisibleUsageReceiptsV1`。**不覆盖** Budget ledger、reserve/settle、list Port、013 persist、017 整页 |
| 已完成前置 | `WO-ITEM-03-013-B` / `013-E` / `WO-ITEM-04-004-AS` `done/accepted`。013 leftover 否决 `013-F`；`BLOCK-03-013-11` 点名 orphan 对 Budget 不可见 |
| 直接后继 | 后继 Budget Application 才消费本刀输出。013 / 017 整页仍 blocked。不得把它们标 ready。不要冻 Clock / 008 pricing / Tokenizer / `013-F` |
| 迁移分类 | `适配复用` 013 leftover §4.4「Budget 只从 terminal refs 进入」+ 013-B `usage-receipt` rev `1`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-B identity 恒 `revision=1`；004-AS 已把 refs 写进 terminal Attempt | **closed** |
| `02` Budget ledger / 017 reserve / ITEM-06 registration | **out of scope** |
| `03` Clock / 008 pricing / Tokenizer / 013 persist | **out of scope** |
| `04` 013 / 010 / 012 / 017 整页 | **out of scope** |

本页关闭 `BLOCK-03-013-11` 的 **orphan 对 Budget 不可见 Domain 半边**。不关 ledger。不把 013 / 017 标 ready。

## 1. 功能与目标

013 leftover：只有 ITEM-04 terminal 引用的 receipt 可进 Budget/query；orphan 行不可见。004-AS 已把 `usageReceiptRefs` 写进 Attempt。本刀先冻可独立观察的 Domain 选择器：caller 给出候选数组与 terminal 数组，输出它们的 **候选序交集**。不查 Store，不算 SHA，不 import `session/**`。

- 根闭集恰好三键：`schemaVersion, candidateRefs, terminalUsageReceiptRefs`
- `schemaVersion` 恰好 `1`
- 两数组各自 `0..64`；`Array.prototype`；dense 数据描述符；own keys 仅为下标 + `length`
- 每个 ref：`kind` 恰好 `usage-receipt`；`revision` 恰好 `1`；`id` 走已验收 ExactRef id（`canonicalExactRefBytes` 失败 → `MODEL_INPUT_INVALID`）
- 输出：候选中 **元组 `(kind,id,revision)` 出现在 terminal 数组** 的项，**保持候选原序**
- 候选重复元组：只保留第一次，且仅当该元组在 terminal 中出现
- 空 terminal → `[]`（全部 orphan）
- 空候选 → `[]`
- extra-key / accessor / 非 `Object.prototype` / 稀疏 / `revision≠1` / `-0` / kind 不符 / 长度 `65` → 抛 `MODEL_INPUT_INVALID`（`createUsageDomainError`）

禁止键：`store` / `list` / `settle` / `execute` / `HMAC` / `queryDigest` / `Date` / `budget` / `ledger`。

### 1.1 非目标

Budget ledger / reserve / release；改 `usage.ts` / 013-D/E 产品；import `session/**` / `model/application`；查 AtomicStore；list Port；把 013 / 017 整页标 ready；新建 `013-F`。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 `createUsageDomainError` 与 `canonicalExactRefBytes`。禁止改 `usage.ts` 产品函数体以外的导出形状；**本刀新建独立文件**，不改 013-A～E 产品。无 Host。无 I/O。

## 3. 架构位置与调用链

```text
selectBudgetVisibleUsageReceiptsV1({
  schemaVersion, candidateRefs, terminalUsageReceiptRefs
})
→ closed-copy 三键
→ 拷两份 usage-receipt rev=1 数组
→ 按候选序筛出 terminal 已引用的元组
→ freeze 数组
   或 throw MODEL_INPUT_INVALID
```

无 public facade。无 Promise。无 `Date`。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/model/domain/usage-budget-visibility.ts
packages/sdk/test/item-03/usage-budget-visibility.test.ts
packages/sdk/test/fixtures/item-03/usage-budget-visibility-v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-E.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-G.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017.md
```

禁止改 `usage.ts` / `commit-usage.ts` / `usage-receipt-store.ts` / `session/**` / roadmap / `scripts/check-docs.mjs` / `docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `044`～`047`。禁止新建 `013-F`。禁止把 013 / 017 / 010 / 012 整页标 ready。数字字面不得下划线。

### 4.2 API

```ts
export function selectBudgetVisibleUsageReceiptsV1(
  input: unknown,
): readonly ExactRef<"usage-receipt">[];
```

失败抛 `createUsageDomainError()`（`MODEL_INPUT_INVALID`）。成功递归 freeze。error message = code。

terminal 成员测试用元组相等：`kind` + `id` + `revision`。不比较对象身份。

## 5. Contract

### CTR-ITEM-03-056

**Surface：** `packages/sdk/src/model/domain/usage-budget-visibility.ts#selectBudgetVisibleUsageReceiptsV1`。无 public export。无 Port。

**输入 / 输出：** 三键闭集 → 冻结候选序交集。其它 → `MODEL_INPUT_INVALID`。

**稳定错误：** 仅 `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-03-048`。后继 Budget Application。不得当 ledger / 017 已通。

**版本：** `1`。让 orphan 进输出 / 查 Store / 标 013 或 017 整页 ready 为 breaking。

## 6. 行为与边界

N/A：secret、Host、CAS、network、Clock。并发：纯函数。无 durable 状态。不读 013 行，故缺席 receipt 不是本刀错误。JSON 无 prompt/secret/path/owner。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-03-048",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `empty-ok` | 两空数组 → `[]` |
| `orphan-hidden` | 候选 1 条、terminal 空 → `[]` |
| `one-visible` | 候选与 terminal 同一条 → 输出该条，顺序保持 |
| `intersection-order` | 候选 `[A,B,C]`、terminal `[C,A]` → `[A,C]` |
| `candidate-dup` | 候选 `[A,A]`、terminal `[A]` → `[A]` |
| `extra-key` | 根带 `store` → `MODEL_INPUT_INVALID` |
| `revision-not-one` | `revision=2` → `MODEL_INPUT_INVALID` |
| `length-65` | 65 条候选 → `MODEL_INPUT_INVALID` |

测试另证（不必进 JSON）：根 accessor、ref `revision=-0`、数组下标 accessor。源码必须含 `selectBudgetVisibleUsageReceiptsV1` 与 `canonicalExactRefBytes`。不得含 `settleAttempt` / `AtomicStore` / `HMAC` / `queryDigest` / `from "../../session` / `new Date`。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-budget-visibility.test.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage-budget-visibility.ts packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-budget-visibility.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/model/domain/usage-budget-visibility.ts packages/sdk/test/item-03/usage-budget-visibility.test.ts packages/sdk/test/fixtures/item-03/usage-budget-visibility-v1.json
```

### Definition of Done

- [x] 空+空与一对可见成功；orphan / extra-key / accessor / `-0` / `revision≠1` / 长度 65 = `MODEL_INPUT_INVALID` 或空输出（orphan）
- [x] 不改 `usage.ts` / store / commit；不 import `session/**`
- [x] 013 / 017 / 010 / 012 整页仍 `incomplete/blocked` 或保持既有 accepted
- [x] review Blocker/P1=`0`

## 8. 失败与恢复

需要查 013 行、写 ledger、HMAC、标 013 / 017 整页 ready，或新建 `013-F` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。013 / 017 整页仍 blocked。不得标 accepted。不得改 roadmap。不得 commit。
