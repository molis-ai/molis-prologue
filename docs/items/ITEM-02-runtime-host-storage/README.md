# ITEM-02-runtime-host-storage

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-02-001](./work-orders/WO-ITEM-02-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-02-002](./work-orders/WO-ITEM-02-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-02-002-A](./work-orders/WO-ITEM-02-002-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-02-002-B](./work-orders/WO-ITEM-02-002-B.md) | `ready` | `done` |
| 5 | [WO-ITEM-02-002-C](./work-orders/WO-ITEM-02-002-C.md) | `ready` | `done` |
| 6 | [WO-ITEM-02-002-D](./work-orders/WO-ITEM-02-002-D.md) | `ready` | `done` |
| 7 | [WO-ITEM-02-002-E](./work-orders/WO-ITEM-02-002-E.md) | `ready` | `done` |
| 8 | [WO-ITEM-02-003](./work-orders/WO-ITEM-02-003.md) | `ready` | `done` |
| 9 | [WO-ITEM-02-004](./work-orders/WO-ITEM-02-004.md) | `ready` | `done` |
| 10 | [WO-ITEM-02-005](./work-orders/WO-ITEM-02-005.md) | `ready` | `done` |
| 11 | [WO-ITEM-02-005-A](./work-orders/WO-ITEM-02-005-A.md) | `ready` | `done` |
| 12 | [WO-ITEM-02-006](./work-orders/WO-ITEM-02-006.md) | `ready` | `done` |
| 13 | [WO-ITEM-02-006-A](./work-orders/WO-ITEM-02-006-A.md) | `ready` | `blocked` |
| 14 | [WO-ITEM-02-007](./work-orders/WO-ITEM-02-007.md) | `ready` | `blocked` |
| 15 | [WO-ITEM-02-008](./work-orders/WO-ITEM-02-008.md) | `ready` | `blocked` |
| 16 | [WO-ITEM-02-009](./work-orders/WO-ITEM-02-009.md) | `ready` | `blocked` |
| 17 | [WO-ITEM-02-010](./work-orders/WO-ITEM-02-010.md) | `ready` | `blocked` |
| 18 | [WO-ITEM-02-011](./work-orders/WO-ITEM-02-011.md) | `ready` | `blocked` |
| 19 | [WO-ITEM-02-012](./work-orders/WO-ITEM-02-012.md) | `ready` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-02-007 的七项 source Contract 设计已分别收敛到 ITEM-01/02/04 权威 owner，因此设计状态为 `ready`。其 execution 仍须等待 `WO-ITEM-01-011`、`WO-ITEM-02-002-B`、`WO-ITEM-02-002-C`、`WO-ITEM-02-006`、`WO-ITEM-02-006-A`、`WO-ITEM-04-003-A` 全部验收；未满足时不得写入 lifecycle 产品文件。

WO-ITEM-02-005-A 的 additive SecureContent source amendment 已通过 Terra 实现、自测与 Sol 独立复审：Host 内生 Session key scope，JS 永不接触 key bytes。它已解除 WO-ITEM-04-002 的 source blocker；真实 Tauri 与 MemoryHost 实装仍分别归 WO-ITEM-02-008/009。

WO-ITEM-02-002-D 的 `shared-kernel-ref-owner-v1` 已通过 Terra Max 实现、自测与 Sol XHigh 独立复审：`ExactRef<K>` / `OwnerScope` 的唯一 declaration owner位于 `kernel/identity.ts`，Host contract只保留 type-only compatibility re-export且未扩大 package surface。四个 accepted post-amendment SHA已写回任务书，ITEM-04 的 Domain source-conformance amendment现可执行。

WO-ITEM-02-002-E revision 2 已 `done/accepted`：Kernel是稳定runtime error唯一implementation owner，Host仅exact compatibility re-export，Clock改为同层import；四suite `46/46`、strict与zero-drift通过，34个code/policy/context/descriptor无漂移，Atomic CASE-A01～A11保持不变。五个accepted output SHA已回填任务书，现已解锁WO-ITEM-04-002-A。
