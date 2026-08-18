# WO-ITEM-21-001-F MCP content-trust domain（untrusted-mcp-resource|untrusted-mcp-prompt，无 I/O）

> 本页是 ACT-ITEM-21-001 的 **001-F** 唯一开工入口。实现者只读本页、CTR-ITEM-21-018、以及 `McpContentTrust` 两字面。不得从 001-A 整页 limits、001-C～E、resources/prompts I/O 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-F` / `CTR-ITEM-21-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMcpContentTrustV1`：闭集 `{ trust }`。**不覆盖** resources/prompts I/O、001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-C`～`001-E` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-21-001-G`](./WO-ITEM-21-001-G.md) 已冻 `ready/ready`。001-A / 001-B 整页仍 blocked。不得把 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` MCP content trust 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `McpContentTrust` 两字面 | **closed**（本页收窄到 `MCP_INVALID_CONFIG`） |
| `02` resources / prompts I/O / cursor / budget | **out of scope** |
| `03` 001-C 边表 / 001-D default / 001-E kind | **out of scope** |
| `04` 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-E 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 resources/prompts I/O / cursor / budget。不得把 001-A / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面（含 `untrusted_mcp_prompt`）与 extra-key 只发 `MCP_INVALID_CONFIG`。

## 1. 功能与目标

给 MCP content 一条同步 Domain 分类：closed `{ trust }` → 冻结字面或稳定错误。不读 Host，不拉资源，不读 Date。

合同已写死：

- `trust ∈ untrusted-mcp-resource | untrusted-mcp-prompt`
- 本切片把未知字面钉到已有码 `MCP_INVALID_CONFIG`，不发明 `MCP_CONTENT_TRUST_INVALID`
- 本切片不发 `MCP_PROMPT_UNTRUSTED` / `MCP_RESOURCE_DENIED` / `MCP_RESPONSE_TOO_LARGE`
- 本切片不验收 `untrusted_mcp_prompt` / `untrusted_mcp_resource`（CTR-010 口述下划线，不是合同字面）

extra-key / 缺字段 / 未知字面 / 禁止键 `uri` / `locator` / `cursor` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `kind` / `default` → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ trust } }`，递归 freeze。

### 1.1 非目标

resources/prompts I/O；001-C～E；public facade。

## 2. 必要背景与系统边界

`McpContentTrust` 已写死两字面。CTR-ITEM-21-003 已命名 `MCP_INVALID_CONFIG`。`MCP_PROMPT_UNTRUSTED` 属于 Prompt 升格为 system/managed instruction 的 runtime 码，本刀不得占用。本刀只分类单字面。

ITEM-21 独占 `packages/sdk/src/mcp/**` 与 `packages/sdk/test/item-21/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMcpContentTrustV1({ trust })
→ decode 闭集
→ untrusted-mcp-resource|untrusted-mcp-prompt
→ frozen { trust } 或 MCP_INVALID_CONFIG
```

无 I/O、无 Promise、无 `Date`。不 import connection-transition / tool-policy-default / transport-kind。

### 3.1 只读 accepted source

`McpContentTrust`；CTR-ITEM-21-003 / 010 / 011。禁止发明 `MCP_CONTENT_TRUST_INVALID`。禁止占用 `FX-ITEM-21-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-F.md
packages/sdk/src/mcp/domain/content-trust.ts
packages/sdk/test/item-21/fixtures/content-trust.v1.json
packages/sdk/test/item-21/p0/content-trust.test.ts
```

禁止改 001-A / 001-B 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-C～E 产品文件。

root 闭集：`trust`。

## 5. Contract

### CTR-ITEM-21-018

**Surface：** `packages/sdk/src/mcp/domain/content-trust.ts#classifyMcpContentTrustV1`。无 public export。

**输入 / 输出：** closed `{ trust }` → frozen `{ trust }` 或 `{ status:"error", code }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_PROMPT_UNTRUSTED`。

**Mock / 消费方：** focused `FX-ITEM-21-014`。后继 008 resources/prompts。Memory ≠ Host。

**版本：** `1`。把 resources/prompts I/O / 001-A 整页放进本切片，或把 21-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不读 resource/prompt。

## 7. 验收

`content-trust.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-014",contractVersion:1,cases:[...]}`。至少：两字面各合法、未知字面非法（含 `untrusted_mcp_prompt`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/content-trust.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/transport-kind.test.ts
git diff --check -- packages/sdk/src/mcp/domain/content-trust.ts packages/sdk/test/item-21/fixtures/content-trust.v1.json packages/sdk/test/item-21/p0/content-trust.test.ts
```

DoD：仅本切片；resources/prompts I/O=0；001-A 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 resources/prompts I/O / fingerprint，或把 21-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A 页首。
