# WO-ITEM-04-004-AQ settle-attempt Usage ref+digest 绑定半边

> 本页是 ACT-ITEM-04-004 的 **004-AQ** 唯一开工入口。实现者只读本页、CTR-ITEM-04-099、已验收 004 `settleAttempt` refs、013 leftover 步 4 与 [`013-E`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-E.md)。这是一份可独立观察的 **Domain** 切片：闭集 `{schemaVersion, usageReceiptRefs, usageReceiptDigests}` → 等长绑定。**不**改 `transitions.ts` 命令形，**不** import `model/**` / 013 store / `settleAttempt`，**不**查 AtomicStore 行。空+空合法。字母跳过已否决的 `004-AO`。**不得把 04-004 / 04-011 / 04-012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。** 不得新建 `011-A` / `012-K` / `013-F`。不得发明 HMAC / queryDigest FRAME / list Port。不得占用 `FX-ITEM-04-003` / `079` / `108`。字母是 **`AQ`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AQ` / `CTR-ITEM-04-099` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + operation-state 36/36；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileUsageSettleBindingV1`。**不覆盖** `settleAttempt` CAS、Attempt record 新字段、`transitions.ts` 命令形、013 persist、004 / 011 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `WO-ITEM-04-004-AP` / `WO-ITEM-03-013-E` `done/accepted`。013 leftover 否决 `013-F`；terminal owner 是 ITEM-04。04-011 leftover 否决再切 004 单 CAS **包一层**；本刀是 leftover 点名的 digest 绑定，不是包一层已有 CAS |
| 直接后继 | [`WO-ITEM-04-004-AR`](./WO-ITEM-04-004-AR.md) 已 `ready / done / accepted` 把已冻绑定接到 `settleAttempt`，并最小修订 004 Domain 命令形加 `usageReceiptDigests`。004 / 011 / 013 整页仍 blocked。不得把它们标 ready。不要冻 HMAC / Port.list / Host execute / `011-A` / `012-K` / `013-F` |
| 迁移分类 | `适配复用` 已验收 `copyExactRefArrayForDomain` + `isDomainFingerprint` + 013 leftover exact ref+digest 配对；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004 settle 已写 `usageReceiptRefs`；013-E 已 persist receipt | **closed**（前置已验收） |
| `02` `transitions.ts` settle 命令形 / Attempt `usageReceiptDigests` 字段 | **out of scope**（后继 Application 接线） |
| `03` 013 store 行是否存在 / Clock / 008 pricing / Tokenizer | **out of scope** |
| `04` 04-004 / 04-011 / 012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页 | **out of scope** |

本页关闭 013 leftover 步 4 的 **Usage ref+digest 绑定 Domain 半边**。不关 terminal CAS。不把 004 / 011 / 013 标 ready。

## 1. 功能与目标

013-E 已把 receipt 写成 Store；004 `settleAttempt` 只把 `usageReceiptRefs` 写进 Attempt，**没有** `usageReceiptDigests`。013 leftover 要求 ITEM-04 随后以 **exact ref+digest** 做 terminal CAS。本刀先冻可独立观察的 Domain 编译器：caller 已给的两数组必须等长、同序配对。不查 013 行，不算 SHA，不发明 FRAME。

选 Domain 而不是一次接到 `settleAttempt`：改命令形会碰已验收 004 Contract 与现有空数组 caller。Digest 绑定本身已可独立观察。空数组对应无 Usage 的 terminal；一对对应 013-E 已 persist 的那张 receipt。`refs[i]` 只绑 `digests[i]`。多对保持下标配对，本刀不解释非 Model 业务。

- 根闭集恰好三键：`schemaVersion, usageReceiptRefs, usageReceiptDigests`
- `schemaVersion` 恰好 `1`
- 两数组等长；长度 `0..64`（沿用已验收 ExactRef 数组上界）
- 空 refs + 空 digests **合法**
- 每个 ref：`kind` 恰好 `usage-receipt`；`revision` 恰好 `1`（013-B identity 恒 `1`）；`id` 走已验收 Domain id
- 每个 digest：`sha256:` + 64 小写 hex
- 配对按 **相同下标**；不重排；不要求 digest 互异
- extra-key / 缺字段 / accessor / 非 `Object.prototype` / 非 dense 数组 / `-0` revision / `revision≠1` / 非 sha256 / 不等长 / 重复 ref / 长度 `65` = `OPERATION_INVALID`，绑定=0
- 合法：冻结 `{ schemaVersion:1, usageReceiptRefs, usageReceiptDigests }`

禁止键：`settleAttempt` / `store` / `HMAC` / `queryDigest` / `origin` / `path` / `url` / `Date` / `list` / `execute` / `model` / `transitions`。

### 1.1 非目标

改 `transitions.ts`；改 `SettleAttemptInput`；写 Attempt `usageReceiptDigests`；调 `settleAttempt`；import `model/**` / 013 store；查 AtomicStore；HMAC / queryDigest FRAME；Host execute；把 004 / 011 / 013 整页标 ready；新建 `011-A` / `012-K` / `013-F`。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 `copyExactRefArrayForDomain(..., "usage-receipt")` 与 `isDomainFingerprint`；不得改 `attempt.ts` / `transitions.ts` / `operation-service.ts`。无 Host。无 I/O。04 只绑 caller 已给的 ref+digest；persist 事实归 013-E。本刀不是 004 CAS 再包一层。

## 3. 架构位置与调用链

```text
compileUsageSettleBindingV1({
  schemaVersion, usageReceiptRefs, usageReceiptDigests
})
→ closed-copy 三键
→ copyExactRefArrayForDomain(refs, "usage-receipt")
→ 每条 revision === 1
→ 等长 dense digest 数组，每条 isDomainFingerprint
→ frozen { schemaVersion:1, usageReceiptRefs, usageReceiptDigests }
   或 OPERATION_INVALID
```

无 public facade。无 Promise。无 `Date`。后继才接到 `settleAttempt`。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 004 Domain | `session/domain/attempt.ts` | `readClosedDataObject` / `copyExactRefArrayForDomain` / `isDomainFingerprint`；不改 |
| 013 leftover / 013-B | 文档：ref `kind=usage-receipt` `revision=1`；digest `sha256:`+64 hex | 形状；不 import `model/**` |

禁止 import `transitions.ts` / `operation-service.ts` / `model/**` / AtomicStore。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/usage-settle-binding.ts
packages/sdk/test/item-04/usage-settle-binding.test.ts
packages/sdk/test/fixtures/item-04/usage-settle-binding.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AQ.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
```

禁止改 `transitions.ts` / `attempt.ts` / `operation-service.ts` / `model/**` / 013 产品 / roadmap / `scripts/check-docs.mjs` / `docs/wyj-verify/**`。禁止占用 `FX-ITEM-04-003` / `079` / `080`～`108`。禁止新建 `011-A` / `012-K` / `013-F`。禁止把 004 / 011 / 013 整页标 ready。数字字面不得下划线。

### 4.2 API

```ts
export function compileUsageSettleBindingV1(
  input: unknown,
): UsageSettleBindingResultV1;
```

成功 `{ status:"ok", value:{ schemaVersion:1, usageReceiptRefs, usageReceiptDigests } }`。失败 `{ status:"error", code:"OPERATION_INVALID" }`。递归 freeze。error message = code。

refs 先走 `copyExactRefArrayForDomain`；helper 失败（含非数组、稀疏、accessor 下标、重复 tuple、长度大于 64、kind 不符、非法 id）→ `OPERATION_INVALID`。helper 成功后再拒绝任何 `revision !== 1`（含合法 `2`）。digest 数组同样要求 `Array.prototype`、dense 数据描述符、own keys 仅为下标 + `length`、与 refs **严格等长**。

## 5. Contract

### CTR-ITEM-04-099

**Surface：** `packages/sdk/src/session/domain/usage-settle-binding.ts#compileUsageSettleBindingV1`。无 public export。无 Port。

**输入 / 输出：** 三键闭集 → 冻结等长 `{ schemaVersion:1, usageReceiptRefs, usageReceiptDigests }`。其它 → `OPERATION_INVALID`。

**稳定错误：** 仅 `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-109`。后继 settle Application。不得当 `settleAttempt` digest CAS / 013 store 已通。

**版本：** `1`。改命令形 / 查 Store / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

## 6. 行为与边界

N/A：secret、Host、CAS、network、Clock。并发：纯函数；同输入两次逐字段相同。无 durable 状态，故无 crash replay。不读 013 行，故缺席 receipt 不是本刀错误。JSON 无 prompt/secret/path/owner。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-109",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `empty-ok` | 两空数组 → ok |
| `one-pair-ok` | 一条 `usage-receipt` rev `1` + 合法 digest → ok，顺序保持 |
| `length-mismatch` | refs 1 / digests 0 → `OPERATION_INVALID` |
| `extra-key` | 根带 `store` → `OPERATION_INVALID` |
| `kind-wrong` | `kind=attempt` → `OPERATION_INVALID` |
| `revision-not-one` | `revision=2` → `OPERATION_INVALID` |
| `digest-not-sha256` | 无前缀或大写 hex → `OPERATION_INVALID` |
| `length-65` | 65 对 → `OPERATION_INVALID` |

测试另证（不必进 JSON）：根 accessor、ref `revision=-0`、digest 下标 accessor。源码必须含 `compileUsageSettleBindingV1` 与 `copyExactRefArrayForDomain`。不得含 `settleAttempt` / `AtomicStore` / `HMAC` / `queryDigest` / `from "../../model` / `new Date`。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/usage-settle-binding.test.ts packages/sdk/test/item-04/operation-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/session/domain/usage-settle-binding.ts packages/sdk/src/session/domain/attempt.ts packages/sdk/test/item-04/usage-settle-binding.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/domain/usage-settle-binding.ts packages/sdk/test/item-04/usage-settle-binding.test.ts packages/sdk/test/fixtures/item-04/usage-settle-binding.v1.json
```

### Definition of Done

- [x] 空+空与一对合法绑定成功；不等长 / extra-key / accessor / `-0` / 非 sha256 = `OPERATION_INVALID`
- [x] 不改 `transitions.ts`；不 import `model/**` / store / `settleAttempt`
- [x] 004 / 011 / 013 整页仍 `incomplete/blocked` 或保持既有 accepted，不得把整页标 ready
- [x] review Blocker/P1=`0`

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 10/10；operation-state 36/36；isolated tsc 0；`ARCHITECTURE_VALID`。004 / 011 / 013 整页未标 ready。不改 `transitions.ts`，不接线 `settleAttempt`。

## 8. 失败与恢复

需要改 settle 命令形、查 013 行、HMAC、标 004 / 011 / 013 整页 ready，或新建 `013-F` / `011-A` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。004 / 011 / 013 整页仍 blocked。不得把它们标 ready。
