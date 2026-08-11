# ITEM-36 Plan-review 综合裁决计划

## 1. Outcome

把 `docs/product/plan-review.md` 的 170 个 canonical review ID 与当前 requirements、architecture、roadmap 和目标 Item 对照，形成一条可恢复、可审计但不复制产品 owner 的治理链：

1. 建立逐 ID inventory；
2. 只记录一骏、授权维护者或 current truth 已明确给出的 disposition；
3. 从 resolved 表确定性生成一页式概览与 follow-up owner 路由。

本 Item 的完成表示“建议已分类并路由”，不表示任何建议已经开发、发布或从产品真相源删除。

## 2. 范围与非目标

### 2.1 canonical 输入范围

| 类别 | canonical ID | 数量 |
|---|---|---:|
| 主表 | `R1`～`R135` | 135 |
| 草案 | `DRAFT-A`～`DRAFT-E` | 5 |
| 缺口 | `F-01`～`F-25` | 25 |
| 治理建议 | `SR-01`～`SR-04` | 4 |
| 已明确 Shell 决议 | `DECISION-SHELL-01` | 1 |
| 合计 | 每个 ID 恰好一行 | 170 |

F 的历史重复表行只映射到同一个 canonical ID；不得用 range 或 topic 聚簇代替逐 ID 覆盖。

### 2.2 非目标

- 不实现 R / Draft / F / SR 对应功能，不创建 Runtime/API/registry/second owner。
- 不修改 product requirements、architecture、roadmap、其他 Item、产品源码、tests、package 或 lockfile。
- 不从 review 热度、实现现状、模型判断或相似名称推断产品决定。
- 不把 `drop` 直接执行为删除；不把 `deliver` 直接执行为开发；不把 `already_in` 解释为代码完成。
- 不建立额外归档、调度、独立审批系统或外部 taskboard。

## 3. Source precedence 与 owner

发生冲突时只按以下顺序判 current truth：

1. 当前 `docs/product/requirements.md` 与 `docs/product/architecture.md`；
2. 当前 ITEM-01 roadmap 的 primary owner、依赖、milestone 与状态；
3. 目标 Item 的 `README.md` / `plan.md` / `contract.md` / `behavior.md`；
4. `plan-review.md` 中日期更晚且明确 authorized 的 disposition；
5. 原始 review 建议与历史快照。

产品做/不做与优先级的唯一 owner 是一骏或一骏授权的维护者；ITEM36 只拥有两份投影文件。目标 Item 与 APP 是 follow-up owner，不是 ITEM36 的下游写权限。

## 4. 架构调用链与状态

```text
plan-review historical rows + current product truth
→ ACT-001 InventoryDocumentV1
     stage=inventory；confirmed current 可机械 resolved，其余 pending
→ ACT-002 ResolvedDispositionDocumentV1
     explicit decision；row revision CAS；最终 stage=resolved
→ ACT-003 DispositionSummaryDocumentV1
     exact counts + deterministic route rows；不改 owner source
→ product / Item owner 后续独立评审与 WO
```

```text
disposition.md: absent → inventory → resolving → resolved
disposition-summary.md: absent → summary
```

Source drift、preimage drift、invalid row、unresolved row 或 owner conflict 均保持原状态并零写。相同 command response-loss 后允许 byte-identical replay；不同 bytes 禁止 last-writer-wins。

## 5. Actions 与唯一写入

| Action | 交付 | 唯一 write allowlist | 直接前置 |
|---|---|---|---|
| `ACT-001` | canonical 170-row inventory | `disposition.md` | 顶层治理 fixed point accepted |
| `ACT-002` | explicit disposition，pending → resolved | `disposition.md` | WO-001 done/accepted |
| `ACT-003` | aggregate summary + follow-up owner routing | `disposition-summary.md` | WO-002 done/accepted；pending=0 |

每个 Action 的 denylist 都是仓库其余路径。ACT-003 的 route 只说“哪个 owner 需要审查什么类别”，不把 owner 的 product/doc change 写入本 Item。

## 6. Disposition 与 follow-up 语义

| disposition | 意义 | summary routing |
|---|---|---|
| `deliver` | 明确需要交付，已有 primary owner、priority、target | `owner_design_review` 或 `app_owner_review` |
| `defer` | 明确延后，有 owner、target 与可验证 trigger | `trigger_tracking`；`NEW_ITEM_REQUEST` 时为 `new_item_proposal_review` |
| `drop` | 明确不做，有 product/current-truth basis | `retirement_review`；不自动删除 |
| `already_in` | current truth 已有唯一 owner/pointer | 默认无 follow-up，不证明实现完成 |
| `doc_only` | 只需文档/命名/去重，无新用户功能 | `documentation_review` |

Summary 不能从 rationale 猜目标文件，也不能把 pointer 当 write authorization。任何需要改变 requirements、architecture、roadmap 或 Item 设计的动作，都由其 owner 后续另立 change/WO。

## 7. Validation

- ACT-001：170 ID exact coverage、current-truth pointer、source pins、safe summary、recovery/concurrency mutants。
- ACT-002：五种 disposition 不变量、explicit authority、row/document CAS、batch atomicity、privacy。
- ACT-003：exact aggregate counts、follow-up set equality、route mapping、source/preimage drift、deterministic summary。
- 全部任务：`node scripts/check-docs.mjs`、direct Node oracle、scoped whitespace、`git diff --check`；不使用 package-manager wrapper。

TypeScript/Vitest/Rust/package gates 对本 docs-only Item 为 N/A；不能为了形式新增产品或测试源码。

## 8. 退出门

- `disposition.md` 恰含 170 个 canonical ID，`stage=resolved`、pending=0、owner conflict=0。
- 每个 decision 有合法 authority/basis；deliver/defer 的 owner、priority、target完整，defer有trigger。
- `disposition-summary.md` 的所有计数可从 resolved 表独立复算，follow-up IDs 与 `summary_required` 集完全相同。
- Summary 不包含新产品决定、owner写入、secret、绝对路径、聊天正文或长 review 正文。
- 产品方或授权维护者接受 disposition 与 summary；后续 owner work 另行排期，本 Item 可标 done。
