# WO-ITEM-03-013-C Usage cost stored-record decimal codec Domain

> 本页是 ACT-ITEM-03-013 的 **013-C** 唯一开工入口。实现者只读本页、CTR-ITEM-03-053、已验收 [`013-A`](./WO-ITEM-03-013-A.md) `UsageCostV1`、013 §4.2 stored record 段。这是一份可独立观察的纯 Domain 切片：活 `UsageCostV1`（bigint）↔ stored record（canonical unsigned decimal string / unknown `null`）；round-trip 不等或畸形 stored = `STORAGE_CORRUPT`。**不得把 013 / 010 / 012 整页标 ready。** 不得写 repository / AtomicStore / `appendOnce` / terminal CAS / Clock。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `022` / `035`～`044`。字母是 **`C`**。不要用 G/H/R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-C` / `CTR-ITEM-03-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 18/18 + 013-A 12/12 + 013-B 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `encodeUsageCostStoredRecordV1` / `decodeUsageCostStoredRecordV1`。**不覆盖** repository、AtomicStore、terminal CAS、Clock、013 整页 |
| 已完成前置 | `WO-ITEM-03-013-A` / `WO-ITEM-03-013-B` `done/accepted` |
| 直接后继 | [`WO-ITEM-03-013-D`](./WO-ITEM-03-013-D.md) persist/get Application（`ready/done`，待独立评审）。terminal CAS / Clock / 008 pricing 仍 leftover。013 / 010 / 012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 013 §4.2 stored decimal grammar + 013-A `UsageCostV1`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-A `UsageCostV1` 七槽 + 013 §4.2 decimal grammar | **closed** |
| `02` AtomicStore / `appendOnce` / 第五文件 Port | **out of scope** |
| `03` terminal CAS / `usageReceiptRefs` / Clock proof / 008 producer / Tokenizer | **out of scope** |
| `04` 013 / 010 / 012 整页 | **out of scope** |

本页关闭 013 的 **cost stored-record decimal Domain 半边**。不把 013 标 ready。013-B 私有 `canonicalDecimal` 只服务 digest FRAME，本刀不是给它包一层：decode 面对 durable 字符串，失败码是 `STORAGE_CORRUPT`。

## 1. 功能与目标

交付纯 Domain 一对函数。I/O=0。SHA=0。

- `encodeUsageCostStoredRecordV1(cost)`：闭集拷贝活 `UsageCostV1` → frozen `UsageCostStoredRecordV1`
- `decodeUsageCostStoredRecordV1(stored)`：闭集拷贝 stored → frozen `UsageCostV1`（estimated 重建 bigint）

用户结果：estimated `amountMicros` 以 canonical unsigned decimal 进出 AtomicStore live graph；unknown 的 `amountMicros` 恒 JSON `null`，绝不写成 `"0"` / `0` / `0n`。同一合法 cost encode 两次，stored 字段（含 decimal 字符串）逐字节相同；decode 后再 encode 不得改写该字符串。

### 1.1 非目标

`commit-usage.ts`；`usage-repository.ts`；AtomicStore；`appendOnce`；完整 receipt stored envelope；ITEM-04 `settleAttempt`；Clock；current Model；Tokenizer；HMAC / queryDigest / list Port；`RECONCILIATION_REQUIRED` 整页；public Usage API；把 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

013 整页仍被 terminal/repository 循环挡住。013-A 已收口 cost；013-B 已收口 identity / `receiptDigest`。`BLOCK-03-013-10` 要求 domain 保持 bigint，stored 只用 `0|[1-9][0-9]{0,19}`，unknown 为 null，round-trip 不等 = `STORAGE_CORRUPT`。CTR-ITEM-02-003 live graph 不能持有 bigint。

013-B `canonicalDecimal` 对越界抛 `MODEL_INPUT_INVALID`，且从不读 stored 字符串。本刀若只 re-export 该 helper，则不能独立观察 durable 畸形。因此必须有 encode（活对象）/ decode（durable 事实）两条路径。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。不得 import Host / `createRuntimeHostError`。无 Store。不得改 013-A half-up、013-B identity tag。

## 3. 架构位置与调用链

```text
活 UsageCostV1
→ encodeUsageCostStoredRecordV1
→ UsageCostStoredRecordV1（estimated.amountMicros: decimal string；unknown.amountMicros: null）

durable stored
→ decodeUsageCostStoredRecordV1
→ frozen UsageCostV1（estimated.amountMicros: bigint；unknown.amountMicros: null）
```

后继 repository 才把 stored 写入 AtomicStore。本刀调用链止于 Domain。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 013-A / CTR-017 | `UsageCostV1` 形状、reason 闭集、`0..10^20-1` | 不重算 cost |
| 013 §4.2 | unsigned decimal grammar | 不写 Store |
| 013-B | `canonicalDecimal(bigint)` 同形 | 不改 FRAME |

## 4. 技术逻辑

### 4.1 允许修改

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-B.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-C.md
packages/sdk/src/model/domain/usage.ts
packages/sdk/test/fixtures/item-03/usage-cost-stored-record-v1.json
packages/sdk/test/item-03/usage-cost-stored-record.test.ts
```

禁止改 008/010/012 产品、Store、Host、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `022` / `035`～`044`。禁止新建 `013-D` / `013-G` / `013-H` / `013-R` / `007-PUBLIC` / `010-L` / `012-K` / `011-A` / `27-009-E`。禁止把 013 / 010 / 012 整页页首标 ready。禁止接线 execute → planted resolver。

### 4.2 Stored 形状

```ts
export type UsageCostStoredRecordV1 = Readonly<
  | {
      status: "estimated";
      currency: "USD";
      amountMicros: string; // 恰好 /^(0|[1-9][0-9]{0,19})$/
      priceVersion: string;
      pricingSnapshotDigest: `sha256:${string}`;
      calculationRuleVersion: "usage-cost-usd-micros-half-up-v1";
    }
  | {
      status: "unknown";
      amountMicros: null;
      reasonCode: UsageCostUnknownReason;
    }
>;
```

键集与 013-A `UsageCostV1` 相同。唯一差别：estimated `amountMicros` 是十进制字符串，不是 bigint。

普通对象 closed-copy：plain / own-enumerable / `Object.prototype` / 无 extra / 无 accessor / 无显式 undefined。`priceVersion` 沿 013-A `1..64` safe token。digest `sha256:`+64 小写 hex。unknown `reasonCode` 闭集四字面。

### 4.3 Decimal 与 round-trip

`CANONICAL_DECIMAL = /^(0|[1-9][0-9]{0,19})$/`。上界即 `MAX_MICROS = 10^20-1`（20 个 9）。禁止 `+`、前导 0（`"0"` 除外）、符号、小数点、exponent、空白、空串、21 位。禁止 float / `Number()` / JSON bigint。

**encode（活 domain → stored）：**

1. closed-copy `UsageCostV1`。失败 = `MODEL_INPUT_INVALID`。
2. estimated：`amountMicros` 必须是 **bigint**（number / string 不收）。`0n..MAX_MICROS`。`s = amountMicros.toString()`；`s` 必须匹配 `CANONICAL_DECIMAL`。其余槽原样拷贝。
3. unknown：`amountMicros` 必须是 **`null`**。`reasonCode` 闭集。stored 写 JSON `null`，不写 `"null"` / `"0"`。
4. 关系漂移（estimated+null、unknown+bigint/`"0"`、estimated 带 reasonCode、unknown 带 currency）= `MODEL_INPUT_INVALID`。
5. 同一输入 encode 两次：frozen；`amountMicros` 字符串 `===`；其余字段 `===`。

encoded estimated 的 decimal 必须与 013-B `canonicalDecimal(bigint)` 同形，以便后继把 stored string 写入 FRAME 仍一致。不得发明第二套十进制。

**decode（durable stored → domain）：**

1. closed-copy stored。非对象 / extra / 缺键 / accessor = `STORAGE_CORRUPT`。
2. estimated：`amountMicros` 必须是 **string** 且匹配 `CANONICAL_DECIMAL`。`n = BigInt(s)`；若 `n.toString() !== s` 或 `n > MAX_MICROS` = `STORAGE_CORRUPT`。bigint / number / float 出现在该槽 = `STORAGE_CORRUPT`（bigint live graph）。
3. unknown：`amountMicros` 必须是 **`null`**。字符串 `"0"` / `0` / `0n` = `STORAGE_CORRUPT`。
4. 前导 0、`+`/`-`、`.`、`e`/`E`、空白、空串、21 位 = `STORAGE_CORRUPT`。不得 normalize 后再接受。
5. 关系漂移 / 非法 digest / 非法 reason / 非法 `calculationRuleVersion` = `STORAGE_CORRUPT`。
6. 成功后重建 bigint、deep-freeze。`encode(decode(canonicalStored)).amountMicros === stored.amountMicros`。

禁止：decode 失败写成 `MODEL_INPUT_INVALID`；encode 失败写成 `STORAGE_CORRUPT`。这是本刀可独立观察的分界。禁止静默把 `"01"` 收成 `1n`。禁止 unknown→0。

### 4.4 Domain error

`usage.ts` 现仅 `MODEL_INPUT_INVALID`。本刀把 `UsageDomainErrorCode` 扩为 `"MODEL_INPUT_INVALID" | "STORAGE_CORRUPT"`。`name` 仍 `"ModelDomainError"`。`message` = code。retry 恒 `"never"`。

| code | recovery |
|---|---|
| `MODEL_INPUT_INVALID` | `fix_input` |
| `STORAGE_CORRUPT` | `manual_storage_repair` |

`createUsageDomainError` 按 code 分支；缺省仍 `MODEL_INPUT_INVALID`，以保住 013-A/B。不得 import `createRuntimeHostError`，不得发明 `USAGE_STORAGE_CORRUPT`，不得在本刀映射 `RECONCILIATION_REQUIRED`。

## 5. Contract

### CTR-ITEM-03-053

**Surface：** `packages/sdk/src/model/domain/usage.ts#encodeUsageCostStoredRecordV1`、`#decodeUsageCostStoredRecordV1`。无 public export。无 Port。

**输入 / 输出：** 活 `UsageCostV1` → frozen `UsageCostStoredRecordV1`；durable stored → frozen `UsageCostV1`。

**稳定错误：** encode 形状/关系非法 = `MODEL_INPUT_INVALID`。decode 畸形/非 canonical/关系漂移 = `STORAGE_CORRUPT`。cost unknown 不是错误。

**Mock / 消费方：** focused `FX-ITEM-03-045`。013-A / 013-B 回归。后继 013 repository。无 Host 声称。不得当 ledger / settle 已通。

**版本：** schema `1`。改 decimal grammar、unknown=`null`、错误分界、把 Store / settle / 013 整页标 ready 为 breaking。

## 6. 行为与边界

N/A：Operation 变迁、network、secret、Host Clock/Store、CAS、crash replay。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path/owner。unknown 的 `amountMicros` 必须 `null`。无 durable 状态，故无 crash 窗口；decode 拒绝即本切片的恢复边界（不 rewrite stored）。

## 7. 验收

`usage-cost-stored-record-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-045",contractVersion:1,cases:[...]}`。JSON 用十进制字符串表示 amount；测试在 encode 前把合法 estimated 转 bigint。独立 oracle：`CANONICAL_DECIMAL` + `BigInt(s).toString()`，禁止 import candidate helper 生成 expected。至少：

| id | 路径 | expected |
|---|---|---|
| `estimated-zero` | encode→decode→encode | `"0"` ↔ `0n`；再 encode 字符串相同 |
| `estimated-canonical` | round-trip | `"123"` |
| `estimated-max` | round-trip | 20 个 `9` |
| `unknown-null` | round-trip | `amountMicros===null`；reason 保留 |
| `leading-zero` | decode `"01"` | `STORAGE_CORRUPT` |
| `signed-plus` | decode `"+1"` | `STORAGE_CORRUPT` |
| `decimal-point` | decode `"1.0"` | `STORAGE_CORRUPT` |
| `exponent` | decode `"1e2"` | `STORAGE_CORRUPT` |
| `twenty-one-digits` | decode 21 位 | `STORAGE_CORRUPT` |
| `bigint-live` | decode amount=bigint | `STORAGE_CORRUPT` |
| `unknown-with-zero-string` | decode unknown+`"0"` | `STORAGE_CORRUPT` |
| `encode-extra-key` | encode extra | `MODEL_INPUT_INVALID` |

另证：`encodeUsageCostStoredRecordV1(prepareUsageCostV1(priced))` 成功且 round-trip。源码必须含 `encodeUsageCostStoredRecordV1` 与 `decodeUsageCostStoredRecordV1`。不得含 `appendOnce` / `AtomicStore` / `settleAttempt` / `HMAC` / `queryDigest` / `new Date`。不得改 013-A 公式或 013-B tag。fixture 不得匹配 `authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|/Users/`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-domain.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts
git diff --check -- packages/sdk/src/model/domain/usage.ts packages/sdk/test/fixtures/item-03/usage-cost-stored-record-v1.json packages/sdk/test/item-03/usage-cost-stored-record.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain encode/decode；I/O=0
- [x] estimated decimal round-trip；unknown `null`；畸形 stored = `STORAGE_CORRUPT`
- [x] Store / settle / Model Admin / Clock 调用次数=0
- [x] 013 / 010 / 012 整页仍 blocked
- [x] review Blocker/P1=0

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 18/18；013-A 回归 12/12；013-B 回归 13/13；合计 43/43；isolated tsc 0；`ARCHITECTURE_VALID`。013 / 010 / 012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

无 durable 状态。需要 `appendOnce`、AtomicStore、settle、完整 receipt envelope、Clock proof，或把 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。013 / 010 / 012 整页仍 blocked。
2. 在 `usage.ts` 增加 encode/decode + `STORAGE_CORRUPT` Domain 码 + `FX-ITEM-03-045` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
4. 不得实现 Store / settle / Model Admin。不得把 013 整页标 ready。

**已完成。** 不得实现 Store / settle / Model Admin。不得把 013 整页标 ready。
