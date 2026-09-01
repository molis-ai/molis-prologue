# session

一次连续对话的范围，以及里面每一次「干活」（operation / attempt）。事件日记和大结果也挂在这里。它不是 Agent 循环，也不发模型。

旧代码实际在做这些事：

- **会话本身。** 状态 active / archived / purging / purged。持久化 ephemeral 或 encrypted（加密会话绑 secure-content 密钥域）。清空时要有密钥销毁证明，不能只把标题改成已删。
- **操作和尝试。** operation 是一次请求到终态：prepared → running → completed / failed / cancelled / reconciliation_required。attempt 是这一次真正派出的那一回：prepared → dispatched → receiving → committed，或 failed / cancelled / unknown。重试是新 attempt，不是改历史。
- **事件按序。** event journal 记下操作命令、agent-run 迁移、任务板变更这些事实，带 cursor，可订阅。载荷是安全值，不夹带密钥。
- **大结果。** result-resource 把超大文本/二进制/JSON 分块存，用途包括模型输入、导出。保留策略：跟会话走、到期、或钉住。
- **重启后问清楚。** recovery 看 operation / event / resource / 外部结果各自是齐了、还在pending、还是不可用。agent-lifecycle 绑定把 Agent 的 run 对上这里的 operation。

## 现役怎么拆

- `core/`：Session / Operation / Attempt 状态、事件顺序和结果保留规则。
- `api/`：开会话、看事件、取结果、问恢复状态的入口。
- `plugin/`：大结果存储实现可换，序号和租约规则仍在 core。

现役尚未实现。不从 Archive 迁回源码。
