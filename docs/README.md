# Prologue 文档入口

按任务选阅读路径；查规则与事实唯一归属见 [SSOT 索引](./SSOT-MATRIX.md)。本页只导航，不另维护第二套规则或进度账。

## 按任务阅读

| 要做的事 | 起点 | 按需继续 |
| --- | --- | --- |
| 产品定位、目标与需求 | [`../README.md`](../README.md) → [`../GOAL.md`](../GOAL.md) | [`product/requirements.md`](./product/requirements.md)（[分册](./product/requirements/README.md)） |
| 架构分层、插件槽与配置链 | [`product/architecture.md`](./product/architecture.md)（§16） | [`extension-seams.md`](./product/requirements/programs/extension-seams.md) · [`src/README.md`](../packages/sdk/src/README.md) |
| 桌面 Tauri 嵌入 | [`embedding-desktop.md`](./embedding-desktop.md) | [`host-contract`](../crates/prologue-host-contract/README.md) · [`host-tauri`](../crates/prologue-host-tauri/README.md) |
| 日常开发、验证与门禁 | [`../AGENTS.md`](../AGENTS.md) → [`DEVELOPMENT.md`](./development/DEVELOPMENT.md) | [`SSOT-MATRIX.md`](./SSOT-MATRIX.md) |
| 安全底线与反腐编码规范 | [`SECURITY-INVARIANTS.md`](./development/SECURITY-INVARIANTS.md) | [`CODE-QUALITY-AND-ANTICORRUPTION.md`](./development/CODE-QUALITY-AND-ANTICORRUPTION.md) |
| 代码审查与 PR 回归审计 | [`prologue-code-review`](../skills/prologue-code-review/SKILL.md) | [`SECURITY-INVARIANTS.md`](./development/SECURITY-INVARIANTS.md) · [`CODE-QUALITY-AND-ANTICORRUPTION.md`](./development/CODE-QUALITY-AND-ANTICORRUPTION.md) |
| 执行顺序、状态与缺口 | [`requirement-order.md`](./slices/requirement-order.md) | 各分册「怎样才算这块可用」 · [`slices/README.md`](./slices/README.md) |

## 文档退役策略

工作树不保留 `Archive/`。已完成切片、旧交接与评审在规则并入现役规范后即移除，完整历史留存于 Git。
