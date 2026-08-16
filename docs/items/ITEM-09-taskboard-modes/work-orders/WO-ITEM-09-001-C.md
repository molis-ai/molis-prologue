# WO-ITEM-09-001-C P0 execution mode domain（plan|build，无 resolver / fingerprint）

> 本页是 ACT-ITEM-09-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-09-012、以及合同 `ExecutionMode` 与 L226 的 unknown discriminant。不得从 001 整页 DAG、001-A/B、004 resolver 或 P1 ask/debug profile 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-001` 切片 `09-001-C` / `CTR-ITEM-09-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `classifyP0ExecutionModeV1`：闭集 `{ mode }`。**不覆盖** Host/Policy 求交、Exit Plan、ask/debug profile |
| 已完成前置 | `WO-ITEM-09-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 / 004 整页仍 blocked。不得把 09-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` mode 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `ExecutionMode = plan\|build` + L226 unknown deny | **closed**（本页收窄到 `MODE_UNAVAILABLE`） |
| `02` Host/Policy ceiling / profileDigest | **out of scope** |
| `03` Exit Plan / ITEM-10 Pending | **out of scope** |
| `04` 10-002 / 08-004 / 09-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 9/9；001-B 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host/Policy 求交 / Exit Plan / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`ask` / `debug` 一律 `MODE_UNAVAILABLE`，不发明 `MODE_INVALID`。

## 1. 功能与目标

给 P0 Board/Run 一条同步 Domain 分类：closed `{ mode }` → 冻结 `plan|build` 或稳定错误。不读 Host/Policy，不算 digest，不读 Date。

合同已写死：

- `ExecutionMode = "plan" | "build"`
- P0 对 `ask/debug` 按 unknown discriminant 拒绝，不 fallback
- 本切片把该拒绝钉到已有码 `MODE_UNAVAILABLE`，不发明 `MODE_INVALID`

extra-key / 缺字段 / 未知字面（含 `ask` / `debug` / 空串）/ 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `hostCeilingRef` / `policyReceiptRef` → `MODE_UNAVAILABLE`。

本刀不发 `MODE_POLICY_CONFLICT` / `MODE_TRANSITION_REQUIRED`（那些要 ceiling / receipt）。

成功 `{ status:"ok", value:{ mode } }`，递归 freeze。

### 1.1 非目标

ModeProfile resolver；Host/Policy 求交；Exit Plan；P1 ask/debug allowlist；DAG；001-A/B。

## 2. 必要背景与系统边界

CTR-ITEM-09-004 已命名 `MODE_UNAVAILABLE`。L226 已要求 unknown discriminant 写前拒绝。本刀只分类字面量，不解析 capability。

## 3. 架构位置与调用链

```text
classifyP0ExecutionModeV1({ mode })
→ decode 闭集
→ plan|build
→ frozen { mode } 或 MODE_UNAVAILABLE
```

无 I/O、无 Promise、无 `Date`。不 import failure-policy / query-limit。

### 3.1 只读 accepted source

合同 `ExecutionMode`；CTR-ITEM-09-004；L226。禁止发明 `MODE_INVALID`。禁止占用 `FX-ITEM-09-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001-C.md
packages/sdk/src/taskboard/domain/execution-mode.ts
packages/sdk/test/fixtures/item-09/execution-mode.v1.json
packages/sdk/test/item-09/p0/execution-mode.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`mode`。

## 5. Contract

### CTR-ITEM-09-012

**Surface：** `packages/sdk/src/taskboard/domain/execution-mode.ts#classifyP0ExecutionModeV1`。无 public export。

**输入 / 输出：** closed `{ mode }` → frozen `{ mode }` 或 `{ status:"error", code }`。

**稳定错误：** `MODE_UNAVAILABLE`。本切片不发 `MODE_POLICY_CONFLICT` / `MODE_TRANSITION_REQUIRED` / `MODE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-011`。后继 004 resolver。Memory ≠ Host。

**版本：** `1`。把 Host/Policy fingerprint / Exit Plan / 001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、Policy。无 `Date`。

## 7. 验收

`execution-mode.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-011",contractVersion:1,cases:[...]}`。至少：`plan` 合法、`build` 合法、`ask` 非法、缺字段非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/execution-mode.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/execution-mode.ts packages/sdk/test/fixtures/item-09/execution-mode.v1.json packages/sdk/test/item-09/p0/execution-mode.test.ts
```

DoD：仅本切片；resolver/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host/Policy 求交 / Exit Plan / fingerprint，或把 09-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
