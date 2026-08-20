# WO-ITEM-21-001-CAP MCP Tool snapshot capabilityReceiptRef 信封 Domain（无 schemaFingerprint / 无 persist / 无 autoAllow）

> 本页是 ACT-ITEM-21-001 的 **001-CAP** 唯一开工入口。实现者只读本页、CTR-ITEM-21-024、公共类型 `McpToolSnapshot` 的 `ref`/`serverRef`/`remoteName`/`capabilityReceiptRef`、已验收 [`001-TOOL`](./WO-ITEM-21-001-TOOL.md) ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, serverRef, remoteName, capabilityReceiptRef }` → **必须抽出** TOOL 三键。**不是** TOOL 再包一层 remoteName。**不是** 独立 `{ capabilityReceiptRef }` ExactRef wrap。**不是** schemaFingerprint。**不是** JsonSchema。**不是** autoAllow。**不是** classify 微 WO。**不得把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-C～G / CORE / LOCAL / CONFIG / TOOL 产品函数体。不得占用 `FX-ITEM-21-001`～`019`。字母名是 **`CAP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-CAP` / `CTR-ITEM-21-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + TOOL 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpToolSnapshotCapabilityV1`。**不覆盖** schemaFingerprint / inputSchema / autoAllow / persist / 001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-TOOL` `done/accepted`。本刀必须调用 TOOL。不得把 `capabilityReceiptRef` 喂给 TOOL。**禁止**调用 CONFIG / CORE / LOCAL |
| 直接后继 | leftover schemaFingerprint 公式 / autoAllow 数组 / stdio argv / http `OpaqueEndpointRef` / expectedFingerprint 仍开。001-A / 001-B 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-TOOL + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ ref, serverRef, remoteName, capabilityReceiptRef }` + TOOL + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` schemaFingerprint 公式 / snapshot identity | **out of scope** |
| `03` autoAllow / argv / OpaqueEndpointRef / persist | **out of scope** |
| `04` 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Tool snapshot capabilityReceiptRef 信封 Domain** 半边。不把 001-A 标 ready。`schemaFingerprint` 仍 extra。禁止独立 `{ capabilityReceiptRef }`。禁止发明 `MCP_SNAPSHOT_INVALID`。禁止调用 CONFIG。

TOOL 已收口三键，把 `capabilityReceiptRef` 当 extra。公共类型该键已写死 ExactRef。本刀独立可观察。

## 1. 功能与目标

给 MCP Tool snapshot 一条同步 Domain：closed `{ ref, serverRef, remoteName, capabilityReceiptRef }` → 冻结四键信封或稳定错误。不读 schema，不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`ref`、`serverRef`、`remoteName`、`capabilityReceiptRef`。

优先级：根信封 → 抽出 TOOL 三键 → `validateMcpToolSnapshotCoreV1({ ref, serverRef, remoteName })` → leftover 钉 `capabilityReceiptRef` ExactRef `"mcp-capability-receipt"`。

- **必须**调用 `validateMcpToolSnapshotCoreV1({ ref, serverRef, remoteName })`。只传这三键。TOOL 错误原样返回（`MCP_INVALID_CONFIG`）。**禁止**把 `capabilityReceiptRef` 喂给 TOOL
- **禁止**把同一根对象整包喂给 TOOL。这不是薄 concat
- **禁止**独立闭集 `{ capabilityReceiptRef }`（只复验一枚 ExactRef、无组合 → 过薄）
- `capabilityReceiptRef` leftover 钉 `ExactRef<"mcp-capability-receipt">` 三键 `{ kind, id, revision }`：`kind==="mcp-capability-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`。嵌套 ExactRef 读取必须用空 forbidden 集
- extra-key including `inputSchema` / `schemaFingerprint` / `autoAllow` / `argv` / `expectedFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `MCP_INVALID_CONFIG`
- TOOL 合法三键缺 `capabilityReceiptRef` → 本刀 `MCP_INVALID_CONFIG`（TOOL 会接受；本刀独立可观察）
- 本刀合法四键对 TOOL 非法（TOOL extra `capabilityReceiptRef`；独立可观察）
- 不发明 `MCP_SNAPSHOT_INVALID` / `MCP_CAPABILITY_INVALID`。不发 `MCP_SCHEMA_DRIFT`
- **禁止** leftover 钉 schemaFingerprint 公式、JsonSchema、autoAllow 数组
- **禁止**调用 `validateMcpProcessLocalConfigV1` / `validateMcpServerConfigCoreV1` / `validateMcpProcessLocalTransportV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `artifact/domain`
- TOOL 三键 ExactRef 必须走 TOOL，本刀不得再内联读 `ref` / `serverRef`

缺必填 → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ ref, serverRef, remoteName, capabilityReceiptRef } }`，递归 freeze。`ref`/`serverRef`/`remoteName` 用 TOOL frozen value。

### 1.2 非目标

schemaFingerprint；inputSchema；autoAllow；persist；独立 `{ capabilityReceiptRef }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `capabilityReceiptRef: ExactRef<"mcp-capability-receipt">`。TOOL 闭集三键；该键对 TOOL 是 extra。`schemaFingerprint` 无公式，禁止发明 digest。架构 `classifyPath` 只认 `mcp/domain/`。不 import CONFIG 产品。

## 3. 架构位置与调用链

```text
validateMcpToolSnapshotCapabilityV1({ ref, serverRef, remoteName, capabilityReceiptRef })
→ 根四键
→ validateMcpToolSnapshotCoreV1({ ref, serverRef, remoteName })
→ ExactRef mcp-capability-receipt
→ freeze 或 MCP_INVALID_CONFIG
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`McpToolSnapshot.ref` / `serverRef` / `remoteName` / `capabilityReceiptRef`；001-TOOL ExactRef leftover；CTR-ITEM-21-003 `MCP_INVALID_CONFIG`。禁止发明 `MCP_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-21-001`～`019`。禁止调用 CONFIG / CORE / LOCAL 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-TOOL.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/tool-snapshot-capability.ts
packages/sdk/test/item-21/fixtures/tool-snapshot-capability.v1.json
packages/sdk/test/item-21/p0/tool-snapshot-capability.test.ts
```

禁止改 001-C～G / CORE / LOCAL / CONFIG / TOOL 产品函数体。禁止占用 `FX-ITEM-21-001`～`019`。禁止把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `artifact/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。

禁止键：`inputSchema` / `schemaFingerprint` / `autoAllow` / `argv` / `expectedFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-21-024

**Surface：** `packages/sdk/src/mcp/domain/tool-snapshot-capability.ts#validateMcpToolSnapshotCapabilityV1`。无 public export。

**输入 / 输出：** closed `{ ref, serverRef, remoteName, capabilityReceiptRef }` → frozen 同四键。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_SNAPSHOT_INVALID` / `MCP_CAPABILITY_INVALID` / `MCP_SCHEMA_DRIFT`。

**Mock / 消费方：** focused `FX-ITEM-21-020`。001-TOOL 回归。不要冻 001-A 整页。

**版本：** `1`。schemaFingerprint / autoAllow / persist / 独立 `{ capabilityReceiptRef }` / 整包喂 TOOL / 调用 CONFIG / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`tool-snapshot-capability.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-020",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | TOOL 合法三键 + `capabilityReceiptRef.kind="mcp-capability-receipt"` → `ok` |
| `extra-schema` | 根含 `inputSchema` → `MCP_INVALID_CONFIG` |
| `extra-fingerprint` | 根含 `schemaFingerprint` → `MCP_INVALID_CONFIG` |
| `missing-cap` | TOOL 合法三键、无 `capabilityReceiptRef` → `MCP_INVALID_CONFIG` |
| `wrong-kind` | `capabilityReceiptRef.kind="tool"` → `MCP_INVALID_CONFIG` |
| `missing-name` | 无 `remoteName` → `MCP_INVALID_CONFIG`（TOOL 错误原样） |
| `extra-root` | 根含 `persist` → `MCP_INVALID_CONFIG` |
| `empty-id` | `capabilityReceiptRef.id=""` → `MCP_INVALID_CONFIG` |

另证：源码含 `validateMcpToolSnapshotCoreV1` 调用；不得含 `validateMcpProcessLocalConfigV1` / `MCP_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `artifact/domain`。001-TOOL 回归仍绿。TOOL 合法三键对本刀非法。本刀合法四键对 TOOL 非法。`capabilityReceiptRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/tool-snapshot-capability.test.ts packages/sdk/test/item-21/p0/tool-snapshot-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/mcp/domain/tool-snapshot-capability.ts packages/sdk/test/item-21/p0/tool-snapshot-capability.test.ts
git diff --check -- packages/sdk/src/mcp/domain/tool-snapshot-capability.ts packages/sdk/test/item-21/fixtures/tool-snapshot-capability.v1.json packages/sdk/test/item-21/p0/tool-snapshot-capability.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 TOOL；抽出子集，不整包喂；不调 CONFIG / digest；不发明 `MCP_SNAPSHOT_INVALID`；不解 schemaFingerprint
- [x] legal-min 合法；extra schema/fingerprint/root；missing-cap / wrong-kind / missing-name / empty-id 为 `MCP_INVALID_CONFIG`
- [x] 不改 TOOL / CONFIG 产品；21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 schemaFingerprint / autoAllow / persist / 独立 `{ capabilityReceiptRef }` / 整包喂 TOOL / 调用 CONFIG / 把 21-001-A 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
