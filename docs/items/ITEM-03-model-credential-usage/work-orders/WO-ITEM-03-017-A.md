# WO-ITEM-03-017-A UsageBudget limit stored-record decimal codec Domain

> 本页是 ACT-ITEM-03-017 的 **017-A** 唯一开工入口。实现者只读本页、CTR-ITEM-03-057、已验收 [`013-C`](./WO-ITEM-03-013-C.md) decimal grammar、017 leftover `BLOCK-03-017-13`。这是一份可独立观察的纯 Domain 切片：活 bigint `maxCostMicros` ↔ stored canonical unsigned decimal string；unknown 恒 JSON `null`，永不 0；round-trip 不等或畸形 stored = `STORAGE_CORRUPT`。**不是** `013-F`。**不是** ledger / reserve / settle。**不得把 017 / 013 / 010 / 012 整页标 ready。** 不得改 `usage.ts`。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `044`～`048`。字母是 **`A`**。不要用 F/G/H/R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-017` 切片 `03-017-A` / `CTR-ITEM-03-057` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 20/20 + 013-C 18/18；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `encodeUsageBudgetLimitStoredRecordV1` / `decodeUsageBudgetLimitStoredRecordV1`。**不覆盖** ledger Port、reserve/settle、完整 `UsageBudgetStoredV1`、token/空limits/total relation、017 整页 |
| 已完成前置 | `WO-ITEM-03-013-C` `done/accepted`（`STORAGE_CORRUPT` + file-private `CANONICAL_DECIMAL`）。017 整页仍 blocked |
| 直接后继 | 后继 017 ledger stored envelope / configure 才消费本刀输出。017 / 013 / 010 / 012 整页仍 blocked。不得把它们标 ready。不要冻 Clock / 008 pricing / Tokenizer / Session ownership |
| 迁移分类 | `适配复用` 013-C decimal grammar（`CANONICAL_DECIMAL` 未导出，本刀字面复制）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-C 已冻 `/^(0\|[1-9][0-9]{0,19})$/` + `STORAGE_CORRUPT`；`createUsageDomainError` 已导出 | **closed** |
| `02` ledger Port / reserve / settle / ITEM-06 registration | **out of scope** |
| `03` token/cost 配置范围、空 limits、total relation、完整 `limitsStored` envelope | **out of scope** |
| `04` Session ownership、Tokenizer、008 pricing producer、Clock、013 persist | **out of scope** |
| `05` 017 / 013 / 010 / 012 整页 | **out of scope** |

本页关闭 `BLOCK-03-017-13` 的 **Domain `maxCostMicros` stored-record decimal 半边**。不关范围/空limits/total/ledger。不把 017 标 ready。013-C grammar 是 file-private：禁止改 `usage.ts` 去导出它，禁止调用 `encodeUsageCostStoredRecordV1`。

## 1. 功能与目标

交付纯 Domain 一对函数。I/O=0。SHA=0。

- `encodeUsageBudgetLimitStoredRecordV1(limit)`：闭集拷贝活 `UsageBudgetLimitLiveV1` → frozen `UsageBudgetLimitStoredRecordV1`
- `decodeUsageBudgetLimitStoredRecordV1(stored)`：闭集拷贝 stored → frozen `UsageBudgetLimitLiveV1`（known 重建 bigint）

用户结果：budget limit 的 `maxCostMicros` 以 canonical unsigned decimal 进出 CanonicalStoreData live graph；unknown 的 `maxCostMicros` 恒 JSON `null`，绝不写成 `"0"` / `0` / `0n`。同一合法 limit encode 两次，stored 字段（含 decimal 字符串或 `null`）逐字节相同；decode 后再 encode 不得改写该值。

### 1.1 非目标

`usage-budget-ledger.ts`；`usage-budget-service.ts`；`usage-budget.ts` 整页 schema；AtomicStore；reserve / settle / release / preview；token limits；空 limits；`maxTotalTokens` relation；ITEM-04 Session ownership；Tokenizer；008 pricing producer；Clock；06 registration；013 persist；HMAC / queryDigest / list Port；`RECONCILIATION_REQUIRED` / `USAGE_BUDGET_LEDGER_CORRUPT` 本刀映射；public UsageBudget API；把 017 / 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

017 整页仍被 ledger / terminal / Tokenizer 循环挡住。`BLOCK-03-017-13` 要求 domain 保持 bigint，stored 只用 canonical unsigned decimal，unknown 永不 0，round-trip 不等 = corrupt。CTR-ITEM-02-003 live graph 不能持有 bigint。

013-C 已在 `usage.ts` 冻同一套 grammar，但 `CANONICAL_DECIMAL` / `canonicalDecimal` / `MAX_MICROS` 均 file-private。本刀若 import 013-C encode/decode，面对的是 `UsageCostV1` 七槽，不是 budget limit。因此必须新建 `usage-budget-codec.ts`，把 013-C 已验收 grammar **字面复制**进去，错误分界也与 013-C 相同：encode 活对象失败 = `MODEL_INPUT_INVALID`；decode durable 畸形 = `STORAGE_CORRUPT`。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。只许从 `./usage.js` import `createUsageDomainError`。不得 import Host / `createRuntimeHostError`。无 Store。不得改 013-C 产品函数。

配置层 `1..99999999999999999999n`、空 limits、total 关系仍 leftover：本刀只保证 decimal grammar 与 unknown=`null`。`0n` ↔ `"0"` 是合法 canonical decimal（与 013-C 相同）；不是把 unknown 写成 0。

## 3. 架构位置与调用链

```text
活 UsageBudgetLimitLiveV1
→ encodeUsageBudgetLimitStoredRecordV1
→ UsageBudgetLimitStoredRecordV1
   known.maxCostMicros: decimal string
   unknown.maxCostMicros: null

durable stored
→ decodeUsageBudgetLimitStoredRecordV1
→ frozen UsageBudgetLimitLiveV1
   known.maxCostMicros: bigint
   unknown.maxCostMicros: null
```

后继 ledger 才把 stored 写入 AtomicStore。本刀调用链止于 Domain。无 public facade。无 Promise。无 `Date`。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 013-C / CTR-053 | `/^(0\|[1-9][0-9]{0,19})$/`；encode invalid / decode corrupt；unknown=`null` | 不改 `usage.ts`、不调用 cost encode |
| 013-C | 已导出 `createUsageDomainError`（含 `STORAGE_CORRUPT`） | 不复制第二套 error factory |
| 017 leftover `BLOCK-03-017-13` | domain bigint / stored decimal / unknown never 0 | 不写范围/空limits/total/ledger |

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/model/domain/usage-budget-codec.ts
packages/sdk/test/item-03/usage-budget-codec.test.ts
packages/sdk/test/fixtures/item-03/usage-budget-codec-v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017-A.md
```

禁止改 `usage.ts` / `commit-usage.ts` / `usage-receipt-store.ts` / `usage-budget-visibility.ts` / 008/010/012/013 产品、Store、Host、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `044`～`048`。禁止新建 `017-B` / `013-F` / `013-H` / `011-A` / `010-L`。禁止把 017 / 013 / 010 / 012 整页页首标 ready。数字字面不得下划线。

### 4.2 Stored 形状

```ts
export type UsageBudgetLimitLiveV1 = Readonly<{
  maxCostMicros: bigint | null;
}>;

export type UsageBudgetLimitStoredRecordV1 = Readonly<{
  maxCostMicros: string | null; // 字符串恰好 /^(0|[1-9][0-9]{0,19})$/，或 JSON null
}>;
```

根闭集恰好一键 `maxCostMicros`。缺键 / extra / accessor / 非 `Object.prototype` / 显式 undefined 拒绝。普通对象 closed-copy：plain / own-enumerable / 无 extra / 无 accessor。未知必须写 JSON `null`，不得省略键冒充 unknown。

### 4.3 Decimal 与 round-trip

本文件字面复制（禁止改 `usage.ts` 去导出）：

```ts
const CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/;
const MAX_MICROS = 99999999999999999999n; // 10^20-1；二十个 9；不得写 underscore
```

禁止 `+`、前导 0（`"0"` 除外）、符号、小数点、exponent、空白、空串、21 位。禁止 float / `Number()` / JSON bigint。

**encode（活 domain → stored）：**

1. closed-copy 一键。失败 = `MODEL_INPUT_INVALID`。
2. known：`maxCostMicros` 必须是 **bigint**（number / string 不收）。`0n..MAX_MICROS`。`s = maxCostMicros.toString()`；`s` 必须匹配 `CANONICAL_DECIMAL`。
3. unknown：`maxCostMicros` 必须是 **`null`**。stored 写 JSON `null`，不写 `"null"` / `"0"`。
4. 同一输入 encode 两次：frozen；`maxCostMicros` `===`。

encoded known 的 decimal 必须与 013-C grammar 同形。不得发明第二套十进制。

**decode（durable stored → domain）：**

1. closed-copy stored。非对象 / extra / 缺键 / accessor = `STORAGE_CORRUPT`。
2. known：`maxCostMicros` 必须是 **string** 且匹配 `CANONICAL_DECIMAL`。`n = BigInt(s)`；若 `n.toString() !== s` 或 `n > MAX_MICROS` 或 `n < 0n` = `STORAGE_CORRUPT`。bigint / number / float 出现在该槽 = `STORAGE_CORRUPT`（bigint live graph）。
3. unknown：`maxCostMicros` 必须是 **`null`**。字符串 `"0"` / `0` / `0n` = `STORAGE_CORRUPT`。
4. 前导 0、`+`/`-`、`.`、`e`/`E`、空白、空串、21 位 = `STORAGE_CORRUPT`。不得 normalize 后再接受。
5. 成功后重建 bigint 或保留 `null`、deep-freeze。`encode(decode(canonicalStored)).maxCostMicros === stored.maxCostMicros`。

禁止：decode 失败写成 `MODEL_INPUT_INVALID`；encode 失败写成 `STORAGE_CORRUPT`。这是本刀可独立观察的分界。禁止静默把 `"01"` 收成 `1n`。禁止 unknown→0。

### 4.4 Domain error

从 `./usage.js` import `createUsageDomainError`。`name` 仍 `"ModelDomainError"`。`message` = code。retry 恒 `"never"`。

| code | recovery |
|---|---|
| `MODEL_INPUT_INVALID` | `fix_input` |
| `STORAGE_CORRUPT` | `manual_storage_repair` |

不得复制第二套 factory，不得 import `createRuntimeHostError`，不得发明 `USAGE_STORAGE_CORRUPT` / `USAGE_BUDGET_LEDGER_CORRUPT`，不得在本刀映射 `RECONCILIATION_REQUIRED`。

## 5. Contract

### CTR-ITEM-03-057

**Surface：** `packages/sdk/src/model/domain/usage-budget-codec.ts#encodeUsageBudgetLimitStoredRecordV1`、`#decodeUsageBudgetLimitStoredRecordV1`。无 public export。无 Port。

**输入 / 输出：** 活 `{ maxCostMicros: bigint | null }` → frozen `{ maxCostMicros: string | null }`；durable stored → frozen live（known 重建 bigint）。unknown 恒 `null`。

**稳定错误：** encode 形状非法 = `MODEL_INPUT_INVALID`。decode 畸形/非 canonical = `STORAGE_CORRUPT`。cost/limit unknown 不是错误。

**Mock / 消费方：** focused `FX-ITEM-03-049`。013-C 回归。后继 017 ledger stored envelope。无 Host 声称。不得当 ledger / reserve / settle 已通。

**版本：** `1`。改 decimal grammar、unknown=`null`、错误分界、把 ledger / settle / 017 整页标 ready 为 breaking。

## 6. 行为与边界

N/A：Operation 变迁、network、secret、Host Clock/Store、CAS、crash replay、reserve/settle。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path/owner。unknown 的 `maxCostMicros` 必须 `null`。无 durable 状态，故无 crash 窗口；decode 拒绝即本切片的恢复边界（不 rewrite stored）。并发：纯函数。

## 7. 验收

`usage-budget-codec-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-049",contractVersion:1,cases:[...]}`。JSON 用十进制字符串表示 known amount；测试在 encode 前把合法 known 转 bigint。独立 oracle：`CANONICAL_DECIMAL` + `BigInt(s).toString()`，禁止 import candidate helper 生成 expected。至少：

| id | 路径 | expected |
|---|---|---|
| `known-zero` | encode→decode→encode | `"0"` ↔ `0n`；再 encode 字符串相同 |
| `known-canonical` | round-trip | `"123"` |
| `known-max` | round-trip | 20 个 `9` |
| `unknown-null` | round-trip | `maxCostMicros===null`；JSON 含 `"maxCostMicros":null`，不含 `"maxCostMicros":"0"` |
| `leading-zero` | decode `"01"` | `STORAGE_CORRUPT` |
| `signed-plus` | decode `"+1"` | `STORAGE_CORRUPT` |
| `decimal-point` | decode `"1.0"` | `STORAGE_CORRUPT` |
| `exponent` | decode `"1e2"` | `STORAGE_CORRUPT` |
| `twenty-one-digits` | decode 21 位 | `STORAGE_CORRUPT` |
| `bigint-live` | decode amount=bigint | `STORAGE_CORRUPT` |
| `unknown-with-zero-string` | decode unknown+`"0"` | `STORAGE_CORRUPT` |
| `encode-extra-key` | encode extra | `MODEL_INPUT_INVALID` |

另证（不必进 JSON）：decode extra-key = `STORAGE_CORRUPT`；encode/decode 根 accessor（getter descriptor）分别为 `MODEL_INPUT_INVALID` / `STORAGE_CORRUPT`；Proxy `get` trap 计数=0；unknown 的 `0` number / `0n` = `STORAGE_CORRUPT`；encode 活 string/number amount = `MODEL_INPUT_INVALID`；signed-minus decode `"-1"` = `STORAGE_CORRUPT`。源码必须含 `encodeUsageBudgetLimitStoredRecordV1` 与 `decodeUsageBudgetLimitStoredRecordV1`，以及字面 `/^(0|[1-9][0-9]{0,19})$/` 与 `99999999999999999999n`。必须 `import { createUsageDomainError } from "./usage.js"`。不得含 `appendOnce` / `AtomicStore` / `settleAttempt` / `reserveEffective` / `HMAC` / `queryDigest` / `new Date`。不得改 `usage.ts`。fixture 不得匹配 `authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|/Users/`。数字字面不得下划线。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-budget-codec.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage-budget-codec.ts packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-budget-codec.test.ts
git diff --check -- packages/sdk/src/model/domain/usage-budget-codec.ts packages/sdk/test/fixtures/item-03/usage-budget-codec-v1.json packages/sdk/test/item-03/usage-budget-codec.test.ts
node scripts/check-architecture.mjs --verify-only
```

013-C focused 回归只证明未改 `usage.ts` grammar。不得把 013-C 测试改成消费本刀。

### Definition of Done

- [x] 仅 Domain encode/decode；I/O=0
- [x] known decimal round-trip；unknown `null`；畸形 stored = `STORAGE_CORRUPT`；extra-key / accessor 分界与 013-C 相同
- [x] Store / ledger / reserve / settle / Model Admin / Clock 调用次数=0
- [x] 未改 `usage.ts`；017 / 013 / 010 / 012 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

无 durable 状态。需要 ledger Port、reserve/settle、完整 `UsageBudgetStoredV1`、token/空limits/total 校验、改 `usage.ts`、或把 017 / 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。017 / 013 / 010 / 012 整页仍 blocked。
2. 新建 `usage-budget-codec.ts`：字面复制 013-C grammar + encode/decode + `FX-ITEM-03-049` + focused。不改 `usage.ts`。
3. 跑 §7。不得改 roadmap。不得 commit。
4. 不得实现 ledger / reserve / settle / Model Admin。不得把 017 整页标 ready。
