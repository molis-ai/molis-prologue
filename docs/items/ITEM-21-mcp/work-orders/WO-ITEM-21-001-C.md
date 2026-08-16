# WO-ITEM-21-001-C MCP connection transition domain（9 边，无 transport）

> 本页是 ACT-ITEM-21-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-21-015、以及 CTR-ITEM-21-011/013 的五态与边表。不得从 001-A 整页 snapshot、001-B Resource/Prompt 或 004 transport 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-C` / `CTR-ITEM-21-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMcpConnectionTransitionV1`：闭集 9 边。**不覆盖** fingerprint、transport、attachment |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-21-011/013 |
| 直接后继 | 001-A / 001-B 整页仍 blocked。不得把 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` 边分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-21-013 边表 | **closed** |
| `02` 001-A snapshot identity / limits | **out of scope** |
| `03` transport / attachment fingerprint | **out of scope** |
| `04` 10-002 / 12-005 / 13-004 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 19/19；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 transport / fingerprint / attachment。不得把 001-A / 001-B / 10-002 / 12-005 / 13-004 / 08-004 标 ready。非法 `{ from, to }` 一律 `MCP_INVALID_CONFIG`，不发明 `MCP_INVALID_TRANSITION`。

## 1. 功能与目标

给 MCP 连接一条同步 Domain 分类：closed `{ from, to }` → 冻结边或稳定错误。不调 transport，不算 digest。

`from` / `to` ∈ `configured|connecting|ready|degraded|closed`。

仅这 9 边成功：

1. `configured → connecting`
2. `connecting → ready`
3. `connecting → degraded`
4. `connecting → closed`
5. `ready → degraded`
6. `degraded → ready`
7. `configured → closed`
8. `ready → closed`
9. `degraded → closed`

`closed` 终态：`closed → *` 非法。同态、`configured → ready|degraded`、`ready|degraded → connecting` 非法。

### 1.1 非目标

config lifecycle；idempotency fingerprint；transport；001-A snapshot；001-B Resources/Prompts；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-21-013：连接只允许 `configured→connecting→ready|degraded|closed`、`ready↔degraded`、任意非 closed→closed；closed terminal。fingerprint 只属于 create/update/delete/enable/disable/refresh，不进本刀。

## 3. 架构位置与调用链

```text
classifyMcpConnectionTransitionV1({ from, to })
→ decode 闭集
→ 9 边表
→ frozen { from, to } 或 MCP_INVALID_CONFIG
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

CTR-ITEM-21-011 五态；CTR-ITEM-21-013 边表；CTR-ITEM-21-003 的 `MCP_INVALID_CONFIG`。禁止发明 `MCP_INVALID_TRANSITION`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-C.md
packages/sdk/src/mcp/domain/connection-transition.ts
packages/sdk/test/fixtures/item-21/connection-transition.v1.json
packages/sdk/test/item-21/p0/connection-transition.test.ts
```

禁止改 001-A/001-B 页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`from`、`to`。

extra-key / 缺字段 / 未知态 / 禁止键 `fingerprint` / `callback` / `execute` / `grant` / `latest` / 表外边（含同态、`closed→*`）一律 `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ from, to } }`，递归 freeze。

## 5. Contract

### CTR-ITEM-21-015

**Surface：** `packages/sdk/src/mcp/domain/connection-transition.ts#classifyMcpConnectionTransitionV1`。无 public export。

**输入 / 输出：** closed `{ from, to }` → frozen `{ from, to }` 或 `{ status:"error", code }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_INVALID_TRANSITION` / `MCP_TRANSPORT_CLOSED`。

**Mock / 消费方：** focused `FX-ITEM-21-011`。后继 004 connect。Memory ≠ Host。

**版本：** `1`。把 fingerprint / transport / 001-A 整页放进本切片，或把 10-002 / 12-005 / 13-004 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、transport。无 `Date`。

## 7. 验收

`connection-transition.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-011",contractVersion:1,cases:[...]}`。至少：configured→connecting、ready↔degraded、closed→ready 非法、同态非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/connection-transition.test.ts
git diff --check -- packages/sdk/src/mcp/domain/connection-transition.ts packages/sdk/test/fixtures/item-21/connection-transition.v1.json packages/sdk/test/item-21/p0/connection-transition.test.ts
```

DoD：仅本切片；transport=0；001-A 仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 fingerprint、transport 或把 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A 页首。
