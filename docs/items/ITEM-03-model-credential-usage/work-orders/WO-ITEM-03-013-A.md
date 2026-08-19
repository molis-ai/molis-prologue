# WO-ITEM-03-013-A Usage Domain（无 repository / terminal）

> 本页是 ACT-ITEM-03-013 的 **013-A** 唯一开工入口。实现者只读本页、CTR-ITEM-03-017、以及 013 第 4.1 / 4.3 的 observation/cost 段。不得从 013 整页、010 dispatch、ITEM-04 settle 或 ITEM-06 Admin 补猜 append。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-A` / `CTR-ITEM-03-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 013 §4.1 observation/cost 闭集；§4.3 half-up micros。**不覆盖** repository、terminal CAS、Tokenizer、public Usage |
| 已完成前置 | `WO-ITEM-03-001`～`009`、`010-A` `done/accepted`。ITEM-02 SHA / ExactRef accepted |
| 直接后继 | [`WO-ITEM-03-013-B`](./WO-ITEM-03-013-B.md) identity / digest Domain。013 整页仍 blocked（terminal binding / repository / 008 pricing producer）。不得把 013 / 010 整页或禁标页标 ready |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013 §4.1/4.3 Domain schema | **closed**（本页收口） |
| `02` 04-004 terminal CAS / `usageReceiptRefs` | **out of scope** |
| `03` AtomicStore repository | **out of scope** |
| `04` 008 frozen pricing producer | **N/A**（caller 传入 snapshot） |
| `05` ITEM-11 Tokenizer | **N/A**（caller 传入 observation） |

**最终验收：`ACCEPT`。** focused 12/12；010-A 回归 12/12；allowlist tsc 0；scoped architecture 0 finding。主 Session scoped self-review Blocker/P1=`0/0`。013 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Store / settle / Model Admin。不得把 013 整页标 ready。unknown `amountMicros` 恒为 `null`。

## 1. 功能与目标

交付纯 Domain `prepareUsageCostV1`：闭集校验 token observation + 可选 frozen pricing，产出 `UsageCostV1`。unknown 永不写成 0。

用户结果：reported/estimated token 在定价匹配时得到 half-up USD micros；缺价 / digest 漂移 / token unknown / 越界分别是 typed cost unknown，receipt 不失败。

### 1.1 非目标

`commit-usage.ts`；`usage-repository.ts`；AtomicStore；ITEM-04 `settleAttempt`；读 current Model 报价；Admin kind；public Usage API；Tokenizer 实现。

## 2. 必要背景与系统边界

013 整页仍被 terminal/repository 循环挡住。Domain 只吃 caller 传入的 observation 与 pricing snapshot，不必等 008 改 receipt 或 011 tokenizer。

## 3. 架构位置与调用链

```text
prepareUsageCostV1({ tokenUsage, pricing? })
→ closed-copy
→ 关系校验
→ UsageCostV1
```

无 I/O、Clock、Store。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| kernel | `kernel/sha256.ts`、`kernel/identity.ts` | SHA / ExactRef type |
| 013 §4.1/4.3 | 本页收口 | observation / cost / half-up |

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-A.md
packages/sdk/src/model/domain/usage.ts
packages/sdk/test/fixtures/item-03/usage-receipt-v1.json
packages/sdk/test/item-03/usage-domain.test.ts
```

禁止改 008/010 产品文件、Store、010/013 整页页首。

规则逐字 013 §4.1 / §4.3：

- reported/estimated：两个 token 都是 integer `0..MAX_SAFE_INTEGER`，非 `-0`。缺一边 → 整段 observation 非法（`MODEL_INPUT_INVALID`），不得补 0。
- unknown：`inputTokens`/`outputTokens` 必须 `null`；`reasonCode` 闭集。
- pricing 若在：两个 rate integer `0..MAX_SAFE_INTEGER`；`priceVersion` `1..64` safe token；digest 必须匹配 caller 提供的 `pricingSnapshotDigest`（本刀不重算 Model 行）。
- known tokens + matching pricing：
  `amountMicros = (input*inputRate + output*outputRate + 500000n) / 1000000n`
  结果必须 `0..10^20-1`。
- cost unknown 原因：`usage_unknown` / `price_unavailable` / `price_mismatch` / `arithmetic_overflow`。四者都是成功 cost，不是整函数失败。
- 禁止 float；禁止 `total == input+output` 额外拒绝。

## 5. Contract

### CTR-ITEM-03-017

**Surface：** `prepareUsageCostV1`。无 public export。无 Port。

**输入 / 输出：** closed `{ tokenUsage, pricing? }` → frozen `UsageCostV1`。

**稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。无新码。cost unknown 不是错误。

**Mock / 消费方：** focused test。后继 013 repository。无 Host 声称。

**版本：** schema `1` / `FX-ITEM-03-008` Domain 行。把 Store / settle / 013 整页标 ready，均须 review。

## 6. 行为与边界

N/A：Operation、network、secret。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret。unknown 的 `amountMicros` 必须 `null`。

## 7. 验收

`usage-receipt-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-008",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `reported-priced` | cost estimated；half-up micros |
| `estimated-priced` | cost estimated |
| `unknown-tokens` | cost `usage_unknown`；amount null |
| `price-unavailable` | cost `price_unavailable` |
| `price-mismatch` | cost `price_mismatch` |
| `partial-tokens` | `MODEL_INPUT_INVALID` |
| `zero-is-valid` | input=0/output=0 且 priced → amount 0（合法，不是 unknown） |
| `overflow` | cost `arithmetic_overflow` |
| `extra-key` | `MODEL_INPUT_INVALID` |

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-domain.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-domain.test.ts
git diff --check -- packages/sdk/src/model/domain/usage.ts packages/sdk/test/fixtures/item-03/usage-receipt-v1.json packages/sdk/test/item-03/usage-domain.test.ts
```

DoD：仅 Domain；Store / settle / Model Admin 调用次数=0；013 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

无 durable 状态。需要 append、settle，或把 013 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 013 整页页首。
