# Development control plane

开发入口：[`ssot.md`](./ssot.md)。

- `ssot.md` 是里程碑、Item、依赖、状态与完成证据的唯一真相源。
- 每个 Item 的设计位于 `../items/ITEM-*/`，固定包含 `plan.md`、`contract.md`、`behavior.md`。
- [`work-order-schema.md`](./work-order-schema.md) 是原子执行授权和 Evidence Manifest 的唯一格式；Work Order 不复制 Item 实时状态。
- [`execution-readiness-audit.md`](./execution-readiness-audit.md) 记录另一 Runtime 是否可无猜测执行的审计快照，不是状态 owner。
- 产品范围以 [`../requirements.md`](../requirements.md) 为准；系统不变量以 [`../architecture.md`](../architecture.md) 为准。
- 不在本目录创建第二份进度表、看板导出或重复 checklist。
