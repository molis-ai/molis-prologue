# session

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/session/`](../../../../docs/product/requirements/kernel/session.md)
> 进入队列：第 3 段

## 唯一职责

一次连续交互的范围，以及范围内的 Run：状态、尝试、事件顺序与游标、终态、对账分类、分支与导出。

## 不拥有

不发模型请求、不执行工具。Agent 和 Function 请求开始/继续/取消，但不能自己另记一份终态。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.session.branchSummaryChars`（默认 2000）、列表分页。
- **不可配（硬边界）：** 导出脱敏正则；事件顺序与游标。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `session` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **会话本身。** 状态 active / archived / purging / purged。持久化 ephemeral 或 encrypted（加密会话绑 secure-content 密钥域）。清空要有密钥销毁证明，不能只把标题改成已删。
- **操作和尝试是两层。** operation：prepared → running → completed / failed / cancelled / reconciliation_required。attempt 是真正派出的那一回：prepared → dispatched → receiving → committed，或 failed / cancelled / unknown。**重试是新 attempt，不是改历史。**
- **事件按序。** event journal 记操作命令、agent-run 迁移、任务板变更，带 cursor，可订阅。载荷是安全值。
- **重启后问清楚。** recovery 看 operation / event / resource / 外部结果各自是齐了、还 pending、还是不可用。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
