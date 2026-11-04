# Node Host 网络派发前复核

消费方：Molis 的系统动作服务调用 Prologue MCP HTTP 工具时，调用已获授权，但 SDK 的准备、凭据或 DNS 等待期间授权可能撤回。现有 model-only 回调无法覆盖 MCP 的最后一次 fetch。

保持 Host 模块的网络、凭据、目标策略与派发记录所有权（`packages/sdk/src/host/README.md`、`docs/product/requirements/modules/host.md`）。新增 Node 装配选项 `beforeNetworkDispatch?: () => void | Promise<void>`，在每次真实 fetch（含重定向）前执行，可拒绝而不能放宽 Host policy；现有 beforeModelDispatch 保持只在 model 通道执行。两者同时提供时均执行。无新 Runtime 槽、存储、网络实现或公共凭据读口。App 选择可信回调，终端用户仍通过消费 App 撤权，没有用户可关闭的 Host 硬边界。Native Tauri 不承诺支持此 Node 装配回调。

拒绝沿用基线 03c6ba0b 的 EFFECT_NOT_AUTHORIZED，保留真实 dispatched 状态，不重试、换目标或伪造网络故障；取消和超时保留现有含义。修改范围为 Node Host、模块合同、本切片及定向真实 HTTP 测试。Molis 通过已有调用级异步上下文接入该回调，独立验证已发布包和消费 App 生产链路。

验收：真实 MCP HTTP 的 prepare 结束后撤权，tools/call 为零且 Host inspect 表示未派发；重新授权能执行一次；等待最终复核时取消不发请求；并发调用只拒绝自己的上下文；model-only 回调不会影响 MCP。测试使用真实 Node Host 和本地 HTTP 服务，构建及相关模型/MCP 回归通过。源码基线是已提交的 03c6ba0b，不包含其他工作树未提交内容。

取消测试发现原 MCP HTTP 将“调用了 Host execute”当成“已上线”，在尚未通过最终检查时发送多余取消通知，并错误进入需对账。沿已有 inspect 口修复：先停止 Host stream，再查询该 handle 的实际派发事实；仅 Host 明确 dispatched=false 时不发远端取消通知、返回 CANCELLED。已派发或 inspect 失败仍保守地保持需对账。无新增状态存储或派发判定主人；本切片范围因此包含 `mcp/plugin/http.ts` 的取消收尾。


## 同次来源 fence 与真实派发事实（2026-11-04）

Memory V0 C3 需要在 App 异步来源检查之后、SDK 最终授权等待之后仍能同步拒绝。原 beforeNetworkDispatch 返回扩为 void | (() => void) 或其 Promise；旧 void 行为不变。SDK fence → App 只读 fence → 取消检查连续无 await，transport 在 fetch/request 前复核，同一 HTTPS proxy CONNECT 等待后再次复核。App fence 不改变业务/权限或授新权，普通拒绝沿 EFFECT_NOT_AUTHORIZED，Promise fence 沿 HOST_RESPONSE_INVALID，取消/超时保持原义。

已复现 4ee5b912 的第二次 transport 检查拒绝时目标 request=0，却 inspect dispatched=true。派发事实须由 transport 确实调用 fetch/request/CONNECT 的位置交回原 NodeNetwork；检查拒绝且这一 handle 尚未开始网络时 false，CONNECT/上一跳已发送则 true，retryable 不因权限拒绝变成允许重试。对已发送字节不承诺撤回，不根据错误码一律清零。保持现网络/凭据/代理策略、错误映射和唯一 Host 写主人，不新增公共状态机或可伪造派发位。

范围限 node-network/node-outbound、Host README、本短合同、对应真实 Node/HTTP/HTTPS 测试。App 供应当次 fence，终端设置归消费方；Tauri/外部 CLI 不因本刀获得该能力，无新配置阈值或插件槽。验收含 SDK 等待中撤权、第二次检查拒绝零请求/false、正常直连 true、Promise 拒绝、并发、取消、重定向与 CONNECT 后拒绝 true；不以目标请求为零否认 CONNECT 已发生。原始红例 prologue-c3-final-send-review.log 保留；本地范围和回退见 [Memory V0 短合同](memory-strategy.md#memory-v0-受控入队开场与最终派发2026-11-04本地增量)，不据本片宣布 Molis 已采用。
