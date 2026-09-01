# subagent

从当前会话再分出一个工人去做一块活，不是第二个 Runtime。父还在，子有预算、有租约、干完要把结果交回来。

旧代码实际在做这些事：

- **生成。** spawn 绑父 session / operation，带预算和幂等键。可以指定角色（spawn-character）、一次分出几个（fanout）、合成策略（require_all / allow_partial / fail_fast）。
- **工人租约。** worker 要 claim / renew / release。lease 状态 active / released / lost。丢了租约就不能继续当这个子 Agent。
- **分支。** 一条工作分支 active / promoted / archived。promote 才把结果抬回父侧。
- **人可以插手。** intervene：准备意图、看对权限的影响、留下回执。control-receipt 记下暂停/取消这类控制。
- **结果信封。** 摘要、结构化结果、引用的资源、证据。outcome：completed / failed / cancelled / reconciliation_required。父用 wait 等一组子目标。

子 Agent 动手仍然走同一套 effect / policy / Host，不因为是「子」就绕过授权根。

## 现役怎么拆

- `core/`：生成、租约、分支、插手和结果信封规则。
- `api/`：分出、等待、收回子 Agent 的入口。
- `plugin/`：工人怎么跑可换；预算、租约和权限不能换掉。

现役尚未实现。不从 Archive 迁回源码。
