# WO-ITEM-24-015 OBS-M2 direct release check

> 本 WO 不实现业务能力，只对 M2 已装配产品做 requirement-aware、可重跑的直接检查。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-015` / `CTR-ITEM-24-022` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `M2 release gate` |
| 前置 | `WO-ITEM-01-026` accepted |
| 后继 | M3 实现队列 |
| 迁移分类 | `全新实现` |

## 1. 功能与目标

执行并裁决 M2 的真实 public/package/consumer/恢复证据，包括typed Model/Function、Session与AppData CRUD/query，输出单一 `pass|fail|not_run` receipt，防止用 type-only、Mock、source scan 或局部测试宣称 M2 已完成。

## 2. 必要背景与系统边界

本检查消费当前代码、Git revision、命令结果与真实 consumer receipt，不复制 requirement 状态，不生成 evidence 目录。OBS owner 只验证 freshness、coverage 与红线；不修业务实现。

## 3. 架构位置与调用链

```text
current M2 requirements + accepted WOs
→ run exact public/host/recovery/consumer commands
→ closed result rows
→ deterministic M2 gate receipt
```

## 4. 技术逻辑

每个 required row 绑定 requirement/Contract、命令、current revision、result 与 evidence kind。任一缺失、失败、wrong revision、Mock-as-Host、workspace link、deep import、`facadeBound:false` 或未解释 smoke 均不能 pass。optional real Provider/Tauri 可为 `not_run`，但必须与 mandatory synthetic/Host-contract evidence 分开。

## 5. Contract

`CTR-ITEM-24-022` / `BEH-ITEM-24-017`。输出 closed `M2GateReceiptV1{schemaVersion,revision,state,rows,receiptDigest}`；`state=pass` 当且仅当 mandatory rows 全 pass、Blocker/P1=0、consumer receipt current。receipt 不含日志正文、secret、绝对路径或 mutable source hash。

## 6. 行为与边界

允许修改：

```text
scripts/verify-m2-gate.mjs
packages/sdk/test/governance/m2-release-gate.test.ts
docs/items/ITEM-24-observability-quality/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-015.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改模块实现、fixture expected 以制造通过、CI/publish、M3 source。

## 7. 验收

judge self-test 必须接受完整 current receipt并拒绝 missing/failed/stale/wrong-revision/Mock-only/deep-import/workspace-link/facade-unbound mutants。随后运行 M2 exact commands、docs/architecture/API/diff 与 fresh A 级 review。

## 8. 失败与恢复

命令 crash/timeout 记 fail 或 not_run（仅 optional）；不得沿用旧结果。修正业务后重新完整运行一次，不增设状态数据库。

## 9. 开工顺序

01-026 accepted → 冻结 exact command rows → judge self-test → current run → review → 协调者串行把 M2 标 accepted 并开放 M3。
