# MCP Streamable HTTP 的真实往返

日期：2026-09-12。状态：已验收并集成（SDK / Node / 原生命令层），依赖已集成的 [MCP 生命周期](./mcp-lifecycle.md)；执行时由 Main 在独立候选开始。消费方为 消费 App 当前 Skill/MCP 本项（历史消费方文档，已不在本仓维护）。目标完成等级：SDK + Node/原生命令层功能可用；真实 WebView/Provider 和产品设置由 消费 App 本项验收。本刀不修模型工具命名，那个缺口已有独立失败证据，随后在 model 协议层处理。

## 目标、证据与决定

用户明确连接本机或远端 HTTP MCP 后，SDK 完成初始化、列工具、调用、取消、断开，并保留已派出但结果未知的事实。现役 HTTP 用 stdio 换行读取器：完整无换行 JSON 返回 MCP_CALL_FAILED；严格服务器因缺 Accept 返回 406；Native model_network_prepare 必填 credentialRef，公开无认证 MCP 被 IPC 拒绝。Main 复现见 `/private/tmp/flyleaf-skill-mcp-preflight/{mcp-http-json-before.log,streamable-http-before.log,native-noauth-before.log}`。Node 真实网络和 Native 真命令均已确认，MockRuntime 只承载 IPC，不代替 WebView。

冻结 HTTP 为 Streamable HTTP 的 POST JSON/SSE 工具往返及会话管理（本刀验收时为 **2025-11-25**）。协议版本此后改为按集合协商（113-7 `HP-10`）：报最新一版，对方回一版各传输认得的就按它说——stdio 认 2025-11-25 / 2025-06-18 / 2025-03-26 / 2024-11-05，HTTP 不含 2024-11-05；认不得就失败，不能比较年份当兼容。HTTP 替换现役非标准逐行实现，不保留旧协议自动回退。只声明已实现的客户端能力。依据：[传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)、[生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)、[取消](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/cancellation)。

## 行为与调用链

`App → Runtime.connectMcp → MCP 生命周期主人 → HTTP 协议适配 → 既有 Host network → 实际 HTTP`。MCP 保持会话协议状态；Host 拥有目标校验、一次性许可、凭据、网络派出/取消与真实响应；Tool/Effect 不新增结算规则。消费 App 不解析帧、不造第二套会话或 HTTP 请求。

1. 每个 JSON-RPC 消息是独立 POST，Accept 同时包含 application/json 和 text/event-stream，Content-Type 为 application/json。initialize 成功后发无 id 的 notifications/initialized，接受 202 空体，再列工具。后续请求携带协商的 MCP-Protocol-Version。
2. 依响应 Content-Type 分支。JSON 有界读到 EOF 解析一个完整对象；SSE 按事件边界组装 data，支持 CRLF、多 data 行、分块、注释与空事件。组装后的 JSON 只经同一 JSON-RPC 校验，不再复制一份识别答复的规则；只认本请求 id 的最终答复。上限沿 MAX_MCP_FRAME_CHARS。无匹配最终答复/断流保持已验收的未知语义；明确匹配 id 的 JSON-RPC 拒绝是确定失败。非法/超限信息报稳定安全错误，不搬出服务器正文、header 或 session id。
3. initialize 响应可没有 session id（无状态服务正常可用）；若返回 MCP-Session-Id，验证其可用后保留在此会话内部，后续 POST/DELETE 都携带它。只在初始化获取，不能被无关响应悄悄替换。会话 404 立即撤销当前能力，旧 invoker 后续零外发；本次已派出无最终答复仍未知，不自动重放。用户再次使用必须显式 connect 并重新 initialize，不能复用过期 id。
4. disconnect/shutdown 先封新业务请求，取消本会话在途工作并等实际 Host 收尾；有 session id 时尝试 DELETE，405 表示服务端不支持主动结束，仍完成本地撤销。没 session id 不发送 DELETE。服务器失败不能让已撤销连接重活；旧关闭回调不能撤销新连接。使用既有 lifecycle 与 epoch 检查，HTTP 需要的失效回调沿同一窄口接回 registry。
5. 工具请求取消/超时：立即封住迟到结果，对已派出、已就绪且非 initialize 的请求按 id 至多一次 notifications/cancelled，同时确保原请求经 Host cancel 停止；等取消通知/本地收尾的有限工作结束才向调用方结算。不能用关闭连接冒充取消通知；initialize 不发 cancelled；同一服务器其他请求与其他服务器不受影响。对端忽略取消时保留 reconcile-required，无自动重放。

非目标：GET 常驻接收、SSE 断流续传、旧 HTTP+SSE 自动回退、tasks、OAuth、扩大 elicitation/sampling/roots、自动重连/工具重试、模型命名映射、消费 App 界面、新发布包或依赖。不能主张已经覆盖全部 MCP 可选能力。

## Host Contract 的最小增量

- `ModelNetworkPrepareInput.method?: "POST" | "DELETE"`，缺省 POST；Host 只允许 mcp 通道 DELETE，model/web 和任意其他方法在派出前拒绝。Node 与 Native 同义，现有地址/DNS/重定向/通道限制不能放宽。
- `ModelNetworkResponseInfo`：`status: number`、`contentType?: string`、`mcpSessionId?: string`；`executeModelNetwork.onResponse?: (info) => void`。只发最终 HTTP 响应头，至多一次、先于 onFrame；非 2xx 同样可见，让 MCP 处理 404/405。只开放这三个有界字段，不返回任意 headers；session id 只向 MCP 消费，不进普通错误/日志。可选回调不改变未传它的 model/web 行为。Tauri 是对应的可选 Channel，跨 IPC 校验一次；Host 回调不直接承担 MCP 状态机。
- response 元信息必须有限（content-type 256 字符，session id 4096 字符）；session id 另由 MCP 验证为非空可见 ASCII。超限安全失败；不回传整段原始头。
- Native `credentialRef` 改为可选，和已有 Node/JS 同义：web/mcp 无凭据且 authScheme=none 不读钥匙串、不加认证头；model 仍必须有凭据，现有 credential 模块的解码/来源/注入行为保留。不能塞假 token 或绕到直接 fetch。
- 无凭据请求仍使用现有一次性许可主人。同一个 handle 重复/并发只派出一次；执行前取消零外发；执行中取消后迟到流不继续回调。Native 的现有 PreparedCall/inspect 给出真实 status/dispatched（确定没上线才 false，其他保守 true），不在 JS 猜。不能把取消后的状态重写为成功或 running。
- 文本流完整传递 UTF-8。当前 Native 对每块独立 from_utf8_lossy，需用真实 HTTP 在中文字节中间分块验证；按同一 Host 文本入口修正，不由 MCP 拼损坏字符。Node 与 Native 接收到相同内容。原 model 的可选回调/UTF-8 行为不能回归。

四层：密钥、授权、一次性派出、撤销、未知不重放是硬边界；Host/协议是已有可换实现；App 配 endpoint、credentialRef、timeout 和取消 signal；终端用户在 App 决定连接、选择、审批、取消和重新连接。没有装配/授权时稳定不可用且零外发。上述增量属于现有 Host/model-network 和 MCP 窄口，不新增槽或通用 HTTP 客户端。

## 允许文件

只改：

- `packages/sdk/src/mcp/core/{protocol.ts,index.ts}`、`mcp/plugin/http.ts`；若分离完整 HTTP 消息组装职责，可新增 `mcp/plugin/http-response.ts`，不为每个 helper 建文件。
- `packages/sdk/src/host/core/{contract.ts,index.ts}`、`host/api/index.ts`、`host/plugin/{node.ts,tauri.ts}`、`packages/sdk/src/index.ts`。
- `packages/sdk/src/composition/core/runtime.ts`，仅 Host metadata/method/HTTP 失效回调的既有接线。
- `crates/prologue-host-contract/src/lib.rs`、`crates/prologue-host-tauri/src/lib.rs`，仅上述网络合同与 UTF-8/许可/取消。
- `packages/sdk/test/{mcp-http.live,mcp-lifecycle.live,host-network,host-network.live,tauri-contract}.test.ts`；可新增 `packages/sdk/test/mcp-http-reader.test.ts`、`packages/sdk/test/fixtures/mcp-http-server.mjs`、`crates/prologue-host-tauri/tests/mcp_network.rs`。

不改 stdio、Tool/Effect/Agent/Skill、消费 App、依赖/lockfile、现有凭据模块或 Main 验收脚本；需要超范围先报告具体原因。共享文档、Contract、队列仅 Main 改。

## 验收和命令

真实 Node Host/严格本机 HTTP：无换行 JSON、跨块 SSE/UTF-8、initialized/Accept/version/session 规则；有状态/无状态；DELETE 正常和 405；404 失效/显式新会话；超时与 Run cancel 到通知和实际 Host；迟到完成不改未知；未知无自动重放；未授权/非法方法零外发；一次性句柄与旧 model/web 兼容。

Native 真实命令层 + 本机 TCP：无认证往返、metadata 在正文之前、UTF-8 分块、重复/并发派出、执行前/执行中取消、健康后续请求、MCP-only DELETE。`native-network-acceptance.rs` 为 Main 独立检查，不能修改。当前 macOS 钥匙串授权未到，因此本刀不运行访问钥匙串的 Native credential 测试，不用测试绕过系统授权；原 model/credential 边界以定向非凭据检查和构建核对，真实 WebView/Provider 仍未完成。

命令：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；`./node_modules/.bin/vitest run packages/sdk/test/mcp-http.live.test.ts packages/sdk/test/mcp-lifecycle.live.test.ts packages/sdk/test/host-network.test.ts packages/sdk/test/host-network.live.test.ts packages/sdk/test/tauri-contract.test.ts`（新增 reader test 同跑）；通过后补 `mcp-stdio.live`、`mcp-dispatch.live`、`tool-timeout-hooks`、`s1-openai-compatible`、`s1-anthropic-compatible` 定向回归。Native：`cargo check --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri`；`cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test mcp_network`。Main 用候选 dist 和真实 Host 独立验收后决定集成，不把绿色测试替代实际行为。

## 本轮审查后的边界澄清（2026-09-12）

Main 在审查阶段发现了会话关闭、SSE 早结算、取消收尾和可选 metadata/Native 编译问题；下列澄清均已实现。最终证据见文末验收表，修复保持上列文件边界。

- 已收到完整、匹配 id 的 SSE 最终答复时立即认定结果，并经 Host 结束该响应流；这不是请求取消，不发 notifications/cancelled。close 和请求取消等待本会话自己已经启动的 prepare、execute、通知及其清理，不能只等 cancel 的调用，也不能等待自己而死锁。
- SSE 仅在空行终结事件；EOF 剩余半个事件丢弃，不能伪造最终答复。CR、LF、CRLF 和跨块分隔符按 [SSE 标准](https://html.spec.whatwg.org/multipage/server-sent-events.html#event-stream-interpretation) 读取。JSON 仅支持 application/json，SSE 仅支持 text/event-stream；通知 202 空体不需要 Content-Type。不重复解析 JSON，不保存整个事件历史。
- onResponse 是显式选择由消费方处理 HTTP 状态：完整消费的非 2xx 响应可返回 completed，调用方依 status 判断。未传回调保留 MODEL_HTTP_ERROR。没有请求元信息时不读取或校验它；mcpSessionId 只在 mcp 通道读取/校验/传回，存在但空的 header 仍交 MCP 拒绝，不能当成没有。DELETE 准备时必须保留被关闭会话的 ID。
- Native model 不接受 authScheme=none，即使有伪造 credentialRef；在发起网络或钥匙串访问前拒绝。重复使用句柄被拒绝后保留原终态；网络执行错误也必须留下与实际派出一致的 inspect，不能停在 running。继续使用既有 permit 与 PreparedCall。
- Native 可选元信息 Channel 按已安装 Tauri 的 JavaScriptChannelId + WebView 绑定实现，不新建 IPC 路由。真实 IPC 测试通过 channel_interceptor 捕获实际 WebView Channel，在同一记录中验证头/正文顺序，在对端确实尝试迟到响应后验证迟到帧未泄漏。Main 负责 Native 构建和运行，执行 Agent 不重试其已受阻的 Cargo 命令。


## 最终验收（2026-09-12，Main 已审查并集成）

完成等级：SDK、Node 与原生命令层功能可用。所有允许生产改动已按原基线核对后集成；完整 scoped diff 及最后四文件修复均由 Main 审查。未 commit / push。真实 WebView、真实 Provider 与 消费 App 服务器配置/选择仍归消费方完成门，尚未据此声称产品内部完整。

| 验收行为 | 结果与证据 |
| --- | --- |
| 标准 JSON/SSE 往返、initialized、Accept/精确版本，有状态/无状态 | 通过，Main 实际 Node Host + 严格回环服务 |
| DELETE session 保留/405 本地关闭、404 撤权/显式新会话、旧 invoker 零外发 | 通过，Main 实際网络请求与服务端会话状态 |
| 超时与 Run 取消、迟到结果/未知 Effect 无重放、断开和超时都等实际 Host 收尾 | 通过，Main 实际请求、持久 Effect、两项执行清理屏障 |
| SSE 最终事件及时认定、EOF 半事件丢弃、空 session header 拒绝 | 通过，Main 实际 HTTP 与最终状态 |
| 可选 metadata 顺序/范围/非 2xx 兼容、无认证/UTF-8/一次性句柄/取消前零外发/失败 inspect | 通过，Main 独立 Native IPC 程序使用实际 Tauri 命令与本机 TCP；UI 载体是 MockRuntime，不是真 WebView |
| 类型、受影响模块、相关旧行为、原生编译和测试 | SDK build 通过；最终 6 文件 91 测试通过；前一轮相关 stdio/dispatch/Tool deadline/双模型协议 30 测试通过（最后四文件未改这些实现）；Native 集成测试编译并 9/9 通过 |

Main 日志均在 `/private/tmp/flyleaf-skill-mcp-preflight/`：`mcp-http-main-final.log`（7 项）、`mcp-http-boundaries-final.log`（7 项）、`mcp-http-native-final-tests.log`（Native 9 项）、`mcp-http-native-independent-final.log`（独立 Native 5 组真实行为，含 11 次实际派出）。Writer 结果为 `mcp-http-final-output.ndjson`，最后为 is_error=false；上一轮 30 项回归在 `mcp-http-fix-output.ndjson`。Native 不访问钥匙串，未运行 credential 测试。
