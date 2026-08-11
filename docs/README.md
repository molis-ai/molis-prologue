# Prologue 文档

`docs/` 只保留两类内容：

```text
docs/
├── product/   # 产品需求、架构、场景和研究输入
└── items/     # 36 个能力；设计、Work Order 和附属资料都跟随所属 Item
```

## 从哪里开始

- 看产品：从 [`product/requirements.md`](./product/requirements.md) 开始，再看 [`product/architecture.md`](./product/architecture.md)。
- 开发：从 [`items/README.md`](./items/README.md) 选择一个 Item。
- 执行一个 Work Order：打开该 Item README 中对应的 `work-orders/WO-*.md`。这就是唯一开工文件。
- 看项目状态：进入 [`roadmap.md`](./items/ITEM-01-repository-governance/roadmap.md)。
- 看 Adeptify / Nexus 迁移：进入 [`ITEM-30 migration`](./items/ITEM-30-adeptify-compat-migration/migration/README.md)。

## 文档规则

- Item 级共享设计只写在该 Item 的 `plan.md`、`contract.md`、`behavior.md`。
- 每个 Work Order 的功能、必要背景、架构、技术逻辑、Contract、边界和验收全部展开在自己的 `WO-*.md`。
- 不维护额外的机器授权、派发包、trace/evidence manifest 或证据目录；代码、测试、Git 与 CI 就是交付记录。
- `WO-*.md` 缺任一必要章节时必须显示 `incomplete`，该任务不可开发。
