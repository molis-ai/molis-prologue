# WO-ITEM-21-001-LOCAL MCP process-local transport 信封 Domain（无 argv / 无 fingerprint / 无 snapshot）

> 本页是 ACT-ITEM-21-001 的 **001-LOCAL** 唯一开工入口。实现者只读本页、CTR-ITEM-21-021、公共类型 `McpServerConfig.transport` 的 `process-local` 变体、已验收 [`001-E`](./WO-ITEM-21-001-E.md)、20-001-INLINE / 20-001-CAP ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ transport }` → **必须抽出** `{ kind }` 调用 001-E，再钉 `attachmentRef`。**不是** classify 微 WO。**不是** 001-E 再包一层 kind。**不是** 独立 `{ attachmentRef }` ExactRef wrap。**不是** autoAllow 数组。**不是** stdio argv。**不是** http `OpaqueEndpointRef`。**不是** transport fingerprint。**不是** snapshot identity。**不得把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-C～G / CORE 产品函数体。不得占用 `FX-ITEM-21-001`～`016`。字母名是 **`LOCAL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-LOCAL` / `CTR-ITEM-21-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-E 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpProcessLocalTransportV1`。**不覆盖** argv 数组 / `expectedFingerprint` / http `endpointRef` / autoAllow / snapshot / CORE 加宽 / 001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-E` `done/accepted`。本刀必须调用 001-E。不得把 `attachmentRef` 喂给 001-E。不调用 CORE / 001-C / 001-D / 001-F / 001-G |
| 直接后继 | leftover process-local config 由 [`WO-ITEM-21-001-CONFIG`](./WO-ITEM-21-001-CONFIG.md) 领取。autoAllow 数组 / stdio argv / http `OpaqueEndpointRef` / fingerprint / snapshot identity / protocolRevisions 仍开。001-A / 001-B 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-E kind + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `{ transport:{ kind, attachmentRef } }` + 001-E + ExactRef `mcp-transport-attachment` | **closed**（本刀 leftover 钉） |
| `02` autoAllow 数组长度 / tokenizer | **out of scope** |
| `03` stdio argv / http `OpaqueEndpointRef` / `expectedFingerprint` / snapshot identity | **out of scope** |
| `04` 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **process-local transport 信封 Domain** 半边。不把 001-A 标 ready。argv / fingerprint / http endpointRef / autoAllow / snapshot 仍开。禁止独立 `{ attachmentRef }`。禁止把 CORE 四键与 transport 拼成加宽信封。

## 1. 功能与目标

给 MCP process-local transport 一条同步 Domain：closed `{ transport }` → 冻结 process-local 变体或稳定错误。不读 argv，不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好一键：`transport`。`transport` 闭集恰好两键：`kind`、`attachmentRef`。

优先级：根信封 → 抽出 `{ kind }` → `classifyMcpTransportKindV1({ kind })` → leftover 钉 `kind==="process-local"` → leftover 钉 `attachmentRef` ExactRef `"mcp-transport-attachment"`。

- **必须**调用 `classifyMcpTransportKindV1({ kind })`。只传 `{ kind }`。001-E 错误原样返回（`MCP_INVALID_CONFIG`）。**禁止**把 `attachmentRef` 喂给 001-E（001-E 把 `attachmentRef` 当禁止键；合法两键 transport 整包喂 001-E 也会失败）
- **禁止**把同一根对象整包喂给 001-E。这不是薄 concat
- **禁止**独立闭集 `{ attachmentRef }`（ExactRef wrap 过薄）。**禁止**独立 `{ kind }`（已是 001-E）
- `kind` 不是 `"process-local"` → `MCP_INVALID_CONFIG`（本刀不解 stdio argv / http `endpointRef`；001-E 会接受 `stdio|http`，本刀独立可观察拒绝）
- `attachmentRef` leftover 钉 `ExactRef<"mcp-transport-attachment">` 三键 `{ kind, id, revision }`：`kind==="mcp-transport-attachment"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- extra-key（含 `expectedFingerprint` / `argv` / `executableRef` / `endpointRef` / `autoAllow` / `authRef` / `protocolRevisions` / `fingerprint` / `callback` / `execute` / `grant` / `path`）/ 缺 `transport` / 缺 `attachmentRef` → `MCP_INVALID_CONFIG`
- 001-E 合法 `{ kind:"process-local" }` 出现在根（无 `transport`）→ 本刀 `MCP_INVALID_CONFIG`（001-E 会接受该一键；本刀独立可观察）
- `transport:{ kind:"process-local" }` 缺 `attachmentRef` → 本刀 `MCP_INVALID_CONFIG`（001-E 会接受抽出的 `{ kind }`）
- 不发明 `MCP_TRANSPORT_INVALID` / `MCP_LOCAL_INVALID`。不发 `MCP_ATTACHMENT_MISSING` / `MCP_ATTACHMENT_FINGERPRINT_MISMATCH` / `MCP_TRANSPORT_TIMEOUT`
- **禁止** leftover 钉 `expectedFingerprint` / argv 数组长度 / `OpaqueEndpointRef` / autoAllow / snapshot identity
- **禁止**调用 `validateMcpServerConfigCoreV1` / `classifyMcpToolPolicyDefaultV1` / `validateMcpServerLimitsV1` / `classifyMcpConnectionTransitionV1` / `classifyMcpContentTrustV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain`

缺必填 → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ kind:"process-local", attachmentRef } }`，递归 freeze。`kind` 用 001-E frozen value。

### 1.2 非目标

stdio argv；http `OpaqueEndpointRef`；`expectedFingerprint`；autoAllow 数组；snapshot identity；CORE 加宽；独立 `{ attachmentRef }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 process-local 三键 `{ kind, attachmentRef, expectedFingerprint }`。001-E 只收 `{ kind }`，并把 `attachmentRef` 当禁止键。`expectedFingerprint` leftover 未钉且本刀禁止钉，当 extra。stdio `argv` 长度未钉、http `OpaqueEndpointRef` 键/界未钉，本刀当 extra。架构 `classifyPath` 只认 `mcp/domain/`。不 import CORE。

## 3. 架构位置与调用链

```text
validateMcpProcessLocalTransportV1({ transport })
→ 根一键
→ transport 两键 { kind, attachmentRef }
→ classifyMcpTransportKindV1({ kind })
→ kind==="process-local"
→ ExactRef mcp-transport-attachment
→ freeze 或 MCP_INVALID_CONFIG
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-E.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CORE.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-LOCAL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/process-local-transport.ts
packages/sdk/test/item-21/fixtures/process-local-transport.v1.json
packages/sdk/test/item-21/p0/process-local-transport.test.ts
```

禁止改 001-C～G / CORE 产品函数体。禁止占用 `FX-ITEM-21-001`～`016`。禁止把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain`。

禁止键：`expectedFingerprint` / `argv` / `executableRef` / `endpointRef` / `autoAllow` / `authRef` / `protocolRevisions` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-21-021

**Surface：** `packages/sdk/src/mcp/domain/process-local-transport.ts#validateMcpProcessLocalTransportV1`。无 public export。

**输入 / 输出：** closed `{ transport }` → frozen `{ kind:"process-local", attachmentRef }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_ATTACHMENT_MISSING` / `MCP_ATTACHMENT_FINGERPRINT_MISMATCH` / `MCP_TRANSPORT_TIMEOUT`。

**Mock / 消费方：** focused `FX-ITEM-21-017`。001-E 回归。不要冻 001-A 整页。

**版本：** `1`。argv / fingerprint / http endpointRef / autoAllow / snapshot / 独立 `{ attachmentRef }` / 整包喂 001-E / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 argv / fingerprint。不注入。

## 7. 验收

`process-local-transport.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-017",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `transport.kind="process-local"` + `attachmentRef.kind="mcp-transport-attachment"` + 非空 id + revision 1 → `ok` |
| `extra-fingerprint` | transport 含 `expectedFingerprint` → `MCP_INVALID_CONFIG` |
| `extra-argv` | transport 含 `argv` → `MCP_INVALID_CONFIG` |
| `missing-transport` | 根为 001-E 合法 `{ kind:"process-local" }`、无 `transport` → `MCP_INVALID_CONFIG` |
| `missing-ref` | `transport` 仅 `kind="process-local"` → `MCP_INVALID_CONFIG` |
| `http-kind` | `transport.kind="http"` → `MCP_INVALID_CONFIG` |
| `extra-root` | 根含 `fingerprint` → `MCP_INVALID_CONFIG` |
| `empty-id` | `attachmentRef.id=""` → `MCP_INVALID_CONFIG` |

另证：源码含 `classifyMcpTransportKindV1` 调用；不得含 `validateMcpServerConfigCoreV1` / `classifyMcpToolPolicyDefaultV1` / `validateMcpServerLimitsV1` / `MCP_ATTACHMENT_MISSING` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain`。001-E 回归仍绿。`-0` revision 与 `attachmentRef.kind="tool"` 在 focused TS 另证，不进 JSON。合法两键 transport 整包喂 001-E 在 focused TS 另证 001-E 拒绝、本刀接受。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/process-local-transport.test.ts packages/sdk/test/item-21/p0/transport-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/mcp/domain/process-local-transport.ts packages/sdk/test/item-21/p0/process-local-transport.test.ts
git diff --check -- packages/sdk/src/mcp/domain/process-local-transport.ts packages/sdk/test/item-21/fixtures/process-local-transport.v1.json packages/sdk/test/item-21/p0/process-local-transport.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-E；抽出 `{ kind }`，不整包喂；不调 CORE / 001-C / 001-D / 001-F / 001-G / digest；不发明 `MCP_ATTACHMENT_MISSING`
- [x] legal-min 合法；extra fingerprint/argv/root；missing-transport / missing-ref / http-kind / empty-id 为 `MCP_INVALID_CONFIG`
- [x] 不改 001-C～G / CORE 产品；21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 argv / fingerprint / http endpointRef / autoAllow / snapshot / 独立 `{ attachmentRef }` / 整包喂 001-E / 把 21-001-A 或 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
