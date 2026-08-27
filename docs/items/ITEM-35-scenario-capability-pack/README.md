# ITEM-35-scenario-capability-pack

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## 一句话

让 App 通过 **安装标准结构的场景/能力包（Scenario Capability Pack）**，把同一套 Prologue SDK 适配到 Coding、科研、数据分析等专业场景——**不只靠 Skill 改提示**，而是从 **策略剖面、Character Fleet（每角色独立 Skill Set）、Plan 规划配置、装配、权限与记忆策略** 做可证明的场景化差异；产品 UI/商店仍归 App。

**Plan 模式**：引擎已有 `mode=plan`（A-08）、Exit Plan 门（A-08b）、TaskBoard 拆任务（A-07）。场景包可配置专职 **planner Character** 与场景化拆分偏好，不另造 Plan 运行时。

本 Item 的场景产品能力整体为 **P1**；`SCEN-05` 的安全地板是独立的 **P0 security gate**，任何 P1 实现都不得以未完成为由放宽该门。当前八份整页 WO 均因 source / owner Contract 尚未冻结而保持 `incomplete / blocked`。独立切片 `WO-ITEM-35-001-A` 只冻 `sourceKind` 四字面。

## Item 设计

- [Plan：诉求、目标、边界、依赖与 Actions](./plan.md) ← **先读「产品诉求」**
- [Contract：包结构、安装 API、错误、Mock、版本](./contract.md)
- [Behavior：安装、切换、卸载、失败与安全行为](./behavior.md)

## 与相邻 Item 的边界（摘要）

| 事项 | Owner |
|---|---|
| 包 schema、安装编排、enable/disable、场景切换合同 | **ITEM-35（本 Item）** |
| strategy registry / capability truth / standard 预设解析 | **ITEM-01**（本 Item 只提交 profile / 引用，不实现领域策略） |
| Skill/MCP/Hook/动态 Tool 声明等 **内容贡献** 的安装落地 | **ITEM-22** 及 20/15/21/14（本 Item 委托，不第二写 registry） |
| Character 预置执行档案 | **ITEM-18** |
| recipe/material → ContextPack | **ITEM-11**（R51 落地后） |
| Memory 注入 / 自动提炼 policy | **ITEM-19 / ITEM-34** |
| 安全硬边界 | **ITEM-12 / 10 / 04 / Host**（本 Item 永远碰不到） |
| package export、root facade、API report 与 packed consumer owner cut | **ITEM-01**（本 Item 只提交 additive public module / DTO） |

## Work Orders

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-35-001](./work-orders/WO-ITEM-35-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-35-001-A](./work-orders/WO-ITEM-35-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-35-001-B](./work-orders/WO-ITEM-35-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-35-001-C](./work-orders/WO-ITEM-35-001-C.md) | `ready` | `done` |
| 2 | [WO-ITEM-35-002](./work-orders/WO-ITEM-35-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-35-003](./work-orders/WO-ITEM-35-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-35-004](./work-orders/WO-ITEM-35-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-35-005](./work-orders/WO-ITEM-35-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-35-006](./work-orders/WO-ITEM-35-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-35-007](./work-orders/WO-ITEM-35-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-35-008](./work-orders/WO-ITEM-35-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-35-009](./work-orders/WO-ITEM-35-009.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-35-001-A` 已 `ready / done / accepted`：纯 Domain `classifyScenarioPackSourceKindV1`（`local|fixed-git|catalog-draft|app-embedded`）。focused 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-35-001`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-35-001-B` 已 `ready / done / accepted`：纯 Domain `classifyScenarioPackMemoryWritePolicyV1`（`deny|explicit-only|policy-governed`）。focused 8/8，001-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-35-002`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。

`WO-ITEM-35-001-C` 已 `ready / done / accepted`：纯 Domain `classifyScenarioPackMemoryScopeV1`（`session|character|app|owner`）。focused 9/9，001-B 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-35-003`。不得把 001 整页或 10-002 / 12-005 / 13-004 / 08-004 标 ready。不得再冻 35-001-D（mode / refinement / strategy 是外国 owner）。

`WO-ITEM-35-009` 已 `ready / done`：R-F Scenario-pack module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-35/p0 两次 `4/29`，`ARCHITECTURE_VALID`。不解冻 001 整页与 002～008，不进入 M2。
