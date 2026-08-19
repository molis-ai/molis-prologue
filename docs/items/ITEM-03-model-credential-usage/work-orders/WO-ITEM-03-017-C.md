# WO-ITEM-03-017-C UsageBudget 配置 stored envelope Domain

> 本页是 ACT-ITEM-03-017 的 **017-C** 唯一开工入口。实现者只读本页、CTR-ITEM-03-059、已验收 [`017-B`](./WO-ITEM-03-017-B.md)、017 leftover `BLOCK-03-017-13` 剩余 stored envelope。这是一份可独立观察的纯 Domain 切片：配置 identity 闭集 live ↔ stored（`budgetId` / scope / revision / `limitsStored` / enabled / unknownPolicy / 注入 digest 形）。**必须调用 017-B。** **不是** ledger / reserve / settle。**不是** accounting 预像。**不是** `013-F`。**不得把 017 / 013 / 010 / 012 整页标 ready。** 不得改 017-A / 017-B 产品函数体。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `044`～`050`。字母是 **`C`**。不要用 F/G/H/R。017-B §4.1「禁止新建 017-C」约束的是 017-B 实现者顺手开后继。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-017` 切片 `03-017-C` / `CTR-ITEM-03-059` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + 017-B 24/24；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `encodeUsageBudgetConfigStoredV1` / `decodeUsageBudgetConfigStoredV1`。**不覆盖** ledger Port、reserve/settle、`accountingStored`、017 整页 |
| 已完成前置 | `WO-ITEM-03-017-B` `done/accepted`。017 整页仍 blocked |
| 直接后继 | 后继 ledger / accounting 才写非零账本。017 整页仍 blocked |
| 迁移分类 | `适配复用` leftover §4.1 identity + 017-B limitsStored；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 017-B 四槽 limits live/stored | **closed** |
| `02` ledger Port / reserve / settle | **out of scope** |
| `03` accountingStored / preimage SHA 计算 | **out of scope**（digest 只验注入形） |
| `04` Session ownership proof、Tokenizer、008、Clock | **out of scope** |
| `05` 017 / 013 / 010 / 012 整页 | **out of scope** |

本页关闭 `BLOCK-03-017-13` 的 **配置 stored envelope Domain 半边**（identity + limitsStored + enabled + policy + 注入 digest）。不关 accounting / ledger。不把 017 标 ready。错误分界同 017-A/B：活对象 `MODEL_INPUT_INVALID`；durable `STORAGE_CORRUPT`。禁止发明 `USAGE_BUDGET_INPUT_INVALID`。

## 1. 功能与目标

交付纯 Domain 一对函数。I/O=0。**禁止计算 SHA**（不得调用 `sha256Digest` / `node:crypto`）。必须调用 017-B。

- `encodeUsageBudgetConfigStoredV1(live)` → frozen stored
- `decodeUsageBudgetConfigStoredV1(stored)` → frozen live（limits 走 017-B decode）

### 1.1 非目标

ledger / reserve / settle；`accountingStored`；digest preimage 计算；AtomicStore；017-A unknown=`null` 配置路径；把 017 整页标 ready。

## 2. 必要背景与系统边界

leftover `UsageBudgetStoredV1` 含 accounting 与 reservation。本刀只关 **配置 identity 半边**：`budgetId` 文法、scope、revision、017-B `limitsStored`、`enabled`、`unknownUsagePolicy`、两个注入 `sha256:` digest。accounting 另刀。

ITEM-03 独占 `model/**`。Domain 只许 kernel 或同域。从 `./usage.js` import `createUsageDomainError`；从 `./usage-budget-limits.js` import 017-B encode/decode；session ref 用 `canonicalExactRefBytes` / `validateExactRef`，失败映射本刀错误码。不得改 017-B 产品。

## 3. 架构位置与调用链

```text
活 UsageBudgetConfigLiveV1
→ encodeUsageBudgetConfigStoredV1
   limits → encodeUsageBudgetLimitsStoredV1
→ UsageBudgetConfigStoredV1
   limitsStored；digest 原样拷贝

durable stored
→ decodeUsageBudgetConfigStoredV1
   limitsStored → decodeUsageBudgetLimitsStoredV1
→ frozen live
```

无 public facade。无 Promise。无 `Date`。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/model/domain/usage-budget-config.ts
packages/sdk/test/item-03/usage-budget-config.test.ts
packages/sdk/test/fixtures/item-03/usage-budget-config-v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止改 017-A/B 产品、`usage.ts` 产品体、ledger、roadmap 整页 ready。禁止占用 `FX-ITEM-03-008` / `044`～`050`。禁止新建 `017-D` / `013-F`。数字字面不得下划线。

### 4.1 形状

活根闭集恰好：`schemaVersion,budgetId,scope,revision,limits,enabled,unknownUsagePolicy,configDigest,activeIndexDigest`。

存根闭集恰好：`schemaVersion,budgetId,scope,revision,limitsStored,enabled,unknownUsagePolicy,configDigest,activeIndexDigest`。

全部必有。extra / accessor / undefined-as-field / 非 `Object.prototype` 拒绝。

```ts
schemaVersion === 1
budgetId: UTF-8 1..64；单字符 [a-z0-9]；2..64 首尾 [a-z0-9]、中间 [a-z0-9._-]；禁止 trim/case-fold
scope: {kind:"runtime"} | {kind:"session", sessionRef: ExactRef<"session">}
revision: integer 1..2147483646，非 -0
limits / limitsStored: 017-B
enabled: boolean
unknownUsagePolicy: "fail_closed" | "allow_with_warning"
configDigest / activeIndexDigest: /^sha256:[0-9a-f]{64}$/
```

session ref 失败：encode=`MODEL_INPUT_INVALID`，decode=`STORAGE_CORRUPT`。不得把 Admin 码漏出。

## 5. Contract

### CTR-ITEM-03-059

**Surface：** `packages/sdk/src/model/domain/usage-budget-config.ts#encodeUsageBudgetConfigStoredV1`、`#decodeUsageBudgetConfigStoredV1`。无 public export。

**输入 / 输出：** 活九键 → frozen stored（limits 变 limitsStored）；stored → frozen live。

**稳定错误：** 活失败 `MODEL_INPUT_INVALID`；stored 失败 `STORAGE_CORRUPT`。017-B 失败原样。

**Mock / 消费方：** focused `FX-ITEM-03-051`。017-B 回归。后继 ledger。不得当 reserve/settle 已通。

**版本：** `1`。改 budgetId 文法、digest 计算、accounting、标 017 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、CAS、network、secret。无 `Date`。并发：纯函数。digest 只验形，不重算。

## 7. 验收

`usage-budget-config-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-051",contractVersion:1,cases:[...]}`。JSON 用十进制字符串表示 cost；测试转 bigint。禁止本刀 helper 生成 expected。至少：

| id | expected |
|---|---|
| `runtime-min` | budgetId=`a`、runtime、input=1 round-trip |
| `session-scope` | session ExactRef round-trip |
| `allow-warning` | `unknownUsagePolicy=allow_with_warning` |
| `empty-limits` | encode limits `{}` → `MODEL_INPUT_INVALID` |
| `extra-key` | encode extra → `MODEL_INPUT_INVALID` |
| `bad-budget-id` | encode `A` → `MODEL_INPUT_INVALID` |
| `revision-zero` | encode revision=`0` → `MODEL_INPUT_INVALID` |
| `decode-empty` | decode 缺键 → `STORAGE_CORRUPT` |
| `decode-bad-digest` | digest 非 64 hex → `STORAGE_CORRUPT` |
| `decode-extra` | decode extra → `STORAGE_CORRUPT` |

另证：根 accessor 分界；Proxy get=0；源码含 017-B 两函数调用与 `validateExactRef` 或 `canonicalExactRefBytes`；不得含 `sha256Digest` / `node:crypto` / `reserveEffective` / `new Date` / `accountingStored`。017-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-budget-config.test.ts packages/sdk/test/item-03/usage-budget-limits.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage-budget-config.ts packages/sdk/src/model/domain/usage-budget-limits.ts packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-budget-config.test.ts
git diff --check -- packages/sdk/src/model/domain/usage-budget-config.ts packages/sdk/test/fixtures/item-03/usage-budget-config-v1.json packages/sdk/test/item-03/usage-budget-config.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain encode/decode；必须调用 017-B；I/O=0；SHA 计算=0
- [x] runtime/session round-trip；空 limits / extra / 坏 id / 坏 digest 分界正确
- [x] 不改 017-A/B 产品；017 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 ledger、accounting 非零、计算 digest、或把 017 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。017 整页仍 blocked。
2. 新建 config Domain + FX-051 + focused。不改 017-B 产品。
3. 跑 §7。不得 commit。
