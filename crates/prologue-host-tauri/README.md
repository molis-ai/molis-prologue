# `prologue-host-tauri`

桌面 App 自带的原生 Host。窗口里的 JS 调 SDK，真正碰这台电脑的是这一层。

每条命令都是类型化入口，没有通用「随便 invoke 一下」的后门。JS 只拿到不透明引用和回执，看不到密钥、真实路径或原始报文。

## 写入与进程的职责

`Mutation` 只拥有文件修改、检查点及回退；`Processes` 只拥有命令派出、前台/后台/交互进程、输出与取消。Host 命令入口先解析授权根，再调用对应主人，不增加第二套 SDK 副作用链。stdout/stderr 同时排空：前台命令默认完整保留输出（可由 `foregroundOutputBytes` 配置单路 UTF-8 字节上限），后台与交互进程默认按 `processOutputWindowBytes`（缺省 4 MiB，夹紧到 `4 B..Number.MAX_SAFE_INTEGER`）滑窗保留最新字节；多字节跨块与截断不产生坏字符，非法字节游标明确失败。进程及管道结束后才发布 done/退出码；取消仍杀进程组，已结束的取消返回 false。

## 现有能力（Host 协议 5.0）

- **握手与身份。** 报出这台 Host 真有的能力；缺必需能力就失败，不降级成「先用着」。**报的是这次构建真的授予的那几档**（见「能力表照实报」），并按当前平台真探 `sandbox`、按出网装配真报 `enterpriseNetwork`。
- **只写凭证与安全枚举。** API Key 与 OAuth 凭据进系统钥匙串（按受信任 Tauri `app.config().identifier` 派生独立服务名，见 `V-P0-04`），JS 读不回来。出网前由本层注入 `Authorization: Bearer`、`x-api-key` 或 MCP 通道允许的 `authScheme: { mcpHeader }`；`credential_list` 与 `credential_inspect` 仅回元数据。枚举时单条无法访问只返回原引用、`unavailable`、空标签和版本 0，其他可用项保留原标签和版本。索引整体失败仍报 `STORAGE_UNAVAILABLE`。
- **受控出网与单通道流。** 准备、执行、取消、查询四条命令，流式字节经单一 Tauri `Channel` 按序送回 JS（`{ type: "response" | "chunk" | "finished" }`）；JS 仅在 `invoke` 返回与有序 `finished` 标记双双到达且一致后才结案，`invoke` 拒错立即收口，零 sleep 宽限启发式。
- **授权根内文件操作与监听。** 用户点名一棵目录后签发不透明根引用（`WorkspaceGrant.ref` 与持久化 `durableKey` 分离），列举、读取（含行窗选区与扩展名 MIME 提示）、补丁、路径变更、检查点回退与目录监听（`workspace_watch`/`workspace_unwatch`）均经同一授权根检查，挡住 `..` 与符号链接逃逸；内容检索统一由 SDK 侧经 `listDir`/`readFile` 完成，不设原生 `workspace_search` IPC。进程退出授权失效。
- **原生资源吸入与私有物理日志。** `resource.intake`（`intake_open/stage/publish/read/discard/destroy/hold`）与仅限 Host 私有目录的追加日志（`log_open/append/read`）随默认档开放，握手 `resource.intake` 报 `present`。
- **进程、OS 隔离与加密存储。** 前台、后台及交互进程（支持 `rootRef: null` 独立 stdio MCP）共用输出窗口、双字节游标（`cursor`/`stderrCursor`）与取消规则；本地存储统一单库 SQLite WAL（按 `app.config().identifier` 隔离主密钥、规范 AEAD AAD `prologue-record-v1\0${kind}\0${id}\0${version}`、`Zeroizing` 清零、SQLite `BEGIN IMMEDIATE` 写锁串行化 CAS 与 `batchAction: "compare" | "discard"`）。写文件与命令需相应 ACL 档位，且受当前沙箱档位门禁约束：**同步文件写持沙箱档位锁至落盘；进程入口仅持锁至 spawn/输入完成（不让长命令阻塞收紧档位，收紧档位不代替取消已运行进程）**。

网络目标按解析后的 IP 检查，包括 IPv6 与 IPv4 映射地址；每一跳 DNS 的所有候选必须通过，HTTP 客户端固定使用该次结果，不能再次解析或经环境代理绕过；解析服从取消和总超时。完整安全不变量矩阵见 [`SECURITY-INVARIANTS.md`](../../docs/development/SECURITY-INVARIANTS.md)。

## 能力表照实报：构建期从 `capabilities/` 推出来

`permissions/default.toml` 里，**改文件（`workspace-write`）和跑命令（`workspace-command`）是要显式再加的两档**。握手要照实报它们：Runtime 的 `require` 检查依据的就是这张表，报错了那道门就永远通过，真正的拒绝要等到第一次写盘。

插件运行时问不到 App 授予了哪几档（Tauri 的 `RuntimeAuthority` 是 crate 私有的），但 App 的 Tauri 配置说得出。所以它在**构建期**照 Tauri 自己的规则推出来，只有一份真相——App 不在 `main.rs` 里再手写一遍同样的开关：

```rust
// App 的 build.rs（`prologue-host-contract` 是 build-dependency，开 `features = ["build"]`）
fn main() {
    prologue_host_contract::grants::emit_host_grants(); // 读 capabilities/，写 OUT_DIR
    tauri_build::build();
}

// App 的 main.rs
tauri::Builder::default().plugin(prologue_host_tauri::init!())
```

`emit_host_grants()` 读 App crate 目录下的 Tauri 配置，把授予的档写进 `OUT_DIR`，配置改了就重跑；`init!()` 把它读进来：

- `capabilities/`（含子目录）里的 `.json` / `.json5` / `.toml` capability：单个、数组或 `{ "capabilities": [...] }` 都认；权限写成字符串或 `{ "identifier": … }` 都认。别的文件、没有 `permissions` 列表的文件不算。JSON5 认注释和结尾逗号，更花的写法读不动就给一条构建警告、按没授予算。
- `tauri.conf.json`（或 `tauri.conf.json5` / `Tauri.toml`）的 `app.security.capabilities`：**非空时只有它点了名的那几份算**，里面内联的 capability 也算；空或没有就是 `capabilities/` 里的全部。
- 窗口、平台、远程来源上的限定不影响：那一档在这次构建里授予了。只在某个平台、只给远程来源、或档之外又 `deny` 了其中几条命令的，**也按授予算**——这里只答「档有没有给」，哪条命令最终放不放仍由 Tauri ACL 管。
- `tauri.conf.json` 在、却读不动：说不清哪几份启用，**只报默认档**（给构建警告）。`capabilities/` 里读不动的单个文件（含非 UTF-8）同样只给警告、跳过它。
- 只开了某一条命令的单项权限（例如 `allow-workspace-apply-patch`）不算整档。

没有这些配置就只有默认档；`prologue_host_tauri::init()` 也就是默认档。capability 不是这样写的（在别处拼出来、按环境挑选）的 App，直接调 `prologue_host_tauri::init_granted(&[WORKSPACE_WRITE, …])` 说清授予了哪几档（名字在 `prologue_host_contract::grants`）——说的要和真的授予一致，多说只会让 `require` 放行而 ACL 照样拒。

插件自己的 `build.rs` 核 `permissions/default.toml`：这两档都在、默认档不夹带它们的任何一条 `allow-*` 权限，对不上就构建失败（默认档里直接套某一档的标识，这里不核）。

这里只是「报得准」。真正挡人的是 Tauri ACL 和 Host 自己的复核——多报一档不会多放行一条命令。声明能力表**不是一个把没实现的东西说成有的口**：`sandbox` 由启动时真实 OS 隔离探测决定（macOS Seatbelt / Linux `bwrap`+seccomp 可用时报 `present`，其余报 `absent`），`resource.intake` 已实现并报 `present`。

## 出网（与 Node Host 同一份合同）

- **通道**：`model` / `web` / `mcp` / `hook` 各自要放行（`network_allow` 收齐四条再加 `loopback`），钩子往外发和别的通道走同一道地址闸：回环由 App 明确授权。原生插件的 `network.allowedPrivateHosts` 可指定允许的内网主机或精确的回环主机和端口，单次 `addressPolicy` 只能收紧，云元数据 `169.254.169.254` 一律拒，名字解析出来的每个地址逐个核，重定向逐跳复核。
- **准备请求是一份结构**（`prologue_host_contract::ModelNetworkPrepareRequest`），正文与 `workspace_read_bytes` 及存储 `secureBody` 写路径统一走 Base64（`storage_read_secure` 走二进制 Response）。
- **本机模型不带钥匙**：模型通道 `authScheme: "none"`、不给 `credentialRef`，允许打显式放行的回环或 `network.allowedPrivateHosts` 中允许的内网主机（无密码 Ollama / LM Studio / 局域网模型服务）。
- **`maxResponseBytes` / `imageDownloadOf`**：声明的和收到的正文都不许超过上限；改图下载只 GET 一次已完成模型调用返回的那张图，不带钥匙、正文和头，重定向可换图床，但每一跳和第一跳过同一道地址闸（https、或准备时核过的同一原模型回环来源、或 `network.allowedPrivateHosts` 允许的内网目标，云元数据永禁）。
- **计时**：`connectTimeoutMs` 管发出到拿到最终响应头（含重定向各跳），拿到头就撤；之后只有 `idleTimeoutMs`（块与块之间的静默）。
- **重发与拒绝**：408 / 429 / 500 / 502 / 503 / 504 / 529 记 `retryable` 并读 `Retry-After`（秒或 HTTP 日期）；收了 2xx 的头、一个字节没到就断，记 `retryable` + `unanswered`（拒绝的正文断了不算）；吐出过字节的绝不重发。不交给调用方的 400 / 413 / 422 读至多 4 KiB，在 Rust 里归进闭集 `providerReason`，错误信封只带 `status` / `providerReason` / `retryable`，对方原文不出 Host。
- **握手**照实报 `enterpriseNetwork`（按 `network.proxy` / `extraCaFile` 及系统环境解析结果输出，非硬编码直连）和 `detached: false`（跟着窗口一起没）。

## 消费 App 原生授权入口

公开 `authorize_workspace` 供受信任 App 的 Rust 代码在确认用户已授权后调用；与 `workspace_authorize` IPC 共用同一根登记实现和当前插件状态，返回公开 `WorkspaceGrant`，不暴露路径或 `HostState`。未安装插件/目录不可用明确失败。它不替 App 判断用户是否授权，App 必须先核验；不得把它接成不受限的插件业务入口。接线说明见 [`docs/embedding-desktop.md`](../../docs/embedding-desktop.md)。

存储 CAS 的版本检查与落盘由单库 SQLite WAL（长连接、`BEGIN IMMEDIATE` 写锁、`BUSY_TIMEOUT = 5s`）串行化，跨进程仍只有一个写主人；进程在事务中途崩溃由 SQLite 自动回滚，无遗留写声明。`STORAGE_CONFLICT` 严格保留给 CAS 版本不匹配，锁等待超时返回 `STORAGE_UNAVAILABLE`（可重试），仅提交阶段失败才入对账；读口可检查已提交记录。

### 命令隔离、路径硬边界与用户决定

工作目录与根由同一次授权解析，命令仍经 `Processes` 派出：
- **工作目录与 `PATH` 硬约束**：命令准备先对 `cwd` 做 `realpath` 复核（符号链接指向授权根外一律报 `ROOT_PATH_DENIED`、零进程启动）；启动前从 `PATH` 中丢弃 `.`、空项与相对路径条目（仅保留绝对路径条目，如 `$HOME` 工具链或 `.venv/bin` 照常保留；无剩余绝对项时不注入 `PATH`），并硬拦 `LD_*`/`DYLD_*`/`NODE_OPTIONS`/`RUBYOPT`/`PERL5OPT`。
- **多平台隔离实现**：macOS 由 Seatbelt 执行（规则在编译时从 `packages/sdk/src/host/plugin/seatbelt.json` 嵌入）；Linux（x86_64/aarch64）由 `/usr/bin/bwrap` + seccomp BPF 执行（从 `linux-isolation.json` 嵌入，首次构建需完整源码树，运行时不依赖 SDK 源文件）；Windows 无 OS 沙箱，无隔离同意模式下经同目录 `prologue-command-job.exe` 以 Job Object 托管子进程树生命周期。
- **缺失隔离知情选择**：握手报告 `sandbox: "absent"` 时，未授权启动直接报 `HOST_CAPABILITY_MISSING`；仅受信任原生代码可在取得用户知情同意后调用 `set_sandbox_unavailable_consent(app, true)?`（传 `false` 撤回，下一次派出前生效，还在跑的命令一并停下；支持隔离时该选择不生效）。命令执行权限与审批仍独立生效。

隔离命令可直接读取、执行主目录等处的普通文件。[固定凭据位置与 Host 存储](../../docs/product/requirements/modules/host/sandbox.md)始终受保护。macOS 在全盘匹配敏感名称。Linux 只遍历工作区和本次可写目录，跳过 `node_modules` 和符号链接，其他项目里仅按名称命中的文件（如 `.env`）可能可读。普通命令对工作区及上级的 `.git` 只能读 `HEAD`。

默认只写工作区、每条命令自己的临时目录和原生插件声明的 `commandCaches`。缓存缺省为空，启动时核对。临时目录在命令结束时删除。原生插件设置 `allowCommandEscalation: true` 可在 macOS 上逐笔申请扩大写入范围。仍由原审批链授权，缺省关闭。同意缺失隔离的风险不会自动打开它。

### 命令联网

原生配置 `network.commandHosts` 只收主机或主机和端口。调用 `set_command_hosts(app, root_ref, hosts)` 在本机替换特定授权目录的名单，空名单拒绝。已运行的授权不扩张。用 `network.allowedPrivateHosts` 额外授权内网主机或特定回环端口。Rust 端不接收模型提供的名单。Linux 使用时，随应用将本 crate 的 `prologue-connect-relay` 安装在主程序同目录。只有申请联网才需要它。

原生网络选项与 Node 对齐。`network.proxy` 含 `url` 与可选 `noProxy`，只接 HTTP 代理。`network.extraCaFile` 为 PEM 根证书文件。未指定时读取进程的代理与证书环境变量。系统代理不接回环或带认证的明文请求。错误的显式设置会在装配时拒绝。握手仅提供来源分类。TLS 使用原始主机名，代理连接目标用已核准的数字地址。命令仅获得自己的回环代理地址。

### macOS 存储密钥恢复

应用选择静默钥匙串访问时，已有记录密钥被拒会产生 `STORAGE_ENCRYPTION_UNAVAILABLE`，SDK 提供 `reason: "storage-key-access-denied"`。仅在用户主动要求授权后，从原生工作线程调用 `prologue_host_tauri::request_storage_access(&app_handle)`。它只为本应用此前被拒的记录密钥执行一次系统读取，不创建、替换或导出密钥，不重放业务动作。获得访问后可在原 Host 继续使用。系统拒绝或取消时保留原数据。正文认证失败的 `bodyRejected` 不走授权恢复。

文件钥匙串交互标志是进程级的。确认期间 Host 隔离并发的钥匙串操作，返回时恢复先前模式。集成方应避免同期在 Host 之外访问文件钥匙串。
