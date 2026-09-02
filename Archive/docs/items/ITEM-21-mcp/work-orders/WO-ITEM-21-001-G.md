# WO-ITEM-21-001-G MCP server-config limits domain（三键，无 snapshot / Host）

> 本页是 ACT-ITEM-21-001 的 **001-G** 唯一开工入口。实现者只读本页、CTR-ITEM-21-019、以及 `McpServerConfig.limits` 三键与 CTR-ITEM-21-012 数值界。**不得把 21-001-A / 001-B 整页标 ready。** 不得实现 resourceBytes / promptBytes / pageLimit / subscription buffer，不得发明 `MCP_LIMIT_EXCEEDED`，不得调 Host / digest / origin / path。不得把 007 / 008 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-G` / `CTR-ITEM-21-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpServerLimitsV1`：闭集 `{ messageBytes, schemaBytes, timeoutMs }`。**不覆盖** 001-A snapshot、001-B resources、autoAllow |
| 已完成前置 | `WO-ITEM-21-001-C`～`001-F` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001-A / 001-B 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 20-001-A 三键整数界姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `McpServerConfig.limits` 三键 + CTR-ITEM-21-012 界 | **closed** |
| `02` resourceBytes / promptBytes / pageLimit / subscription buffer | **out of scope**（不是该 DTO 的键） |
| `03` 001-A snapshot / autoAllow / fingerprint | **out of scope** |
| `04` 21-001-A / 001-B / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **server-config limits 三键半边**。001-A / 001-B 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 7/7；001-F 回归 7/7；`ARCHITECTURE_VALID`。001-A / 001-B 整页仍 `incomplete/blocked`。

## 1. 功能与目标

给 MCP server config 一条同步 Domain 校验：closed `{ messageBytes, schemaBytes, timeoutMs }` → 冻结三元组或稳定错误。不读 transport，不算 digest，不读 Date。

公共类型已写死 `limits: { messageBytes, schemaBytes, timeoutMs }`。CTR-ITEM-21-012 已写死：

- `messageBytes` 整数 `1024..8388608`（1KiB..8MiB）
- `schemaBytes` 整数 `1024..1048576`（1KiB..1MiB）
- `timeoutMs` 整数 `100..300000`

整数规则：`Number.isInteger`、finite、safe integer、禁止 `-0`。数字字面不得下划线。

decode 失败（extra-key / 缺字段 / 非 number / 非整数 / `-0` / 禁止键）以及任一维越界：一律 `MCP_INVALID_CONFIG`。不发明 `MCP_LIMIT_EXCEEDED`。不占用 `MCP_RESPONSE_TOO_LARGE`（那是 runtime 消息超限）。

成功 `{ status:"ok", value:{ messageBytes, schemaBytes, timeoutMs } }`，递归 freeze。

### 1.1 非目标

`resourceBytes` / `promptBytes` / `pageLimit` / subscription buffer；autoAllow；snapshot；transport；fingerprint；Host；001-A / 001-B 整页。

## 2. 必要背景与系统边界

ITEM-21 独占 `mcp/**`。CTR-ITEM-21-003 已命名 `MCP_INVALID_CONFIG`。本刀只收 `McpServerConfig.limits` 三键，不把 CTR-012 后四项塞进同一对象。

## 3. 架构位置与调用链

```text
validateMcpServerLimitsV1({ messageBytes, schemaBytes, timeoutMs })
→ decode 闭集
→ 三键整数界
→ frozen 三元组或 MCP_INVALID_CONFIG
```

无 I/O、无 Promise、无 `Date`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-F.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-G.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/server-limits.ts
packages/sdk/test/item-21/fixtures/server-limits.v1.json
packages/sdk/test/item-21/p0/server-limits.test.ts
```

禁止改 001-A / 001-B 页首为 ready。fixture `FX-ITEM-21-015`。禁止占用 `FX-ITEM-21-011`～`014`。

禁止键：`resourceBytes` / `promptBytes` / `pageLimit` / `buffer` / `autoAllow` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `default` / `kind` / `trust`。

## 5. Contract

### CTR-ITEM-21-019

**Surface：** `packages/sdk/src/mcp/domain/server-limits.ts#validateMcpServerLimitsV1`。无 public export。

**输入 / 输出：** closed `{ messageBytes, schemaBytes, timeoutMs }` → frozen 同三元组。

**稳定错误：** `MCP_INVALID_CONFIG`。

**Mock / 消费方：** focused `FX-ITEM-21-015`。不要冻 001-A / 001-B 整页。

**版本：** `1`。后四项 limits / snapshot / 001-A 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

`server-limits.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-015",contractVersion:1,cases:[...]}`。至少：三键合法下界；`messageBytes=8388608` 合法；`messageBytes=8388609` 非法；extra-key。组合测试再覆盖：schema/timeout 上界与越界；`-0`；缺字段；禁止键 `resourceBytes`；001-F 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/server-limits.test.ts packages/sdk/test/item-21/p0/content-trust.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要后四项 limits / snapshot / autoAllow，或把 21-001-A / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001-A / 001-B 整页保持 blocked。
