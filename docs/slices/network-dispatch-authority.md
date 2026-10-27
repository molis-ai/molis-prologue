# Node Host 网络派发前复核

消费方：Molis 的系统动作服务调用 Prologue MCP HTTP 工具时，调用已获授权，但 SDK 的准备、凭据或 DNS 等待期间授权可能撤回。现有 model-only 回调无法覆盖 MCP 的最后一次 fetch。

保持 Host 模块的网络、凭据、目标策略与派发记录所有权（`packages/sdk/src/host/README.md`、`docs/product/requirements/modules/host.md`）。新增 Node 装配选项 `beforeNetworkDispatch?: () => void | Promise<void>`，在每次真实 fetch（含重定向）前执行，可拒绝而不能放宽 Host policy；现有 beforeModelDispatch 保持只在 model 通道执行。两者同时提供时均执行。无新 Runtime 槽、存储、网络实现或公共凭据读口。App 选择可信回调，终端用户仍通过消费 App 撤权，没有用户可关闭的 Host 硬边界。Native Tauri 不承诺支持此 Node 装配回调。

拒绝沿用基线 03c6ba0b 的 EFFECT_NOT_AUTHORIZED，保留真实 dispatched 状态，不重试、换目标或伪造网络故障；取消和超时保留现有含义。修改范围为 Node Host、模块合同、本切片及定向真实 HTTP 测试。Molis 通过已有调用级异步上下文接入该回调，独立验证已发布包和消费 App 生产链路。

验收：真实 MCP HTTP 的 prepare 结束后撤权，tools/call 为零且 Host inspect 表示未派发；重新授权能执行一次；等待最终复核时取消不发请求；并发调用只拒绝自己的上下文；model-only 回调不会影响 MCP。测试使用真实 Node Host 和本地 HTTP 服务，构建及相关模型/MCP 回归通过。源码基线是已提交的 03c6ba0b，不包含其他工作树未提交内容。

取消测试发现原 MCP HTTP 将“调用了 Host execute”当成“已上线”，在尚未通过最终检查时发送多余取消通知，并错误进入需对账。沿已有 inspect 口修复：先停止 Host stream，再查询该 handle 的实际派发事实；仅 Host 明确 dispatched=false 时不发远端取消通知、返回 CANCELLED。已派发或 inspect 失败仍保守地保持需对账。无新增状态存储或派发判定主人；本切片范围因此包含 `mcp/plugin/http.ts` 的取消收尾。


## Memory 来源的最后同步派出复核（2026-10-28）

实际缺口：App 的来源复核在 `beforeNetworkDispatch` 异步完成后，SDK 仍会等待同 handle 的最终授权；此间来源变化不能由已完成的异步检查发现。沿现 Node 装配口扩展为 `beforeNetworkDispatch?: () => void | (() => void) | Promise<void | (() => void)>`，旧 void 回调不变。返回 fence 只同步读取可信 App 已捕获的当前来源/权限事实并否决，不读取模型输入、不更新业务状态、不授权任何新副作用；没有新增槽、配置、存储、模型链或网络实现。App 决定具体来源规则，用户仍在消费 App 管理来源与权限。

每次派出和重定向先完成 App 回调、旧 model 回调与 SDK `beforeDispatch` 的异步准备，随后 同 handle SDK fence → App 只读 fence → 取消检查连续无 await。现 transport 接收同一私有 `beforeSend`，实际 fetch/http request 前复核；HTTPS 代理在 CONNECT await 后再执行同一 fence，拒绝时销毁隧道、不发目标 HTTP 正文。SDK/Host 既有政策与取消不可被 App 放宽。所有同步 fence 均不得返回 Promise；App 异常沿 EFFECT_NOT_AUTHORIZED，协议错误沿 HOST_RESPONSE_INVALID，取消/超时保留原义。

派发事实和重试政策不变：直连派出前拒绝是 dispatched=false；CONNECT 已发之后拒绝保持原保守 dispatched=true、retryable=false，只能证明目标模型请求为零。重定向已经发出的上一跳也不抹去。无自动重放、换目标或新增重试。

允许路径：Host 的 Node network/outbound、Host README、本 slice 与对应真实本地 HTTP/HTTPS 测试。Tauri、进程/外部 CLI 模型后端不取得此 Node 回调能力；本片只证明实际经过 ModelNetworkPort 的 Node HTTP 发送。验收由真实 Node Host 公开入口和本地 loopback 完成：SDK 最后授权等待期间来源变化拒绝且目标零请求、当前来源正确发送、Promise fence 拒绝、并发各自保留 fence、SDK 自身拒绝仍不可绕过、取消不发送、CONNECT 等待后拒绝保留已发生连接事实。新增测试须先对旧实现得到红证据；Root 统一安排构建、正式包与 App 链验证，目前源码实施不代表这些验证已通过。


顺序依据：SDK 的现有同 handle fence 会经 MemoryAuthority.assertCurrent 调可信 App 最终授权回调，不能把它泛称为无回调的 SDK 纯读。因此先完成该 SDK fence，再让新增 App 来源 fence 只读当前来源，最后检查取消；不依靠反复交错调用掩盖边界。新 fence 本身不得改来源、权限或 SDK 状态，不承诺抵御恶意 App 回调。Molis 的有界 Knowledge 临时 inference Session 不装 Memory recipe；同一 Node Host 的其他消费者仍须按真实组合验证，不把该路径当成所有后端的证据。


App 同步 fence 抛出的普通 Error 与原异步 App 回调同义，沿现 dispatchDenied 转为 EFFECT_NOT_AUTHORIZED；不能因为 errorFromUnknown 会把未知错误兜成 HOST_RESPONSE_INVALID，就把普通来源拒绝误当协议错误。只有 fence 的返回值为 Promise/thenable 等不符合同步约定时，SDK 自己报告 HOST_RESPONSE_INVALID。CONNECT 后仍经原 outbound 错误映射，已是公开 PrologueError 的拒绝码保持不变，不改变真实 dispatched/retryable。App 自有来源错误的精确 message/code 与调用级“未发出/可能已发出”标记，由原 inference 调用闭包保留，不靠 SDK 错误对象承载。


本次候选的验证边界（2026-10-28）：旧实现对新增“最后 SDK 等待期间撤销来源”用例实际向 `/chat` 发出了请求，新实现的两组真实 Host 定向测试曾 19/19 通过。随后等价提取请求头构造以满足原代码粒度门；类型、构建、公开 API、原粒度门及静态合同检查通过。当前完整 quality 仍未通过：首次运行的 session-long 使用外部 example.com 得到 6 项超时；改为真实本机 HTTP/SSE 并要求完成状态后，组合验证仍有首次连接超时及跨用例迟到请求，失败清理补充尚待验证。单进程公开 SDK 诊断观测到 TCP 连接建立约需 3.018 秒，超过原 2 秒预算；检查本身没有该延迟，系统原因尚未核清。没有提高超时、增加重试或把失败算通过。消费 App 最终安装包链路、完整 quality 的后续阶段及 P0 其他门均未因此获得通过结论；本候选只进入现有 Draft 审查，不合并或发布。


后续核验：session-long 夹具沿公开 Node Host 改为本机 HTTP/SSE，要求真实 completed、文本回放和精确请求数，失败路径先停止 Runtime 再清理磁盘；原 18 项全部通过。最终定向三文件 37 项中 36 通过，host-dispatch-fence 首个实际请求仍超过原 2 秒预算，完整质量仍未通过。分离进出站诊断进一步校正：对端 Python 在约 0.73ms 已 accept，Node 自己的 connect 事件约 3.03s 才收到；后续新进程也曾约 10–16ms，不能写成每次必现或 TCP 握手本身必然花 3 秒。只读检查没有确定系统根因，没有修改安全软件、Node、时限或重试。旧阴性记录保留。
