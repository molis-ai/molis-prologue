# WO-ITEM-04-003-F ProductFunction fail-preparation after-record 可 copy

> 本页是 ACT-ITEM-04-003 的 **003-F** 唯一开工入口。实现者只读本页、CTR-ITEM-04-045、已验收 003-E。不得改 `transitions.ts` / `fail-validation`，不得从 callContext、binding 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-003` 切片 `04-003-F` / `CTR-ITEM-04-045` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `copyAttemptRecordForDomain`：`failed` + failed terminal 允许无 `dispatchFingerprint`。**不覆盖** 转移表、CAS、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-003-E` `done/accepted` |
| 直接后继 | `WO-ITEM-04-004-R`。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 003-E after-record + 已有 cancelled 无 dispatch 先例；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-E fail-preparation after-record | **closed**（本页只让该 after 通过 copy） |
| `02` 003 转移表 / fail-validation | **out of scope** |
| `03` CAS / callContext / binding | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；003-E 12/12；003 state 36/36；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不改 `fail-validation`。不实现 CAS。

## 1. 功能与目标

003-E 已产出 running+prepared → failed/failed after-record。该 Attempt 从未 `markDispatched`，因此没有 `dispatchFingerprint`。现有 `copyAttemptRecordForDomain` 把 `failed` 与 `dispatched`/`committed` 绑在一起，要求必须有 dispatch，导致 after-record 无法进入 `operation.aggregate`。

本刀只改这一条已写死组合：

- `state=failed` + failed terminal：`dispatchFingerprint` 可选
- 无 failed terminal 的 `failed` 仍非法
- `dispatched` / `receiving` / `unknown` / `committed` 仍必须有 dispatch
- `cancelled` 无 dispatch 的已有先例保持不变

用户结果：

- 合法：003-E after 经 `copyOperationRecordForDomain` 得到 equal 副本
- extra-key / 无 terminal 的 failed：copy=`undefined`
- 不改 003-E 转移表 36 行 oracle

### 1.1 非目标

改 `transitions.ts`；CAS；callContext；发明 dispatch fingerprint；007 整页。

## 2. 必要背景与系统边界

ITEM-04 Domain 独占 `packages/sdk/src/session/domain/**`。本页是 fail-preparation after-record 的唯一 copy owner。

## 3. 架构位置与调用链

```text
copyAttemptRecordForDomain(failedAttempt)
→ closed decode
→ failed + failed terminal
→ dispatchFingerprint 可选
→ frozen attempt 或 undefined
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

003-E after-record；`copyAttemptRecordForDomain` 现有 failed terminal 闸；cancelled 无 dispatch。禁止占用 `FX-ITEM-04-001`～`054`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003-F.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-R.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/attempt.ts
packages/sdk/test/fixtures/item-04/preparation-fail-copy.v1.json
packages/sdk/test/item-04/preparation-fail-copy.test.ts
```

禁止改 `transitions.ts` / `fail-validation`。禁止改 007 整页页首。禁止 CAS。

禁止键：`callContext`、`binding`、`callback`、`execute`、`Date`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-045

**Surface：** `packages/sdk/src/session/domain/attempt.ts#copyAttemptRecordForDomain`。无 public facade export。

**输入 / 输出：** failed + failed terminal，dispatch 可缺 → 冻结 Attempt；否则 `undefined`。003-E after 经 `copyOperationRecordForDomain` equal。

**稳定错误：** copy 失败即 `undefined`（不发明新码）。

**Mock / 消费方：** focused `FX-ITEM-04-055`。后继 004-R CAS。

**版本：** `1`。改转移表 / 发明 dispatch digest / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。无 I/O。无 `Date`。N/A：Host secret。

## 7. 验收

`preparation-fail-copy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-055",contractVersion:1,cases:[...]}`。至少：extra-key。live：003-E after copy equal；无 terminal 的 failed 不可 copy。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-copy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-fail-transition.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-state.test.ts
git diff --check -- packages/sdk/src/session/domain/attempt.ts packages/sdk/test/fixtures/item-04/preparation-fail-copy.v1.json packages/sdk/test/item-04/preparation-fail-copy.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改转移表、发明 dispatch digest、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 放开 failed 无 dispatch + focused test。
3. 跑 §7。
