# ITEM-36-plan-review-disposition

轻量治理 Item：把 [`docs/product/plan-review.md`](../../product/plan-review.md) 中的历史建议与当前产品真相源逐项对照，记录明确裁决，并生成面向维护者的汇总与后续 owner 路由。

本 Item 只拥有 `disposition.md` 与 `disposition-summary.md` 两份治理投影。它不实现建议中的功能，不修改 requirements、architecture、roadmap 或目标 Item，也不替一骏或授权维护者作产品选择。

## 文档

- [Plan：目标、调用链、Actions 与退出门](./plan.md)
- [Contract：inventory、decision 与 summary 的闭集](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## 执行链

```text
historical review + current truth
→ WO-001 canonical inventory
→ WO-002 explicit product disposition
→ WO-003 deterministic summary / owner routing
```

## Work Orders

| 顺序 | Work Order | 设计 | 执行 | 阻塞原因 |
|---:|---|---|---|---|
| 1 | [WO-ITEM-36-001](./work-orders/WO-ITEM-36-001.md) | `ready` | `blocked` | 等待顶层治理 fixed point 被维护者接受并重签 source pins |
| 2 | [WO-ITEM-36-002](./work-orders/WO-ITEM-36-002.md) | `ready` | `blocked` | 等待 WO-001 完成并交付 exact 170-row inventory |
| 3 | [WO-ITEM-36-003](./work-orders/WO-ITEM-36-003.md) | `ready` | `blocked` | 等待 WO-002 完成、170 行全部 resolved 且交付 exact SHA |

任何 `pending` review 行都不能被默认当成 1.0 必做；`already_in` 也只表示已有 current owner，不代表实现已经完成。
