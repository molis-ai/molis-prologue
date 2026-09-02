# WO-ITEM-21-001-CORE MCP server-config 核心信封 Domain（无 autoAllow / 无 transport / 无 snapshot）

> 本页是 ACT-ITEM-21-001 的 **001-CORE** 唯一开工入口。实现者只读本页、CTR-ITEM-21-020、公共类型 `McpServerConfig` 的 `name`/`enabled`/`limits`/`toolPolicy.default`、已验收 [`001-D`](./WO-ITEM-21-001-D.md)、[`001-G`](./WO-ITEM-21-001-G.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ name, enabled, limits, toolPolicy }` → **必须调用** 001-D / 001-G。**不是** classify 微 WO。**不是** autoAllow 数组。**不是** transport。**不是** snapshot identity。**不得把 21-001-A / 001-B / 20-001 / 31-001 整页标 ready。** 不得改 001-C～G 产品函数体。不得占用 `FX-ITEM-21-001`～`015`。字母名是 **`CORE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-CORE` / `CTR-ITEM-21-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-G 7/7 + 001-D 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpServerConfigCoreV1`。**不覆盖** autoAllow / transport / snapshot / 001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-G` `done/accepted`。本刀必须调用 001-D / 001-G。不调用 001-C / 001-E / 001-F |
| 直接后继 | leftover process-local config 由 [`WO-ITEM-21-001-CONFIG`](./WO-ITEM-21-001-CONFIG.md) 领取。autoAllow / stdio argv / http endpointRef / fingerprint / snapshot / protocolRevisions 仍开。001-A / 001-B 整页仍 blocked |
| 迁移分类 | `适配复用` 001-D default + 001-G limits + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `name`/`enabled`/`limits`/`toolPolicy.default` + 001-D/G | **closed**（本刀 leftover 钉） |
| `02` autoAllow 数组长度 / tokenizer | **out of scope** |
| `03` transport argv / fingerprint / snapshot | **out of scope** |
| `04` 21-001-A / 001-B / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **server-config 核心信封 Domain** 半边。不把 001-A 标 ready。autoAllow / transport / snapshot 仍开。

## 1. 功能与目标

给 MCP server config 一条同步 Domain：closed `{ name, enabled, limits, toolPolicy }` → 冻结核心或稳定错误。不读 transport，不算 digest。

### 1.1 leftover 钉

根闭集恰好四键：`name`、`enabled`、`limits`、`toolPolicy`。

优先级：根信封 → 001-D → 001-G → name / enabled。

- **必须**调用 `classifyMcpToolPolicyDefaultV1({ default })`。只传 `{ default }`。001-D 错误原样返回
- **必须**调用 `validateMcpServerLimitsV1(limits)`。传入 limits 对象本身。001-G 错误原样返回
- `toolPolicy` leftover 钉闭集恰好 `{ default }`。含 `autoAllow` → `MCP_INVALID_CONFIG`
- `name` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate
- `enabled` leftover 钉：`typeof === "boolean"`。`0` / `1` / `"true"` 非法
- extra-key（含 `transport` / `authRef` / `protocolRevisions`）/ 缺必填 → `MCP_INVALID_CONFIG`
- 不发明 `MCP_NAME_INVALID` / `MCP_CORE_INVALID`
- **禁止**调用 `classifyMcpTransportKindV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ name, enabled, limits, toolPolicy:{ default } } }`，递归 freeze。

### 1.2 非目标

autoAllow；transport；snapshot fingerprint；001-A 整页；wait / bounds / persist-intent。

## 2. 必要背景与系统边界

公共类型已写死四键。001-D/G 已验收。autoAllow 长度未钉，本刀当 extra。架构 `classifyPath` 只认 `mcp/domain/`。

## 3. 架构位置与调用链

```text
validateMcpServerConfigCoreV1({ name, enabled, limits, toolPolicy })
→ 根四键
→ classifyMcpToolPolicyDefaultV1
→ validateMcpServerLimitsV1
→ name / enabled
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/server-config-core.ts
packages/sdk/test/item-21/fixtures/server-config-core.v1.json
packages/sdk/test/item-21/p0/server-config-core.test.ts
```

禁止改 001-C～G 产品函数体。禁止占用 `FX-ITEM-21-001`～`015`。禁止把 21-001-A / 001-B / 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`transport` / `authRef` / `protocolRevisions` / `autoAllow` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-21-020

**Surface：** `packages/sdk/src/mcp/domain/server-config-core.ts#validateMcpServerConfigCoreV1`。无 public export。

**输入 / 输出：** closed `{ name, enabled, limits, toolPolicy }` → frozen core。

**稳定错误：** `MCP_INVALID_CONFIG`。

**Mock / 消费方：** focused `FX-ITEM-21-016`。001-G / 001-D 回归。不要冻 001-A 整页。

**版本：** `1`。autoAllow / transport / snapshot / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`server-config-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-016",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-ask` | name + enabled true + 下界 limits + default ask → `ok` |
| `legal-deny` | enabled false + default deny → `ok` |
| `extra-transport` | 根含 `transport` → `MCP_INVALID_CONFIG` |
| `extra-autoAllow` | toolPolicy 含 `autoAllow` → `MCP_INVALID_CONFIG` |
| `empty-name` | `name=""` → `MCP_INVALID_CONFIG` |
| `unknown-default` | `default="allow"` → `MCP_INVALID_CONFIG` |
| `limits-over` | `messageBytes=8388609` → `MCP_INVALID_CONFIG` |
| `enabled-one` | `enabled=1` → `MCP_INVALID_CONFIG` |

另证：源码含 `classifyMcpToolPolicyDefaultV1` / `validateMcpServerLimitsV1` 调用；不得含 `classifyMcpTransportKindV1` / `sha256Digest` / `new Date` / `from "../../host`。001-G 回归仍绿。NUL name 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/server-config-core.test.ts packages/sdk/test/item-21/p0/server-limits.test.ts packages/sdk/test/item-21/p0/tool-policy-default.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/mcp/domain/server-config-core.ts packages/sdk/test/item-21/p0/server-config-core.test.ts
git diff --check -- packages/sdk/src/mcp/domain/server-config-core.ts packages/sdk/test/item-21/fixtures/server-config-core.v1.json packages/sdk/test/item-21/p0/server-config-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-D / 001-G；不调 transport / digest
- [x] legal-ask 合法；autoAllow / transport extra / 空 name / limits 越界为 `MCP_INVALID_CONFIG`
- [x] 不改 001-C～G 产品；21-001-A / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 autoAllow 数组 / transport / snapshot / 把 21-001-A 或 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 21-001-A / 20-001 / 31-001 页首为 ready。
