# mcp

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/mcp/`](../../../../docs/product/requirements/modules/mcp.md)
> 进入队列：第 14 段

## 唯一职责

把 MCP 服务器收成外部工具源：连接与调用。

## 不拥有

调用仍走副作用链，默认不自动放行。配置里不留明文 token。

## 可配与可换

- **槽（可换执行逻辑）：** 走 `tool-source` 那条缝（**闭集里还没有，见 §3.7.1**）。
  - **可用性：** `tool-source` 📋 暂未进闭集，整张槽状态表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。传输级逐请求授权由 `StdioServerSpec.guard` / `HttpServerSpec.guard`（`McpRequestGuard`）提供结构化窄口（含 `tool` 名称与参数、`assertCurrent`、`onDispatched`、`assertResultCurrent`），消费方无需拦截管道或重解析 JSON-RPC 线协议。
- **可配（`config.<模块>`）：** 连哪些服务器、超时。
- **不可配（硬边界）：** MCP 来的工具走同一本目录、同一道门，不开旁路。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/connection.ts` — 配置、握手、快照。**协议大版本对不上就失败**，禁止静默升级；三个控制面分开报；断线和停用都让快照跟着作废——**一份过期快照看起来和活的一样，那正是「假装还连着」**；`in-process` 的起点是「没重挂」而不是「断开」，两者修法不同、报错也不同。
- `core/invoke.ts` — 准备提案（在快照里、在本 Run 选用集里）。**它不自己执行**：调用方拿着提案去走 Tool 目录和副作用链，MCP 不另开后门。参数在派出那一刻按**活会话里当前的形状**核（对不上是 `TOOL_ARGUMENTS_INVALID`、零外发；对方已不再提供这件工具是 `TOOL_UNAVAILABLE`），不按登记时记下的指纹整条硬拒；错误脱敏且整行去掉堆栈；`elicitation` 翻成待处理实体交给同一本账，**不自己弹问题**。

## `plugin/oauth-node.ts` 的现状（2026-10-01，Q7 裁决：不动、写明）

OAuth 授权在 Node 上的落地——开授权、等回调、把令牌经 Host 的凭据口收下。**它目前只被测试引用**（`test/mcp-auth.live.test.ts`，走真实 Node Host 与本机回环授权服务器），没有任何一个公开入口导出它，也没有消费 App 在用。它读写 Host 凭据（`writeCredential` / `replaceCredential` / `deleteCredential`），所以 `test/host-call-sites.test.ts` 把它列在凭据那一档里。

保留的理由：分册要求 MCP 能做 OAuth，这是唯一一份真实实现，测过；删掉等于丢掉一条已经验证过的路。不导出的理由：没有 Node App 要用，导出就是多承诺一个公开面。**等有 Node App 要用 OAuth + Host 凭据时再导出**（改公开面，要走一次裁决）。

## 连接与请求生命周期 Contract

工具发现快照保留服务器的原始参数 schema。Tool 校验副本只去掉 schema 节点上的 `default` 与一级基本类型参数上有效、大小写不重复的 `x-mcp-header` 注解，不补参数值、不改约束、不改变协商协议或实现新头映射。未知约束、嵌套或畸形 header 注解仍拒绝；同名数据属性不移除。模型结构输出校验器不因此放宽。范围和验收见 [mcp-schema-annotations.md](../../../../docs/slices/mcp-schema-annotations.md)。

MCP 实际调用用活会话里当前那份形状的校验副本检查输入的类型、enum、required、界限与嵌套约束，失败为 `TOOL_ARGUMENTS_INVALID` 且不发出业务请求；对方已不再提供这件工具是 `TOOL_UNAVAILABLE`。错误只报字段路径，不回显参数值。

连接撤销由同一个 MCP 主人同时影响公开状态与实际会话。`disconnect`、停用、删除立即拒绝新外发；`disconnectMcp` 的 await 还等待关闭完成。重连先关闭旧会话，在途握手取消或 Runtime shutdown 后不能重新变成 connected。

调用在派出前核对当前同一会话与已冻结的工具形状。Run 取消和 Tool deadline 到达实际请求，stdio 按请求 id 取消，不能取消另一个 Run 的请求；已发送但没有最终结果的操作沿同一 Effect 链进入需对账，不自动重试。shutdown 收回已连接和在途连接。App 可配置现有 endpoint/root/env/timeout 并传取消 signal；Host/传输仍可替换，身份、审批、撤权和未知语义不可配掉。用户在消费 App 决定连接、启用、批准与取消。

`Runtime.refreshMcp` 在当前活动会话重读已声明的三个控制面，成功后原子替换 registry 快照；不重启传输、不执行工具、不扩大既有 Run 的工具范围。失败/取消保留最后成功快照并返回失败；撤权或换会话后迟到结果不得提交。工具派出前使用 registry 的当前形状，不使用传输初始化时的列表。范围和验收见 [mcp-discovery-refresh.md](../../../../docs/slices/mcp-discovery-refresh.md)。

具体消费修复和验收边界见 [mcp-lifecycle.md](../../../../docs/slices/mcp-lifecycle.md)。HTTP 使用 Streamable HTTP 2025-11-25 的 POST JSON/SSE 往返与会话管理；stdio 保持 2024-11-05，初始化核精确支持版本。客户端只声明实际能力。HTTP 会话 id 留在传输内，过期后撤销旧能力，需显式重新初始化；通知取消与 Host 流关闭分别执行，未知请求不重放。HTTP 合同与完成状态见 [mcp-http-standard.md](../../../../docs/slices/mcp-http-standard.md)。该 HTTP 合同已在 Node 与原生命令层验收；真实 WebView / Provider 由消费方完成门验证。

## 旧实现做过什么（行为参考）

下面是 `mcp` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **服务器配置。** 名字、是否启用、server-limits（消息/schema 大小、超时）、工具默认策略。**默认只能 ask 或 deny，没有 autoAllow。**
- **怎么连。** transport-kind：stdio、http、process-local。process-local 只挂 attachment，**不把可执行文件路径写进合同**。
- **连接状态。** configured → connecting → ready / degraded / closed，乱跳边会拒绝。
- **外面来的内容默认不信任。** content-trust 把 MCP 资源和 prompt 标成 untrusted；工具快照只记能力描述，调用时还要过策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
