# 子代理 / 分叉默认承接父级授权（113-7 `XC-P01`～`XC-P08`、`OM-C03`、`OM-C04`、`OM-O01`（部分）、`OM-O06`、`OM-C06`（部分））

## A. 必须改

- 删除导出 `assertNoImplicitInheritance`。省略工具名单不再是错误。
- `SubagentRequest.tools` 变为可选（`readonly tools?: readonly string[]`）。直接读它的代码要处理 `undefined`（意思是「承接父亲的全部」）。
- `CacheSafeForkPlan.network.web` 的类型从字面量 `false` 改为 `boolean`；`CacheSafeForkInput.sharedPrefix[].role` 从 `"user"` 改为 `"user" | "assistant"`。
- 删除错误码 `DELIVERY_SCOPE_REQUIRED`。
- `SubagentEnvelope` 多了 `memory?: SubagentMemoryRecipe`（派出时的记忆配方）；自己构造 `SubagentEnvelope` 的代码不受影响（可选）。

## B. 行为变了

1. **`dispatch-subagent` 不给 `tools` 就承接这一跑授权的全部工具**：系统、插件、场景包、动态、MCP，含延后只列名字的。给了就只收窄到那几样（`[]` 仍是一样都不要）。永远不比父亲宽（C-11）。原来省略报 `TOOL_ARGUMENTS_INVALID`。例外：`board-plan` / `board-revise` 留在派发者手里，孩子不点名、点名都拿不到。
2. **有根的父亲派出的孩子也拿得到场景包工具与动态工具。** 原来只有无根父亲的孩子能拿到。
3. **出网默认承接。** `intersectPermissions` 和 `dispatch-subagent` 不点名出网时承接父亲的 `model` / `web`，只能用 `network: { web: false }`（或 `model: false`）关。原来 `web` 不点名就是关。
4. **孩子承接父亲这一跑的**：执行器覆盖（`startAgentRun({ runTool })`）、受信授权（`grants`：工具名以孩子那份为限，`paths: ["."]` 只在孩子与父亲同一个根时带）、挂载的资料与资产（`mount.sources` / `mount.artifacts`；固定文本资料 `mount.textResources` 不带）、`skillNames` / `mcpConnections` / `guardrailNames`。同一个根的普通子代理也承接 `projectTrusted` / `homeInstructions` / `nestedRules`（原来只有只读分叉）。记忆一律显式写进孩子的开始输入：父亲读、孩子的角色也读时才读（用父亲的配方），否则不读；一律不写。原来没给 `memory.facts` 的父亲派出的孩子会落到角色自己的上限（可能比父亲宽）。
5. **只读分叉（`cacheSafeFork: true`）不再因候选里有写 / 命令 / 往外送的工具报 `SUBAGENT_ESCALATION`**：这些被滤掉，只留 `read` 的（不点名就是父亲全部里的只读那些），并且不含标了 `read` 却会改状态的那几样：`command-stop`、`board-plan`、`board-revise`、`board-report`、`board-wait`、`session-create`、`session-fork`、`steer-subagent`、`dispatch-subagent`、`hand-off`、`leave-plan`。读网页算读：父亲开着 `web`，分叉也开着（原来强制关）。`prepareCacheSafeFork` 同理：非只读的滤掉不抛错，新增 `web` 入参；`sharedPrefix` 收已提交的 `user` / `assistant` 轮，只拒 `system`。`staticPrefixHash` 的算法把角色算进去了，同样的输入算出的值与之前不同。
6. **续跑（`runtime.subagents.continue`）**：可以给新一跑设 `budget`、`mount`。记忆不比派出时宽：不给 `memory` 就照派出时那份配方（派出时不读就仍不读；本批之前落盘的子任务按不读算）；给了只能收窄——派出时不读却点名要读、或点名要写，报 `SUBAGENT_ESCALATION`，一律不写。`guardrailNames` / `workingDirectory` 仍拒（`SUBAGENT_ESCALATION`）。派出时没记问题种类（`askUserReferenceKinds`）的孩子，续跑点名任意种类都算收窄、放行（原来一律拒）。续租目录（`renewedRoot`）不再因新根标了受信（`trusted`）而拒。
7. **`subagents.parentReads` 默认开**：父亲可以只读查看孩子们的授权目录。要关给 `parentReads: false`。无根的跑显式给 `parentReads: true` 仍报 `AGENT_START_INVALID`。
8. **子代理目录 id 收任何文字的字母和数字**（如中文名），仍不收路径字符。
9. **同一血缘互通**：挂了归属的界面目标（`surface-*`）对派它的上级会话、自己和它派出的子任务都可见可用（原来只有归属那一条会话）；后台命令（`command-output` / `command-stop` / `await-commands`）对上级与下级子任务都可见可停（原来只看得见自己与上级的）。兄弟子任务之间、别的会话照旧看不见。
10. **信只在同一作用域里走，位置是可选的追踪标签**（`OM-O06`）：
    - 作用域按结构说：同一棵会话树（同一个顶层会话和它底下派出的全部子任务——上级、下级、兄弟），或同在一张任务图上持有步骤（不要求相邻）。agents 受众的 `request` / `notice` / `reply` / `handoff`，App 的 `runtime.delivery.send` 与模型的 `session-send` / `session-inject` 都过这一关；不在作用域里报 `DELIVERY_SCOPE_REFUSED`、零入队。`handoff` 只认同在那张图上的会话，步骤不换手；
    - agents 受众的 `request` / `notice` / `reply` / `handoff` 不再必须带 `scope`；
    - 带了 `scope` 不再要求两步相邻（祖孙、叔侄都行），但仍要说得准：板与两步存在、不是同一步、收件人是 `to` 那一步的负责人、回信反向、撤回同向，否则 `DELIVERY_SCOPE_REFUSED`；
    - 模型 `session-send` / `session-inject` 的位置派生：收件会话在这张图上持有几步就取最近活跃的那一步（没结束的优先，再看最近改动；原来报「不唯一」）；一步都没有时，同一棵会话树里的会话不带位置照发，别的会话报 `DELIVERY_SCOPE_REFUSED`（不存在的会话也是这个码）；回一封没带位置的信，回信也不带。

## C. 新增

- `CacheSafeForkInput.web?: boolean`。
- `dispatch-subagent` 参数 `network?: { model?: boolean; web?: boolean }`（只能关）。
- `createSystemToolRunner` 入参 `lineage?: () => ReadonlySet<string>`（同一血缘的会话 id；自己接系统工具执行器时可给，不给就只认本会话）。

## D. 注意事项

- 若 Work 依赖「孩子默认只读 / 不点名就报错」来限制子代理，改为显式给 `tools`，或用 Character / `toolNames` 收窄父亲。
- ~~没有角色的子代理仍不读记忆：默认执行者的记忆上限归记忆切片（`A-04`），本刀不改。~~ 已由换包前补做的 [assistant-clone-memory](./assistant-clone-memory.md) 取代：不带角色的子任务父亲读就读。
- 父亲这一跑「本轮记住」的批准（`effects.remember(rule, { run })`）还不传给孩子；长期批准本来就是 Runtime / App 权限口范围、孩子照用。
- 任务图绑定仍是派出、`session-send` / `session-inject` 的前提（`TASKBOARD_NOT_BOUND`），`collaborationHost.admitDispatch` 照旧问（`XC-P09` / `XC-P10` 未做）。
