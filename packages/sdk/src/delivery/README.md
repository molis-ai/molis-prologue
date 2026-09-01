# delivery

同一个 App 里，两个 session 或 agent-run 之间传话。不是邮件，也不是对外 webhook。一份投递是封好的信封，加上这条信现在到哪了。

旧代码实际在做这些事：

- **信封。** 发送方和接收方只能是 session 或「绑在某 session 上的 agent-run」（endpoint）。带 correlation、可选 envelope-parent、TTL、时间。种类是 notify / request / response / handoff / status / cancel_request / inject_items。正文要么是有上限的内联文本/JSON，要么指向一份资源；inject_items 只能当 data 注入，不当指令。envelope-seal 把形状和 TTL 封死，改不了再发出去。
- **这条信走到哪。** snapshot 状态：queued → dispatching → delivered，然后 accepted / rejected / responded，或 expired / cancelled / reconciliation_required。state-transition 管这些边能不能走。snapshot-claim 表示有人认领，terminal 带 delivery-receipt，reply 把回应钉回去。
- **改状态要有回执。** mutation-receipt 记下改之前的快照、是否重放、CAS 版本。对不上版本就不能把「已送达」写成「已过期」。

这包只规定信封和状态。真正跨进程投递的通道可以换，事实不能换。

## 现役怎么拆

- `core/`：信封形状、端点、状态迁移和回执规则。
- `api/`：发送、接受、回应跨会话消息的入口。
- `plugin/`：投递通道可替换，不改信封事实。

现役尚未实现。不从 Archive 迁回源码。
