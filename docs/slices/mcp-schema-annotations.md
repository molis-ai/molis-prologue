# MCP 参数注解与严格校验

状态：SDK 实现、回归与干净包真实消费验证通过（2026-10-17）；一骏已授权提交、推送、合入并更新 Molis，正在接入验证。负责人：Codex。来源是 Molis Work 跨入口复用真实 GitHub MCP 时，46 个工具因 `x-mcp-header` / `default` 被模型 schema 子集筛成 6 个；Issue 读取工具在到达消费 App 前已被丢弃。

依据：[MCP 需求](../product/requirements/modules/mcp.md)与 [MCP Contract](../../packages/sdk/src/mcp/README.md)。结果是在现有 MCP 发现、Tool 登记与副作用链中使用带已知非校验注解的工具，保持原参数约束、原始快照与漂移拒绝。不是增加任意 JSON Schema 支持。

MCP owner 为校验和 Tool 登记产生一份参数副本：移除 schema 节点上的 `default`（不向调用参数填默认值），以及一级 string/integer/boolean 参数上合法、大小写不重复的 `x-mcp-header`。仅递归现行支持的 properties/items/anyOf；同名数据属性、enum 值和其他未知关键字原样保留。嵌套/畸形 header 注解仍拒绝。原声明继续决定 shapeFingerprint，注解改变也使原冻结工具引用失效。模型结构输出校验器、HTTP/stdio 协商版本、身份/授权/调用/取消均保持原合同，不新增头映射。

此处是 MCP 协议数据到现有 Tool schema 的转换，没有新的槽或配置；未知约束不可由 App 关闭。App 与用户继续决定连接、选用工具和审批。允许路径：`packages/sdk/src/mcp/`、对应 MCP 测试和本文。无公开类型变更、无新依赖、无凭据或付费模型测试。

首轮真实 HTTP 回归发现原 MCP 派出路径只依赖 Tool 的 required/additionalProperties 检查，enum 与范围未执行；非法 owner 确实到达服务器。补充范围是在原 MCP `callTool` 派出前，按已发现的当前同一工具 schema 运行现有 `validateAgainst`，错误用 `TOOL_ARGUMENTS_INVALID` 返回，不包含参数值。仍先核对原始形状指纹，保留取消、审批及 Effect owner；不重写通用 Tool 校验规则。

- **MSA-01**：真实 Node Host HTTP 和 stdio 从公开入口发现、登记并调用含上述注解的工具；服务器收到原参数，不自动补 default，同名数据字段保留。
- **MSA-02**：类型、enum、required、上下界与额外字段限制仍拒绝错误参数，服务器业务派出为零；未知约束、畸形或嵌套 header 注解继续不可用。
- **MSA-03**：原始快照保留注解；刷新后仅注解改变也拒绝旧工具引用；重新采用后可调用，停用仍拒绝。
- **MSA-04**：现行 MCP、Tool 与结构输出回归、类型和构建通过；干净包与 Molis 消费路径验证分别记录，不用源码测试代替消费证据。

验证：`pnpm exec vitest run packages/sdk/test/mcp-schema-annotations.live.test.ts`；按影响面运行现行 MCP/Tool/structured-output 测试；`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；经共享机器构建时段执行 `pnpm build`。Molis 的统一依赖包将在本修复合入后由同一提交重建并接入。

依据：[JSON Schema annotations](https://json-schema.org/understanding-json-schema/reference/annotations)明确 default 不用于校验时填缺值；[MCP 2025-11-25 tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)沿用 JSON Schema 参数。x-mcp-header 只按已观察的传输注解识别，不宣称支持较新协议头映射。

验证结果：MSA-01/02/03 的两个真实 Host 用例通过；现行 MCP/Tool/结构输出/公开面 24 文件、299 项通过，类型检查与构建通过。新包离线装入独立消费者后，13 个现有公开入口脚本通过；同一干净安装包通过真实 Node Host 连接 GitHub，发现 46 个工具、保留原注解，并实际只读 `molis-ai/molis-life` Issue #1，零服务端写入、零模型请求。Molis 集成和模型跨入口复用尚未验证，MSA-04 只完成 SDK 与干净包部分。

初次新测试因 appVersion 非 semver 在初始化失败，修正测试前置后才运行主链；实际非法 enum 派出由第二轮测试发现，补上 MCP 派出检查后通过。真实服务脚本首次对 header 注解误用了未观察的固定值，在工具发现后断言失败、业务读取为零；改为已核对的实际值 `owner` 后完整通过。没有放宽产品断言。
