# WO-ITEM-19-001-B Memory query limit domain（1..200，无 cursor / fingerprint）

> 本页是 ACT-ITEM-19-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-19-013、以及合同 `limit: number // 1..200`。不得从 001 整页 query ranking、001-A tags、cursor fingerprint 或 content 16 KiB 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-B` / `CTR-ITEM-19-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateMemoryQueryLimitV1`：闭集 `{ limit }`。**不覆盖** cursor、ranking、tags、content |
| 已完成前置 | `WO-ITEM-19-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 001 整页仍 blocked。不得把 19-001 / 10-002 / 08-004 / 20-001 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` limit 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 list/query `limit 1..200` | **closed** |
| `02` cursor / ranking fingerprint | **out of scope** |
| `03` content 16 KiB / SafeInlineText | **out of scope** |
| `04` 10-002 / 08-004 / 19-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 cursor / ranking / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`limit=0` / `201` / `-0` 一律 `MEMORY_INVALID_INPUT`。

## 1. 功能与目标

给 Memory list/query 一条同步 Domain 校验：closed `{ limit }` → 冻结 `limit` 或稳定错误。不读 cursor，不算 digest，不读 Date。

合同已写死：`limit: number // 1..200`，以及 `list/query limit 1..200`。

- `limit` 必须是整数、finite、非 `-0`
- 合法区间 `1..200`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `cursor` / `fingerprint` / `tags` / `content` / `owner` / `callback` / `execute` / `grant` → `MEMORY_INVALID_INPUT`
- 本刀不发 `MEMORY_CURSOR_INVALID`（那是 cursor）或 `MEMORY_CONTENT_TOO_LARGE`

成功 `{ status:"ok", value:{ limit } }`，递归 freeze。

### 1.1 非目标

cursor / ranking / score；tags；content；scope；CAS；fingerprint；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-19-003 已命名 `MEMORY_INVALID_INPUT`。`MEMORY_CURSOR_INVALID` 只属于 cursor。整数规则沿用已验收 Domain。本刀不区分 list vs query vs relation list：同一 `limit` 键、同一 `1..200`。

## 3. 架构位置与调用链

```text
validateMemoryQueryLimitV1({ limit })
→ decode 闭集
→ 1..200
→ frozen { limit } 或 MEMORY_INVALID_INPUT
```

无 I/O、无 Promise、无 `Date`。不 import tags。

### 3.1 只读 accepted source

合同 `limit: number // 1..200` 与 L560/L572。禁止发明 `MEMORY_LIMIT_INVALID`。禁止占用 `FX-ITEM-19-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-A.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-B.md
packages/sdk/src/memory/domain/query-limit.ts
packages/sdk/test/fixtures/item-19/query-limit.v1.json
packages/sdk/test/item-19/p0/query-limit.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`limit`。

## 5. Contract

### CTR-ITEM-19-013

**Surface：** `packages/sdk/src/memory/domain/query-limit.ts#validateMemoryQueryLimitV1`。无 public export。

**输入 / 输出：** closed `{ limit }` → frozen `{ limit }` 或 `{ status:"error", code }`。

**稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_CURSOR_INVALID` / `MEMORY_CONTENT_TOO_LARGE`。

**Mock / 消费方：** focused `FX-ITEM-19-010`。后继 001 list/query。Memory ≠ Host。

**版本：** `1`。把 cursor/fingerprint/001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、cursor。无 `Date`。

## 7. 验收

`query-limit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-010",contractVersion:1,cases:[...]}`。至少：`limit=1` 合法、`limit=200` 合法、`limit=201` 非法、extra-key。`-0` 因 JSON 无法表达，放 focused test。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/query-limit.test.ts
git diff --check -- packages/sdk/src/memory/domain/query-limit.ts packages/sdk/test/fixtures/item-19/query-limit.v1.json packages/sdk/test/item-19/p0/query-limit.test.ts
```

DoD：仅本切片；cursor/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 cursor / ranking / fingerprint / content，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
