# ITEM-06-admin-registry

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-06-001](./work-orders/WO-ITEM-06-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-06-002](./work-orders/WO-ITEM-06-002.md) | `ready` | `blocked` |
| 3 | [WO-ITEM-06-003](./work-orders/WO-ITEM-06-003.md) | `ready` | `blocked` |
| 4 | [WO-ITEM-06-004](./work-orders/WO-ITEM-06-004.md) | `ready` | `blocked` |
| 5 | [WO-ITEM-06-005](./work-orders/WO-ITEM-06-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-06-006](./work-orders/WO-ITEM-06-006.md) | `ready` | `blocked` |
| 7 | [WO-ITEM-06-007](./work-orders/WO-ITEM-06-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-06-008](./work-orders/WO-ITEM-06-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-06-009](./work-orders/WO-ITEM-06-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-06-010](./work-orders/WO-ITEM-06-010.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-06-001 已完成：`ExactRef` / `OwnerScope` 直接消费 `packages/sdk/src/kernel/identity.ts` 唯一 declaration，Host contract 仅保留 compatibility type re-export；generic Admin error、exact-ref canonical bytes、不可搬运的 canonical definition issuance 与 immutable snapshot primitive 已通过 closed oracle、mutation、strict typecheck 和必要静态边界检查。后续仍须按各 WO 页首前置解锁，不授权直接跳到 WO-002。

执行依赖补充：WO-ITEM-06-005 的 executable attachment seam 明确依赖 accepted WO-ITEM-06-006；因此前置实现解除后先执行 WO-006，再回到仍有跨 Item source blockers 的 WO-005。编号仍表示设计拆分，不授权跳过任一 WO 页首状态。

WO-ITEM-06-004 的通用delete source不再等待任何domain registration：ITEM-02三项前置已done，当前只等待WO-ITEM-06-001/002真实source。它自己交付唯一production `createNoActiveReferenceTruthAdapter`，只供owner Contract明确没有active reference create path的kind消费，并以target-row Store seam验收。Model在WO-ITEM-03-007只硬编码declaration后消费该factory，因此没有互等；Artifact/AppData已有active relation，仍禁止使用此factory，它们各自的deny-while-referenced activation/conformance继续等待真实domain transaction adapter。

WO-ITEM-06-007 的 conformance factory/seed/evidence设计已写清，但其`frozen-resolution` scenario仍缺accepted WO-005 typed use driver；因此WO-005仍为`incomplete`时，WO-007也保持`incomplete/blocked`。这不是ACT-008/009/010依赖，也不能用untyped callback、scripted test double或Memory result绕过。

WO-ITEM-06-008 的14 registration + 2 N/A topology、manifest聚合和focused validation也已细化，但仍直接依赖accepted WO-007 production result，以及13个domain owner尚未分配的14个named production factory exports；ITEM-29/31还需把N/A边界写入owner Contract。因此WO-008保持`incomplete/blocked`，不得先提交pending、scripted、手填digest或partial matrix。
