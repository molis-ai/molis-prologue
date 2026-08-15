# WO-ITEM-27-002-B collection Admin purge persist

> 本页只登记 owner 切分与精确 blocker。**不可开发。** 不得标 `ready/ready`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-002` 补刀（Admin delete + `purging/purged` 落盘） |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论

**不可开始开发。** 007-C 只清 record header，collection 仍 ready。要把 Domain `purge_started → purged` 落盘，必须由 **002 owner** 调 ITEM-06 delete，并接真实 `deny_while_referenced`。007 不得第二 writer 改 Admin 行。

| 精确 blocker | Owner | 状态 |
|---|---|---|
| `BLOCK-27-002-B-01` Admin delete | ITEM-06 | 002 第一刀明确不调用 delete。本页必须消费 `AdminDeleteService` + `deny_while_referenced` |
| `BLOCK-27-002-B-02` AppData reference truth | ITEM-27 + 06 | `app-data-collection` **禁止** `createNoActiveReferenceTruthAdapter`。真实 adapter 路径（`app-data/ports/admin-reference-truth.ts` + Host/Rust）未 accepted；与 27-008 crate owner 可能重叠 |
| `BLOCK-27-002-B-03` 007-C header 清完 | ITEM-27 | 007-C 实现中/后 accepted 才可编排「header 已空 → Admin tombstone」 |
| Host `app-data@1` / 27-008 | ITEM-02 + 12 | **N/A 本页不得发明**；也不得把 Memory 冒充跨进程 reference 原子性 |

10-002 / 12-005 / 13-004 / 27-008 **不得**借本页标 ready。

## 1. 功能与目标

让 ready metadata collection 在 header 已空之后进入 Domain `purging` 并落 Admin `tombstone_intent`，最终 `purged`。用户不能再对该 collection CRUD。

> 候选描述。Contract 未冻，不可实现。

## 2. 必要背景与系统边界

待设计：002 第一刀只 register/update/get/list/attach。Domain 已有 purge 边。ITEM-06 要求 AppData 用真实 relation transaction，禁止 no-active factory。

明确非目标：007-C 已做的 header `value=null`；27-008 Host CommitPort；key-first SecureContent；把 007-D 提前冻 ready。

## 3. 架构位置与调用链

待设计。候选链：007 确认 header 已空 → 002-B `purgeCollection` → Domain `purge_started` → ITEM-06 delete(`deny_while_referenced`) → `purged`。

## 4. 技术逻辑

待设计。必须先裁：谁写 Admin 行、reference truth 文件 owner、Memory 是否足以证明 `deny_while_referenced`。

## 5. Contract

待设计。未完成前不得编码。

## 6. 行为与边界

待设计。任何产品写入越界。

## 7. 验收

待设计。页首保持 `incomplete/blocked`，直到上表 blocker 关闭并冻 exact allowlist/argv。

## 8. 失败与恢复

当前任何产品写入都属于越界。不得用 007-D 改 002 文件，不得 Memory 冒充 008。

## 9. 开工顺序

1. 关闭 `BLOCK-27-002-B-01/02`（真实 reference truth + 06 delete 接线许可）。
2. 007-C `done/accepted`。
3. 补齐第 1–8 节并冻 Contract 后才可将本页标 `ready/ready`。
