# Prologue 文档

现役文档只回答四件事：做什么、怎样分层、按什么顺序做、眼前这一刀怎么实现。

| 问题 | 唯一来源 |
|---|---|
| 产品是什么、长期需要哪些能力 | [`product/requirements.md`](./product/requirements.md) 与 [`product/requirements/`](./product/requirements/) |
| 系统怎样分层、哪些边界不可破坏 | [`product/architecture.md`](./product/architecture.md) |
| **按什么顺序做、当前做哪一项、做到哪了** | [`slices/requirement-order.md`](./slices/requirement-order.md) |
| 某一项算不算做完 | 该项需求分册里的「怎样才算这块可用」 |
| 最终结果、主线、完成证据下限、工程边界 | [`../GOAL.md`](../GOAL.md) |
| 当前这一刀如何实现和验收 | [`slices/`](./slices/) 下标记为 active 的切片 |

旧 roadmap、Item、Work Order、评审和实现说明已移入 [`../Archive/`](../Archive/README.md)，全部为 `RETIRED`，不再是开发入口；其中的旧实现可作行为参考，索引在该目录 README。
