# WO-ITEM-21-001-E MCP transport-kind domain（stdio|http|process-local，无 Host ref）

> 本页是 ACT-ITEM-21-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-21-017、以及 `transport.kind` 三字面。不得从 001-A 整页 limits、Host ref、argv 或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-E` / `CTR-ITEM-21-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyMcpTransportKindV1`：闭集 `{ kind }`。**不覆盖** executableRef、endpointRef、attachmentRef、argv、fingerprint |
| 已完成前置 | `WO-ITEM-21-001-C` / `001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | leftover process-local transport 由 [`WO-ITEM-21-001-LOCAL`](./WO-ITEM-21-001-LOCAL.md) 领取。001-A / 001-B 整页仍 blocked。不得把 21-001-A / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` transport kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `transport.kind = stdio \| http \| process-local` | **closed**（本页收窄到 `MCP_INVALID_CONFIG`） |
| `02` executableRef / endpointRef / attachmentRef / argv | **out of scope** |
| `03` 001-A limits / fingerprint | **out of scope** |
| `04` 21-001-A / 21-001-B / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-D 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Host ref / argv / fingerprint。不得把 001-A / 001-B / 10-002 / 08-004 整页标 ready。未知字面一律 `MCP_INVALID_CONFIG`，不发明 `MCP_TRANSPORT_KIND_INVALID`，不发 `MCP_TRANSPORT_TIMEOUT` / `MCP_ATTACHMENT_MISSING`。

## 1. 功能与目标

给 MCP transport 一条同步 Domain 分类：closed `{ kind }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：`stdio|http|process-local`。

- `kind` 必须是这三字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `executableRef` / `endpointRef` / `attachmentRef` / `argv` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `MCP_INVALID_CONFIG`

本切片不发 `MCP_TRANSPORT_TIMEOUT` / `MCP_ATTACHMENT_MISSING` / `MCP_ATTACHMENT_FINGERPRINT_MISMATCH`。不发明 `MCP_TRANSPORT_KIND_INVALID`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

Host opaque ref；argv；attachment fingerprint；001-A limits；001-C 边表；001-D toolPolicy；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-21-001 已写死 transport 三字面 tagged union。本刀只分类判别字面。sibling 字段仍归 001-A 整页。

ITEM-21 独占 `packages/sdk/src/mcp/**` 与 `packages/sdk/test/item-21/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMcpTransportKindV1({ kind })
→ decode 闭集
→ stdio|http|process-local
→ frozen { kind } 或 MCP_INVALID_CONFIG
```

无 I/O、无 Promise、无 `Date`。不 import tool-policy-default / connection-transition / ITEM-13。

### 3.1 只读 accepted source

CTR-ITEM-21-003。禁止发明 `MCP_TRANSPORT_KIND_INVALID`。禁止占用 `FX-ITEM-21-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-E.md
packages/sdk/src/mcp/domain/transport-kind.ts
packages/sdk/test/item-21/fixtures/transport-kind.v1.json
packages/sdk/test/item-21/p0/transport-kind.test.ts
```

禁止改 001-A / 001-B 整页页首为 ready；禁止改 08/10/12/13/31 产品文件；禁止改 001-C / 001-D 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-21-017

**Surface：** `packages/sdk/src/mcp/domain/transport-kind.ts#classifyMcpTransportKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_TRANSPORT_TIMEOUT`。

**Mock / 消费方：** focused `FX-ITEM-21-013`。后继 001-A transport。Memory ≠ Host。

**版本：** `1`。把 Host ref / fingerprint / 001-A 整页放进本切片，或把 21-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、network。无 `Date`。不做 connect。

## 7. 验收

`transport-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-013",contractVersion:1,cases:[...]}`。至少：`stdio` 合法、`http` 合法、`process-local` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/transport-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/tool-policy-default.test.ts
git diff --check -- packages/sdk/src/mcp/domain/transport-kind.ts packages/sdk/test/item-21/fixtures/transport-kind.v1.json packages/sdk/test/item-21/p0/transport-kind.test.ts
```

DoD：仅本切片；Host ref/fingerprint=0；001-A / 001-B 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host ref / argv / fingerprint，或把 21-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A 页首。
