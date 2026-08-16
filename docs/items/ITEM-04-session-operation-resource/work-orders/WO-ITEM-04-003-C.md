# WO-ITEM-04-003-C Attempt-state domain（7 字面，unknown 合法）

> 本页是 ACT-ITEM-04-003 的 **003-C** 唯一开工入口。实现者只读本页、CTR-ITEM-04-021、以及 `AttemptState` 7 字面。不得从 003 aggregate、转移表、fingerprint 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-003` 切片 `04-003-C` / `CTR-ITEM-04-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyAttemptStateV1`：闭集 `{ state }`。**不覆盖** aggregate、转移表、011 整页 |
| 已完成前置 | `WO-ITEM-04-003` / `003-A` / `003-B` `done/accepted`。本刀不调用它们，也不改 `attempt.ts` |
| 直接后继 | 011 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` attempt state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `AttemptState` 7 字面 | **closed**（本页收窄到 `OPERATION_INVALID`） |
| `02` aggregate / 转移表 | **out of scope**（003） |
| `03` Host / 011 整页 | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 12/12；003-B 回归 13/13；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 aggregate / 转移表 / Host。不得把 011 整页标 ready。`unknown` 合法；其余未知字面（含 `unrecognized` / `lost` / `running`）与 extra-key 只发 `OPERATION_INVALID`。

## 1. 功能与目标

给 AttemptState 一条同步 Domain 分类：closed `{ state }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `state ∈ prepared | dispatched | receiving | committed | failed | cancelled | unknown`
- **`unknown` 是合法字面**，不是“未识别输入”。003-B 的 `OperationKind` 把 `unknown` 判非法；本刀必须反过来，`unknown` **必须 ok**
- 本切片把未知字面钉到已有码 `OPERATION_INVALID`，不发明 `ATTEMPT_INVALID` / `ATTEMPT_STATE_INVALID`
- 本切片不实现 aggregate、转移表、evidence 或 terminal
- `unrecognized` / `lost` / `running` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `kind` / `digest` / `fingerprint` / `callback` / `execute` / `terminal` / `lease` / `evidenceDigest` → `OPERATION_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

输入键钉 `{ state }`，避免撞 003-B `{ kind }`。

### 1.1 非目标

003 aggregate / 转移表；003-B kind；001 session state；011 native storage；fingerprint / evidenceDigest / terminal 形状。

## 2. 必要背景与系统边界

`AttemptState` 已写死 7 字面。`isAttemptState` 只是 aggregate 字段 helper，且把 `unknown` 当合法。本刀抽出独立 classify，不改 `attempt.ts`。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyAttemptStateV1({ state })
→ decode 闭集
→ prepared|dispatched|receiving|committed|failed|cancelled|unknown
→ frozen { state } 或 OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `attempt.ts` / `operation.ts` / `operation-kind.ts` / application / Host。

### 3.1 只读 accepted source

`AttemptState`；CTR-ITEM-04-002 已命名 `OPERATION_INVALID`。禁止发明 `ATTEMPT_INVALID`。禁止占用 `FX-ITEM-04-001`～`030`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-003-C.md
packages/sdk/src/session/domain/attempt-state.ts
packages/sdk/test/fixtures/item-04/attempt-state.v1.json
packages/sdk/test/item-04/attempt-state.test.ts
```

禁止改 011 整页页首为 ready；禁止改 `attempt.ts` / `operation.ts` / 003-B 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-04-021

**Surface：** `packages/sdk/src/session/domain/attempt-state.ts#classifyAttemptStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-04-031`。后继 003 aggregate。Memory ≠ Host。

**版本：** `1`。把 aggregate / 转移表 / 011 整页放进本切片，或把 011 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 aggregate。`unknown` 必须成功。

## 7. 验收

`attempt-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-031",contractVersion:1,cases:[...]}`。至少：7 字面各合法（含 `unknown`）、未知字面非法（含 `unrecognized` / `lost`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/attempt-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-kind.test.ts
git diff --check -- packages/sdk/src/session/domain/attempt-state.ts packages/sdk/test/fixtures/item-04/attempt-state.v1.json packages/sdk/test/item-04/attempt-state.test.ts
```

DoD：仅本切片；aggregate / Host=0；`unknown` 合法；011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 aggregate / Host，或把 011 整页标 ready，或把 `unknown` 当非法时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 011 整页页首。
