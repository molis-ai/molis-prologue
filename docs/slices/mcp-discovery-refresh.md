# 当前 MCP 会话的能力刷新

状态：实施中。消费方是 Molis Work 的统一连接管理，ASC-12 / ASC-14 要求“检查连接”重新发现实际能力。

现有 `connectMcp` 会关闭旧传输；重新调用它会中断正在执行的工具。只读 `snapshotOf` 又无法证明服务现在公开什么。本切片保留现有连接、协议、身份、审批与传输，增加 `Runtime.refreshMcp({ ref, signal? })`，在该 Runtime 持有的同一会话重新读取服务已声明的工具、资源与提示。发现成功后原子替换同一本 MCP 快照，不启动新进程、不执行工具、不自动接纳到某个正在运行的 Agent。消费方随后决定调用 `adoptMcpTools`，已冻结的角色不因此扩大。

配置、健康和快照仍由 MCP registry 写；活动会话仍由 lifecycle 写。工具派出前从 registry 读取当前工具形状，去掉对传输初始列表的依赖，避免刷新后两份清单不同。App 只走公开 Runtime 入口，composition 组合 MCP 的既有 port；Host 仍执行网络与进程权限检查。不开第二条连接、不改认证、目录授权或 Effect。

失败或取消不提交半份列表；断开、停用、移除、重连后晚到的刷新不能恢复状态或覆盖新会话。取消只取消本次发现请求，不取消同一会话其他在途业务。并发刷新沿用 registry 的提交代次，过期结果拒绝。发现失败保留最后成功快照，调用方必须展示失败和缓存性质，不能报告本次检查成功。

超时沿用连接时 App 配置的传输请求时限，App 可附取消 signal；不增加新的默认限额或扩展槽。用户是否刷新、界面文案与之后如何使用能力由消费 App 决定。复用 Host/transport 可替换性；取消、撤权、形状复核不可配置关闭。

允许修改：SDK 的 mcp/core、composition/core、对应公开面测试及本机集成测试；模块 README 与本合同。Molis 消费者在其独立需求书中接入。不更换 Provider、不触发真实模型、不提交或发布 SDK。

验收：

- REFRESH-01：HTTP 和 stdio 真实 Host 路径发现新增/删除/变化的工具与资源/提示；连接初始化/进程数保持一次，发现不调用业务工具。
- REFRESH-02：刷新期间已派出的工具正常结束；刷新后旧形状或删除工具零派出，新形状可经正常 Tool/Effect 链调用。
- REFRESH-03：取消、停用、移除、重连与迟到发现交错时不复活连接，不提交部分数据，不停止另一笔调用。
- REFRESH-04：公开入口类型与分档、MCP 相关回归、SDK 构建通过，Molis 生产管理路径通过。

验证命令：`pnpm exec vitest run packages/sdk/test/mcp-discovery-refresh.live.test.ts packages/sdk/test/mcp-lifecycle.live.test.ts packages/sdk/test/mcp-stdio.live.test.ts packages/sdk/test/mcp-http.live.test.ts packages/sdk/test/public-surface.test.ts`；`pnpm --filter @prologue/sdk build`。测试文件以实际仓库文件为准。消费方与全量验证在 SDK 包装配后补充，不把本机 fixture 当成真实商业服务或模型验收。

2026-10-16 工程记录：构建通过。新增真实 stdio/回环 HTTP 用例 2 项通过；MCP 生命周期、派出、HTTP、stdio、资源、资源按钮、权限策略和公开面 8 文件 91 项通过。stdio 在同一进程完成刷新，已派出的慢调用正常返回；旧形状与删除工具均在外发前拒绝，新形状可调用。HTTP 取消保留完整旧快照，停用使晚到结果失败。消费方包尚未更新，不代表 Molis 端完成；真实商业服务/模型未调用。
