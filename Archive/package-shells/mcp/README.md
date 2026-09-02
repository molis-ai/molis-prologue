# mcp

把 MCP 服务器收成「可连的外部工具源」。真正调工具仍走 Agent 的 effect，不在这里另开一条执行链。路径、argv、endpoint 不许写进配置合同。

旧代码实际在做这些事：

- **服务器配置。** 名字、是否启用、server-limits（消息/schema 大小、超时）、工具默认策略。默认只能 ask 或 deny，没有 autoAllow。
- **怎么连。** transport-kind：stdio、http、process-local。process-local 只挂 attachment，不把可执行文件路径写进合同。
- **连接状态。** configured → connecting → ready / degraded / closed。乱跳边会拒绝。
- **外面来的内容默认不信任。** content-trust 把 MCP 资源和 prompt 标成 untrusted。工具快照只记能力描述，调用时还要过策略。

## 现役怎么拆

- `core/`：连接状态、清单、限额和信任边界。
- `api/`：添加、启用、刷新 MCP 连接的入口。
- `plugin/`：不同 transport 实现；工具调用仍走统一 effect。

现役尚未实现。不从 Archive 迁回源码。
