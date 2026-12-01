# 不带角色的子任务是助理分身：继承父亲的记忆读（113-7 `A-04` 记忆部分，换包前补做）

2026-12-01 用户裁定：「这类场景就用助理，记忆偏好事实什么的要继承，换包前要做」。不带角色的子任务就是助理自己的分身，它读父亲读的那些记忆，权限永远不超过父亲。

## A. 必须改

无。公开类型、导出和错误码都不变。

## B. 行为变了

1. **不带角色的子任务（分身）父亲读就读。** 派出时孩子的记忆配方原样照抄父亲冻住的那一份：
   - 场景：`consumer` / `currentScene`；
   - 格子：`scopes`；
   - 点名的条目：`pinned` / `resident`；
   - 召回方式：`task` / `taskText` / `readMode`；
   - 适用事实：`facts`；
   - 预算。

   它可以只读父会话绑定的记忆（同一血缘），并且永远不写。父亲不读（自己关掉、角色不读，或没给场景）时分身也不读。原来没有角色的子代理一律不读。只读分叉（`cacheSafeFork`）和分身再派出的不带角色的孙辈也照此处理。登记里的 `envelope.memory` 记的就是这份配方；续跑不给 `memory` 就照它读，给了只能收窄，规则不变。
2. **顶层不绑角色的 Run，App 给了 `memory.consumer` + `currentScene` 就默认读记忆，永不写。** 规则和「绑了角色、但角色没写记忆偏好」的 Run 一样。原来不绑角色时一律不读，点名读会报 `AGENT_START_WIDENS_ACCESS`。现在：
   - 不想读：显式传 `memory.recall: false`，或者不给场景；
   - 没给场景时，点名读、点名格子或条目，仍然报 `AGENT_START_WIDENS_ACCESS`；
   - 点名写仍然报 `AGENT_START_WIDENS_ACCESS`。

## C. 新增

无。

## D. 注意事项

- 分身向 App 的 `MemoryAuthority` 请求时，`context.sessionRef` 是**分身自己的子会话**，`consumer` / `currentScene` / `facts` 和父亲相同。按会话判断授权的 App 要放行子会话（父子关系可以从会话树查到）。
- 换包时先列出「顶层不绑角色、却带场景」的那些轮。这些轮要保持换包前的行为（不读），就传 `recall: false`。要不要改成读，由 App 另外决定。
- 工具、出网、模式、沙箱、受信授权仍和父亲求交（[subagent-inherit](./subagent-inherit.md) B1、B3、B4）。续跑点名派出时没有的工具或出网，即使父亲后来拿到了，也仍然报 `SUBAGENT_ESCALATION`，只认派出时冻住的那一份。
