# host

`@prologue/sdk/native` 通过 `createNativeModelHost` 装配模型专用的 `NativeModelTransport`。原生端持有密钥与原始图片，核对每次请求的模型、端点和票据，在派发、取消、关闭时销毁暂存。适配器不转发凭据写入、工作区、命令或其他网络通道。

范围查询后继：观察读口可选前缀分页仅缩小候选地址区间，游标绑定 root/完整 kind/前缀/用途，保留原页界与全部字节、owner 和 AEAD 检查（规范 AEAD AAD 为 `prologue-record-v1\0${kind}\0${id}\0${version}`）。原完整分页、`capture`/`refresh` 及恢复不改；同一观察内复用已验证封套时，其内部引用不暴露给调用方，不保留解密明文，Node 跨查询只缓存密文封套并逐次重新认证。无新配置/连接/格式，Host 不支持时继续原路径。

原生凭据由 Native credential 模块按受信任的 `app.config().identifier` 隔离。版本、标签和认证值统一编码。网络仅在 Host 内使用认证值，无公开密钥读口。

Tauri 默认启用 `system-keyring`。需要设备绑定的 macOS 应用在构建时关闭默认特性，启用 `device-vault`，用 `init!(provider)` 装配 `DeviceKey`。提供者只创建设备封装材料并按用途派生密钥。凭据和加密记录共用同一设备身份，分开派生，在应用目录的 `.prologue-device-v1` 中从新库开始。设备不可用或材料损坏时不替换、不回落。

`credentials.write({ label, secret, temporary: true })` 为单次连接测试创建内存凭据。原生设备后端不枚举、不持久化它，调用方在结束时销毁引用。IPC 使用独立的 `temporarySecret` 字段，不提供可被旧 Host 持久化的 `secret`。默认系统后端拒绝此请求。

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/host/`](../../../../docs/product/requirements/modules/host.md)
> 进入队列：第 1 段

## 唯一职责

JS 与原生 Host 之间的合同和窄桥：握手、只写凭证、网络放行、时钟、原子存储、沙箱声明。授权根上的路径由 Host 强制解析和挡住；读、补丁、命令的产品状态机在 `workspace/`。

## 不拥有

不定义 Session/Run 状态，不拥有产品交互。不拥有授权根上的读、补丁、命令状态机——那些见 `workspace/`。JS 侧不做权限判定——判定在原生 Host。

Model 预检可使用 Host 的纯回环主机判断窄口，但不能因此获得网络许可。实际回环 HTTP 仍需显式 `model`/`loopback` 放行；127 前缀域名不是回环 IP。

## 可配与可换

模型请求可携同一 prepared handle 的最终派发复核；它只收紧 Runtime 与 App 权限，不替代 Host 的密钥、网络和地址门。Node 在自身异步准备/guards 后执行，测试 Host 同合同；Tauri 在 JS 侧执行（`plugin/tauri-model-network.ts`）：异步复核和派发前取消赛跑，取消了和 Node 一样回 `cancelled`；通过后在发起 IPC 的同一拍同步跑围栏，再建通道、派发，中间没有 await——撤权或 Run 结束落在其前则围栏当场抛，原生侧一个字节不发。**已知缺口**：原生侧重定向逐跳不回 JS 复核（SSRF / 地址硬边界仍由 Rust 逐跳强制），不能把一般 `network` 能力标记当作支持该约束。

- **槽（可换执行逻辑）：** `host`——原生能力：存储、网络、命令、时钟、沙箱。
  - **可用性：** `host` ✅ 已建（`createRuntime({ host })`）。其余已建 Runtime 槽的完整状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。Node Host 同时提供 `beforeNetworkDispatch` 与 `beforeCommandDispatch` 两个消费方派发前复核窄口（只收紧，不绕过沙箱档位与硬拒绝）。
- **可配（`config.<模块>`）：** `network` 放行、超时两张表（连接 / 空闲；`timeoutMs` 是二者缺省值，不是整条流的总时长）。吸入上限归 `config.resource.intake`，不在这一层；企业网络（代理 / 额外 CA）是 **Host 的选项**（`createNodeHost({ network })`），不是 Runtime 的 `config`——它描述这台机器；没显式给 `proxy` / `extraCaFile` 时 Node Host 在建 Host 那一刻读一次环境（`HTTPS_PROXY` / 小写 `http_proxy` / `ALL_PROXY` / `NO_PROXY`、`NODE_EXTRA_CA_CERTS` / `SSL_CERT_FILE`，来源可用 `network.env` 换掉或给 `{}` 关掉）。 租约排队的跨进程复核间隔也是 Host 的选项（`createNodeHost({ leaseWaitPollMs })`，默认 50ms）；补丁等不等、等多久归 `config.workspace.leaseWaitMs`。后台命令、交互进程每一路输出的**滑动窗口**也是 Host 的选项（Node `createNodeHost({ processOutputWindowBytes })`，Tauri `tauri.conf.json` 的 `plugins["prologue-host-tauri"].processOutputWindowBytes`；缺省 4 MiB，可指定从一个 UTF-8 标量宽度到 JS 安全整数的窗口；已结束进程保留量由 Host 提供 finishedBackgroundBytes、finishedBackgroundCount，省略沿用八窗与 256 条的清理默认，最新一笔始终保留。定义 在 `core/process-io.ts`，Rust 同名常量在 `prologue-host-contract`，两边对账）：只留最新字节、从不反压子进程，读慢了丢掉的字节数写在 `BackgroundOutput.droppedBytes` / `stderrDroppedBytes`（`HP-27`）。已经结束的后台命令，输出合起来最多留 `FINISHED_BACKGROUND_OUTPUT_WINDOWS`（8）扇窗口，超了从最早结束的那一条起放掉（再读报 `COMMAND_FAILED`、说明输出已放掉，已经在等它的 `waitBackgroundCommand` 照样拿到回执）。交互进程的读放掉游标之前的 stdout 和交出去过的 stderr；`readInteractive({ waitMs })` 在 Host 那侧等到有新输出、退出、关掉或到点（`HP-15`）。`CommandRequest.stdin` 整段写进子进程随即关掉（前台、后台；命令型钩子的载荷走这里）；`CommandRequest.envWithoutUserinfo` 点名的变量值里只要有 `@` 就不给子进程，判据在 Host（两台同一条）。这些是原 3.0 的合同：老壳会悄悄丢掉 `stdin` 和 `envWithoutUserinfo`，所以握手就拒。前台命令默认完整返回两路文本，内存随输出增长。App 可在上述 Node 或 Tauri Host 配置中指定 `foregroundOutputBytes`，按每路解码后 UTF-8 字节分别计，零表示不保留输出。仅超出时留头尾和省略说明，额度不足以容纳说明时返回空串。任一流有省略，`truncated` 均为真。持续输出可选后台窗口。
- **不可配（硬边界）：** 密钥不进 JavaScript、授权根由 Host 强制解析、派出权威只能 Host 回答；命令的点名扩权（`CommandRequest.grants`，`core/sandbox-grants.ts`）由 Host 执行前再核一遍，缺少系统隔离时按下文知情同意约定处理。
  - **Node Host 的边界要读准。** 它是同一进程内的开发 / headless Host：密钥只留在 Host 自己的闭包里，SDK 的域代码拿不到明文；但同进程代码、调试器和内存转储能拿到它，它不是钥匙串级隔离。`secrets: present` 的意思是「这把 Host 能收引用、能注入」，不是「它满足原生 Host 的密钥隔离」。生产桌面路径用 Tauri Host；Node Host 的真实磁盘 / 进程证据可以证明存储和命令语义，**不能**拿来证明「密钥不进 JavaScript」。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

存储列表的继续读取由 Host 拥有：游标使用 `~` + 上一页最后一个 id（同进程信任），拒绝跨 kind/存储复用；同一存储重启可继续，游标不授予权限。Node、Tauri 和测试 Host 使用同一 keyset 语义，回报实际目录枚举和记录头读取成本。

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

**Node 那台 Host 的内部分工**（`plugin/node*.ts`）：`createNodeHost` 只做装配、沙箱档的每次再核，和把 `PrologueHost` 的每个方法委托给下面各自的主人。**一个事实只有一个写主人**，主人之间只通过构造时交进来的对象说话（出网向钥匙表要「有没有 / 取值」，补丁向检查点要「打一份 / 查一份」），不互相伸手进对方的表。

| 文件 | 拥有 |
|---|---|
| `node.ts` | 装配、握手与能力表、沙箱档（每次读 / 写 / 命令之前再核一遍）、方法委托 |
| `node-credentials.ts` | 钥匙表与发号器：只写、替换（CAS）、销毁、查状态，没有读回明文的口 |
| `node-network.ts` | 出网：放行声明、一次性许可、逐跳核验重定向、流式正文的交付 |
| `node-network-response.ts` | 收响应：连接表 / 空闲表的有界定时，拒绝正文读至多 4 KiB 归进闭集 `providerReason` |
| `node-network-calls.ts` | 出网调用簿：在途调用握着请求体；到头即放，只留 `inspect` 与改图下载回看要的小记录（最多 1024 条，被忘掉的按已派出、不可重发答） |
| `node-dispatch.ts` | 派出栅栏：同一指纹只放行一次，落盘 |
| `node-checkpoints.ts` | 检查点索引（落盘）、目录身份、列出与回退预览 |
| `node-mutation.ts` | 补丁、删除 / 挪动、回退落盘；同一台 Host 的写入在这里串行 |
| `node-processes.ts` | 前台 / 后台 / 交互命令、取消、进程退出或被终止信号杀掉时的清场（没人接这个信号时先停命令、再按原信号结束；App 接了就归 App）；本地脚本按根里真实路径起（硬拒绝名单按文件名认，含解析出的真实文件）、`rm` / `rmdir` / `chmod` 只动根里的路径（带 `..` 段的操作数一律拒，`chmod` 照 GNU 读法认模式）、前台输出留头留尾、直系进程退出后短宽限交退出码 |
| `node-command-env.ts` | 子进程环境：只挡注入类与密钥类变量（含 `SSH_AUTH_SOCK`），`PATH` 只丢 `.`、空项与相对项 |
| `node-workspace.ts`、`node-intake.ts`、`node-lease.ts`、`node-log.ts`、`node-outbound.ts` | 授权根与读、吸入、租约、日志、代理与证书 |
| `node-storage.ts`、`node-records.ts`、`node-storage-observations.ts` | 原子存储语义（CAS、加密、公开投影）、唯一 SQLite 引擎（连接、事务）、观察读与有界暖读证明 |

**存储记录的形状读写**在 `core/storage-contract.ts`：`decodeMetadata`（读成某个形状，形状不对是 `STORAGE_RECONCILE_REQUIRED`）、`encodeMetadata`（写出去），以及 `isPlainRecord` / `isStringArray` 两个守卫起手式。各种记录的守卫写在各自的主人那里（会话的 `isPersisted`、登记表、幂等账、派出栅栏、血缘、权限快照、函数结果缓存），只核读者要解引用的字段。规则见 [architecture.md §12](../../../../docs/product/architecture.md)。

**一台 Node Host，两种用法**：桌面托管和没有图形窗口的 CI / 本机服务用的是同一个 `createNodeHost`（`HP-22`）。无界面时传 `detached: true`（握手照实报关窗口还在）、`allowedRoots`（只许授权这些目录及其子目录，没有人可点时名单就是那个人）和 `envCredentials`（标签 → 环境变量名；值进只写入口后只剩引用，没设的变量记 `missing`、不炸启动；命令环境永远拿不到这些变量）。本机吸入（授权目录 / 内存字节）照样在。**选项不同，门一道不少。**

**出网那一段的正文有两条路。** 默认按 **UTF-8 文本**一块块交（`onFrame`）；传了 `onBytes` 就**原样交字节**，而且不再调 `onFrame`。第二条是给语音合成这类回二进制的调用用的——裸音频 UTF-8 解不出来，而一份解码过的音频不是一份坏掉的音频，它是一份别的东西，坏在哪要到播放那一刻才看得出来。**要不要字节跟着这一次的调用走**，不是准备那一步的一个开关：存两处就有两处会对不上，而对不上的那一次是静默的。原生那条 IPC 是 JSON 的，所以字节在那一侧 base64 编着过（数字数组是四倍体积）。


## 旧实现做过什么（行为参考）

下面是 `host` + 旧 `storage` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **握手回执。** JS 交出 App 身份和需要的能力，Host 回 ownerSubjectId、runtimeInstanceId、能力清单、时钟基线。**owner 只能来自这份回执，JS 不能自己编一个用户。**
- **能力清单。** manifest 列这台 Host 会哪些命令：原子存储、日志、租约、schema 迁移、secure-content、读文件、准备/提交补丁、授权根、dispatch-fence、跑程序、沙箱、模型发网、权限快照、policy-receipt。**缺的能力在装配时就是 unavailable，不是跑到一半才发现。**
- **密钥只进不出。** secure-content 写入 SecretIngress，授权使用只拿 use token 和过期时间，可销毁。没有「读回明文」的口。stage / publish 把敏感正文分两步落稳。
- **崩了能对账。** 旧实现的 recovery-inspection（现役不保留这个名字，也没有离线取证句柄；对应的是 `inspectDispatch` 与存储 CAS 版本）给原子提交、secure stage/publish、schema 留可检查指纹，重启后问 Host「做到哪了」，不靠 JS 内存猜。
- **原子存储三件套。** atomic-store 按 owner + kind 读写，commit 必须对上期望版本和 input fingerprint，支持 batch。journal-store 按流追加、按 offset 读，有条数和字节上限。lease-store acquire / renew / release 带 fence——别人占着是 `LEASE_HELD`，自己丢了是 `LEASE_LOST`。
- **schema 迁移**按目录一步步从 fromVersion 升到 toVersion，每步有 verified 回执；租约丢了或步失败就停，**不跳步**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## Checkpoint ownership across Host restarts

Current authorization and durable directory identity have separate lifetimes (`WorkspaceGrant.ref` vs `durableKey`). The Host privately binds checkpoints to the canonical directory and its filesystem identity, and checks current authorization on every access. Reauthorization may recover the same directory; reused grant ids, another directory, replacement directories and legacy records without durable identity cannot grant access. Private identity never appears in public receipts or events. Native assembly stores checkpoints under the current App private data directory.

## 受控检查点回退合同

检查点的可审查确认使用既有 Host 预览的可选有界完整内容，由 `workspace` 发布不可变 `RewindReview`（或 `DigestRewindReview`）资源并进入唯一 Effect/Pending。绑定 Session 的 mutator 不得读写其他 Session 的检查点；批准绑定当前根、检查点、实际范围和预览正文。Host 在写入串行区内完成全体路径预检与基线复验；读失败不是不存在，未知/部分执行进入既有需对账语义。可配置上限来自现有 `resource` 配置，不新增槽或恢复账。


## MCP HTTP 网络合同

Node 装配允许可信 App 通过 `beforeNetworkDispatch` 在每次 fetch 前收紧当前调用的授权（含 MCP HTTP 与重定向）；异步复核受原请求的取消/超时约束。拒绝为 `EFFECT_NOT_AUTHORIZED`，Host 继续独占派发事实，原网络和凭据政策不可被回调放宽。`beforeModelDispatch` 只检查 model 通道，若两者都有则都执行。没有新增 Runtime 配置或存储。

MCP 取消先停止 Host 执行再读取其派发事实。Host 明确从未派发时保持 `CANCELLED`，不向远端发送无对应请求的取消通知；已派发或无法核实时保留需对账语义。

既有 network 准备口可选 POST/DELETE，只有 `mcp` 通道可 DELETE；现有 `model`/`web` 的通道、目标、重定向和凭据约束继续生效。可选 `onResponse` 只提供有限的 `status`/`contentType`/`mcpSessionId`，先于正文，非成功状态同样可见；不暴露任意头。无认证 `web`/`mcp` 仍签发一次性派出许可；`model` 仍要凭据（显式允许的本地回环或 `allowedPrivateHosts` 除外）。Native/Node 必须同义，取消与真实派出状态只由 Host 回答，UTF-8 跨块不损坏；未装配仍零外发。

For optional network response metadata, supplying `onResponse` opts into status handling: a fully consumed non-2xx response may complete and the consumer handles its status. Omitting the callback preserves the existing MODEL_HTTP_ERROR behavior. Unrequested metadata is not parsed; MCP session ids are read and exposed only for the MCP channel. A model request without a credential (`authScheme: "none"`) is allowed only to explicitly enabled loopback, and on Node also to App-named private hosts (`allowedPrivateHosts`). Rejected handle reuse preserves the original terminal inspect status.

## 模型派发前的核准

普通 Run 和内置 Agent 通过 JS 的 `executeModelNetwork` 传入可选字段 `modelAttempt`。**逐次核准是 Node Host 的可选能力。** 配置 `createNodeHost({ beforeModelDispatch })` 后，首次发送、重试和切换目标前，App 都会收到只读的尝试信息。端点只保留来源和路径，去掉用户信息、查询和片段，不传凭据引用、请求体或请求头。重定向逐跳复核当前地址，仍属同一 Host 句柄。非 Run 流量（例如探活）可没有参数。抛错或拒绝 Promise 会阻止本次发送。

`beforeModelDispatch` 用于即时授权判断，须在连接时限内答复。需要人工确认时，App 应在发起调用前取得决定，不能在钩子里等人点击。连接计时从逐跳核准前开始，普通模型调用使用 `timeoutMs`。首次派出前核准超时会以 `MODEL_NETWORK_FAILED` 结束这次尝试，Host 记录未派出，SDK 再按剩余时间、重试策略和备选链决定是否重试或切换。若先前已有重定向请求发出，仍保留已派出事实。

`modelAttempt` 不上网、不进原生 IPC。Tauri Host 忽略该字段，暂无 `beforeModelDispatch`，重试和切换不会请 App 逐次核准。原有 `beforeDispatch` 检查照常执行。自定义 JS Host 实现 `executeModelNetwork` 时可以读取 `input.modelAttempt`，如需 App 核准须自行接入，SDK 不会替它调用 Node 的钩子。

## 出网线路、计时与拒绝归类（Node Host）

- **线路。** 显式 `network.proxy` / `network.extraCaFile` 各自盖过环境；没给时用建 Host 时读到的环境代理（https 目标 `https_proxy` / `HTTPS_PROXY`，http 目标**只认小写** `http_proxy`——大写 `HTTP_PROXY` 可被 httpoxy 注入，不认；`all_proxy` 兜底；`NO_PROXY` 逗号分隔、`*.corp` 当 `.corp`、IPv6 去方括号比）。环境代理（`system`）另有两条不接：回环目标（名字或地址闸解析出的地址是回环），和带认证头的明文请求（钥匙不交给环境变量指定的代理明文转手）；App 显式配的代理不受这两条限制。交给代理的是地址闸**钉住的地址**（CONNECT `ip:port`、明文绝对 URL 指向该地址），SNI、证书核对与 `Host` 头仍按目标名——代理不再自己解析目标名。**CA**：Node 自己已信任启动时的 `NODE_EXTRA_CA_CERTS`（以及 `--use-system-ca`），不为它换信任表；只有显式 `extraCaFile`、环境 `SSL_CERT_FILE`、或与进程启动时不同的 `network.env.NODE_EXTRA_CA_CERTS` 才建一张显式 `ca` 表，底子是 Node 默认信任库（`getCACertificates("default")`），只加不换。环境里不认的代理形态或读不到的 CA 文件按没配处理，握手清单照实报（显式 `configured` / 环境 `system` / `none`，`bundled+extra` / `bundled`）。**代理只是一条线路**：地址闸、DNS 逐址核验（含元数据 `169.254.169.254` 与私网硬拒）、逐跳重定向复核与跨源剥认证头都对目标本身做，走不走代理一样。
- **已知限制（不改）**：只能经代理出网、本机 DNS 解析不出外部名字的企业网络里，请求会因「解析不出来」失败（`NETWORK_RESOLVE_FAILED`，和地址闸按策略拒的 `NETWORK_TARGET_DENIED` 分开报：前者可以再试）——SSRF 的 DNS 逐址核验不为代理放过。
- **局域网主机要 App 点名**（`D-19`）：Node `createNodeHost({ network: { allowedPrivateHosts } })` 与 Tauri 插件配置 `network.allowedPrivateHosts` 均支持点名内网主机或精确回环主机与端口（允许解析到 RFC 1918 / CGNAT / IPv6 唯一本地段并走明文 HTTP，模型通道连它可不带钥匙）。默认空，私网一律拒；云元数据 `169.254.169.254`（及 `100.100.100.200`、`fd00:ec2::254`）与链路本地/组播地址永不可点开；重定向逐跳复核。
- **网页通道不吃回环开关**：`allowNetwork({ loopback })` 是整台 Runtime 的（App 为本机模型 / MCP 开），`web` 通道（`fetch-page`、网页摄入、网页搜索）的地址闸、DNS 逐址核验与逐跳重定向一律按关着算（`channelAllowance`，Node / Memory / Tauri 同义）：http 与 https 到回环、私网、链路本地、云元数据都拒，唯一例外是 App 点了名的主机：局域网主机，或**连同端口**点名的回环主机（`allowedPrivateHosts: ["127.0.0.1:8888"]`，不带端口的回环条目不算，重定向到没点名的端口照旧拒）。名单只来自 App / 原生插件配置。`model` / `mcp` 通道照旧。
- **方法**：`web` / `mcp` 通道可以 `GET`（Node 与 Tauri 同义）；模型通道的 `GET` 只留给改图下载。对方明说可以再发的状态码是 408 / 429 / 500 / 502 / 503 / 504 / 529（两台 Host 同一张表，`Retry-After` 读秒数或 HTTP 日期）。点了名的主机只有解析出的**每个地址都在局域网段**时才走明文。
- **计时。** `connectTimeoutMs` 从逐跳地址检查和核准前开始，覆盖重定向各跳，拿到最终响应头即撤。之后只有 `idleTimeoutMs`（块与块之间的静默）；`model` 通道上它从请求发完就开始管等第一个字节那一段。`timeoutMs` 是两者的缺省值，整条流没有总时长限制。连接超时报 `MODEL_NETWORK_FAILED`，能确认尚未派出时按未派出处理，已经派出且结果未知时不自动重发。
- **搜索专用认证。** `x-subscription-token` 只接收 `web` 通道的凭据引用，由 Host 注入，保留头、响应过滤与重定向规则在两个 Host 一致。
- **App 点名读答复。** `prepareModelNetwork` 的 `answerFields` 点名要读的响应头和拒绝正文 JSON 字段（各至多 16 个，路径至多三层），拿到最终响应头后由 `inspectModelNetwork().answer` 交回。只有点了名的标量；超过 256 字的、含非 ASCII 的头、带着这次用的钥匙的值，都当没有。带钥匙、会话或质询的头（`authorization`、`x-goog-api-key`、`set-cookie`、`proxy-*` 等）点了就拒；只给 `model` 通道。拒绝正文最多读 4 KiB、5 秒，读不到仍按状态码报。两台 Host 同一口径（`core/model-answer.ts`、`model_answer.rs`）。
- **首包前断流。** 模型通道收到 2xx 响应头、一个字节都没到就被重置或提前收尾（拒绝的正文断了不算）（且不是取消或空闲表掐的）：**默认** `retryable: true` 并标 `unanswered: true`，错误是带 `retryable: true` 的 `MODEL_NETWORK_FAILED`。响应头前断线仍要 `createNodeHost({ retryUnansweredModelCalls: true })` 才同样处理。两种都归重试策略里「没回答」那一档的小上限（`defaults.retry.maxUnansweredAttempts`，默认一共 2 次）；用完就停，失败照样带 `retryable` 让 App 给手动重试。加密记录在路上损坏（本机解不开，或对方回报解不开）也算断线；证书不受信不算。对方可能已收下计费，每次补发都有双重计费风险。收到过字节的一律 `retryable: false`，不拼两段回答。
- **拒绝归类。** 不传 `onResponse` 的非 2xx 一律 `cancel()` 正文；400 / 401 / 403 / 404 / 413 / 422 / 429 先读至多 4 KiB，在本机归进闭集 `providerReason`（`context-overflow` / `quota-exceeded` / `model-not-found` / `param-unsupported` / `auth-invalid`，归不上就没有），错误只带状态码和这个标签，对方原文不进 `safeMessage`、事件或日志；429 命中 `quota-exceeded` 时置 `retryable: false` 不再盲目重试。流里的错误帧由协议解析器用同一个归类（`classifyProviderRejection`）。Agent 循环凭 `providerReason: "context-overflow"` 触发溢出压缩。
- **Tauri 与 Node 共用的行为**包括拿到响应头后撤销连接计时、空闲计时、首包前断流可重试、重试字段、拒绝归类（Rust 本机归类、错误信封只带有界标签）、`maxResponseBytes` / 改图下载和 `hook` 出网通道。该通道与 Node 的 `beforeModelDispatch` 分开。原生插件 network.proxy 接受 url 与 noProxy，network.extraCaFile 添加 PEM 信任根。缺省读取环境，握手标明交通路径和实际信任来源。
- **改图下载的重定向**（两台 Host）：不带钥匙和头，可以换来源（图床、CDN），但每一跳和第一跳过同一道地址闸、DNS 逐址核验：https；回环只许准备时核过的那一个原模型来源（**按来源判**，别的端口、解析到回环的别的名字都不行）；云元数据一律拒；App 点名的局域网主机按 `allowedPrivateHosts` 策略放行。


**Tauri 单通道流完成不变量**：Tauri 的网络流通过单一 `Channel` 有序推送 `{ type: "response" | "chunk" | "finished" }`。JS 侧绝不把原生 `invoke` 返回当作所有回调已送达，而是在 `invoke` 返回与有序 `finished` 标记**双双到达且一致**后才结案；`invoke` 拒错立即收口，零 `sleep` / 宽限延迟启发式。现有公开 Port 不变。

OAuth 令牌端点经 Host 的 MCP 通道派出时，`prepareModelNetwork.addressPolicy` 为当前请求限定可接受的回环和局域网地址。Host 在地址检查与实际派出时的 DNS 解析中同时执行自己的出网规则与该限制。旧 Tauri 原生壳无法确认这项请求策略时，适配器会撤销准备句柄。

## 授权根上的读与派出栅栏（`HP-17` / `HP-18` / `HP-20` / `HP-24` / `HP-25`）

- Node 和 Tauri 在按授权根访问文件时都复核授权时保存的规范路径。初次授权允许系统目录别名；同一规范路径重建目录后仍可访问，路径改指别处则拒绝访问。
- **受保护的元数据按读写分开判。** 写：`.git`、`node_modules` 一律不碰。读另放开 `node_modules/` 里的东西（`.d.ts`、`package.json`）和 `.git/HEAD`；`.git` 里别的（`config`、对象库）连读也不行。`.git` 这一项本身在不在、大小与时间看得到（工作区里的，以及工作区各级上级目录下的），看不到里面有什么：macOS 与 Linux 一样，较新的 Git 往上找仓库时不会因为查不到它就退出，只是找不到仓库。`.prologue` 是项目自己的配置（说明、技能），能读能写（`W-02`，Node 与 Tauri 同一条）。**Host 自己的存储目录**（Node 是建 Host 时的 `storageRoot`，默认 `~/.prologue/store/…`；Tauri 是 App 私有数据目录下的 `store`；会话、检查点、租约都在里面）只有 Host 一个写主人：不管它落在哪一份授权根里、叫什么名字，工作区的读、写、命令工作目录、检索都进不去，授权它或它里面的目录也拒（`ROOT_PATH_PROTECTED`）；按真实路径判（macOS、Windows 上不认大小写，Linux 上按原样比），符号链接和大小写变体都绕不过；存储还没建出来时往它里面写也拒。会删、会挪、会改权限的入口（`changePath` 两头，`rm` / `rmdir` / `chmod` 的操作数）对存储的**上级**也拒——删掉 `.prologue` 就删掉了里面整个存储。Node 的工作区监视不发存储里的变动。硬敏感名单（真 `.env`、私钥、`.ssh`、`.aws`……，与 `kernel` 的 `hitsHardSensitive` 同一份判据）在路径规范化阶段、真实路径复核阶段与递归搜索入口同时拦截：新建尚不存在的 `.env`/`.ssh/id_rsa`、移入硬敏感目标，以及点名 `dist/cfg` 链到 `../.env` 均拒（`ROOT_PATH_PROTECTED`，`C-03`），递归搜索同样跳过硬敏感目录与文件。判两次：按写法一次、按真实路径一次（`.git/HEAD` 链到 `.git/config` 照样拒）。递归搜索为了不炸仍跳过 `node_modules` / `.git` / `.prologue` / `dist` / `target`（遍历自保，不是保护）；列举不跳、不封顶、按名字排序（条数归工具观察那一层的配置）。
- **按字节读不封顶。** `readBytes` 从同一个句柄流式算整份摘要，只留 `[offset, offset+length)` 那一块；块多大由调用方的 `length` 说（它按自己的配置分块），Host 只夹到文件剩下的字节之内。只读到打开那一刻量出来的大小（一直被追加的文件也读得完）；Node 侧块与块之间让出事件循环。文本 `readFile` 默认整读，调用方可指定 `maxBytes` 拒绝读入过大文件。行窗或前段展示可由 Host 分块提取，只回请求区间和整份摘要。
- **派出栅栏收口不看过期。** `closeDispatch` 不再因为许可的 `ttlMs` 过了就拒——工具跑得比许可久是常事，原来那一笔做完了却永远卡在 `unknown`。单调钟不再落盘（重启之后是另一条时间线）；还停在 `unknown` 的一笔手里没有回执可对，`host-receipt` 证明在那里永远无效，只有带理由的「已知没发生」（收成失败）和 App 担保的「人确认已经发生」（`person-confirmed-happened`，收成成功、无回执 id；Node / 内存 / Tauri 三台 Host 同一规矩）收得了口。
- **租约文件名是资源名的 SHA-256**（恒定 64 字节）：长路径不再撑过文件名上限；资源名写在文件里，列出来原样读回。 Node 为每个资源保留一个 SQLite 互斥文件，短事务串行化租约的取得、续期和释放。连接关闭或进程退出会释放写锁。Tauri 在 Unix 上使用原生文件锁。每种 Host 的进程在共用该 Host 的存储目录时共享租约。
- **吸入暂存**按 Host 实例分目录（`intake/<pid>-<随机>/`），启动时清掉已经不在的进程留下的（密钥随进程没了，解不开），活着的别的进程的不碰；`holdBytes` 认得出的媒体类型都收。日志同一时刻排着的几条一次写、一次 fsync，再一起回执；没写满（盘满）就整批不发回执，写进去的半截截掉。

原子存储在 Node 与 Native 两侧是**同一个引擎**：落盘位置下一个 `records.sqlite`（WAL、`synchronous=FULL`、`secure_delete`），一条长连接，所有 kind 一张表（`PS-09` / `HP-19` / `HP-29`）。CAS 的读版本到写入全段在一个 `BEGIN IMMEDIATE` 事务里，SQLite 的写锁串住真实进程；批次整批核对、加密、写入，任一条不成就整批回滚。进程死在事务中途由 SQLite 自己回滚——没有 `.json.cas` 写声明，也就没有要人清的遗留锁。错误码各说一件事：`STORAGE_CONFLICT` 只留给版本核对；锁等待（5 秒，L5 物理上限，写入再多等一轮）超时报 `STORAGE_UNAVAILABLE`，确定没写、可以再试；提交之前的任何失败都整批回滚，也是 `STORAGE_UNAVAILABLE`；只有 COMMIT 本身失败才是真未知（`STORAGE_RECONCILE_REQUIRED`）；磁盘满一律 `STORAGE_QUOTA_EXCEEDED`。列表游标是 `~` + 上一页最后一个 id（同进程信任，不加密封）；`~` 不会开头一个 id、也不在旧版密封游标里，升级前留下的游标报 `STORAGE_KEY_INVALID`、从头再列。读不出的坏行不拖垮整个 kind：列表跳过它、在 `damaged` 里点名、游标照常；精确读照样报对账；版本 0 的写覆盖它，`purge` 也删得掉。清除之后做一次 PASSIVE 检查点（不等锁、不卡事件循环），`-wal` 上限 16 MiB（L5 磁盘卫生），旧页面镜像不在盘上长留。开库失败只有 SQLite 自己认定的坏文件（NOTADB / CORRUPT）才说「库坏了、挪走它」；权限、路径之类报 `STORAGE_UNAVAILABLE`。新打开一个全新位置时几个进程同时切 WAL、建表会被 SQLite 当场报锁冲突（不走锁等待），开库在锁等待时长内重试。0.1.0-rc 之前的本机存储不迁移：旧的 `records/<kind>/<id>.json` 目录既不读也不动，新库照常建在旁边。库文件本身坏了，开库报 `STORAGE_RECONCILE_REQUIRED` 并说明是 `records.sqlite`，不改那个文件。Node 的 `storage.key` 先写临时文件并落稳再原子挂到位（崩在中间不留半把钥匙）；尺寸不对的钥匙文件只有从没封过任何正文时才换新，而且这个决定在库的写锁里做（再读一次钥匙、再查一次有没有封过的正文），两个进程不会互相盖掉刚封过正文的钥匙。默认系统后端的主密钥第一次用到时从钥匙串取一次、缓存在 Rust 私有内存里，从不进 JavaScript；要封正文的批次在拿写锁**之前**取钥匙，铸新钥匙由一把按钥匙条目名的 OS 文件锁串住（`File::lock` 的有界 `try_lock`，等满锁等待时长仍拿不到就报 `STORAGE_ENCRYPTION_UNAVAILABLE`、请重试；进程退出即释放）。钥匙串条目对所有落盘位置共用，所以锁按用户放：Unix 上在临时目录下的 `prologue-<uid>`（必须是本人所有、权限 0700，否则拒绝并说明怎么做；打开锁文件不跟符号链接），Windows 上在本人的 `%TEMP%\prologue`。


Node 的 `beforeNetworkDispatch` 可返回本次同步只读来源 fence，所有等待后与同 handle SDK fence/取消求交，实际 transport 调用前及 CONNECT 等待后再次核对。Host 在真正开始 fetch/request/CONNECT 时登记派发；未开始的拒绝保持 `false`，已发生 CONNECT/前一跳保持 `true`，不授新重试。App 注入检查、原 Host 可换，派发真实性不可配置，终端控制归 App。

## 观察读（所有 kind）

Node Host 对每个 kind 都提供 `observations(kind)`：一次捕获完整封套，正文从同一份字节认证，`refresh` 只认已签发身份并按完整当前字节比较。`readSecureMany(ids)` 只同步认证本次已签发的有界身份集合，顺序与重复身份保持输入语义。批内逐项校验地址、原完整封套与 AEAD；无等待或调用方回调。任一项或尾检失败都清零本批已解字节且不交付半份正文；成功字节由读取方 finally 全部清零。原单条读取和 refresh 的完整当前字节比较不变，不以计数器或文件时间代替；其它 Host 缺此能力沿原严格单条路径。硬检查不可配，用户控制归 App。

`NodeHost.closeStorage()` 只关闭该 Host 的存储连接（幂等），不是通用 Host 销毁或 `Runtime.shutdown`；其余 Host 服务照常。App 先停止所有共享 Runtime 和 App I/O 再关；关闭后的存储不再复用。

Node 只在成功认证后缓存该 Host 的密文封套。每次读取均核对当前 WAL 字节，重新执行 AEAD 认证，失败清零。写入、删除、关闭或完整字节变化使对应缓存失效。Host 不在缓存保留明文或密钥。自定义 Host 通过 readSecureMany 或 readSecure 提供完整正文，不再接受跨请求令牌。

可选 `NodeHostOptions.observationCache` 由 Host 装配者设 maxEntries/maxBytes，默认 1024 条、16 MiB 完整封套字节；任一为 0 禁用保留，容量淘汰只转冷读，命中时提升至队尾按 LRU 淘汰。maxBytes 是保留序列化字节的预算，不声称等于 JavaScript 堆内存。无新增 Runtime 槽或终端用户设置。

前台 `runCommand(request, onProgress?)` 只在进程启动后由 Host 按总字节上报，Node 与 Tauri 共用输出边界。零字节即已启动，静默不伪造输出。数据样本每 200ms 至多一条，另有启动与收尾；最多三条完整行，过长或未完成的行不发布。订阅者异常不能影响命令。

前台尾行在 Node 与 Rust 各自的标准输出、标准错误管道里先按行处理。多行私密块在取尾行之前就要省略，包括跨采样段，不为截尾缓存原块。自带 Host 须在输出源头保留相同语义。

工作区 readBytes 对 txt、md/markdown、json 按扩展名（忽略大小写）分别给出 text/plain、text/markdown、application/json。类型是提示，解析入口仍检查原始字节。

W-04 回退默认要求正文。App 选用摘要审查后，Host 对已保留的原件及当前文件返回摘要和长度，确认前复核两端。缺失和零字节分别表示，缺少可验证原件时不能承诺恢复。见[工作区合同](../../../../docs/product/requirements/modules/workspace/checkpoint.md)。

### 已提交内容的核对

存储在提交后失去确认，App 记录与应用操作可复用同一个只读检查。版本、元数据、正文和复读的版本全部匹配才确认原写入，任何一项不明都不代为重试。只用已限域存储，Host 仍拥有最终写入与版本比较。

Node Host 与静态检查共用程序名分类，按不区分大小写的基名与可执行后缀判断。对受工作区限制的程序仍由 Host 按实际路径裁决。静态通过不代表 PATH、文件、操作系统能力或审批已经可用。

经过 CONNECT 等待后，Node 会重新取得 SDK 请求的最后派出检查，使用新的 Host 时刻，保留 App 已返回的同步授权检查。建过隧道仍记已发生的连接，失权后不再发送目标正文。Tauri 在取得 IPC 连接后再请求最后授权。

当前 SDK 与原生桌面 Host 统一使用 **Host 协议 5.0**。旧主版本原生壳不处理文本选区、命令进度、凭据枚举与双字节游标，握手拒绝混装（`HOST_PROTOCOL_MISMATCH`）。SDK 与原生端成对构建、验证和回退。自定义 Host 应支持整读和显式字节条件，可通过 `range` 返回与全文摘要同源的选区。

保留打开来源的 Host 须在 HostIntake.discard 收到 sources 时释放尚未暂存的条目，重复归还无动作。Node 的打开来源只持有文件信息，不持有文件描述符。

HostIntake.discard 提供 sources 时只允许清理匹配该来源且尚未发布的暂存。未确认的 stage 清理不得误删同名的其他来源。跨 Runtime 共享 Node Host 时暂存身份独立于可重放随机序列。

HostIntake.destroy 也可带 sources，仅确认该来源已不占用对应编号。其他来源后来复用相同编号时不受影响。

Node 暂存目录、分块写入和发布失败沿摄入错误回报。每一块完整落盘后再推进写入位置，不能把短写作为完整图片交付，也不向调用方返回文件系统异常原文。

按需使用 `worker_threads` 或 Web Worker 匹配外部正则。只传模式与待检文字，不传 Host 句柄，写前扫描只返位置。运行时关闭和单次取消均停止相应线程。

### 工作区搜索

旧 `PrologueHost.searchFiles`、`WorkspaceReadPort.searchFiles` 和原生 `workspace_search` 已退役。Host 只需为检索提供精确授权根上的 `listDir` 和 `readFile`，包括路径解析和真实文件身份检查。目录与单文件的可读性、忽略范围、结果预算和取消经一条工作区检索链对齐。应用从现有根调用

```ts
const reader = runtime.workspace.reader(root.ref, runtime.workspace.ignoreFor(root.ref));
const result = await reader.search({ query: "needle", path: ".", signal });
```

自定义 Host 在文件或缺失路径上调用 `listDir` 应返回 `ROOT_NOT_FOUND`，工作区再按文件读取以区分两者。

### 本机命令隔离

能力表 sandbox 来自实际启动探测。Node 在 macOS 对命令使用 Seatbelt，批准、工作目录、环境和取消仍走原命令链。能力不可用时默认拒命令，报告 HOST_CAPABILITY_MISSING；已有知情同意的 App 可在装配 Host 时传 `sandboxUnavailable: "user-approved"`，运行中用 `host.setSandboxUnavailableConsent(approved)` 改（与原生 `set_sandbox_unavailable_consent` 对等）。改动管之后派出的命令；撤回时没有隔离的 Host 上还在跑的命令一并停下（Runtime 派出的命令都带 `commandId`；App 绕过 Runtime 直接派出、又不给 `commandId` 的前台命令本来就无从取消，也停不下）。该选择对有隔离能力的主机无效，不改能力表，不能作为审批。App 持有同意与撤回的决定，不必为此重建 Host。

Git 诊断只读当前授权工作区的仓库信息，不授予写入项目元数据。受信检出适配器通过 CommandRequest.checkout 点名根下的专用暂存目录与 App 选择的本机仓库。该参数不进入模型工具或通用 CommandPlan，普通请求不取得暂存授权。

Rust/Tauri 与 Node 在 macOS 共用 Seatbelt 策略，在 Linux x64、arm64 上共用 Bubblewrap 参数和由 `scripts/linux-seccomp.c` 生成的过滤器。缺失时，受信原生 App 可调用 `set_sandbox_unavailable_consent(app, approved)` 更新知情同意，撤回时还在跑的命令一并停下。每次新建原生 Host 默认未同意。WebView 无此授权写口，已安装的系统隔离不受影响。

### 隔离命令的读写范围

前台、后台与交互进程默认可以读取、执行全盘普通文件，包括主目录下的工具和数据。普通命令能看到工作区及其上级目录的 `.git`，其中只可读 `HEAD`。工作区文件接口和命令工作目录仍限于授权根。

**固定凭据和 Host 存储始终受保护。** Linux 每条命令启动前直接检查[固定位置](../../../../docs/product/requirements/modules/host/sandbox.md)，包括主目录下的整个 `.ssh`、云服务凭据目录和 Git、Cargo 登录文件。已存在的目录用只读空 tmpfs 遮住，文件用只读 `/dev/null` 遮住。

**按名称匹配有平台差异。** macOS 的 Seatbelt 在全盘每次访问时匹配。Linux 只遍历工作区和本次可写目录（含缓存、临时目录、按次授权的目录），重叠部分只走一次，不跟随符号链接，跳过 `node_modules`（工作区自己的可写，其他树的只读）。工作区里的真实 `.env` 和私钥文件会被遮住，其他未扫描项目里的同名文件和 `.git` 内容可能可读。枚举后新建的路径不会自动加入本次挂载。

默认只写工作区、本次临时目录和 App 声明的缓存。每条命令的 `TMPDIR`、`TMP`、`TEMP` 指向同一个私有目录，结束时删除。`commandCaches` 默认空，装配时核对[缓存目录条件](../../../../docs/product/requirements/modules/workspace/command.md)。缓存是否也在 `PATH` 中由 App 决定。App 自己的本机凭证用 `privatePaths` 点名，文件接口和命令都进不去；只许读、不许 AI 改的文件用 `readOnlyPaths` 点名。条件见[凭据保护](../../../../docs/product/requirements/modules/host/sandbox.md)。

### 按次扩大工作区范围

用户确认由本机 Host 决定是否提供这个入口。Node 装配选项和 Tauri 原生插件配置均为 `allowCommandEscalation: true`。只在系统隔离已可用且显式启用时握手报告 `commandEscalation: true`。未启用请求 `escalate: true` 在准备阶段返回 HOST_CAPABILITY_MISSING，无待审批和派出。已开启仍须通过原有精确审批链，范围和命令身份进入指纹，普通授权不能代替。Host 独立核对开关，只给该次执行扩大写入范围。默认断网、敏感路径、Host 存储、受保护的可执行文件、撤权、取消和终态规则照旧。优先用 grants 表达只需特定路径的场景。缺失隔离的知情同意是另一个决定。

命令在进入异步准备前登记身份。Linux 的准备时间随工作区和可写树的大小增长。Node 通过异步目录读取、Tauri 通过原生阻塞池完成枚举，派出前再次检查取消和权限。Node 保留 App 同步撤权检查与实际派出之间的同步边界。Linux 原生启动器在信号终止时给出数字退出状态，普通相同数字退出不推断为信号。

检查点顺序归 Host 串行写入位置。软时钟可能重复或倒退，takenAtMs 仅表示时间，listCheckpoints 按实际保存顺序返回。两端将次序留在原检查点行内，重开时恢复，损坏行单独跳过。按当前零迁移约定，缺少次序的旧测试行不会被猜测排序或用于回退。

本机技能检出仅在实际取源、登记远端和检出时给出来源。Linux 将该来源只读挂载，实际检出只写已创建的专用暂存目录。同根来源不覆盖该目录的写权限。

Windows 文件名规则由本机执行端按路径段判断，设备、替代数据流、被吞掉的尾点和空格不作为普通文件。原生租约沿用同一份 guard 文件及独占锁，Windows 打开时拒绝重解析点。平台编译与 Windows 操作验收分列。

### Windows 命令生命周期

在 Windows 上使用工作区命令时，随应用构建和安装同一个原生进程管理程序。用 cargo build --manifest-path crates/Cargo.toml --release -p prologue-host-tauri --bin prologue-command-job 生成 prologue-command-job.exe。Tauri 把该文件与可信主程序放在一起，Node 可随 SDK 的 dist/host/plugin/ 安装，或通过 createNodeHost 的 windowsJobPath 指明受信安装目录下的绝对路径。不要从项目路径或模型请求取启动程序。其他系统和只调模型的应用无需该文件。

进程管理只负责 Job Object 生命周期，不能声称具备文件或网络隔离。Windows 报告 sandbox 缺失，原有 D-28 知情授权仍然必要。启动程序先加入自己的 Job 再原样派出命令。关闭、取消、超时或 Host 退出会结束它并回收子进程。启动程序未安装或系统无法建立 Job 时不执行用户命令。

### 命令联网

Node 创建 Host 时用 network.commandHosts 给出精确域名或域名和端口，可传按授权根读当前名单的函数。DEVELOPMENT_PACKAGE_HOSTS 从 @prologue/sdk/node 导出，仅在 App 显式展开后生效。授权根和域名清单由 App 决定，模型请求只表达 grants.network。沿用原有审批。工作区命令默认无网，不开监听。获准命令只连当次 CONNECT 代理，目标解析和企业代理线路复用 Host。退出、取消、启动失败和超时关闭监听与连接。Host 动态清单变化可即时拒绝新的连接，不扩张已有授权。

Linux 通过 `/proc/net/unix` 定位有绝对路径的宿主 Unix 套接字，遮住仍存在的套接字，无需遍历其所在目录。套接字在列出之后、挂载之前被删掉时，沙箱建不起来、命令没有开始；Host 据启动器在 4 号描述符上的开始信号认出这种情况，重新列一遍再启动（遮挡的路径确已不在时最多六十次，其他原因最多五次），仍不行就报 `COMMAND_FAILED` 并附 Bubblewrap 的原话。只向获准命令的独立网络命名空间挂载当次 Unix 套接字。在命名空间内提供回环转接，实际解析和外连由 Host 负责。断网不启动转接。

`network.commandLocalPorts` 决定隔离命令能不能用本机端口（macOS），传布尔值或按授权根回答的函数，默认不开。它放开本机上的所有服务，含能再往外连的本机代理。结果写在 `beforeCommandDispatch` 的 `localPorts`，起进程前再问一次；App 撤回时自己取消带着它的命令。细则与挡不住的部分见 [沙箱落地](../../../../docs/product/requirements/modules/host/sandbox.md)。

Tauri 沿用 network.commandHosts。受信任原生 App 可按已授权目录调用 set_command_hosts 替换名单，首次派出与后续新连接都受约束。Linux 联网需同目录安装 prologue-connect-relay。

在等待 App 异步命令检查时，取消立即归还原命令身份；后到的许可或拒绝不能覆盖取消，也不能影响同名的新请求。

批量提交中的 batchAction=compare要求现存、未作废且版本匹配的行。返回原记录，忽略写入载荷，不更新版本、正文和时间。条件失败时整批冲突。自定义 Host 在同一事务核准，不能拆成事务前读取。单条更新仍用 commit。

StorageCommitInput.batchAction 在批量事务内执行，单条 commit 指定动作也按一条批次处理，省略时仍写入。自定义 Host 和两端内置 Host 同样实现 compare 与 discard，两者都以未作废的当前版本为条件并返回原行，后者只用于与索引同一事务退出的分项，事务失败不删除。Session 主记录及 Effect 仍先墓碑再清除。App 的 storageGuard 可以在 entries 上区分动作。

Node 对字节完全相同的已认证封套复用密文的二进制表示。每次仍按当前密钥和地址执行 AES-GCM。返回给读取方的字节没有共享切片，逐条清零；中途失败由 Host 清零先前结果。缓存大小由调用方设置，零关闭。

存储正文无法认证时仍返回 STORAGE_ENCRYPTION_UNAVAILABLE。Node 与原生 Host 只有在取得密钥且正文自身未能解码或通过认证时才附 bodyRejected。缺此标记的密钥故障不得用来判定记录损坏。macOS 读取本应用的存储密钥需要授权时，Tauri 适配器在同一错误码上提供 `reason: "storage-key-access-denied"`。仅经用户主动操作可请求原生宿主重新授权，普通重试保持静默。整类均未能认证时也须先检查本机密钥。

### 凭据列表

Host 5.0 的 `listCredentials()` 与 `runtime.credentials.list()` 只返回本应用当前的引用、原始标签、状态与版本。Node 含本次 Host 环境装配，Tauri 逐一核实系统后端私有索引或设备后端加密文件。单条无法访问时保留引用，返回 `unavailable`、空标签和版本 0，其他可用项仍返回 `ready`。仅用已核实的 `ready` 项匹配标签。锁或索引失败仍报 `STORAGE_UNAVAILABLE`。单项 `inspect` 的显示标签不能改名。App 选择 Host 和配置界面，密钥、隔离与轮换检查归 Host。

Node OAuth 在 Host 的应用专属私有存储中用一份 AEAD 正文和同一个版本保存访问与刷新材料。刷新前先按版本取走刷新权，普通网络许可只取访问值，使用已有通道检查。销毁一次撤销整份，不开放单独覆盖一半。普通手动凭据和环境装配仍只活在本 Host 实例。应用控制回调、网络配置和授权，用户控制登录登出。

MCP HTTP 的 `credentialHeader` 配 `credentialRef` 使用。省略名字时仍用 Bearer，指定例如 `X-Workspace-Login` 时 Host 注入完整头值，调用方只提供名字和引用。Host 5.0 通过 `authScheme: { mcpHeader: name }` 接收，限定 MCP 通道，不允许覆盖路由、定界、代理和 MCP 会话字段，轮换和重新连接按原引用核验。

独立 stdio MCP 省略 `rootRef`，经原 `openInteractive` 传 `rootRef: null`。Host 为本次进程建空临时目录并负责回收，工作目录为 `.`，沿用命令授权、隔离与环境控制。App 的 `beforeCommandDispatch` 相应处理空根。项目内脚本、目录、额外授权仍须显式工作区。

App 替人起的程序（例如人选的 MCP 服务）可以带 `program`，它不是模型写的命令，每一项由 App 负责，`beforeCommandDispatch` 看得到。`executable` 可以是绝对路径。

- `env`：给这个程序的变量，值由 App 直接给，或是一把 MCP 凭据的引用，由 Host 在起进程时填。守卫只看得到名字；模型的钥匙不给；改写加载内容的变量（`LD_*`、`DYLD_*`、`NODE_OPTIONS`…）拒绝。
- `network: "open"`：连得上任何地址，也能在本机开端口；写文件照样受隔离。不给就没有网络。macOS 上本机的 Unix 套接字除了解析域名那一个都连不上；Linux 上文件路径的套接字照旧遮住，抽象套接字随网络一起可见。
- `directory`：App 只留给这个程序的一个已有目录，下载的包和它自己的设置放这里，里面的 `node_modules`、`.git` 它都能改。不能是主目录、Host 的存储、受保护的地方或一个链接，程序也不能把这个目录本身换掉。`npx`、`uvx` 这类边下边跑的程序要它才起得来（App 用 `env` 把它们的缓存指过去）。
- `isolation: "off"`：人决定这一个程序不隔离，它就有人自己的权限。别的程序和命令不受影响。

关掉这样的程序时，Host 先结束它的输入，最多等 1 秒让它存好东西，再结束整个进程组。

Tauri Host 目前不支持 `program`，带着它的请求报 `HOST_CAPABILITY_MISSING`，不会当没看见。

### Host 被强行结束

正常退出和听得见的信号由 Host 自己停掉还在跑的命令。`SIGKILL` 和崩溃没有这个机会：Node Host 在 macOS、Linux 上另有一个很小的守望进程，知道哪些进程组在跑，Host 一没（正常退出也算，那时它们已经先收到停止信号）就在 1 秒后结束还没走的；Windows 由命令伴随程序负责。

App 自己起的本机程序（Git、语言服务）用同一个守望进程：`import { endWithHost, forgetGroup } from "@prologue/sdk/node"`，把以 `detached: true` 起的子进程 pid 登记进去，它结束后再撤掉。`0`、`1`、本进程和父进程一律拒；回 `true` 才是看着了，组已经不在（跑得快的已经结束、或没有用 `detached` 起）回 `false`。只登记本进程自己起的；它结束后号码可能归别人，所以一定要撤。Windows 上不起作用。

后台输出的 cursor / stderrCursor 是两路原始字节的下一位置，滑窗丢失分开报告。交互调用传 stderrCursor 时只释放已确认前缀，省略时维持一次性交付。Host 在 UTF-8 字符未完整时保留尾巴，退出后交付最后字节。

### 物理日志

Node 与 Tauri 的 `openLog({ name, maxRecordBytes? })` 仅在 Host 私有目录追加。配额由调用方选择，省略时不附加单条上限。`read({at, maxBytes})` 返回可继续的原始字节位置和完整记录，`partialTail` 表示本窗尾行尚未完整，`more` 表示窗后仍有字节。关闭后需重新打开。

Tauri 的 `resource.intake` 使用默认读能力中的原生命令，沿用 Node 的 open、stage、publish、read、discard、destroy 和 holdBytes。应用按同一 Host 管理临时引用。工作区观察从原生目录监听经 Channel 到 `runtime.workspace.watch`，关闭后停止派发。

同一 Host 协议 5 的原生存储写和批写将 `secureBody` 编成 Base64，读取通过二进制 Response 返回。`HostStorage` 仍收发 Uint8Array。需与对应 Tauri 插件一起采用，不另设旧协议回退。

macOS 系统编译工具启动时需要读取系统开发工具选择器的链接元数据。Node 与 Rust 用同一份系统工具规则；选择器不授予其目标目录的读写权限。

HP-24 持久检查点复用原文件。Host 创建不读取历史快照，首次列举或需要分配新次序时加载有效行的元数据和路径。首次建索引仍须检查原行，坏行跳过。预览与恢复重新取得本条，磁盘正文用完即释放，已丢失的原件不凭进程副本恢复。内存 Host 的唯一副本仍由其自身保管。
