# host

范围查询后继：观察读口可选前缀分页仅缩小候选地址区间，游标绑定root/完整kind/前缀/用途，保留原页界与全部字节、owner和AEAD检查。原完整分页、capture/refresh及恢复不改；同一观察内复用已验证封套时，其内部引用不暴露给调用方，不保留解密明文或跨查询缓存。无新配置/连接/格式，Host不支持时继续原路径；见[范围与解码合同](../../../../docs/slices/memory-strategy.md#范围查询与观察内解码复用2026-11-06用户批准本地后继)。

## 目标恢复维护

现 NodeStorage 的内部 existing-only 打开使用同一严格 reader/key 与写入 CAS，不创建根/key、不清遗留 claim。只允许当前实例已经取得的 CAS claim 进入自己的原子写段；其它 claim 仍明确失败。普通 NodeHost/NodeStorage 默认行为不变；维护工厂不装网络或执行。见[本片合同](../../../../docs/slices/memory-strategy.md#mem-40-目标维护装配)。

目标维护可固定一个 App 自有 kind，交原 App Index 主人 get/list/readSecure/commit；composition 负责请求快照、当前许可和私有正文清零，Host 仍独占 key、真实 CAS 与同步提交。没有 App kind 时读写拒绝，SDK kind 不能经此口访问；不增加 Host 协议或普通 NodeHost 分支。

## 离线恢复 inspection

专用恢复 inspection / maintenance 只认**已经存在**的落盘位置（`storage.key` 在）：缺 key 或位置不存在明确 `STORAGE_UNAVAILABLE`，不建目录、不铸新 key。inspection **只读打开**：写主人还活着（`-wal` 在）时像普通读者一样经 WAL 读，看得见它后来的提交；没有活着的写主人时，打开那一刻按 immutable 把库拷进一份私有内存副本，之后一直读这份副本——后来打开的写主人做检查点也改不了、弄不坏它；拷贝期间文件变了就再拷一次，再变就 `STORAGE_UNAVAILABLE`。不新建 `records.sqlite`/`-wal`/`-shm`、不切日志模式、不导入也不改名旧目录；还没导入过的旧 JSON 布局一并拷进副本。maintenance 是写主人，照常打开。打开时一次性鉴权，之后每次调用只过 App 的同步当前性回调与取消，不做操作前后双轨复鉴。App 自有 kind 在打开时固定，只给 get/list/readSecure（maintenance 另有 commit），拒绝 SDK 保留 kind。离线全库密封取证（`verifyNodeStorageContents`）已删除：同进程信任下它是把 App 当敌对方的仪式（AGENTS §3.5.1、`HP-19`）。

原生凭据消费边界：版本化钥匙串的解码归 Native credential 模块；网络只在 Host 内使用解码后的认证值，不把存储格式传到协议头。无新增公开读密钥口。合同见 [原生凭据到网络](../../../../docs/slices/host-credential-network.md)。

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/host/`](../../../../docs/product/requirements/modules/host.md)
> 进入队列：第 1 段

## 唯一职责

JS 与原生 Host 之间的合同和窄桥：握手、只写凭证、网络放行、时钟、原子存储、沙箱声明。授权根上的路径由 Host 强制解析和挡住；读、补丁、命令的产品状态机在 `workspace/`。

## 不拥有

不定义 Session/Run 状态，不拥有产品交互。不拥有授权根上的读、补丁、命令状态机——那些见 `workspace/`。JS 侧不做权限判定——判定在原生 Host。

Model 预检可使用 Host 的纯回环主机判断窄口，但不能因此获得网络许可。实际回环 HTTP 仍需显式 model/loopback 放行；127 前缀域名不是回环 IP。见 [回环端点合同](../../../../docs/slices/model-loopback.md)。

## 可配与可换

模型请求可携同一 prepared handle 的最终派发复核；它只收紧 Runtime 与 App 权限，不替代 Host 的密钥、网络和地址门。Node 在自身异步准备/guards 后执行，测试 Host 同合同；Tauri 在 JS 侧执行（`plugin/tauri-model-network.ts`）：异步复核和派发前取消赛跑，取消了和 Node 一样回 `cancelled`；通过后在发起 IPC 的同一拍同步跑围栏，再建通道、派发，中间没有 await——撤权或 Run 结束落在其前则围栏当场抛，原生侧一个字节不发。**已知缺口**：原生侧重定向逐跳不回 JS 复核（要 Rust 回调 JS，留给后续 Rust 切片）；SSRF / 地址硬边界仍由 Rust 逐跳强制。实现与验收状态见[Memory 最终授权短合同](../../../../docs/slices/memory-strategy.md#s2s3-最终授权分类关闭后的候选与网络边界)，不能把一般 network 能力标记当作支持该约束。

- **槽（可换执行逻辑）：** `host`——原生能力：存储、网络、命令、时钟、沙箱。
  - **可用性：** `host` ✅ 已建（`createRuntime({ host })`）。其余已建 Runtime 槽的完整状态表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。Node Host 同时提供 `beforeNetworkDispatch` 与 `beforeCommandDispatch` 两个消费方派发前复核窄口（只收紧，不绕过沙箱档位与硬拒绝）。
- **可配（`config.<模块>`）：** `network` 放行、超时两张表（连接 / 空闲；`timeoutMs` 是二者缺省值，不是整条流的总时长）。吸入上限归 `config.resource.intake`，不在这一层；企业网络（代理 / 额外 CA）是 **Host 的选项**（`createNodeHost({ network })`），不是 Runtime 的 `config`——它描述这台机器；没显式给 `proxy` / `extraCaFile` 时 Node Host 在建 Host 那一刻读一次环境（`HTTPS_PROXY` / 小写 `http_proxy` / `ALL_PROXY` / `NO_PROXY`、`NODE_EXTRA_CA_CERTS` / `SSL_CERT_FILE`，来源可用 `network.env` 换掉或给 `{}` 关掉）。 租约排队的跨进程复核间隔也是 Host 的选项（`createNodeHost({ leaseWaitPollMs })`，默认 50ms）；补丁等不等、等多久归 `config.workspace.leaseWaitMs`。
- **不可配（硬边界）：** 密钥不进 JavaScript、授权根由 Host 强制解析、派出权威只能 Host 回答；命令的点名扩权（`CommandRequest.grants`，`core/sandbox-grants.ts`）由 Host 执行前再核一遍，报 `sandbox: absent` 的 Host 照跑但**不假装放开了什么**。
  - **Node Host 的边界要读准。** 它是同一进程内的开发 / headless Host：密钥只留在 Host 自己的闭包里，SDK 的域代码拿不到明文；但同进程代码、调试器和内存转储能拿到它，它不是钥匙串级隔离。`secrets: present` 的意思是「这把 Host 能收引用、能注入」，不是「它满足原生 Host 的密钥隔离」。生产桌面路径用 Tauri Host；Node Host 的真实磁盘 / 进程证据可以证明存储和命令语义，**不能**拿来证明「密钥不进 JavaScript」。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

存储列表的继续读取由 Host 拥有：游标使用现有存储加密能力封装 kind 与最后消费身份，拒绝篡改或跨 kind/存储复用；同一存储重启可继续，游标不授予权限。Node、Tauri 和测试 Host 使用同一 keyset 语义，回报实际目录枚举和记录头读取成本；现役目录仍全量枚举，不能声称已限制所有检索计算。具体行为与验证见 [记忆管理分页合同](../../../../docs/slices/memory-strategy.md#s1-管理分页与固定批量独立交付)。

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
| `node-processes.ts` | 前台 / 后台 / 交互命令、取消、进程退出时的清场 |
| `node-workspace.ts`、`node-intake.ts`、`node-lease.ts`、`node-log.ts`、`node-outbound.ts` | 授权根与读、吸入、租约、日志、代理与证书 |
| `node-storage.ts`、`node-records.ts`、`node-storage-observations.ts` | 原子存储语义（CAS、加密、公开投影）、唯一 SQLite 引擎（连接、事务、旧 JSON 一次性导入）、观察读与有界暖读证明 |

**存储记录的形状读写**在 `core/storage-contract.ts`：`decodeMetadata`（读成某个形状，形状不对是 `STORAGE_RECONCILE_REQUIRED`）、`encodeMetadata`（写出去），以及 `isPlainRecord` / `isStringArray` 两个守卫起手式。各种记录的守卫写在各自的主人那里（会话的 `isPersisted`、登记表、幂等账、派出栅栏、血缘、权限快照、尝试账），只核读者要解引用的字段。规则见 [architecture.md §12](../../../../docs/product/architecture.md)。

**一台 Node Host，两种用法**：桌面托管和没有图形窗口的 CI / 本机服务用的是同一个 `createNodeHost`（`HP-22`）。无界面时传 `detached: true`（握手照实报关窗口还在）、`allowedRoots`（只许授权这些目录及其子目录，没有人可点时名单就是那个人）和 `envCredentials`（标签 → 环境变量名；值进只写入口后只剩引用，没设的变量记 `missing`、不炸启动；命令环境永远拿不到这些变量）。本机吸入（授权目录 / 内存字节）照样在。**选项不同，门一道不少。**

**出网那一段的正文有两条路。** 默认按 **UTF-8 文本**一块块交（`onFrame`）；传了 `onBytes` 就**原样交字节**，而且不再调 `onFrame`。第二条是给语音合成这类回二进制的调用用的——裸音频 UTF-8 解不出来，而一份解码过的音频不是一份坏掉的音频，它是一份别的东西，坏在哪要到播放那一刻才看得出来。**要不要字节跟着这一次的调用走**，不是准备那一步的一个开关：存两处就有两处会对不上，而对不上的那一次是静默的。原生那条 IPC 是 JSON 的，所以字节在那一侧 base64 编着过（数字数组是四倍体积）。


## 旧实现做过什么（行为参考）

下面是 `host` + 旧 `storage` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **握手回执。** JS 交出 App 身份和需要的能力，Host 回 ownerSubjectId、runtimeInstanceId、能力清单、时钟基线。**owner 只能来自这份回执，JS 不能自己编一个用户。**
- **能力清单。** manifest 列这台 Host 会哪些命令：原子存储、日志、租约、schema 迁移、secure-content、读文件、准备/提交补丁、授权根、dispatch-fence、跑程序、沙箱、模型发网、权限快照、policy-receipt。**缺的能力在装配时就是 unavailable，不是跑到一半才发现。**
- **密钥只进不出。** secure-content 写入 SecretIngress，授权使用只拿 use token 和过期时间，可销毁。没有「读回明文」的口。stage / publish 把敏感正文分两步落稳。
- **崩了能对账。** recovery-inspection 给原子提交、secure stage/publish、schema 留可检查指纹，重启后问 Host「做到哪了」，不靠 JS 内存猜。
- **原子存储三件套。** atomic-store 按 owner + kind 读写，commit 必须对上期望版本和 input fingerprint，支持 batch。journal-store 按流追加、按 offset 读，有条数和字节上限。lease-store acquire / renew / release 带 fence——别人占着是 `LEASE_HELD`，自己丢了是 `LEASE_LOST`。
- **schema 迁移**按目录一步步从 fromVersion 升到 toVersion，每步有 verified 回执；租约丢了或步失败就停，**不跳步**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## Checkpoint ownership across Host restarts

Current authorization and durable directory identity have separate lifetimes. The Host privately binds checkpoints to the canonical directory and its filesystem identity, and checks current authorization on every access. Reauthorization may recover the same directory; reused grant ids, another directory, replacement directories and legacy records without durable identity cannot grant access. Private identity never appears in public receipts or events. Native assembly stores checkpoints under the current App private data directory. See the bounded [contract](../../../../docs/slices/checkpoint-ownership.md).

## 受控检查点回退合同

检查点的可审查确认使用既有 Host 预览的可选有界完整内容，由 workspace 发布不可变 RewindReview 资源并进入唯一 Effect/Pending。绑定 Session 的 mutator 不得读写其他 Session 的检查点；批准绑定当前根、检查点、实际范围和预览正文。Host 在写入串行区内完成全体路径预检与基线复验；读失败不是不存在，未知/部分执行进入既有需对账语义。可配置上限来自现有 resource 配置，不新增槽或恢复账。接口、边界与验收见 [本次合同](../../../../docs/slices/checkpoint-review.md)。


## MCP HTTP 网络合同

Node 装配允许可信 App 通过 `beforeNetworkDispatch` 在每次 fetch 前收紧当前调用的授权（含 MCP HTTP 与重定向）；异步复核受原请求的取消/超时约束。拒绝为 `EFFECT_NOT_AUTHORIZED`，Host 继续独占派发事实，原网络和凭据政策不可被回调放宽。旧 `beforeModelDispatch` 只检查 model 通道，若两者都有则都执行。没有新增 Runtime 配置或存储；见 [本次合同](../../../../docs/slices/network-dispatch-authority.md)。

MCP 取消先停止 Host 执行再读取其派发事实。Host 明确从未派发时保持 CANCELLED，不向远端发送无对应请求的取消通知；已派发或无法核实时保留需对账语义。

既有 network 准备口可选 POST/DELETE，只有 mcp 通道可 DELETE；现有 model/web 的通道、目标、重定向和凭据约束继续生效。可选 onResponse 只提供有限的 status/contentType/mcpSessionId，先于正文，非成功状态同样可见；不暴露任意头。无认证 web/mcp 仍签发一次性派出许可；model 仍要凭据。Native/Node 必须同义，取消与真实派出状态只由 Host 回答，UTF-8 跨块不损坏。四层、精确口形状和本次实施边界见 [HTTP 合同](../../../../docs/slices/mcp-http-standard.md)，未装配仍零外发。

For optional network response metadata, supplying `onResponse` opts into status handling: a fully consumed non-2xx response may complete and the consumer handles its status. Omitting the callback preserves the existing MODEL_HTTP_ERROR behavior. Unrequested metadata is not parsed; MCP session ids are read and exposed only for the MCP channel. Native model requests cannot use authScheme=none. Rejected handle reuse preserves the original terminal inspect status.

## 出网线路、计时与拒绝归类（Node Host）

- **线路。** 显式 `network.proxy` / `network.extraCaFile` 各自盖过环境；没给时用建 Host 时读到的环境代理（https 目标 `https_proxy` / `HTTPS_PROXY`，http 目标**只认小写** `http_proxy`——大写 `HTTP_PROXY` 可被 httpoxy 注入，不认；`all_proxy` 兜底；`NO_PROXY` 逗号分隔、`*.corp` 当 `.corp`、IPv6 去方括号比）。环境代理（`system`）另有两条不接：回环目标（名字或地址闸解析出的地址是回环），和带认证头的明文请求（钥匙不交给环境变量指定的代理明文转手）；App 显式配的代理不受这两条限制。交给代理的是地址闸**钉住的地址**（CONNECT `ip:port`、明文绝对 URL 指向该地址），SNI、证书核对与 `Host` 头仍按目标名——代理不再自己解析目标名。**CA**：Node 自己已信任启动时的 `NODE_EXTRA_CA_CERTS`（以及 `--use-system-ca`），不为它换信任表；只有显式 `extraCaFile`、环境 `SSL_CERT_FILE`、或与进程启动时不同的 `network.env.NODE_EXTRA_CA_CERTS` 才建一张显式 `ca` 表，底子是 Node 默认信任库（`getCACertificates("default")`），只加不换。环境里不认的代理形态或读不到的 CA 文件按没配处理，握手清单照实报（显式 `configured` / 环境 `system` / `none`，`bundled+extra` / `bundled`）。**代理只是一条线路**：地址闸、DNS 逐址核验（含元数据 `169.254.169.254` 与私网硬拒）、逐跳重定向复核与跨源剥认证头都对目标本身做，走不走代理一样。
- **已知限制（不改）**：只能经代理出网、本机 DNS 解析不出外部名字的企业网络里，请求会因地址闸「解析不出来」被拒——SSRF 的 DNS 逐址核验不为代理放过。
- **计时。** `connectTimeoutMs` 管发出到拿到最终响应头（含重定向各跳），**拿到头就撤**；之后只有 `idleTimeoutMs`（块与块之间的静默）。没有整条流的总时长表；`timeoutMs` 是两者的缺省值。连接表到点报 `MODEL_NETWORK_FAILED`，按已派出、不可重发算。
- **首包前断流。** 模型通道收到响应头、一个字节都没到就被重置或提前收尾（且不是取消或空闲表掐的）：**默认** `retryable: true` 并标 `unanswered: true`，错误是带 `retryable: true` 的 `MODEL_NETWORK_FAILED`。响应头前断线仍要 `createNodeHost({ retryUnansweredModelCalls: true })` 才同样处理。两种都归重试策略里「没回答」那一档的小上限（`defaults.retry.maxUnansweredAttempts`，默认一共 2 次）；用完就停，失败照样带 `retryable` 让 App 给手动重试。对方可能已收下计费，每次补发都有双重计费风险。收到过字节的一律 `retryable: false`，不拼两段回答。
- **拒绝归类。** 不传 `onResponse` 的非 2xx 一律 `cancel()` 正文；400 / 413 / 422 先读至多 4 KiB，在本机归进闭集 `providerReason`（`context-overflow` / `quota-exceeded` / `model-not-found` / `param-unsupported` / `auth-invalid`，归不上就没有），错误只带状态码和这个标签，对方原文不进 `safeMessage`、事件或日志。流里的错误帧由协议解析器用同一个归类（`classifyProviderRejection`）。Agent 循环凭 `providerReason: "context-overflow"` 触发溢出压缩。
- **Tauri 尚未对称**：环境代理 / CA、连接表撤销、首包前断流可重试与拒绝归类在 Rust 侧（`crates/prologue-host-tauri`）另起一刀。


Tauri 的网络完成必须等待正文通道的终止标记，不能把原生 invoke 返回当作所有回调已送达；现有公开 Port 不变。精确边界与验收见 [流完成合同](../../../../docs/slices/tauri-stream-completion.md)。

原子存储在 Node 与 Native 两侧是**同一个引擎**：落盘位置下一个 `records.sqlite`（WAL、`synchronous=FULL`、`secure_delete`），一条长连接，所有 kind 一张表（`PS-09` / `HP-19` / `HP-29`）。CAS 的读版本到写入全段在一个 `BEGIN IMMEDIATE` 事务里，SQLite 的写锁串住真实进程；批次整批核对、加密、写入，任一条不成就整批回滚。进程死在事务中途由 SQLite 自己回滚——没有 `.json.cas` 写声明，也就没有要人清的遗留锁。错误码各说一件事：`STORAGE_CONFLICT` 只留给版本核对；锁等待（5 秒，L5 物理上限，写入再多等一轮）超时报 `STORAGE_UNAVAILABLE`，确定没写、可以再试；提交之前的任何失败都整批回滚，也是 `STORAGE_UNAVAILABLE`；只有 COMMIT 本身失败才是真未知（`STORAGE_RECONCILE_REQUIRED`）；磁盘满一律 `STORAGE_QUOTA_EXCEEDED`。列表游标是 `~` + 上一页最后一个 id（同进程信任，不加密封）；`~` 不会开头一个 id、也不在旧版密封游标里，升级前留下的游标报 `STORAGE_KEY_INVALID`、从头再列。读不出的坏行不拖垮整个 kind：列表跳过它、在 `damaged` 里点名、游标照常；精确读照样报对账；版本 0 的写覆盖它，`purge` 也删得掉。清除之后做一次 PASSIVE 检查点（不等锁、不卡事件循环），`-wal` 上限 16 MiB（L5 磁盘卫生），旧页面镜像不在盘上长留。开库失败只有 SQLite 自己认定的坏文件（NOTADB / CORRUPT）才说「库坏了、挪走它」；权限、路径之类报 `STORAGE_UNAVAILABLE`。导入提交之后旧目录里写一个 `.prologue-imported` 哨兵：即使库后来被挪走，那个目录也不会再被导一遍。导入时某一条插不进去（磁盘满、I/O）不是「坏文件」：整次导入失败、什么都不算导过。新打开一个全新位置时几个进程同时切 WAL、建表会被 SQLite 当场报锁冲突（不走锁等待），开库在锁等待时长内重试。旧版 `records/<kind>/<id>.json` 目录在开库时一次性宽容导入（写声明、`.DS_Store` 等杂物忽略，读不成封套的文件跳过并把名单写进备份目录的 `import-skipped.json`，已在库里的行不覆盖）。「已导入」标记和导入的行在同一个事务里提交：死在提交前什么都没导、下次重来；提交后不论几个进程同时开库都不再导，后来删掉的记录不会被导回来。旧目录改名 `records.migrated` 留作备份，改名是尽力而为——失败时目录原样留着，下次开库再试，数据早已在库里。解不开的旧密文只让那一条 `readSecure` 报 `STORAGE_ENCRYPTION_UNAVAILABLE`。没有双写、没有格式开关。库文件本身坏了，开库报 `STORAGE_RECONCILE_REQUIRED` 并说明是 `records.sqlite`，不改那个文件。Node 的 `storage.key` 先写临时文件并落稳再原子挂到位（崩在中间不留半把钥匙）；尺寸不对的钥匙文件只有从没封过任何正文时才换新，而且这个决定在库的写锁里做（再读一次钥匙、再查一次有没有封过的正文），两个进程不会互相盖掉刚封过正文的钥匙。Native 的主密钥第一次用到时从钥匙串取一次、缓存在 Rust 私有内存里，从不进 JavaScript；要封正文的批次在拿写锁**之前**取钥匙，铸新钥匙由一把按钥匙条目名的、每个用户一份的 OS 文件锁串住（`File::lock`，Unix 与 Windows 都有；进程退出即释放；拿不到锁就不铸）——钥匙串条目对所有落盘位置共用，所以锁也不按落盘位置分。


Node 的 beforeNetworkDispatch 可返回本次同步只读来源 fence，所有等待后与同 handle SDK fence/取消求交，实际 transport 调用前及 CONNECT 等待后再次核对。Host 在真正开始 fetch/request/CONNECT 时登记派发；未开始的拒绝保持 false，已发生 CONNECT/前一跳保持 true，不授新重试。App 注入检查、原 Host 可换，派发真实性不可配置，终端控制归 App。见 [同次派发合同](../../../../docs/slices/network-dispatch-authority.md#同次来源-fence-与真实派发事实2026-11-04)。

## 观察读（所有 kind）

Node Host 对每个 kind 都提供 `observations(kind)`：一次捕获完整封套，正文从同一份字节认证，`refresh` 只认已签发身份并按完整当前字节比较。`readSecureMany(ids)` 只同步认证本次已签发的有界身份集合，顺序与重复身份保持输入语义。批内逐项校验地址、原完整封套与 AEAD；无等待或调用方回调。任一项或尾检失败都清零本批已解字节且不交付半份正文；成功字节由读取方 finally 全部清零。原单条读取和 refresh 的完整当前字节比较不变，不以计数器或文件时间代替；其它 Host 缺此能力沿原严格单条路径。硬检查不可配，用户控制归 App。

`NodeHost.closeStorage()` 只关闭该 Host 的存储连接（幂等），不是通用 Host 销毁或 `Runtime.shutdown`；其余 Host 服务照常。App 先停止所有共享 Runtime 和 App I/O 再关；关闭后的存储不再复用。

列表的有界暖读证明只归同一活 Host 的密钥保管期：每次真实读全封套，完整 kind/id/字节一致且此前成功认证才可复用。Host 不保存正文；字节变化、缺失、关闭或新实例让旧证明失效。**写只让写到的那一条 `(kind, id)` 失效**，同库其它条目保持命中（`B-22`）。容量只影响冷暖读取，不影响权限；Host 可不提供该可选能力，原严格路径保留。

可选 `NodeHostOptions.observationCache` 由 Host 装配者设 maxEntries/maxBytes，默认 1024 条、16 MiB 完整封套字节；任一为 0 禁用保留，容量淘汰只转冷读，命中时提升至队尾按 LRU 淘汰。maxBytes 是保留序列化字节的预算，不声称等于 JavaScript 堆内存。无新增 Runtime 槽或终端用户设置。
