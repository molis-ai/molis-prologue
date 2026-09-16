# Skill 调用使用当前 Run 的有效工具目录

状态：Accepted and integrated，2026-09-13。Flyleaf 当前 Git Work Item 的真实消费前置，补已完成的 Skill 调用和场景包装配语义，不推进新场景。

## 目标与根因证据
Flyleaf 的 git-delivery 在原 SDK invoke-skill 入口报 SKILL_PERMISSION_ESCALATION，声称 git.status/diff/prepare/execute 均不可授予；同一个 Run 的公开 inspection 与实际普通工具执行已证明这些工具装配并可用。composition/core/surfaces.ts 的 skillInvoker 只用 systemTools 计算 parentTools/hostTools，遗漏统一目录中的 App/当前 Session 场景包工具。

需求依据：modules/skill/invoke.md 的父权限与 Host 求交、modules/scenario-pack/pack.md 的工具进入同一本目录、composition README 的每 Run 冻结。既有 session-pack-bindings 合同已经完成，本项不重做其绑定或恢复。

## 行为、主人与范围
Skill 意图权限校验使用当前 Run 确实拥有的有效工具集合，包括可用内置工具以及本 Session/App 已装配的贡献工具。工具不因为来源是场景包就被拒；不在本 Run、角色不允许、来自其他 Session 包、缺失或不可用的工具仍拒绝，执行次数为零。每 Run 已冻结的授权不会因另一 Session 装包/重新绑定而扩张；实际撤权及原 ToolInvoker 校验继续生效。
composition 装配根向 skillInvoker 提供窄口或已求交的名字集合；Skill 核心仍拥有意图与权限岛，不创建新目录或执行通道。有限配方步骤和正文随后发起的普通工具仍走原 ToolInvoker/Effect 策略与回执。普通模型工具的实际 Pending 经用户批准后才执行，拒绝不能触发贡献执行器。Skill 本身不提供批准，不修改 Flyleaf 的 Skill 清单规避错误。
包含 inline 和有限 recipe 对已有贡献工具的正确消费及拒绝边界；fork 子 Agent 绑定传递和未实现能力保持现有明确结果，不把本项扩成子 Agent 重构。无公共 API 变化，无 Host、模型协议、策略或持久化变化。

硬边界：不能扩权、同一工具目录及副作用链、Session/Run 隔离。可替换的是既有 App 执行器；App 配置工具、Skill 与角色；用户仍在消费 App 决定具体审批。

## 允许修改路径
仅 packages/sdk/src/composition/core/runtime.ts（本调用链接线）、packages/sdk/src/composition/core/surfaces.ts（skillInvoker 的输入与权限求交）、packages/sdk/test/skill-contributed-tools.test.ts。必要既有 Skill 测试修改先报告具体文件；禁止顺手改 subagentDispatcher、runScript 或其他未阻塞调用链。Main 维护需求、README、队列及验收。

## 验收
1. 公共 Runtime 的模型调用 invoke-skill，Skill 声明当前 Session 包工具，正文成功回填；实际贡献工具经原审批后执行一次，未批准与拒绝时零执行。
2. 有限 recipe 的贡献工具步骤进入原调用器：策略允许时执行并取得回执，拒绝时零执行。原 recipe 的 ask 等待恢复缺口见下，不在本消费修复中冒充已补。
3. Run/角色排除、其他 Session 的包工具、不可用工具不被 Skill 授予；零执行。用实际调用结果验证，不能只验集合。
4. 真实等待交错中另一 Session 绑定不扩大已开始 Run 的 Skill 权限；既有 Skill 快照及 Session 绑定回归通过。
5. SDK 构建、定向测试；Main 独立 Flyleaf 生产 adapter 的 git-delivery 消费验收。真实模型与 Tauri 由父 Git Work Item 随后完成，未跑不得宣称通过。

命令：pnpm exec vitest run packages/sdk/test/skill-contributed-tools.test.ts packages/sdk/test/skill-run-snapshot.test.ts packages/sdk/test/skill-recipe.test.ts packages/sdk/test/skill-parameter-context.test.ts packages/sdk/test/session-pack-bindings.test.ts；pnpm --filter @prologue/sdk build。


## 验收结果与范围收敛

- 通过：60 项定向测试（含新增 11 项公共 Runtime 场景），SDK TypeScript 构建；贡献工具的 inline 正文、普通工具原 Pending 批准/拒绝、角色名单/接管收紧、缺失工具、其他 Session 和实际等待交错均验证。
- 通过：Main 使用候选公共构建产物、Flyleaf 生产 adapter 和真实 Native Git；完整 Skill 正文进入实际模型请求，批准前 index 未动，一次原 SDK 批准触发一次真实暂存，无关暂存和未跟踪笔记保持。相同验收在旧 SDK 稳定报 SKILL_PERMISSION_ESCALATION。模型帧为受控替身，此项不是 Provider 验收。
- 真实 Provider 已证明 Git 方法正文可通过原 invoke-skill 加载，Git 读取/准备调用工作；后续写操作的 Agent 指令顺序问题属于 Flyleaf 父项继续修正，本合同不宣称整个 Git 交付完成。
- 初稿验收提出 recipe 的交互式 ask 与直接 Run.cancel() 等待 pending。复现表明它们是现役独立缺口：recipe 的 runRecipeStep 未接 Run 级 onAwaiting，ask 不形成可恢复的 Run 等待；直接 Run.cancel 不结算 pending。当前 git-delivery 使用 inline，消费 adapter 自己按原公共 pending 入口收尾，真实 Native 取消验收已通过。故本项只修工具目录授权，不扩修 Effect/Run/recipe 等待机制。上述两项明确未解决；不得以策略 allow/deny 的测试宣称交互式 recipe 审批或直接 cancel 已通过。
- 按三文件白名单集成，正式允许路径无独立漂移；无 Git commit/push。
