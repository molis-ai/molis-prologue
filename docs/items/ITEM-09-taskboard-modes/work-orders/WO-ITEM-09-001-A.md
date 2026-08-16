# WO-ITEM-09-001-A Board failure policy domain（三字面，无 DAG / journal）

> 本页是 ACT-ITEM-09-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-09-010、以及合同 `DependencyFailurePolicy` 与 `FAILURE_POLICY_INVALID`。不得从 001 整页 DAG cycle、node 边表或 Exit Plan 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-001` 切片 `09-001-A` / `CTR-ITEM-09-010` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `classifyBoardFailurePolicyV1`：闭集 `{ failurePolicy }`。**不覆盖** DAG、node 边、journal、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-09-001 与 §3 三字面 |
| 直接后继 | 001 整页仍 blocked。不得把 09-001 / 10-002 / 08-004 / 18-001 / 21-001-A 标 ready |
| 迁移分类 | `全新实现` policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `DependencyFailurePolicy` 三字面 + `FAILURE_POLICY_INVALID` | **closed** |
| `02` 001 整页 DAG cycle / readiness | **out of scope** |
| `03` node 边表 / Exit Plan / Goal | **out of scope** |
| `04` 10-002 / 08-004 / 09-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 DAG / node 边 / journal。不得把 001 / 10-002 / 08-004 整页标 ready。缺失或未知字面一律 `FAILURE_POLICY_INVALID`，不猜默认策略。

## 1. 功能与目标

给 Board 一条同步 Domain 分类：closed `{ failurePolicy }` → 冻结字面量或稳定错误。不跑 DAG，不算 digest，不读 Date。

合同已写死：

- `failurePolicy ∈ fail-dependents | cancel-dependents | block-dependents`
- 缺失不是默认猜测，返回 `FAILURE_POLICY_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `nodes` / `dependencies` → `FAILURE_POLICY_INVALID`。

成功 `{ status:"ok", value:{ failurePolicy } }`，递归 freeze。

### 1.1 非目标

DAG cycle / readiness；node start/complete/fail；Exit Plan；Goal；list `limit 1..500`；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-09-001 已命名 `FAILURE_POLICY_INVALID`。§3：每个 Plan snapshot 必填一个 `DependencyFailurePolicy`。本刀只分类字面量，不应用 fail/cancel/block 传播。

## 3. 架构位置与调用链

```text
classifyBoardFailurePolicyV1({ failurePolicy })
→ decode 闭集
→ 三字面
→ frozen { failurePolicy } 或 FAILURE_POLICY_INVALID
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

合同 types `DependencyFailurePolicy`；CTR-ITEM-09-001；§3 缺失=invalid。禁止发明 `BOARD_POLICY_INVALID`。禁止占用 `FX-ITEM-09-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001-A.md
packages/sdk/src/taskboard/domain/failure-policy.ts
packages/sdk/test/fixtures/item-09/failure-policy.v1.json
packages/sdk/test/item-09/p0/failure-policy.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`failurePolicy`。

## 5. Contract

### CTR-ITEM-09-010

**Surface：** `packages/sdk/src/taskboard/domain/failure-policy.ts#classifyBoardFailurePolicyV1`。无 public export。

**输入 / 输出：** closed `{ failurePolicy }` → frozen `{ failurePolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `FAILURE_POLICY_INVALID`。本切片不发 `BOARD_CYCLE` / `DEPENDENCY_INVALID` / `NODE_TRANSITION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-009`。后继 001 DAG reducer。Memory ≠ Host。

**版本：** `1`。把 DAG/node 边/001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、DAG。无 `Date`。

## 7. 验收

`failure-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-009",contractVersion:1,cases:[...]}`。至少：三字面各合法一案、缺字段非法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/failure-policy.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/failure-policy.ts packages/sdk/test/fixtures/item-09/failure-policy.v1.json packages/sdk/test/item-09/p0/failure-policy.test.ts
```

DoD：仅本切片；DAG=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 DAG / node 边 / fingerprint，或把 09-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
