# WO-ITEM-09-001-B Board query limit domain（1..500，无 cursor / DAG）

> 本页是 ACT-ITEM-09-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-09-011、以及 CTR-ITEM-09-002 的 `limit 1..500` / `LIMIT_INVALID`。不得从 001 整页 DAG、001-A policy、002 service 或 `afterCursor` 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-001` 切片 `09-001-B` / `CTR-ITEM-09-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `validateBoardQueryLimitV1`：闭集 `{ limit }`。**不覆盖** afterCursor、DAG、node 边、subscribe |
| 已完成前置 | `WO-ITEM-09-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 001 / 002 整页仍 blocked。不得把 09-001 / 09-002 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` limit 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-09-002 `limit 1..500` + `LIMIT_INVALID` | **closed** |
| `02` afterCursor / event subscribe | **out of scope** |
| `03` DAG / node 边 | **out of scope** |
| `04` 10-002 / 08-004 / 09-001 / 09-002 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 / 002 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 afterCursor / DAG / node 边。不得把 001 / 002 / 10-002 / 08-004 整页标 ready。`limit=0` / `501` / `-0` 一律 `LIMIT_INVALID`。

## 1. 功能与目标

给 Board list/query 一条同步 Domain 校验：closed `{ limit }` → 冻结 `limit` 或稳定错误。不读 `afterCursor`，不算 digest，不读 Date。

合同已写死：`limit 1..500`，错误 `LIMIT_INVALID`。`ListBoardNodesInput` 有 `limit: number`。

- `limit` 必须是整数、finite、非 `-0`
- 合法区间 `1..500`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `afterCursor` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `nodes` / `failurePolicy` → `LIMIT_INVALID`
- 本刀不发 `CURSOR_INVALID` / `FAILURE_POLICY_INVALID` / `BOARD_CYCLE`

成功 `{ status:"ok", value:{ limit } }`，递归 freeze。

### 1.1 非目标

afterCursor codec；subscribe；DAG；node 边；failure policy 传播；002 service；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-09-002 已命名 `LIMIT_INVALID` 与 `1..500`。`CURSOR_INVALID` 只属于 cursor。整数规则沿用已验收 Domain。本刀不调用 001-A。

## 3. 架构位置与调用链

```text
validateBoardQueryLimitV1({ limit })
→ decode 闭集
→ 1..500
→ frozen { limit } 或 LIMIT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import failure-policy。

### 3.1 只读 accepted source

CTR-ITEM-09-002。禁止发明 `BOARD_LIMIT_INVALID`。禁止占用 `FX-ITEM-09-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001-A.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-001-B.md
packages/sdk/src/taskboard/domain/query-limit.ts
packages/sdk/test/fixtures/item-09/query-limit.v1.json
packages/sdk/test/item-09/p0/query-limit.test.ts
```

禁止改 001 / 002 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`limit`。

## 5. Contract

### CTR-ITEM-09-011

**Surface：** `packages/sdk/src/taskboard/domain/query-limit.ts#validateBoardQueryLimitV1`。无 public export。

**输入 / 输出：** closed `{ limit }` → frozen `{ limit }` 或 `{ status:"error", code }`。

**稳定错误：** `LIMIT_INVALID`。本切片不发 `CURSOR_INVALID` / `FAILURE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-010`。后继 002 listNodes。Memory ≠ Host。

**版本：** `1`。把 afterCursor / DAG / 001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、cursor。无 `Date`。

## 7. 验收

`query-limit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-010",contractVersion:1,cases:[...]}`。至少：`limit=1` 合法、`limit=500` 合法、`limit=501` 非法、extra-key。`-0` 因 JSON 无法表达，放 focused test。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/query-limit.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/query-limit.ts packages/sdk/test/fixtures/item-09/query-limit.v1.json packages/sdk/test/item-09/p0/query-limit.test.ts
```

DoD：仅本切片；cursor/DAG=0；001 / 002 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 afterCursor / DAG / node 边，或把 09-001 / 09-002 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 002 页首。
