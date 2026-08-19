# WO-ITEM-03-017-B UsageBudget limits 四槽闭集 + total 关系 + limitsStored envelope

> 本页是 ACT-ITEM-03-017 的 **017-B** 唯一开工入口。实现者只读本页、CTR-ITEM-03-058、已验收 [`017-A`](./WO-ITEM-03-017-A.md) decimal codec、017 leftover `BLOCK-03-017-13` 剩余半边。这是一份可独立观察的纯 Domain 切片：闭集 `UsageBudgetLimitsV1`（四可选键、至少一项、范围、total 关系）以及 live ↔ stored `limitsStored` envelope。**不是** `013-F`。**不是** ledger / reserve / settle。**不是** 017-A 单键 `0n↔"0"` / unknown `null`。**不得把 017 / 013 / 010 / 012 整页标 ready。** 不得改 `usage.ts` / `usage-budget-codec.ts` 产品函数体。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `044`～`049`。字母是 **`B`**。不要用 F/G/H/R。017-A §4.1「禁止新建 017-B」约束的是 017-A 实现者顺手开后继；本页领取 leftover 仍开的范围/空 limits/total/`limitsStored`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-017` 切片 `03-017-B` / `CTR-ITEM-03-058` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 24/24 + 017-A 20/20；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `validateUsageBudgetLimitsV1` / `encodeUsageBudgetLimitsStoredV1` / `decodeUsageBudgetLimitsStoredV1`。**不覆盖** ledger Port、reserve/settle、完整 `UsageBudgetStoredV1`、accountingStored、017 整页 |
| 已完成前置 | `WO-ITEM-03-017-A` `done/accepted`。017 整页仍 blocked |
| 直接后继 | 后继 017 ledger / configure 才消费本刀输出。017 / 013 / 010 / 012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 017 leftover §4.1 四槽 + 017-A cost decimal（必须调用，禁止复制 grammar）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 017-A 已冻 cost 单键 decimal + `createUsageDomainError` | **closed** |
| `02` ledger Port / reserve / settle / ITEM-06 registration | **out of scope** |
| `03` 完整 `UsageBudgetStoredV1` / accountingStored / preimage SHA | **out of scope** |
| `04` Session ownership、Tokenizer、008 pricing producer、Clock、013 persist | **out of scope** |
| `05` 017 / 013 / 010 / 012 整页 | **out of scope** |

本页关闭 `BLOCK-03-017-13` 的 **范围 / 空 limits / total 关系 / `limitsStored` envelope Domain 半边**。不关 ledger。不把 017 标 ready。`createUsageDomainError` 只接受 `MODEL_INPUT_INVALID` / `STORAGE_CORRUPT`：活对象失败用前者，durable 畸形用后者。禁止发明 `USAGE_BUDGET_INPUT_INVALID`（须改 `usage.ts`）。

## 1. 功能与目标

交付纯 Domain 三个函数。I/O=0。SHA=0。必须调用 017-A，不得重写 `/^(0|[1-9][0-9]{0,19})$/`。

- `validateUsageBudgetLimitsV1(input)`：闭集拷贝活 limits → frozen live
- `encodeUsageBudgetLimitsStoredV1(input)`：先 validate，再把 `maxCostMicros` 交给 017-A encode
- `decodeUsageBudgetLimitsStoredV1(stored)`：闭集拷贝 stored；token 仍是 number；cost 交给 017-A decode 后拒绝 `null` / `<1n`

用户结果：配置层 limits 至少一项合法上限；空对象非法；`maxTotalTokens` 不得小于已给的 input/output，input+output safe-add overflow 拒绝；stored cost 是 canonical unsigned decimal 字符串，永不 `null` / `"0"`。

### 1.1 非目标

`usage-budget-ledger.ts`；`usage-budget-service.ts`；完整 `UsageBudgetStoredV1`；AtomicStore；reserve / settle / release / preview；budgetId / scope / enabled / unknownUsagePolicy；017-A 单键 unknown=`null` 合法路径；ITEM-04 Session ownership；Tokenizer；008 pricing；Clock；06 registration；HMAC / queryDigest / list Port；把 017 / 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

017 leftover §4.1：token `1..9007199254740991`；配置层 `maxCostMicros` bigint `1..99999999999999999999n`；至少一项；unknown/extra/undefined-as-field 拒绝；`maxTotalTokens` 只指 canonical input + Provider-visible output；safe-add overflow 拒绝。017-A 只关单键 decimal，且 **配置 0 / unknown 在 017-A 合法、在本刀非法**。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。只许从 `./usage.js` import `createUsageDomainError`，从 `./usage-budget-codec.js` import 017-A 两个函数。不得改 017-A 产品。无 Host。无 Store。

## 3. 架构位置与调用链

```text
活 UsageBudgetLimitsLiveV1
→ validateUsageBudgetLimitsV1
→ encodeUsageBudgetLimitsStoredV1
   cost 槽 → encodeUsageBudgetLimitStoredRecordV1
→ UsageBudgetLimitsStoredV1
   token: number
   cost: canonical decimal string（键缺省 = 未配置，不得写 null）

durable stored
→ decodeUsageBudgetLimitsStoredV1
   cost 槽 → decodeUsageBudgetLimitStoredRecordV1
   再拒绝 null / 0n
→ frozen UsageBudgetLimitsLiveV1
```

无 public facade。无 Promise。无 `Date`。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 017 leftover §4.1 / `BLOCK-03-017-13` | 四槽、至少一项、范围、total、limitsStored | 不写 ledger / accounting |
| 017-A / CTR-057 | cost 单键 encode/decode | 不改 `usage-budget-codec.ts` |
| 013-C | `createUsageDomainError` | 不复制第二套 factory |

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/model/domain/usage-budget-limits.ts
packages/sdk/test/item-03/usage-budget-limits.test.ts
packages/sdk/test/fixtures/item-03/usage-budget-limits-v1.json
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-017-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止改 `usage.ts` / `usage-budget-codec.ts` / `usage-budget-visibility.ts` / `commit-usage.ts` / `usage-receipt-store.ts` / 008/010/012/013 产品、Store、Host、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `044`～`049`。禁止新建 `017-C` / `013-F` / `013-H` / `011-A` / `010-L`。禁止把 017 / 013 / 010 / 012 整页页首标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句，不得把 017 整页标 ready。

### 4.2 Live / stored 形状

```ts
export type UsageBudgetLimitsLiveV1 = Readonly<{
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: bigint;
}>;

export type UsageBudgetLimitsStoredV1 = Readonly<{
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: string; // 恰好 /^(0|[1-9][0-9]{0,19})$/ 且对应 1n..MAX；不得 null
}>;
```

根闭集键 ⊆ `{maxInputTokens,maxOutputTokens,maxTotalTokens,maxCostMicros}`。至少一键。缺键表示未配置，不得用 `undefined` 占槽，不得用 `null` 冒充未配置。extra / accessor / 非 `Object.prototype` / 数组 / symbol key 拒绝。普通对象 closed-copy：plain / own-enumerable data descriptor。输出冻结，键序固定为上述四槽出现顺序。

### 4.3 范围与 total 关系

```ts
const MAX_TOKEN = 9007199254740991;
const MAX_MICROS = 99999999999999999999n; // 字面复制；017-A 未导出
```

- token 三槽：typeof `number`、`Number.isInteger`、非 `-0`、`1..MAX_TOKEN`。string / bigint / float / `NaN` / `Infinity` 拒绝。
- 配置层 `maxCostMicros`：typeof `bigint`、`1n..MAX_MICROS`。`0n` / `null` / number / string 拒绝（与 017-A 单键不同）。
- 空 limits：`MODEL_INPUT_INVALID`（encode/validate）或 `STORAGE_CORRUPT`（decode）。
- 若 input 与 output 都在：`input > MAX_TOKEN - output` → overflow 拒绝。不要求 `maxTotalTokens === input+output`。
- 若 total 与 input 都在：`total < input` 拒绝。若 total 与 output 都在：`total < output` 拒绝。这是 leftover「total 只指 input+output 之和维」：总和上限不得小于任一加数上限。
- 允许 `total` 严于 `input+output`（例：input=10、output=20、total=20）。

**encode：** validate 成功后，仅当 cost 槽存在时调用 `encodeUsageBudgetLimitStoredRecordV1({ maxCostMicros })`。017-A 若返回 `null`（不可达）= `MODEL_INPUT_INVALID`。token 原样写入 number。同一输入 encode 两次：frozen 且字段 `Object.is` 相等。

**decode：** closed-copy stored。token 槽必须是合法 number（同 live 范围）。cost 槽必须是 string：先 `decodeUsageBudgetLimitStoredRecordV1({ maxCostMicros })`；其 `null` / `<1n` / 017-A 抛错 = `STORAGE_CORRUPT`。再跑同一套 total 关系，失败 = `STORAGE_CORRUPT`。禁止 decode 失败写成 `MODEL_INPUT_INVALID`。`encode(decode(canonicalStored))` 对应字段 `Object.is` 相等。

禁止静默 normalize `"01"` / `-0` / `1.0`。禁止 unknown cost limit。

### 4.4 Domain error

从 `./usage.js` import `createUsageDomainError`。`name` 仍 `"ModelDomainError"`。`message` = code。retry 恒 `"never"`。

| code | recovery | 何时 |
|---|---|---|
| `MODEL_INPUT_INVALID` | `fix_input` | validate / encode 活对象 |
| `STORAGE_CORRUPT` | `manual_storage_repair` | decode durable |

不得复制第二套 factory，不得 import `createRuntimeHostError`，不得发明 `USAGE_BUDGET_INPUT_INVALID` / `USAGE_BUDGET_LEDGER_CORRUPT`。

## 5. Contract

### CTR-ITEM-03-058

**Surface：** `packages/sdk/src/model/domain/usage-budget-limits.ts#validateUsageBudgetLimitsV1`、`#encodeUsageBudgetLimitsStoredV1`、`#decodeUsageBudgetLimitsStoredV1`。无 public export。无 Port。

**输入 / 输出：** 活四槽闭集 → frozen live；live → frozen stored（cost 为 017-A decimal）；durable stored → frozen live。至少一键。

**稳定错误：** 活形状/范围/关系 = `MODEL_INPUT_INVALID`。stored 畸形/0/null/overflow/total 关系 = `STORAGE_CORRUPT`。

**Mock / 消费方：** focused `FX-ITEM-03-050`。017-A 回归。后继 017 ledger stored envelope。无 Host 声称。不得当 ledger / reserve / settle 已通。

**版本：** `1`。改四槽闭集、范围、total 关系、cost 不得 0/null、错误分界、把 017 整页标 ready 为 breaking。

## 6. 行为与边界

N/A：Operation 变迁、network、secret、Host Clock/Store、CAS、crash replay、reserve/settle。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path/owner。无 durable 状态；decode 拒绝即本切片恢复边界（不 rewrite stored）。并发：纯函数。

## 7. 验收

`usage-budget-limits-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-050",contractVersion:1,cases:[...]}`。JSON 用十进制字符串表示 cost；测试在 encode 前把合法 cost 转 bigint。独立 oracle：token 范围字面 + 017-A grammar；禁止 import 本刀 helper 生成 expected。至少：

| id | 路径 | expected |
|---|---|---|
| `input-only-min` | round-trip | `{maxInputTokens:1}` |
| `output-only-max` | round-trip | `{maxOutputTokens:9007199254740991}` |
| `total-only` | round-trip | `{maxTotalTokens:2}` |
| `cost-only-min` | round-trip | `{maxCostMicros:"1"}` ↔ `1n` |
| `four-keys` | round-trip | input=10 output=20 total=30 cost=`"1"` |
| `total-tighter-than-sum` | round-trip | input=10 output=20 total=20 |
| `empty-limits` | encode `{}` | `MODEL_INPUT_INVALID` |
| `extra-key` | encode extra | `MODEL_INPUT_INVALID` |
| `cost-zero-live` | encode cost=`0` | `MODEL_INPUT_INVALID` |
| `token-zero` | encode input=`0` | `MODEL_INPUT_INVALID` |
| `overflow-input-output` | encode input=MAX output=1 | `MODEL_INPUT_INVALID` |
| `total-lt-input` | encode input=5 total=4 | `MODEL_INPUT_INVALID` |
| `decode-empty` | decode `{}` | `STORAGE_CORRUPT` |
| `decode-cost-zero` | decode cost=`"0"` | `STORAGE_CORRUPT` |

另证（不必进 JSON）：decode extra-key = `STORAGE_CORRUPT`；encode/decode 根 accessor 分别为 `MODEL_INPUT_INVALID` / `STORAGE_CORRUPT`；Proxy `get` trap 计数=0；undefined-as-field 拒绝；token `-0` / `1.5` / `"1"` 拒绝；live cost `null` 拒绝；decode cost `null` = `STORAGE_CORRUPT`；decode `"01"` 走 017-A = `STORAGE_CORRUPT`；total `<` output 拒绝。源码必须含三个导出名，以及 `encodeUsageBudgetLimitStoredRecordV1` 与 `decodeUsageBudgetLimitStoredRecordV1` 的 import 与调用。必须 `import { createUsageDomainError } from "./usage.js"`。不得含 `appendOnce` / `AtomicStore` / `settleAttempt` / `reserveEffective` / `HMAC` / `queryDigest` / `new Date`。不得改 `usage.ts` / `usage-budget-codec.ts`。fixture 不得匹配 `authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|/Users/`。数字字面不得下划线。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-budget-limits.test.ts packages/sdk/test/item-03/usage-budget-codec.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage-budget-limits.ts packages/sdk/src/model/domain/usage-budget-codec.ts packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-budget-limits.test.ts
git diff --check -- packages/sdk/src/model/domain/usage-budget-limits.ts packages/sdk/test/fixtures/item-03/usage-budget-limits-v1.json packages/sdk/test/item-03/usage-budget-limits.test.ts
node scripts/check-architecture.mjs --verify-only
```

017-A focused 回归只证明未改 codec 产品。不得把 017-A 测试改成消费本刀。

### Definition of Done

- [x] 仅 Domain validate/encode/decode；I/O=0
- [x] 单键与四键 round-trip；空 limits / extra / 0 cost / overflow / total<addend 分界正确
- [x] 必须调用 017-A；不改 `usage.ts` / codec 产品；017 / 013 / 010 / 012 整页仍 blocked
- [x] Store / ledger / reserve / settle / Model Admin / Clock 调用次数=0
- [x] review Blocker/P1=0

## 8. 失败与恢复

无 durable 状态。需要 ledger Port、reserve/settle、完整 `UsageBudgetStoredV1`、改 `usage.ts` / codec 产品、或把 017 / 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。017 / 013 / 010 / 012 整页仍 blocked。
2. 新建 `usage-budget-limits.ts`：闭集 + 范围 + total + 调用 017-A + `FX-ITEM-03-050` + focused。不改 `usage.ts` / codec。
3. 跑 §7。不得把 017 整页标 ready。不得 commit。
4. 不得实现 ledger / reserve / settle / Model Admin。
