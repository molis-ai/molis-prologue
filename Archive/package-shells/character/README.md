# character

角色是「这次谁在干活、带着哪套工具和人设」，不是 Agent 循环本身。一份角色有名字、状态，以及绑上去的提示词、技能、工具、MCP、权限和记忆策略。

旧代码实际在做这些事：

- **角色快照。** 从名字和状态（active / disabled / tombstoned）开始，再叠上 skill / tool / mcp-server 绑定、时间戳、prompt-template、开发者指令、permission-profile、memory-policy。snapshot-prompt 是其中「这份人设用哪条提示词」那一层。字段闭集，不夹带路径或可执行回调。
- **绑定可能不可用。** 某条 skill/tool 可能 missing、disabled、stale、denied。persist-bindings 按版本改绑定；对不上版本就冲突，不会偷偷用一份过期工具表。
- **启用、停用、删除都是比版本写入。** persist-character 新建/改定义；enable / disable / delete 走 CAS，避免两人同时改同一角色互相覆盖。
- **可以从目录安装。** catalog-install 把一条 character-catalog-entry 装进当前 owner，对上内容摘要才收下。
- **这次运行用谁。** executor-kind 是「指定角色」还是「默认执行者」；execution-profile 预设 default / worker / explorer，只是角色侧的运行口味，不代替 Agent 的 plan/build/ask/debug。
- **查询。** get-character / list 按 owner 取当前角色，列表有上限。

## 现役怎么拆

- `core/`：角色快照、绑定可用性、启用停用和安装规则。
- `api/`：选用、更新、列出、安装角色的入口。
- `plugin/`：App 自定义角色模板或安装来源，仍走同一套绑定和 CAS。

现役尚未实现。不从 Archive 迁回源码。
