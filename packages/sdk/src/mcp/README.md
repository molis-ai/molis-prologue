# mcp

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/mcp/`](../../../../docs/product/requirements/modules/mcp.md)
> 进入队列：第 14 段

## 唯一职责

把 MCP 服务器收成外部工具源：连接与调用。

## 不拥有

调用仍走副作用链，默认不自动放行。配置里不留明文 token。

## 可配与可换

- **槽（可换执行逻辑）：** 不占 `SLOT_NAMES`；MCP 作为显式运行时扩展面经 `runtime.mcp`、`connectMcp`/`refreshMcp`/`disconnectMcp` 与 `adoptMcpTools` 接入（完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)）。传输级逐请求授权由 `StdioServerSpec.guard` / `HttpServerSpec.guard`（`McpRequestGuard`）提供结构化窄口（含 `tool` 名称与参数、`assertCurrent`、`onDispatched`、`assertResultCurrent`），消费方无需拦截管道或重解析 JSON-RPC 线协议。
- **可配（`config.<模块>`）：** 连哪些服务器、超时、是否信某台服务器的 `readOnlyHint`（`trustReadOnlyHint`，缺省不信）、清单最多拉几页（`maxListPages`）、子进程透传哪些环境变量（`envAllowlist`，缺省 `DEFAULT_MCP_ENV_ALLOWLIST`：`PATH`/`HOME`/`LANG`/`TZ`/`TMPDIR`/`USER`/常用 `XDG_*`/代理变量；缺省名单下 `HTTP(S)_PROXY` 的值带用户名或密码时那一个不给、经 `onDiagnostic` 报一条不带值的诊断，读不到进程环境时代理变量一律不给；App 在 `envAllowlist` 里点名的原样给；`NO_PROXY` 不受影响）、stdio 程序的变量值、网络、自己的目录和要不要隔离（`program`，见 [Host](../host/README.md)）、一条消息最多多长（`maxMessageChars`，两种传输都有，缺省 4 Mi 字；stdio 调大时，Host 的 `processOutputWindowBytes` 也要跟着调大，不然读得慢时会丢）、资源读的内联阈值（`ResourceReadLimits`，缺省 32 768 字）。征求的字段数、选项数、说明长度这一层不设人工上限（进等人账本时那一侧的题数 / 选项上限归 `effect-policy` 的 `questionnaire`）。
- **不可配（硬边界）：** MCP 来的工具走同一本目录、同一道门，不开旁路；写类调用结果真丢失进对账、不自动重放；stdio 起进程 `shell: false`，注入类环境变量（`LD_*`、`DYLD_*`、`NODE_OPTIONS`、`RUBYOPT`、`PERL5OPT`）与 `SSH_AUTH_SOCK` 由 Host 硬拦，写进名单也不给（App 在 `program.env` 里给出值的 `SSH_AUTH_SOCK` 除外，那是它替人做的选择；注入类在哪都不给）；OAuth 只走回环回调 + `state` + PKCE，令牌只进 Host 凭据口、和模型钥匙分槽；资源与提示内容是不可信数据，`system` 角色不收。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/connection.ts` — 配置、握手、快照。协议版本按集合协商（`protocol.ts` 的 `MCP_PROTOCOL_VERSIONS`：报最新一版，对方回一版认得的就按它说，认不得就失败，禁止静默升级）；三个控制面分开报；断线和停用都让快照跟着作废——**一份过期快照看起来和活的一样，那正是「假装还连着」**；`in-process` 的起点是「没重挂」而不是「断开」，两者修法不同、报错也不同。
- `core/invoke.ts` — 准备提案、把快照翻成目录登记。**它不自己执行**：调用方拿着提案去走 Tool 目录和副作用链，MCP 不另开后门。对方声明的 schema 原样进目录，参数原样透传；对方刷新后已不再提供的工具调用前就报 `TOOL_UNAVAILABLE`、零外发；对方报的错误脱敏（去密钥、路径、整行堆栈）后跟在我们自己的话后面；`elicitation` 翻成待处理实体交给同一本账，**不自己弹问题**；枚举与是 / 否转出的选择题明写 `allowOther: false`（对方要的是封闭集合里的值，「其他」回不过去）。
- `core/resource-pages.ts` — 模型读长资料的分页：只认这个 runner 发出的引用，字节留在资源库。**第一次读就可以带 `offset` / `max_bytes`**，直接回第一页；刷新或重连换了快照不作废已拿到的引用，**只有那个 uri 从对方清单上消失**才报 `MCP_NOT_CONNECTED`（`mcpUriStillOffered`；没列过的 uri——模板、直读——由对方答）。`readMcpPrompt` 按快照记一次提示形状，同一份快照上不再整张重列；`adoptMcpTools` 的超时跟 `config.tool.maxTimeoutMs` 走，不另写死（113-7 `OM-C10`）。

## `plugin/oauth-node.ts`（从 `@prologue/sdk/node` 导出）

换令牌和刷新令牌只有一条联网路：传进来的那个 Host 的 MCP 通道。企业代理、自签 CA 和通道开关都跟着 Host 走；通道没开就明确拒绝，什么也不发。OAuth 沿用 Host 已授权的局域网主机，也可以用 `allowedPrivateHosts` 收窄到指定主机和端口。令牌端点只有显式回环名称或回环 IP 可以连接回环；`loopback: false` 时还需在 OAuth 名单中点名该主机和端口。Host 的通道与地址规则始终生效。

Node 使用 `createNodeMcpAuthPort(host, now, options?)`，传同一个 `createNodeHost` 实例，替代原三个写方法和公开 `McpOAuthCredentialPort`。第三方经 `createMcpAuthStore(port)` 接入。App 保留连接 id 和引用，在同一 Host 存储根及应用身份重开后可 `refresh({connectionId,ref,tokenEndpoint,clientId})`，或 `logout(connectionId,ref)`。SDK 不保存客户端秘密。刷新按原始连接、端点、client id 核对。已明确拒绝可重试，远端是否轮换不明时需重新授权，撤销后不接纳迟到写入。

Node Host 在应用握手后持久保存授权对。重启后用原引用刷新，重新登录替换时给 previousRef。刷新结果未知需重新登录，不能重放。

## 连接与请求生命周期 Contract

工具发现快照保留服务器的原始参数 schema（含 `default` 与 `x-mcp-header` 等注解），原样作为目录登记的参数 schema；只有没声明形状（不是 JSON 对象）的工具不进快照，不按关键字筛掉。不补参数值、不改约束、不实现头映射。

MCP 调用前只走 Tool 那一层的通用核对（声明了的必填与类型，没声明的键按白名单剥掉，schema 明说开放的除外）；值约束由对方判，本地不再复验一遍。发往模型服务商时，工具定义构建器去掉 `x-*`、`$dynamicRef`、`$dynamicAnchor`。错误只报字段路径，不回显参数值。目录登记没有版本号：同名就是同一样工具，刷新后再并一次就是原地更新。

连接撤销由同一个 MCP 主人同时影响公开状态与实际会话。`disconnect`、停用、删除立即拒绝新外发；`disconnectMcp` 的 await 还等待关闭完成。重连先关闭旧会话，在途握手取消或 Runtime shutdown 后不能重新变成 connected。

调用在派出前核对当前同一会话。Run 取消和 Tool deadline 到达实际请求，stdio 按请求 id 取消，不能取消另一个 Run 的请求；已发送但没有最终结果的**写类 `tools/call`** 沿同一 Effect 链进入需对账，不自动重试。stdio 上同一时刻只有一次在读、几笔请求共用；每一笔拿自己剩下的时间和那次读赛跑，对方不吭声时在**自己的**期限那一刻结束（写类进对账、其余 `MCP_CALL_FAILED`），不因搭上别人起的一次更长的读而晚到（113-7 R5）。等待用内核的 `armBoundedTimeout`（32 位定时器上限之外分段，不直取系统时钟）。只读的那几样（三张清单、读资源、取提示、`ping`）派出后超时报 `MCP_CALL_FAILED`、被取消报 `CANCELLED`，可以重试，绝不把会话锁进对账。`tools/call` **缺省一律当写**：对方的 `annotations.readOnlyHint` 只有在 App 对这台服务器打开 `trustReadOnlyHint`（服务器配置项，缺省关）时才算数，那时标了只读的工具也照普通失败 / 取消报；只读声明不改工具的效应档（仍是 `external_send`，照样过门）。另外，快照里每件工具的 `annotations` 把对方标的 `readOnlyHint` / `destructiveHint` / `openWorldHint` 原样转给 App（只收布尔值，别的键丢掉，没给就不出现，不受 `trustReadOnlyHint` 影响）；SDK 不据此做任何判断，要不要按它问人由 App 定。`refreshMcp` 重新发现时按这台服务器的 `trustReadOnlyHint` 读清单，和握手时一样。资源与提示清单按 `nextCursor` 一页页拉完：对方重复给同一个游标或给空页时停；拉满 `maxListPages` 页（服务器配置，缺省 100，App 可选有限正整数，不再二次截断）还有就停，快照的 `truncated` 标出哪一张没拉完；取消信号随每一页请求下去。shutdown 收回已连接和在途连接。App 可配置现有 endpoint/root/env/timeout 并传取消 signal；Host/传输仍可替换，身份、审批、撤权和未知语义不可配掉。用户在消费 App 决定连接、启用、批准与取消。

`Runtime.refreshMcp` 在当前活动会话重读已声明的三个控制面，成功后原子替换 registry 快照；不重启传输、不执行工具、不扩大既有 Run 的工具范围。失败/取消保留最后成功快照并返回失败；撤权或换会话后迟到结果不得提交。刷新后已冻住的调用方照常派出，参数由对方判；重新 `adoptMcpTools` 才把新形状交给之后的 Run。

HTTP 使用 Streamable HTTP 的 POST JSON/SSE 往返与会话管理，认 2025-03-26 起的各版（2024-11-05 的 HTTP 是另一套传输，握手照实失败）；stdio 认 `MCP_PROTOCOL_VERSIONS` 里的全部各版。客户端只声明实际能力：接了 `onElicit` 才声明 `elicitation`。HTTP 某一笔 SSE 答复流里对方发来的 `elicitation/create` 交给 `HttpServerSpec.onElicit`，答复 POST 回同一端点；没接就回 `decline`。**等人答的那段不算进这一笔的期限**（停表，答复送回去后重新起表；接了 `onElicit` 时 Host 的帧间静默上限放到定时器物理上限，真期限由这一侧管）；`onElicit` 拿到的 `signal` 在那一笔结束、被取消或连接关掉时响，之后的答复不再送出去。Tauri Host 同样按连接 / 帧间静默分开计时（拿到响应头就撤连接表）。JSON-RPC 服务端请求的 id 字符串、数字都认，答复原样带回。HTTP 会话 id 留在传输内，过期后撤销旧能力，需显式重新初始化；通知取消与 Host 流关闭分别执行，未知请求不重放。完整需求边界见 [`docs/product/requirements/modules/mcp/`](../../../../docs/product/requirements/modules/mcp.md)。

## 旧实现做过什么（行为参考）

下面是 `mcp` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **服务器配置。** 名字、是否启用、server-limits（消息/schema 大小、超时）、工具默认策略。**默认只能 ask 或 deny，没有 autoAllow。**
- **怎么连。** transport-kind：stdio、http、process-local。process-local 只挂 attachment，**不把可执行文件路径写进合同**。
- **连接状态。** configured → connecting → ready / degraded / closed，乱跳边会拒绝。
- **外面来的内容默认不信任。** content-trust 把 MCP 资源和 prompt 标成 untrusted；工具快照只记能力描述，调用时还要过策略。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

Node 监听以回环 URL 为准，支持 HTTP IPv4 与 IPv6。默认监听器没有 TLS，配置 HTTPS 回调时不会启动明文服务。

重复登录同一连接时，Host 口收到 previousRef，使用已有引用原子换掉整对。一次回调后即关闭该 HTTP 连接。

MCP HTTP 与 Host 对齐，连接阶段使用 `connectTimeoutMs`，响应头后每个新数据块重置 `idleTimeoutMs`。未给的项目沿用 `requestTimeoutMs`，应用可以分别指定。持续流动没有总耗时硬停。问人期间保留已有等待语义，取消或撤权优先，未知工具写入不重放。

MCP HTTP 的 `credentialHeader` 配 `credentialRef` 使用。省略名字时仍用 Bearer，指定例如 `X-Workspace-Login` 时 Host 注入完整头值，调用方只提供名字和引用。Host 5.0 通过 `authScheme: { mcpHeader: name }` 接收，限定 MCP 通道，不允许覆盖路由、定界、代理和 MCP 会话字段，轮换和重新连接按原引用核验。

独立 stdio MCP 省略 `rootRef`，经原 `openInteractive` 传 `rootRef: null`。Host 为本次进程建空临时目录并负责回收，工作目录为 `.`，沿用命令授权、隔离与环境控制。App 的 `beforeCommandDispatch` 相应处理空根。项目内脚本、目录、额外授权仍须显式工作区。

持久 OAuth 在 Runtime 初始化或 Host 握手确认应用身份后才换令牌。同一连接重开后直接重登时传 previousRef，按提交授权码前的版本原子替换。

stdio 断开后由传输消费最后输出并释放句柄。两种传输的 onElicit 第二参提供本次 signal，取消后不再发新答复。HTTP 的通知和 DELETE 使用实际空闲时限。

HTTP 和 stdio 共用首连和刷新清单规则。应用在服务器声明给 maxListPages 时，各类分别使用该页数。缺省没有总页数上限，重复游标或空页仍带后续游标时也会中止并报告不完整。快照 truncated 的成员可以是 tools、resources 或 prompts。连接取消传递到发现请求及最终快照发布。持续返回新游标的服务可由调用端取消或显式给页数。

给了 `onNotification`，App 听得到服务器自己说的每一句是哪种通知（只给方法名，内容是对方的数据）。stdio 在两笔请求之间也一直读着：通知和程序退出（`onClosed`）当场就知道，不等下一笔。对方发 `ping` 问还在不在，两种传输都当场答。HTTP 这时另开服务器的事件流（GET），断了隔一会儿再开，越隔越久，最长 1 分钟；服务器说没有就不再问。`session.hearing()` 说现在听不听得到：听不到是 `undefined`，号码变了说明中间断过，留着的清单要重拉。

拿到了答复却不是结果时，错误说得出是哪一种：HTTP 的状态码在 `status`，服务器用 JSON-RPC 拒绝的码在 `rpcCode`。对方的原话仍然不进错误。

低层 httpHandshake 和 stdioHandshake 在声明目录读完后调用 onOpen。发现失败或回调同步抛错时传输负责关闭，成功交接后接收方负责关闭及之后的撤销。使用 runtime.connectMcp 时仍由 Runtime 统一负责生命周期。已经取消的发现请求不会使正在进行的请求失效。

McpHandshake 的第二个可选参数为这一次发现的 AbortSignal。自定义实现可转交给底层 I/O。注册表取消、替换或撤销在途发现时，内置传输停止读取和后续分页，未交接的传输由本次握手关闭。已取消的 connectMcp 调用不会断开已连接的传输。
