# Node Host 网络派发前复核

消费方：Molis 的系统动作服务调用 Prologue MCP HTTP 工具时，调用已获授权，但 SDK 的准备、凭据或 DNS 等待期间授权可能撤回。现有 model-only 回调无法覆盖 MCP 的最后一次 fetch。

保持 Host 模块的网络、凭据、目标策略与派发记录所有权（`packages/sdk/src/host/README.md`、`docs/product/requirements/modules/host.md`）。新增 Node 装配选项 `beforeNetworkDispatch?: () => void | Promise<void>`，在每次真实 fetch（含重定向）前执行，可拒绝而不能放宽 Host policy；现有 beforeModelDispatch 保持只在 model 通道执行。两者同时提供时均执行。无新 Runtime 槽、存储、网络实现或公共凭据读口。App 选择可信回调，终端用户仍通过消费 App 撤权，没有用户可关闭的 Host 硬边界。Native Tauri 不承诺支持此 Node 装配回调。

拒绝沿用基线 03c6ba0b 的 EFFECT_NOT_AUTHORIZED，保留真实 dispatched 状态，不重试、换目标或伪造网络故障；取消和超时保留现有含义。修改范围为 Node Host、模块合同、本切片及定向真实 HTTP 测试。Molis 通过已有调用级异步上下文接入该回调，独立验证已发布包和消费 App 生产链路。

验收：真实 MCP HTTP 的 prepare 结束后撤权，tools/call 为零且 Host inspect 表示未派发；重新授权能执行一次；等待最终复核时取消不发请求；并发调用只拒绝自己的上下文；model-only 回调不会影响 MCP。测试使用真实 Node Host 和本地 HTTP 服务，构建及相关模型/MCP 回归通过。源码基线是已提交的 03c6ba0b，不包含其他工作树未提交内容。

取消测试发现原 MCP HTTP 将“调用了 Host execute”当成“已上线”，在尚未通过最终检查时发送多余取消通知，并错误进入需对账。沿已有 inspect 口修复：先停止 Host stream，再查询该 handle 的实际派发事实；仅 Host 明确 dispatched=false 时不发远端取消通知、返回 CANCELLED。已派发或 inspect 失败仍保守地保持需对账。无新增状态存储或派发判定主人；本切片范围因此包含 `mcp/plugin/http.ts` 的取消收尾。
