# WO-ITEM-21-001-TOOL MCP Tool snapshot 核心信封 Domain（无 schemaFingerprint / 无 persist / 无 autoAllow）

> 本页是 ACT-ITEM-21-001 的 **001-TOOL** 唯一开工入口。实现者只读本页、CTR-ITEM-21-023、公共类型 `McpToolSnapshot` 的 `ref`/`serverRef`/`remoteName`、已验收 [`001-LOCAL`](./WO-ITEM-21-001-LOCAL.md) ExactRef leftover、15-001-ID / 20-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, serverRef, remoteName }` → leftover 钉两枚 ExactRef + 身份串。**不是** snapshot identity / `schemaFingerprint`。**不是** JsonSchema。**不是** 独立 `{ ref }` wrap。**不是** autoAllow。**不是** classify 微 WO。**不得把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-C～G / CORE / LOCAL / CONFIG 产品函数体。不得占用 `FX-ITEM-21-001`～`018`。字母名是 **`TOOL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-TOOL` / `CTR-ITEM-21-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CONFIG 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpToolSnapshotCoreV1`。**不覆盖** schemaFingerprint / inputSchema / capabilityReceiptRef / autoAllow / persist / 001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-CONFIG` `done/accepted`。本刀 **禁止** 调用 CONFIG / CORE / LOCAL / 001-E（tool snapshot 不是 server config）。不调用 001-C / 001-D / 001-F / 001-G |
| 直接后继 | leftover capabilityReceiptRef 信封已由 [`WO-ITEM-21-001-CAP`](./WO-ITEM-21-001-CAP.md) 领取。leftover schemaFingerprint 公式 / autoAllow 数组 / stdio argv / http `OpaqueEndpointRef` / expectedFingerprint 仍开。001-A / 001-B 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ ref, serverRef, remoteName }` + ExactRef `tool`/`mcp-server` + identity leftover | **closed**（本刀 leftover 钉） |
| `02` schemaFingerprint 公式 / snapshot identity | **out of scope** |
| `03` autoAllow / argv / OpaqueEndpointRef / persist | **out of scope** |
| `04` 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Tool snapshot 核心信封 Domain** 半边。不把 001-A 标 ready。`schemaFingerprint` 仍 extra（无公式，禁止发明 digest）。禁止独立 `{ ref }`。禁止发明 `MCP_SNAPSHOT_INVALID`。禁止调用 CONFIG。

CONFIG 已收口 process-local server config。公共类型 `McpToolSnapshot` 另有 `inputSchema` / `schemaFingerprint` / `capabilityReceiptRef`，fingerprint leftover 禁止，本刀当 extra。

## 1. 功能与目标

给 MCP Tool snapshot 一条同步 Domain：closed `{ ref, serverRef, remoteName }` → 冻结三键信封或稳定错误。不读 schema，不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好三键：`ref`、`serverRef`、`remoteName`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"tool"` → leftover 钉 `serverRef` ExactRef `"mcp-server"` → leftover 钉 `remoteName` identity。

- **禁止**调用 `validateMcpProcessLocalConfigV1` / `validateMcpServerConfigCoreV1` / `validateMcpProcessLocalTransportV1`
- **禁止**独立闭集 `{ ref }` 或 `{ serverRef }`（ExactRef wrap 过薄）
- `ref` leftover 钉 `ExactRef<"tool">` 三键 `{ kind, id, revision }`：`kind==="tool"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `serverRef` leftover 钉 `ExactRef<"mcp-server">`，同一 id/revision leftover
- `remoteName` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则给这串
- extra-key including `inputSchema` / `schemaFingerprint` / `capabilityReceiptRef` / `autoAllow` / `argv` / `expectedFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `MCP_INVALID_CONFIG`
- CONFIG 合法五键出现在根 → 本刀 `MCP_INVALID_CONFIG`（CONFIG 会接受；本刀独立可观察）
- 合法两枚 ExactRef 缺 `remoteName` → 本刀 `MCP_INVALID_CONFIG`
- 不发明 `MCP_SNAPSHOT_INVALID` / `MCP_TOOL_INVALID`。不发 `MCP_SCHEMA_DRIFT`
- **禁止** leftover 钉 schemaFingerprint 公式、JsonSchema、capabilityReceiptRef、autoAllow 数组
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ ref, serverRef, remoteName } }`，递归 freeze。

### 1.2 非目标

schemaFingerprint；inputSchema；capabilityReceiptRef；autoAllow；persist；独立 `{ ref }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `McpToolSnapshot.ref` / `serverRef` / `remoteName`。`schemaFingerprint` 无公式，001-A 明确禁止冻 snapshot identity。架构 `classifyPath` 只认 `mcp/domain/`。不 import CONFIG 产品。

## 3. 架构位置与调用链

```text
validateMcpToolSnapshotCoreV1({ ref, serverRef, remoteName })
→ 根三键
→ ExactRef tool
→ ExactRef mcp-server
→ identity remoteName
→ freeze 或 MCP_INVALID_CONFIG
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`McpToolSnapshot.ref` / `serverRef` / `remoteName`；20-001-CAP ExactRef leftover；15-001-ID identity leftover；CTR-ITEM-21-003 `MCP_INVALID_CONFIG`。禁止发明 `MCP_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-21-001`～`018`。禁止调用 CONFIG / CORE / LOCAL 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CONFIG.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-TOOL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/tool-snapshot-core.ts
packages/sdk/test/item-21/fixtures/tool-snapshot-core.v1.json
packages/sdk/test/item-21/p0/tool-snapshot-core.test.ts
```

禁止改 001-C～G / CORE / LOCAL / CONFIG 产品函数体。禁止占用 `FX-ITEM-21-001`～`018`。禁止把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`inputSchema` / `schemaFingerprint` / `capabilityReceiptRef` / `autoAllow` / `argv` / `expectedFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-21-023

**Surface：** `packages/sdk/src/mcp/domain/tool-snapshot-core.ts#validateMcpToolSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, serverRef, remoteName }` → frozen 同三键。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_SNAPSHOT_INVALID` / `MCP_SCHEMA_DRIFT`。

**Mock / 消费方：** focused `FX-ITEM-21-019`。001-CONFIG 回归。不要冻 001-A 整页。

**版本：** `1`。schemaFingerprint / autoAllow / persist / 独立 `{ ref }` / 调用 CONFIG / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`tool-snapshot-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-019",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `ref.kind="tool"` + `serverRef.kind="mcp-server"` + 非空 `remoteName` → `ok` |
| `extra-schema` | 根含 `inputSchema` → `MCP_INVALID_CONFIG` |
| `extra-fingerprint` | 根含 `schemaFingerprint` → `MCP_INVALID_CONFIG` |
| `missing-ref` | 无 `ref` → `MCP_INVALID_CONFIG` |
| `missing-name` | 无 `remoteName` → `MCP_INVALID_CONFIG` |
| `wrong-kind` | `ref.kind="skill"` → `MCP_INVALID_CONFIG` |
| `extra-root` | 根含 `persist` → `MCP_INVALID_CONFIG` |
| `empty-id` | `remoteName=""` → `MCP_INVALID_CONFIG` |

另证：源码不得含 `validateMcpProcessLocalConfigV1` / `validateMcpServerConfigCoreV1` / `MCP_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain`。001-CONFIG 回归仍绿。CONFIG 合法五键对本刀非法。`ref.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/tool-snapshot-core.test.ts packages/sdk/test/item-21/p0/process-local-config.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/mcp/domain/tool-snapshot-core.ts packages/sdk/test/item-21/p0/tool-snapshot-core.test.ts
git diff --check -- packages/sdk/src/mcp/domain/tool-snapshot-core.ts packages/sdk/test/item-21/fixtures/tool-snapshot-core.v1.json packages/sdk/test/item-21/p0/tool-snapshot-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CONFIG / CORE / LOCAL / digest；不发明 `MCP_SNAPSHOT_INVALID`；不解 schemaFingerprint
- [x] legal-min 合法；extra schema/fingerprint/root；missing-ref / missing-name / wrong-kind / empty-id 为 `MCP_INVALID_CONFIG`
- [x] 不改 CONFIG / CORE / LOCAL 产品；21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 schemaFingerprint / autoAllow / persist / 独立 `{ ref }` / 调用 CONFIG / 把 21-001-A 或 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
