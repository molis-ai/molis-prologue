# WO-ITEM-21-001-CONFIG MCP process-local config 信封 Domain（无 autoAllow / 无 protocolRevisions / 无 snapshot）

> 本页是 ACT-ITEM-21-001 的 **001-CONFIG** 唯一开工入口。实现者只读本页、CTR-ITEM-21-022、公共类型 `McpServerConfig` 的 `name`/`enabled`/`limits`/`toolPolicy`/`transport` process-local 变体、已验收 [`001-CORE`](./WO-ITEM-21-001-CORE.md)、[`001-LOCAL`](./WO-ITEM-21-001-LOCAL.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ name, enabled, limits, toolPolicy, transport }` → **必须抽出** CORE 四键与 LOCAL `{ transport }`。**不是** CORE 再包一层 transport。**不是** LOCAL 再包一层 CORE。**不是** 把同一对象整包喂给 CORE/LOCAL。**不是** autoAllow 数组。**不是** `protocolRevisions` 数组。**不是** `authRef`。**不是** stdio argv。**不是** http `OpaqueEndpointRef`。**不是** snapshot identity。**不是** classify 微 WO。**不得把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-C～G / CORE / LOCAL 产品函数体。不得占用 `FX-ITEM-21-001`～`017`。字母名是 **`CONFIG`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-21` / `ACT-ITEM-21-001` 切片 `21-001-CONFIG` / `CTR-ITEM-21-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CORE 11/11 + LOCAL 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMcpProcessLocalConfigV1`。**不覆盖** autoAllow / protocolRevisions / authRef / argv / fingerprint / snapshot / 001-A 整页 |
| 已完成前置 | `WO-ITEM-21-001-CORE` / `WO-ITEM-21-001-LOCAL` `done/accepted`。本刀必须调用 CORE / LOCAL。不得把 `transport` 喂给 CORE。不得把 CORE 四键喂给 LOCAL。不调用 001-C / 001-D / 001-E / 001-F / 001-G 产品 |
| 直接后继 | leftover Tool snapshot 核心已由 [`WO-ITEM-21-001-TOOL`](./WO-ITEM-21-001-TOOL.md) 关闭。leftover autoAllow 数组 / stdio argv / http `OpaqueEndpointRef` / fingerprint / snapshot identity / protocolRevisions 数组仍开。001-A / 001-B 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-CORE + 001-LOCAL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ name, enabled, limits, toolPolicy, transport }` + CORE + LOCAL | **closed**（本刀 leftover 钉） |
| `02` autoAllow 数组长度 / tokenizer | **out of scope** |
| `03` protocolRevisions 数组 / authRef / stdio argv / http `OpaqueEndpointRef` / `expectedFingerprint` / snapshot identity | **out of scope** |
| `04` 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **process-local config 信封 Domain** 半边。不把 001-A 标 ready。autoAllow / protocolRevisions / argv / fingerprint / snapshot 仍开。禁止独立 CORE wrap。禁止独立 LOCAL wrap。禁止发明 `MCP_CONFIG_INVALID`。

LOCAL 已把 process-local 两键信封收口；CORE 已把四键核心收口。公共类型还要求 `protocolRevisions`，但数组长度未钉，本刀当 extra，不得挪用。`authRef` 是可选 Opaque，本刀当 extra。

## 1. 功能与目标

给 MCP process-local server config 一条同步 Domain：closed `{ name, enabled, limits, toolPolicy, transport }` → 冻结五键信封或稳定错误。不读 autoAllow，不读 protocolRevisions，不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好五键：`name`、`enabled`、`limits`、`toolPolicy`、`transport`。

优先级：根信封 → 抽出 CORE 四键 → `validateMcpServerConfigCoreV1({ name, enabled, limits, toolPolicy })` → 抽出 `{ transport }` → `validateMcpProcessLocalTransportV1({ transport })`。

- **必须**调用 `validateMcpServerConfigCoreV1({ name, enabled, limits, toolPolicy })`。只传这四键。CORE 错误原样返回（`MCP_INVALID_CONFIG`）。**禁止**把 `transport` 喂给 CORE（CORE 把 `transport` 当禁止键；合法五键整包喂 CORE 也会失败）
- **必须**调用 `validateMcpProcessLocalTransportV1({ transport })`。只传 `{ transport }`。LOCAL 错误原样返回（`MCP_INVALID_CONFIG`）。**禁止**把 `name` / `enabled` / `limits` / `toolPolicy` 喂给 LOCAL（LOCAL extra-key 会拒）
- **禁止**把同一根对象整包喂给 CORE 或 LOCAL。这不是薄 concat
- **禁止**独立闭集 CORE 四键（已是 CORE）。**禁止**独立 `{ transport }`（已是 LOCAL）
- extra-key including `authRef` / `protocolRevisions` / `autoAllow` / `expectedFingerprint` / `argv` / `executableRef` / `endpointRef` / `fingerprint` / `snapshot` / `persist` / `callback` / `execute` / `grant` / `path` → `MCP_INVALID_CONFIG`
- CORE 合法四键缺 `transport` → 本刀 `MCP_INVALID_CONFIG`（CORE 会接受该四键；本刀独立可观察）
- LOCAL 合法 `{ transport }` 缺 CORE 四键 → 本刀 `MCP_INVALID_CONFIG`（LOCAL 会接受该一键；本刀独立可观察）
- `transport.kind` 不是 `"process-local"` → LOCAL `MCP_INVALID_CONFIG` 原样
- `toolPolicy` 含 `autoAllow` → CORE `MCP_INVALID_CONFIG` 原样
- 不发明 `MCP_CONFIG_INVALID` / `MCP_LOCAL_INVALID` / `MCP_TRANSPORT_INVALID`。不发 `MCP_ATTACHMENT_MISSING`
- **禁止** leftover 钉 `protocolRevisions` 数组长度、`authRef` Opaque 键、autoAllow 数组、argv、`OpaqueEndpointRef`、`expectedFingerprint`、snapshot identity
- **禁止**调用 `classifyMcpTransportKindV1` / `classifyMcpToolPolicyDefaultV1` / `validateMcpServerLimitsV1` / `classifyMcpConnectionTransitionV1` / `classifyMcpContentTrustV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain`

缺必填 → `MCP_INVALID_CONFIG`。

成功 `{ status:"ok", value:{ name, enabled, limits, toolPolicy, transport } }`，递归 freeze。`name`/`enabled`/`limits`/`toolPolicy` 用 CORE frozen value。`transport` 用 LOCAL frozen value `{ kind, attachmentRef }`。

### 1.2 非目标

autoAllow 数组；protocolRevisions 数组；authRef；stdio argv；http `OpaqueEndpointRef`；`expectedFingerprint`；snapshot identity；独立 CORE wrap；独立 LOCAL wrap；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `name` + `enabled` + `limits` + `toolPolicy` + `transport`。001-CORE 闭集 `{ name, enabled, limits, toolPolicy }`，`transport` 对 CORE 是禁止键。001-LOCAL 闭集 `{ transport }`，CORE 四键对 LOCAL 是 extra。`protocolRevisions` 数组长度未钉，本刀当 extra。`authRef` / autoAllow / fingerprint leftover 未钉，本刀当 extra。架构 `classifyPath` 只认 `mcp/domain/`。不 import 001-D / 001-E / 001-G 产品。

## 3. 架构位置与调用链

```text
validateMcpProcessLocalConfigV1({ name, enabled, limits, toolPolicy, transport })
→ 根五键
→ validateMcpServerConfigCoreV1({ name, enabled, limits, toolPolicy })
→ validateMcpProcessLocalTransportV1({ transport })
→ freeze 或 CORE/LOCAL 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`McpServerConfig.name` / `enabled` / `limits` / `toolPolicy` / process-local `transport`；001-CORE；001-LOCAL；CTR-ITEM-21-003 `MCP_INVALID_CONFIG`。禁止发明 `MCP_CONFIG_INVALID`。禁止占用 `FX-ITEM-21-001`～`017`。禁止调用 001-C～G 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-21-mcp/contract.md
docs/items/ITEM-21-mcp/behavior.md
docs/items/ITEM-21-mcp/README.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-A.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CORE.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-LOCAL.md
docs/items/ITEM-21-mcp/work-orders/WO-ITEM-21-001-CONFIG.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/mcp/domain/process-local-config.ts
packages/sdk/test/item-21/fixtures/process-local-config.v1.json
packages/sdk/test/item-21/p0/process-local-config.test.ts
```

禁止改 001-C～G / CORE / LOCAL 产品函数体。禁止占用 `FX-ITEM-21-001`～`017`。禁止把 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`authRef` / `protocolRevisions` / `autoAllow` / `expectedFingerprint` / `argv` / `executableRef` / `endpointRef` / `fingerprint` / `snapshot` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-21-022

**Surface：** `packages/sdk/src/mcp/domain/process-local-config.ts#validateMcpProcessLocalConfigV1`。无 public export。

**输入 / 输出：** closed `{ name, enabled, limits, toolPolicy, transport }` → frozen `{ name, enabled, limits, toolPolicy, transport }`。`transport` 为 LOCAL frozen `{ kind:"process-local", attachmentRef }`。

**稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_CONFIG_INVALID` / `MCP_ATTACHMENT_MISSING`。

**Mock / 消费方：** focused `FX-ITEM-21-018`。001-CORE / 001-LOCAL 回归。不要冻 001-A 整页。

**版本：** `1`。autoAllow / protocolRevisions / authRef / argv / fingerprint / snapshot / 独立 CORE wrap / 独立 LOCAL wrap / 整包喂 CORE/LOCAL / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 autoAllow / protocolRevisions。不注入。

## 7. 验收

`process-local-config.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-21-018",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CORE 合法 `name="mcp.local"` + `enabled` true + limits 下界 + `default="ask"` + LOCAL 合法 process-local `attachmentRef.id="att.local"` → `ok` |
| `extra-auth` | 根含 `authRef` → `MCP_INVALID_CONFIG` |
| `extra-revisions` | 根含 `protocolRevisions` → `MCP_INVALID_CONFIG` |
| `missing-transport` | CORE 合法四键、无 `transport` → `MCP_INVALID_CONFIG` |
| `missing-core` | LOCAL 合法 `{ transport }`、无 CORE 四键 → `MCP_INVALID_CONFIG` |
| `extra-autoAllow` | 根含 `autoAllow` → `MCP_INVALID_CONFIG` |
| `extra-root` | 根含 `fingerprint` → `MCP_INVALID_CONFIG` |
| `empty-id` | `attachmentRef.id=""` → `MCP_INVALID_CONFIG` |

另证：源码含 `validateMcpServerConfigCoreV1` 与 `validateMcpProcessLocalTransportV1` 调用；不得含 `classifyMcpTransportKindV1` / `classifyMcpToolPolicyDefaultV1` / `validateMcpServerLimitsV1` / `MCP_CONFIG_INVALID` / `MCP_ATTACHMENT_MISSING` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain`。001-CORE / 001-LOCAL 回归仍绿。合法五键整包喂 CORE 与整包喂 LOCAL 在 focused TS 另证二者拒绝、本刀接受。`transport.kind="http"`、`toolPolicy.autoAllow=[]`、attachmentRef `-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-21/p0/process-local-config.test.ts packages/sdk/test/item-21/p0/server-config-core.test.ts packages/sdk/test/item-21/p0/process-local-transport.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/mcp/domain/process-local-config.ts packages/sdk/test/item-21/p0/process-local-config.test.ts
git diff --check -- packages/sdk/src/mcp/domain/process-local-config.ts packages/sdk/test/item-21/fixtures/process-local-config.v1.json packages/sdk/test/item-21/p0/process-local-config.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CORE / LOCAL；抽出子集，不整包喂；不调 001-C～G 产品 / digest；不发明 `MCP_CONFIG_INVALID`
- [x] legal-min 合法；extra auth/revisions/autoAllow/root；missing-transport / missing-core / empty-id 为 `MCP_INVALID_CONFIG`
- [x] 不改 CORE / LOCAL / 001-C～G 产品；21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 autoAllow / protocolRevisions / authRef / argv / fingerprint / snapshot / 独立 CORE wrap / 整包喂 CORE / 把 21-001-A 或 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 21-001-A / 001-B / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
