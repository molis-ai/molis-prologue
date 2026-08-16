# WO-ITEM-21-001-D MCP tool-policy default domain（ask|deny，无 autoAllow）

> 本页是 ACT-ITEM-21-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-21-016、以及 `toolPolicy.default` 两字面。不得从 001-A 整页 limits、001-C 边表或 autoAllow 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-D` / `CTR-ITEM-21-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMcpToolPolicyDefaultV1`：闭集 `{ default }`。**不覆盖** autoAllow、limits、transport |
| 已完成前置 | `WO-ITEM-21-001-C` `done/accepted`。本刀不调用它 |
| 直接后继 | 001-A / 001-B 整页仍 blocked。不得把 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` tool-policy default 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `toolPolicy.default = ask \| deny` | **closed**（本页收窄到 `MCP_INVALID_CONFIG`） |
| `02` autoAllow 成员表 / tokenizer | **out of scope** |
| `03` 001-A limits / fingerprint | **out of scope** |
| `04` 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-C 回归 19/19；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 autoAllow / limits / fingerprint。不得把 001-A / 001-B / 10-002 / 08-004 整页标 ready。未知字面一律 `MCP_INVALID_CONFIG`，不发明 `MCP_TOOL_POLICY_INVALID`。

## 1. 功能与目标

给 MCP toolPolicy 一条同步 Domain 分类：closed `{ default }` → 冻结字面量或稳定错误。不读 autoAllow，不读 Date。

合同已写死：

- `default ∈ ask | deny`
- 本切片把未知字面钉到已有码 `MCP_INVALID_CONFIG`，不发明 `MCP_TOOL_POLICY_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `autoAllow` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `transport` → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ default } }`，递归 freeze。

### 1.1 非目标

autoAllow；001-A limits；001-C 边表；transport；fingerprint；public facade。

## 2. 必要背景与系统边界

`toolPolicy.default` 已写死两字面。autoAllow 与 limits 仍归 001-A 整页。本刀只分类字面量。

ITEM-21 独占 `packages/sdk/src/mcp/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMcpToolPolicyDefaultV1({ default })
→ decode 闭集
→ ask | deny
→ frozen { default } 或 MCP_INVALID_CONFIG
```

无 I/O、无 Promise、无 `Date`。不 import connection-transition。

### 3.1 只读 accepted source

`toolPolicy.default`；CTR-ITEM-21-003。禁止发明 `MCP_TOOL_POLICY_INVALID`。禁止占用 `FX-ITEM-21-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-D.md
packages/sdk/src/mcp/domain/tool-policy-default.ts
packages/sdk/test/fixtures/item-21/tool-policy-default.v1.json
packages/sdk/test/item-21/p0/tool-policy-default.test.ts
```

禁止改 001-A / 001-B 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-C 产品文件。

root 闭集：`default`。

## 5. Contract

### CTR-ITEM-21-016

**Surface：** `packages/sdk/src/mcp/domain/tool-policy-default.ts#classifyMcpToolPolicyDefaultV1`。无 public export。

**输入 / 输出：** closed `{ default }` → frozen `{ default }` 或 `{ status:"error", code }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_PERMISSION_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-21-012`。后继 001-A snapshot。Memory ≠ Host。

**版本：** `1`。把 autoAllow / limits / 001-A 整页放进本切片，或把 21-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、transport。无 `Date`。

## 7. 验收

`tool-policy-default.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-012",contractVersion:1,cases:[...]}`。至少：`ask` 合法、`deny` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/tool-policy-default.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/connection-transition.test.ts
git diff --check -- packages/sdk/src/mcp/domain/tool-policy-default.ts packages/sdk/test/fixtures/item-21/tool-policy-default.v1.json packages/sdk/test/item-21/p0/tool-policy-default.test.ts
```

DoD：仅本切片；autoAllow/limits=0；001-A / 001-B 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 autoAllow 匹配 / limits / fingerprint，或把 21-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A / 001-B 页首。
