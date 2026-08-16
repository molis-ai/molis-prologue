# WO-ITEM-17-001-B Wait target-state domain（running|waiting|terminal|unavailable，无 I/O）

> 本页是 ACT-ITEM-17-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-17-020、以及 `WaitTargetSnapshot.state` 四字面。不得从 001 整页 spawn、001-A lease、wait I/O 或 cursor 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-B` / `CTR-ITEM-17-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyWaitTargetStateV1`：闭集 `{ state }`。**不覆盖** wait I/O、cursor、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 001 整页仍 blocked。不得把 17-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` wait target state 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `WaitTargetSnapshot.state = running \| waiting \| terminal \| unavailable` | **closed**（本页收窄到 `SUBAGENT_ASSIGNMENT_INVALID`） |
| `02` wait I/O / cursor / timeout | **out of scope** |
| `03` 001-A lease / 001 整页 spawn | **out of scope** |
| `04` 10-002 / 08-004 / 17-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 wait I/O / cursor / timeout。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `SUBAGENT_ASSIGNMENT_INVALID`。

## 1. 功能与目标

给 wait 目标一条同步 Domain 分类：closed `{ state }` → 冻结字面量或稳定错误。不读 Session，不算 cursor，不读 Date。

合同已写死：

- `state ∈ running | waiting | terminal | unavailable`
- 本切片把未知字面钉到已有码 `SUBAGENT_ASSIGNMENT_INVALID`，不发明 `SUBAGENT_WAIT_STATE_INVALID`
- 本切片不发 `SUBAGENT_OUTCOME_UNKNOWN`（那是 runtime reconcile 码）
- `terminal` 只表示状态结束，不代表结果正确

extra-key / 缺字段 / 未知字面 / 禁止键 `cursor` / `sessionRef` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `timeoutMs` → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ state } }`，递归 freeze。

### 1.1 非目标

wait I/O；cursor；timeout；001-A lease；public facade。

## 2. 必要背景与系统边界

`WaitTargetSnapshot.state` 已写死四字面。CTR-ITEM-17-007 已命名 `SUBAGENT_ASSIGNMENT_INVALID`。wait I/O / cursor 仍归 015 / 001 整页。

ITEM-17 独占 `packages/sdk/src/subagent/**` 与 `packages/sdk/test/item-17/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyWaitTargetStateV1({ state })
→ decode 闭集
→ running | waiting | terminal | unavailable
→ frozen { state } 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import lease-state / ITEM-04 / ITEM-08。

### 3.1 只读 accepted source

`WaitTargetSnapshot.state`；CTR-ITEM-17-007 / 015。禁止发明 `SUBAGENT_WAIT_STATE_INVALID`。禁止占用 `FX-ITEM-17-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-B.md
packages/sdk/src/subagent/domain/wait-target-state.ts
packages/sdk/test/fixtures/item-17/wait-target-state.v1.json
packages/sdk/test/item-17/p0/wait-target-state.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/09/10/04 产品文件；禁止改 001-A 产品文件。

root 闭集：`state`。

## 5. Contract

### CTR-ITEM-17-020

**Surface：** `packages/sdk/src/subagent/domain/wait-target-state.ts#classifyWaitTargetStateV1`。无 public export。

**输入 / 输出：** closed `{ state }` → frozen `{ state }` 或 `{ status:"error", code }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_OUTCOME_UNKNOWN` / `SUBAGENT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-17-014`。后继 015 wait。Memory ≠ Host。

**版本：** `1`。把 wait I/O / cursor / 001 整页放进本切片，或把 17-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、cursor。无 `Date`。

## 7. 验收

`wait-target-state.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-014",contractVersion:1,cases:[...]}`。至少：`running` 合法、`waiting` 合法、`terminal` 合法、`unavailable` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/wait-target-state.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/lease-state.test.ts
git diff --check -- packages/sdk/src/subagent/domain/wait-target-state.ts packages/sdk/test/fixtures/item-17/wait-target-state.v1.json packages/sdk/test/item-17/p0/wait-target-state.test.ts
```

DoD：仅本切片；wait I/O/cursor=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 wait I/O / cursor / timeout，或把 17-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
