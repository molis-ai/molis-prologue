# rootRef 取代三态工作区（113-7 `PS-08` / `OM-C01`）

## A. 必须改

- 删除导出 `APP_MODE_SYSTEM_TOOLS`、`APP_MODE_SURFACE_TOOLS`。若用它们做 UI 或校验，改用自己的 `toolNames`。
- `startAgentRun` 删除 `workspace` 字段：
  - `"app"` / `"none"` 改为不传 `rootRef`；
  - `"required"` 改为直接传 `rootRef`。
- `FrozenStart` 删除 `workspace`；`freezeStart` 入参删除 `workspace`。
- `assembleAgentContext`（`context-pack` 槽）删除 `workspace: "none"`，改为不给 `reader` / `workingDirectory`。

## B. 行为变了

1. **不传 `rootRef` 就是一条没有工作区的跑**，不再报 `ROOT_NOT_FOUND`（给了不存在的 `rootRef` 仍报）。
2. **没有根时只有工作区文件 / 命令工具不可用。** 不出现在给模型的名单里，直接调报 `TOOL_UNAVAILABLE`，零 Host 调用。其余照常可用：场景包与动态工具、`runTool` 与 Runtime 级执行器、工具授权、技能、MCP、资料、资产、子代理、界面工具、等待、后台叫醒。
3. **没有根时仍拒的两样**：路径授权（`grants.paths`）和子代理工作区（`workspaces`、`requireWorkspace`、`parentReads`），报 `AGENT_START_INVALID`。
4. **只有 `toolNames: []` 的纯推理跑不要求 tool-executor 槽。** 不点 `toolNames` 时承接默认工具集（没有根时不含工作区工具）。
5. **界面工具与等待。** `surface-*` 不再要求开跑时已挂界面；`board-wait` 不再只收 external 条件。
6. **后台叫醒。** 绑定任务板节点的顶层无根跑收工时，若有后台子任务，会像有根跑一样挂后台叫醒：节点回到 waiting，可接续，并多一条 "the wait on your step is over" 注入。
7. 开发期诊断 `tool-names-ignored` 的文案改为 "Tools this run cannot use were left out"。

## C. 新增

无。

## D. 注意事项

- 若 Work 依赖「无根跑不能用 `runTool` / 技能 / MCP」的拦截，改由 `toolNames` / Character 收窄。
- 个人助理类绑定节点的跑，要处理后台子任务结束后的接续（App 起跑，或答 later）。
- 写在 `start` 里（模型层输入）的 `rootRef` 一律忽略，根只认 `startAgentRun({ rootRef })`。
