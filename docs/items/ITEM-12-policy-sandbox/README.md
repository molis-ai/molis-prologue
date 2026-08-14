# ITEM-12-policy-sandbox

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-12-001](./work-orders/WO-ITEM-12-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-12-002](./work-orders/WO-ITEM-12-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-12-003](./work-orders/WO-ITEM-12-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-12-004](./work-orders/WO-ITEM-12-004.md) | `ready` | `done` |
| 5 | [WO-ITEM-12-004-A](./work-orders/WO-ITEM-12-004-A.md) | `ready` | `done` |
| 6 | [WO-ITEM-12-008](./work-orders/WO-ITEM-12-008.md) | `ready` | `done` |
| 7 | [WO-ITEM-12-009-A](./work-orders/WO-ITEM-12-009-A.md) | `ready` | `done` |
| 8 | [WO-ITEM-12-005](./work-orders/WO-ITEM-12-005.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-12-006](./work-orders/WO-ITEM-12-006.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-12-007-A](./work-orders/WO-ITEM-12-007-A.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-12-007-B](./work-orders/WO-ITEM-12-007-B.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-12-001 已 `done/accepted`：`policy-domain-v1` 五个pure domain module、`FX-ITEM-12-002` 24个closed case/8 mutants与exact七文件均已交付；最终focused 41/41、strict TypeScript、accepted owner regression 140/140及scoped diff全绿，复审Blocker/P1/P2为0。它只交付typed target/rule/matcher/total ordering，不交付最终allow/ask/deny、PolicyReceipt、Admin、Effect ledger或Host sandbox。Adeptify disposition为`借鉴`，本WO未复制vendor代码。

WO-ITEM-12-002 已 `done/accepted`：`policy-v1` pure application evaluator已交付fixed `hard deny → deny → ask → allow → default deny`、never ask→deny、bounded safe winner/explanation及closed 14-case/8-mutant oracle；focused `29/29`、WO-001 regression `41/41`与独立Sol终验全绿。它不交付profile/Admin/public、PolicyReceipt/approval ledger、Host或execution authority；下一顺序是闭合WO-003设计。

WO-ITEM-12-003 已 `done/accepted`：`permission-profile-v1` pure resolver交付 `strict/auto/dangerous → sandbox+approval+canonical rule-set refs`，focused `21/21`、accepted regressions `195/195`与独立Sol终验全绿。它不持有profile current/persistence，不实现Admin/public、rule resolution/evaluator、approval ledger或Host；下一顺序是闭合WO-004设计。

WO-ITEM-12-004 已`done/accepted`：exact四文件交付single-row aggregate `permission-rule-set` registration，14/14 fixture expected、8/8 behavioral mutants与额外Store/Clock hostile Proxy安全回归均通过；focused 23/23、strict、accepted owner regression 264/264及scoped diff全绿。实现复用ITEM-06 mutation/query/delete/no-active seams，无逐rule row、第二Store、public/profile/evaluator/approval/Host越界。

WO-ITEM-12-004-A已`done/accepted`：把ACT-004原先私有于Admin adapter的canonical definition serializer移回`policy/domain/rule-set.ts`唯一owner，并交付non-public SDK internal canonical bytes与direct content digest；Admin wire、codec与operation prefixes保持不变。Focused `9/9`、原Admin `23/23`、strict TypeScript与owner/source门全绿；fresh Terra额外验证hostile descriptor/Proxy `8/8`及真实snapshot/ledger DAG，Blocker/P1/P2=`0/0/0`。它已解除WO-009 `BLOCK-12-009-05`的definition digest半边；relation transaction半边已由accepted WO-ITEM-02-008-C与done/accepted WO-ITEM-12-009-A收口。迁移=`全新实现`、vendor copy=`0`。

WO-ITEM-12-008已`ready/done/accepted`：exact union20交付internal evaluate→Host issue/inspect/revoke、Host process-private authority table、TTL/restart/idempotency/capacity、独立receipt digest与closed safe error；它不签发approval grant/fence、不执行touch、不实现sandbox。最终TS focused 10/10、Rust authority 7/7、plugin 6/6、accepted predecessor 124/124、strict TypeScript、workspace all-targets与union20 diff全绿，fresh review Blocker/P1/必要P2=`0/0/0`。

WO-ITEM-12-009-A已`done/accepted`：它把accepted 008-C的optional exact4 Host/SQLite seam接成permission snapshot↔permission-rule-set relation Port，把CTR-ITEM-12-006改为required `referenceTruth`注入，并验证row+marker+edges+guard heads+receipts在一个`BEGIN IMMEDIATE`中all-or-none；typed get、reserved-kind fence、retained replay、legacy no-active compatibility、publish/delete race与descriptor-safe semantic graph均闭合。Official Vitest `65/65`、strict TypeScript、relation `18/18`、storage `6/6`、plugin `6/6`、PolicyReceipt `7/7`、Tauri relation `5/5`及workspace/fmt/scoped/public gates通过，fresh scoped review Blocker/P1=`0/0`。它关闭`BLOCK-12-009-05`，但不交付snapshot aggregate composition、context attachment/current、revalidate/handoff、release或GC；因此WO-009整体状态不变。
