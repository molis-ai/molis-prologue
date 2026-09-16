# 子任务沿用冻结的压缩实现

2026-09-16 V0.1 SDK/Harness 复查确认。依赖 agent-control-settlement 的 SDK 候选类型/构建、定向行为与独立安装消费验收通过，修改同一 composition 文件，必须串行；Flyleaf 真桌面消费在这两个 SDK 修复接入后联合验收，不形成先后循环。不扩大到后续 SDK 场景。

## 证据与目标

Flyleaf adapter 每次父 startAgentRun 提供 createSummaryCompactor 和 compactAboveTokens，Runtime 没装全局摘要槽。composition/surfaces.ts 的子 startAgentRun 丢弃这两项。主会话独立安装包消费者 `child-compaction.mjs` 让父派一个真实公开子任务、子连续读取 6 个文件；父配置阈值 1 和可观察摘要器，父子都 completed，但摘要器调用 0。不是回调选项静态存在性检查，实际子循环在超出父指定阈值后没有执行摘要。

目标：父子复用同一套执行循环时，子任务也使用这次冻结的压缩实现和窗口/触发阈值，避免长子任务突然失去已经装配的摘要能力。不会继承父业务输入或扩张孩子权限。

## 方案与边界

composition 在父 Run 装配时冻结有效 compactor（显式 per-Run 优先，缺失才用已登记槽）和压缩字段，只向 subagentDispatcher 的窄依赖传这份配置。子 startAgentRun 接同一实现与 compactAboveTokens/windowTokens；它仍组装自己的指令/历史，创建自己的 AbortSignal，记自己的压缩事件和用量。不能传整份父 ContextPack、可信标记、文件根、MCP/Skill 选择或执行器来借继承扩权。

没有摘要实现时维持原明确不可用行为；不加默认模型、不替用户换 Adaptive 或 8192 配置。实现函数不能放进 Session/Artifact/Event 持久化；重启仍由受信任装配重装，新开子任务才执行，不自动续跑旧未知孩子。

四层：不可绕过的是输入/权限/执行事实归属；摘要实现是可替换槽；阈值与窗口是声明/配置；用户选择本次模型/预算。SDK composition 只接线，Agent/Context 仍负责预算判断与原子替换；Flyleaf 不造第二条子摘要循环。

## 允许路径

packages/sdk/src/composition/core/runtime.ts 与 surfaces.ts；相关测试 subagent-compaction.test.ts（可新建）和现有 compaction/subagent 测试的必要回归。不改 Host/model/SDK包配置/Flyleaf业务。主会话维护 owner README/合同/队列并独立验收。

## 验收

真实子循环跨过父冻结阈值后调用摘要器，子 compaction 事件可观察且继续读取/完成；父子请求的指令/角色/工具仍各自正确。摘要失败保留孩子原历史；父取消中止孩子正在进行的摘要，迟到结果不恢复执行。父启动后修改调用方配置不改变已冻结父子阈值；两个父 Run 使用不同摘要器时不会互串。无实现仍明确失败，不自动回落。

定向 SDK 测试、完整类型与 build；独立安装消费原复现转绿。随后 Flyleaf 现有 coordinator/writer 在真实 Tauri 使用同一声明的摘要器完成长子任务，相关权限/取消测试保持。未经真实消费不宣称完成整个内部可用门。

## 2026-09-16 候选验证

摘要器与两个标量已接入父启动冻结和子启动，类型/build 通过。独立 npm pack 安装消费先用 MemoryHost 证明公开入口，再用 `child-compaction-node.mjs` 的真实 Node Host、临时磁盘与本地 HTTPS 脚本 Provider 验证：9 次请求、子任务读到6个实际文件结果、3次摘要且摘要指令来自孩子，父子 completed。此处是本地确定性 Provider，不是 MiniMax 质量验收。

113项相关测试通过，双父并行用例在保存相同权限快照时失败；原并行断言保留，已升级到 policy-snapshot-concurrency.md。权限竞争还由真实 Node 磁盘独立复现：两方同时读缺失，两次条件提交，第二次 STORAGE_CONFLICT。修复和最终回归尚在候选，未正式集成。

权限竞争修复后5项子摘要测试全过，含真实并行父启动、不串摘要器、取消迟到结果、不可用分支；34项既有压缩回归通过。独立安装真实 Node/HTTPS 六文件复验仍为3次摘要、父子completed。继续依赖整套 SDK 正式集成与 Flyleaf 桌面消费，不能以此单项宣称全部完成。
