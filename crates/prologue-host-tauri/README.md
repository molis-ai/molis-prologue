# `prologue-host-tauri`

桌面 App 自带的原生 Host。窗口里的 JS 调 SDK，真正碰这台电脑的是这一层。

每条命令都是类型化入口，没有通用「随便 invoke 一下」的后门。JS 只拿到不透明引用和回执，看不到密钥、真实路径或原始报文。

## 写入与进程的职责

`Mutation` 只拥有文件修改、检查点及回退；`Processes` 只拥有命令派出、前台/后台/交互进程、输出与取消。Host 命令入口先解析授权根，再调用对应主人，不增加第二套 SDK 副作用链。stdout/stderr 同时排空且各保留至多 64 KiB；多字节跨块与截断不产生坏字符，非法字节游标明确失败。进程及管道结束后才发布 done/退出码；取消仍杀进程组，已结束的取消返回 false。

## 现有能力

- **握手与身份。** 报出这台 Host 真有的能力；缺必需能力就失败，不降级成「先用着」。**报的是这次构建真的授予的那几档**——见下面「能力表照实报」。
- **只写凭证。** API Key 进钥匙串，JS 读不回来。出网前由本层注入 `Authorization: Bearer` 或 `x-api-key`。
- **模型发网。** 准备、执行、取消、查询四条命令，流式字节回给 JS 解析。
- **授权根内文件操作。** 用户点名一棵目录后签发不透明根引用，列举、搜索、读取、补丁、移动与回退都经同一授权根检查，挡住 `..` 与符号链接逃逸。进程退出授权失效。
- **进程与存储。** 前台、后台及交互进程共用输出与取消规则；本地存储支持 CAS、批次和安全正文。写文件与进程需要 App 的相应 ACL/能力声明，且 read-only 档位默认拒绝；不提供 OS 沙箱。

网络目标按解析后的 IP 检查，包括 IPv6 与 IPv4 映射地址；每一跳 DNS 的所有候选必须通过，HTTP 客户端固定使用该次结果，不能再次解析或经环境代理绕过。解析服从取消和总超时。对应 SYS-16/17 的范围与验证见 [本次短合同](../../docs/slices/system-review-fixes.md)。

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

这里只是「报得准」。真正挡人的是 Tauri ACL 和 Host 自己的复核——多报一档不会多放行一条命令。声明能力表**不是一个把没实现的东西说成有的口**：sandbox 由原生启动探测决定，resource.intake 仍缺失。

## 出网（与 Node Host 同一份合同）

- **通道**：`model` / `web` / `mcp` / `hook` 各自要放行（`network_allow` 收齐四条再加 `loopback`），钩子往外发和别的通道走同一道地址闸：回环由 App 明确授权。原生插件的 `network.allowedPrivateHosts` 可以指定内网主机或精确的回环主机和端口，单次 addressPolicy 只能收紧，云元数据一律拒，名字解析出来的每个地址逐个核，重定向逐跳复核。
- **准备请求是一份结构**（`prologue_host_contract::ModelNetworkPrepareRequest`），正文是 base64；`workspace_read_bytes` 的字节同样 base64。
- **本机模型不带钥匙**：模型通道 `authScheme: "none"`、不给 `credentialRef`，只许打显式放行了的回环（无密码 Ollama / LM Studio）。桌面 Host 还没有点名局域网主机这一项（Node Host 的 `allowedPrivateHosts`）。
- **`maxResponseBytes` / `imageDownloadOf`**：声明的和收到的正文都不许超过上限；改图下载只 GET 一次已完成模型调用返回的那张图，不带钥匙、正文和头，重定向可以换到图床，但每一跳和第一跳过同一道地址闸：https；回环只许准备时核过的那一个原模型来源（**按来源判**，别的端口、解析到回环的别的名字都不行）；局域网主机一律拒（桌面 Host 还没有点名这一项）。
- **计时**：`connectTimeoutMs` 管发出到拿到最终响应头（含重定向各跳），拿到头就撤；之后只有 `idleTimeoutMs`（块与块之间的静默）。
- **重发与拒绝**：408 / 429 / 500 / 502 / 503 / 504 / 529 记 `retryable` 并读 `Retry-After`（秒或 HTTP 日期）；收了 2xx 的头、一个字节没到就断，记 `retryable` + `unanswered`（拒绝的正文断了不算）；吐出过字节的绝不重发。不交给调用方的 400 / 413 / 422 读至多 4 KiB，在 Rust 里归进闭集 `providerReason`，错误信封只带 `status` / `providerReason` / `retryable`，对方原文不出 Host。
- **握手**照实报 `enterpriseNetwork: { proxy: "none", trust: "bundled" }`（显式不走代理，只认 webpki 内置根）和 `detached: false`（跟着窗口一起没）。

## 消费 App 原生授权入口

公开 `authorize_workspace` 供受信任 App 的 Rust 代码在确认用户已授权后调用；与 workspace_authorize IPC 共用同一根登记实现和当前插件状态，返回公开 WorkspaceGrant，不暴露路径或 HostState。未安装插件/目录不可用明确失败。它不替 App 判断用户是否授权，App 必须先核验；不得把它接成不受限的插件业务入口。行为与验收见 [补充合同](../../docs/slices/host-grant-adoption.md)。

存储 CAS 的版本检查与落盘由逐记录独占写声明覆盖，跨进程仍只有一个写主人。声明崩溃遗留不自动抢占，返回 STORAGE_CONFLICT 并交回对账；读口可检查已提交记录。

### 命令隔离与用户决定

工作目录与根由同一次授权解析，命令仍经 Processes 派出。macOS 由 Seatbelt 执行，规则在编译时从 SDK 同源配置嵌入。首次构建需要完整源码树。运行时不依赖 SDK 源文件。握手报告缺少系统隔离时，只有受信原生代码可以在取得用户同意后调用 `set_sandbox_unavailable_consent(app, true)?`。传 false 撤回，下一次派出前生效。支持隔离时该选择不生效。命令执行权限和审批仍独立生效。

原生插件设置 `allowCommandEscalation: true` 明确启用工作区外单条命令。仍由原审批链逐笔授权，缺省关闭。同意缺失隔离的风险不会自动打开它。

### 命令联网

原生配置 `network.commandHosts` 只收主机或主机和端口。调用 `set_command_hosts(app, root_ref, hosts)` 在本机替换特定授权目录的名单，空名单拒绝。已运行的授权不扩张。用 `network.allowedPrivateHosts` 额外授权内网主机或特定回环端口。Rust 端不接收模型提供的名单。Linux 使用时，随应用将本 crate 的 `prologue-connect-relay` 安装在主程序同目录。只有申请联网才需要它。

原生网络选项与 Node 对齐。`network.proxy` 含 `url` 与可选 `noProxy`，只接 HTTP 代理。`network.extraCaFile` 为 PEM 根证书文件。未指定时读取进程的代理与证书环境变量。系统代理不接回环或带认证的明文请求。错误的显式设置会在装配时拒绝。握手仅提供来源分类。TLS 使用原始主机名，代理连接目标用已核准的数字地址。命令仅获得自己的回环代理地址。
