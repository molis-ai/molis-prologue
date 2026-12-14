# 运行中心跳注册表已退役

后台重复执行使用[本机队列](./queue.md)，不再提供 `runtime.heartbeats` 和 `createHeartbeatRegistry`。App 提供 `onQueuedWork`，用 `sessionRef` 重新打开会话，按 `ref.id` 与 `occurrence` 识别本期，交由原执行链处理。

`queue.enqueue` 接收首次 `dueAtMs` 和可选 `everyMs`。停止后续触发用 `queue.cancel`。需要对账时只对读到的那次执行做决定。业务补跑策略由 App 指定。没有继续存活的 Host 进程，关闭窗口就不能声称任务仍在执行。
