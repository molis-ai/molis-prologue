# WO-ITEM-24-017 OBS-M3 inspect leftover-pin Runtime Core

> ITEM-24 唯一 OBS-M3 writer。阶段 3：把 `inspectM3Redlines` leftover-pin 已验收 Runtime Core attachment。`createM3StartSourceV1` 现为 01-029 生产构造，不再当 facade 禁令。`workspaceLink` 不再把 `permissionProfile:` 误判为 `file:`。不声称 execute / activate-turn。不得占用 `CTR-ITEM-24-022` / `FX-ITEM-24-001`～`018`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-24` / `ACT-ITEM-24-017` / `CTR-ITEM-24-024` / `BEH-ITEM-24-019` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/2` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `OBS-M3 inspect leftover-pin` |
| 前置 | `WO-ITEM-24-016`、`WO-ITEM-01-029`、`WO-ITEM-01-040` accepted |
| 后继 | 重跑 OBS-M3；不把 01-014 / 01-015 / 08-006 leftover 标 ready |
| 迁移分类 | `全新组装`；vendor copy=`0` |

OBS-M2 在 Node `24.14.0` 下 mandatory 已 `pass`。OBS-M3 live inspect 现 `FACADE_UNBOUND`（`!createM3StartSourceV1` 与 01-029 冲突）与 `WORKSPACE_LINK`（`permissionProfile:` 含子串 `file:`）。本页唯一 leftover-pin 这两条 inspect。不改 catalog 21 行。不实现业务。不声称 Host/Provider pass。

## 1. 功能与目标

`inspectM3Redlines`：

- `facadeBound` 仍要求 `createM3RuntimeAttachmentV1` + `get agent()` / `get tool()` / `get policy()` + `createM3AgentLoopSourceV1` / `createM3ToolBrokerSourceV1` / `createM3PolicySourceV1`
- `facadeBound` **要求** `m3.includes("createM3StartSourceV1")`（不再 `!includes`）
- 仍禁止 `activateAgentTurnV1` / `scriptedAgentTurn` 出现在 m3-runtime 源码
- `workspaceLink` leftover-pin `(?:^|[^A-Za-z])(?:file|workspace):`，`permissionProfile:` 不得命中

非目标：不改 21-row catalog。不声称 execute / activate-turn。Host command 增量=`0`。不把 01-014 / 01-015 标 ready。不把 M3 milestone 标 completed 直到 OBS-M3 overall pass。

## 2. 必要背景与系统边界

24-016 冻的是 01-027 thin facade。01-029 unique 构造 `createM3StartSourceV1`。inspect 仍禁该符号即假阴性。`file:` 裸 includes 把 `Profile:` 当协议。ITEM-24 只改 inspect；不改 composition 产品。

## 3. 架构位置与调用链

```text
verify-m3-gate.mjs#inspectM3Redlines
→ facadeBound leftover-pin 01-029 startSource
→ workspaceLink leftover-pin 非字母前缀 file:|workspace:
→ OBS-M3 inspect 行不再 FACADE_UNBOUND / 假 WORKSPACE_LINK
```

## 4. 技术逻辑

只改 `scripts/verify-m3-gate.mjs#inspectM3Redlines` 与 focused `m3-release-gate.test.ts`。catalog / judge / digest tag 不变。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-24-024

- **Surface：** `scripts/verify-m3-gate.mjs#inspectM3Redlines`。不改 `M3_GATE_ROW_CATALOG`。`contractId` 行仍 `CTR-ITEM-24-023`。
- **输入 / 输出：** 三源码字符串。`facadeBound=true` 当且仅当 §1 闭集。`workspaceLink=true` 当且仅当 `(?:^|[^A-Za-z])(?:file|workspace):` 命中。`deepImport` 规则不变。
- **稳定错误：** inspect 失败仍 `FACADE_UNBOUND` / `WORKSPACE_LINK` / `DEEP_IMPORT`。不得新增 OBS_* 码。
- **Mock / 消费方：** focused `FX-ITEM-24-019`。24-016 judge 回归。Memory 不证明 Host。
- **版本：** `1`。去掉 startSource 要求、恢复裸 `includes("file:")`、升 execute 为 breaking。本条 **不** supersede CTR-ITEM-24-023 catalog。

## 6. 行为与边界

允许修改：

```text
scripts/verify-m3-gate.mjs
packages/sdk/test/governance/m3-release-gate.test.ts
packages/sdk/test/fixtures/item-24/m3-inspect-runtime-core.v1.json
docs/items/ITEM-24-observability-quality/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-017.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止改 composition / RC / clean-consumer 产品。禁止占用 `FX-ITEM-24-001`～`018`。禁止 wrapping 08-006 leftover。禁止把 01-014 / 01-015 标 ready。数字字面不得下划线。

N/A：Host/Provider/Tauri execute。secret：receipt 不得含 path。

### BEH-ITEM-24-019

Given current m3-runtime 含 `createM3StartSourceV1` 且无 `activateAgentTurnV1`，When `inspectM3Redlines`，Then `facadeBound=true`。Given `permissionProfile:`，Then `workspaceLink=false`。Given 真 `file:` / `workspace:` 协议，Then `workspaceLink=true`。Host command 增量=0。不声称 OBS-M3 overall pass 直到重跑。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-24-019",contractVersion:1,cases:[...]}`。至少：

1. live sources `inspectM3Redlines` = `{facadeBound:true,deepImport:false,workspaceLink:false}`
2. `M3_RUNTIME` 含 `createM3StartSourceV1`；不含 `activateAgentTurnV1`
3. 源码 workspaceLink 用 `(?:^|[^A-Za-z])(?:file|workspace):`，不得裸 `joined.includes("file:")`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/m3-release-gate.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
```

## 8. 失败与恢复

无 durable 行。inspect 假阴性仍 overall fail。崩溃后重跑 verify-m3-gate。

## 9. 开工顺序

24-016 + 01-029 + 01-040 accepted → 冻结 CTR-ITEM-24-024 revision 1 → Contract r1 → 实现 inspect leftover-pin + fixture → 回归 focused 两遍 + tsc/architecture/write-owners/docs/API baseline → implementation Blocker/P1=0 → `ready/done/accepted`。
