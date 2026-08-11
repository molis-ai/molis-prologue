# 产品与方案入口

本目录集中“为什么做、要做什么、系统边界是什么”。

| 内容 | 唯一真相源 |
|---|---|
| 产品范围、需求 ID、优先级、验收意图 | [`requirements.md`](./requirements.md) |
| 架构边界、依赖方向、调用链和不变量 | [`architecture.md`](./architecture.md) |
| 真实消费者与端到端场景 | [`scenarios.md`](./scenarios.md) |
| 市场与产品参考事实 | [`market-reference.md`](./market-reference.md) |
| 参考源码审计结论 | [`reference-code-summary.md`](./reference-code-summary.md) |
| Review 原始输入与吸收记录 | [`plan-review.md`](./plan-review.md) |

执行具体任务时不需要通读本目录。对应的 `WO-*.md` 必须已经写清必要背景、约束和验收；只有新增需求、改变产品范围或发生架构冲突时，才回到本目录更新设计。
