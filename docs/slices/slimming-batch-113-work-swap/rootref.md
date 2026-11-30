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
5. **界面工具与等待。** `surface-*` 不再要求开跑时已挂界面；`board-wait` 不再只收 external 条件（条件的归属限制见第 10 条）。
6. **后台叫醒。** 绑定任务板节点的顶层无根跑收工时，若有后台子任务，会像有根跑一样挂后台叫醒：节点回到 waiting，可接续，并多一条 "the wait on your step is over" 注入。
7. 开发期诊断 `tool-names-ignored` 的文案改为 "Tools this run cannot use were left out"。
8. **没有根时点到工作区工具一律滤掉不拒。** `grants.toolNames` 里的工作区工具、需要工作区工具的 Skill（`requiresCapabilities`）和 `agent.toolNames` 一样：求交滤掉、照常开跑、记 `tool-names-ignored`（Skill 的那条写 "Skills that need a workspace tool were left out"）。原来分别报 `AGENT_START_INVALID` / `AGENT_START_WIDENS_ACCESS`。
9. **开始指纹带上根。** 同一个幂等键、同样的开始输入，有根与没根各开一次报 `RUNTIME_IDEMPOTENCY_CONFLICT`。只记有没有根、不记哪一个（重开后重新授权换了根 id 仍可续上）。本批之前落盘的开始记录重放会冲突（开发 Home 重建即可）。
10. **Run 的等待只看自己这一支（C-11，所有跑，有根没根都一样）。** 模型经 `board-wait` 登记的等待与后台叫醒（`by: "agent"`），条件只能指向本会话、上级会话、它派出的子任务的后台命令 / 请求 / 问题，以及本板上的步骤；指向别的会话的东西、别的板上别人持有的步骤，登记时报 `WAIT_CONDITION_INVALID`（按「不存在」说，不泄露原文或输出）。App 自己调 `runtime.waits.arm`（`by` 为 `"app"` 或不给）不受限。

## C. 新增

无。

## D. 注意事项

- 若 Work 依赖「无根跑不能用 `runTool` / 技能 / MCP」的拦截，改由 `toolNames` / Character 收窄。
- **以前用 `workspace: "none"` 开的跑，现在没有根也拿得到技能、MCP、界面工具和 `runTool`。** 在 Work 里就是记忆整理、创作台的设计 / 审阅角色这几类跑。换包时给这些跑显式传 `toolNames` 收窄；不传的话它们的能力面比以前宽。
- 个人助理类绑定节点的跑，要处理后台子任务结束后的接续（App 起跑，或答 later）。
- 写在 `start` 里（模型层输入）的 `rootRef` 一律忽略，根只认 `startAgentRun({ rootRef })`。
- 自己实现 `context-pack` 槽、按 `input.workspace === "none"` 分支的，现在看到的是没有 `reader` / `workingDirectory`，改判 `input.reader === undefined`。
- 没有根的跑现在和有根的跑一样，把非工作区工具交给 `runTool` / Runtime 级执行器（四级让位）。所以 Runtime 级执行器若是绑在某个根上的 `createSystemToolRunner(root)`，不要拿它服务无根的跑（工作区工具在无根跑的门口已被拦下，但其余工具会走它）。无根跑里的 `surface-act` 按工具名过审批（与有根跑一致）。
