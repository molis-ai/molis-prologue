# WO-ITEM-03-017-D UsageBudget accountingStored Domain

> 本页是 ACT-ITEM-03-017 的 **017-D** 唯一开工入口。实现者只读本页、CTR-ITEM-03-060、已验收 [`017-A`](./WO-ITEM-03-017-A.md) decimal codec、017 leftover `BLOCK-03-017-13` 剩余 `accountingStored`。这是一份可独立观察的纯 Domain 切片：活 `UsageBudgetAccountingV1` ↔ stored（token/count 仍 number；`costMicros` 走 017-A decimal；digest 只验注入形）。**必须调用 017-A。** **不是** ledger / reserve / settle。**不是** 配置 limits（017-B 的 `1n` 下限）。**不是** `013-F`。**不得把 017 / 013 / 010 / 012 整页标 ready。** 不得改 017-A/B/C 产品函数体。不得发明 HMAC / queryDigest / list Port / contribution 累加器。不得占用 `FX-ITEM-03-008` / `044`～`051`。字母是 **`D`**。不要用 F/G/H/R。017-C「禁止新建 017-D」约束的是 017-C 实现者顺手开后继。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-017` 切片 `03-017-D` / `CTR-ITEM-03-060` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + 017-A 20/20；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `encodeUsageBudgetAccountingStoredV1` / `decodeUsageBudgetAccountingStoredV1`。**不覆盖** ledger Port、reserve/settle、完整 `UsageBudgetStoredV1` 拼装、017 整页 |
| 已完成前置 | `WO-ITEM-03-017-A` `done/accepted`。017-C 已关配置 envelope。017 整页仍 blocked |
| 直接后继 | 后继 ledger 才把 config + accounting 拼成完整 stored row。017 整页仍 blocked |
| 迁移分类 | `适配复用` leftover §5.1 accounting + 017-A cost decimal；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 017-A cost decimal + `createUsageDomainError` | **closed** |
| `02` ledger Port / reserve / settle / multi-budget CAS | **out of scope** |
| `03` accounting digest preimage / contribution 累加器 | **out of scope**（digest 只验注入形） |
| `04` Session ownership、Tokenizer、008、Clock | **out of scope** |
| `05` 017 / 013 / 010 / 012 整页 | **out of scope** |

本页关闭 `BLOCK-03-017-13` 的 **`accountingStored` Domain 半边**。不关 ledger。不把 017 标 ready。活对象失败 `MODEL_INPUT_INVALID`；durable 畸形 `STORAGE_CORRUPT`。禁止发明 `USAGE_BUDGET_INPUT_INVALID`。

## 1. 功能与目标

交付纯 Domain 一对函数。I/O=0。**禁止计算 SHA。** 必须调用 017-A，不得复制 decimal grammar。

- `encodeUsageBudgetAccountingStoredV1(live)` → frozen stored
- `decodeUsageBudgetAccountingStoredV1(stored)` → frozen live（`costMicros` 重建 bigint）

会计层 **known-zero 合法**（`0n` ↔ `"0"`）。unknown 用 `tokenUnknownCount` / `costUnknownCount`，**不得**把 `costMicros` 写成 `null`。

### 1.1 非目标

ledger / reserve / settle；拼完整 `UsageBudgetStoredV1`；digest preimage；`totalTokens === input+output`（013 leftover 已否决该假设）；contribution 累加器；把 017 整页标 ready。

## 2. 必要背景与系统边界

leftover §5.1 `UsageBudgetAccountingV1` 九键。§5.3 accounting digest 含 budget ref 与 contribution 累加器：本刀 **不计算** 该 digest，只验 `sha256:` 形。配置 limits 的 `1n` 下限不适用于已记账 cost。

ITEM-03 独占 `model/**`。只许从 `./usage.js` import `createUsageDomainError`；从 `./usage-budget-codec.js` import 017-A。不得改 017-A/B/C 产品。

## 3. 架构位置与调用链

```text
活 UsageBudgetAccountingLiveV1
  costMicros: bigint
→ encode：cost 槽包成 {maxCostMicros} 交给 017-A
→ stored costMicros: decimal string（永不 null）

stored
→ decode：017-A 后再拒绝 null
→ 活 bigint
```

无 public facade。无 Promise。无 `Date`。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/model/domain/usage-budget-accounting.ts
packages/sdk/test/item-03/usage-budget-accounting.test.ts
packages/sdk/test/fixtures/item-03/usage-budget-accounting-v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止改 017-A/B/C 产品、ledger、标 017 ready。禁止占用 `FX-ITEM-03-008` / `044`～`051`。禁止新建 `017-E` / `013-F`。数字字面不得下划线。

### 4.1 形状

根闭集恰好九键：

`inputTokens, outputTokens, totalTokens, costMicros, tokenUnknownCount, costUnknownCount, settledReceiptCount, activeReservationCount, accountingDigest`

全部必有。extra / accessor / undefined-as-field / 非 `Object.prototype` 拒绝。

```ts
token/count 七槽: number、Integer、非 -0、0..9007199254740991
活 costMicros: bigint；0n..99999999999999999999n；禁止 null
存 costMicros: 017-A canonical decimal；decode 后 null = STORAGE_CORRUPT
accountingDigest: /^sha256:[0-9a-f]{64}$/
```

不要求 `totalTokens === input+output`。不要求 total ≥ 各加数。

017-A 若返回 `null`（encode 不可达 / decode unknown）：本刀拒绝。

## 5. Contract

### CTR-ITEM-03-060

**Surface：** `packages/sdk/src/model/domain/usage-budget-accounting.ts#encodeUsageBudgetAccountingStoredV1`、`#decodeUsageBudgetAccountingStoredV1`。无 public export。

**输入 / 输出：** 活九键 → frozen stored（cost 为 017-A decimal）；stored → frozen live。

**稳定错误：** 活失败 `MODEL_INPUT_INVALID`；stored 失败 `STORAGE_CORRUPT`。017-A 失败原样。

**Mock / 消费方：** focused `FX-ITEM-03-052`。017-A 回归。后继 ledger 拼行。不得当 reserve/settle 已通。

**版本：** `1`。改九键、cost 不得 null、digest 计算、标 017 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、CAS、network、secret。无 `Date`。digest 只验形。并发：纯函数。

## 7. 验收

`usage-budget-accounting-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-052",contractVersion:1,cases:[...]}`。JSON 用十进制字符串表示 cost；测试转 bigint。至少：

| id | expected |
|---|---|
| `known-zero` | 全 0 + `"0"` round-trip |
| `known-canonical` | cost `"123"` + 非零计数 round-trip |
| `known-max-cost` | 20 个 `9` |
| `empty-object` | encode `{}` → `MODEL_INPUT_INVALID` |
| `extra-key` | encode extra → `MODEL_INPUT_INVALID` |
| `negative-count` | encode input=`-1` → `MODEL_INPUT_INVALID` |
| `decode-null-cost` | decode cost=`null` → `STORAGE_CORRUPT` |
| `decode-leading-zero` | decode `"01"` → `STORAGE_CORRUPT` |
| `decode-bad-digest` | 非 64 hex → `STORAGE_CORRUPT` |
| `decode-extra` | decode extra → `STORAGE_CORRUPT` |

另证：根 accessor；Proxy get=0；源码含 017-A 两函数调用；不得含 `sha256Digest` / `reserveEffective` / `new Date` / `accounting.v1`。017-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-budget-accounting.test.ts packages/sdk/test/item-03/usage-budget-codec.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage-budget-accounting.ts packages/sdk/src/model/domain/usage-budget-codec.ts packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-budget-accounting.test.ts
git diff --check -- packages/sdk/src/model/domain/usage-budget-accounting.ts packages/sdk/test/fixtures/item-03/usage-budget-accounting-v1.json packages/sdk/test/item-03/usage-budget-accounting.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain encode/decode；必须调用 017-A；I/O=0；SHA 计算=0
- [x] zero/canonical/max round-trip；null cost / extra / 坏 digest 分界正确
- [x] 不改 017-A/B/C 产品；017 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 ledger、digest 预像、total===input+output、或把 017 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。017 整页仍 blocked。
2. 新建 accounting Domain + FX-052 + focused。不改 017-A 产品。
3. 跑 §7。不得 commit。
