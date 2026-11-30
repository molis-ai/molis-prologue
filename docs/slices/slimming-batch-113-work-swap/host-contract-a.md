# Host 合同 1:1，第一刀：合同 + 出网 + 能力档（113-7 `HP-28` / `XC-P27` / `D-53` Tauri 部分 / `B-17` 余项 / `D-36` 与 `BLIND-19` Tauri 侧 / `HP-21` 图片重定向逐跳 / `HP-26` 重试字段 / `HP-31`）

**Work 要改的只有一处代码**：对模型 adapter 的 `authScheme`（`ModelAuthScheme`）做穷举 `switch` 的地方补 `"none"` 一支（见 A）。另有一处行为变化 Work 会碰到：改图下载现在跟重定向（见 B1）。Work 只用 Node Host（`createNodeHost`），不引用 Tauri crate，没用 `HostGrants` / `init_with_grants`，钩子只用进程内的——下面带「Tauri」或「示例 App」的条目只关心桌面嵌入方。

## A. 必须改

- **`ModelAuthScheme` 多了 `"none"`。** 模型 adapter 的 `authScheme` 类型现在就是 Host 合同那一个（`"bearer" | "x-api-key" | "x-goog-api-key" | "none"`）。对它穷举 `switch` 的代码补一支。
- **Host 协议版本 `1.0` → `2.0`**（`HOST_PROTOCOL_MAJOR`）。线形状变了，所以升 major：老的原生壳在握手时就报 `HOST_PROTOCOL_MISMATCH`，不会等到第一次出网才炸。Node Host 自己报新版本；Work 包 Node Host 的两层透传若原样转握手，不用动；若自己写死了 `major: 1`，改成读 `HOST_PROTOCOL_MAJOR`。
- **Tauri（示例 App）**：Rust 侧删了 `HostGrants` 与 `init_with_grants`。能力档改为构建期从 Tauri 配置推出来：
  - App 的 `build.rs` 加 `prologue_host_contract::grants::emit_host_grants();`（`prologue-host-contract` 作 build-dependency，开 `features = ["build"]`）；
  - App 的 `main.rs` / `lib.rs` 用 `prologue_host_tauri::init!()`。capability 不是 `capabilities/` / `tauri.conf.json` 那样写的，用 `prologue_host_tauri::init_granted(&[...])` 显式给；只授默认档的继续用 `init()`。
  - 命令层测试（`testing` 特性）对应改为 `testing::init()` / `testing::init_granted(tiers)`，钥匙串仍只落在测试服务名下。
- **Tauri 线协议**（只影响自己直接调 IPC 的人）：`model_network_prepare` 改收一份 `request` 结构（`ModelNetworkPrepareRequest`），正文 `body` 和 `workspace_read_bytes` 回的 `bytes` 都是 base64 字符串，不再是数字数组；`network_allow` 多一个必填 `hook`。Rust 契约 crate 删了没人用的 `HandshakeRequest` / `CredentialWriteRequest`。

## B. 行为变了

1. **改图下载可以跟重定向了（两台 Host，含 Work 用的 Node）。** 原来一遇到 3xx 就 `NETWORK_TARGET_DENIED`；现在逐跳跟：不带钥匙和头，可以换到图床 / CDN，但每一跳和第一跳过同一道地址闸与 DNS 逐址核验——https；回环只许准备时核过的那一个原模型来源（按来源判，别的端口、解析到回环的别的名字都拒）；云元数据 `169.254.169.254` 一律拒。**App 点名的局域网主机（`allowedPrivateHosts`）在 Node 上照常放行，但只走 https**（和第一跳同一条：明文只许回到那一个回环来源）；**Tauri 还没有点名这一项（`D-19` 余项），一律拒。**
2. **Tauri：本机模型可以不带钥匙。** 模型通道 `authScheme: "none"`、不给 `credentialRef`，打显式放行了的回环（无密码 Ollama / LM Studio）。原来在 JS 侧就报 `HOST_CAPABILITY_MISSING`。非回环仍在准备时报 `MODEL_NETWORK_FAILED`。
3. **Tauri：`maxResponseBytes` 与 `imageDownloadOf` 生效。** 原来报 `HOST_CAPABILITY_MISSING`。超限报 `MODEL_RESPONSE_INVALID`，`maxResponseBytes: 0` 报 `MODEL_REQUEST_INVALID`。
4. **Tauri：连接表拿到响应头就撤，之后按 `idleTimeoutMs` 计块间静默。** 原来 `timeoutMs` 是整条流的总时长，长流会在吐字中途被掐。
5. **重试字段。** Tauri：408 / 429 / 500 / 502 / 503 / 504 / 529 → `inspect().retryable: true`，`retryAfterMs` 读 `Retry-After`（秒或 HTTP 日期）。两台 Host：收了 **2xx** 的头、一个字节没到就断 → `retryable: true` + `unanswered: true`，错误带 `retryable: true`；**对方答的是拒绝（非 2xx）、拒绝的正文断了不再算「没回答」**（Node 原来也算，现在不算）；吐出过字节的仍不许重发。
6. **Tauri：拒绝归类。** 不交给调用方的 400 / 413 / 422 在 Rust 里读至多 4 KiB 归进闭集 `providerReason`，错误带 `status` / `providerReason`（Agent 循环的溢出压缩从此在桌面上也能触发）。对方原文不出 Host。这几样只从 Tauri Host 的出网错误上读；工具、插件抛的带码对象保持它们自己的形状。
7. **Tauri：钩子通道能出网了**（要 `allowNetwork({ hook: true })`），和模型 / MCP 同一道地址闸：回环要 App 放行了 `loopback` 才到得了，私网、云元数据一律拒。原来 Rust 侧不认 `hook`，一律 `NETWORK_CHANNEL_DENIED`。
8. **Tauri：握手里的 `enterpriseNetwork` / `detached` 由原生那侧报**，值不变（`{ proxy: "none", trust: "bundled" }`、`false`）；`searchFiles` 没搜完时带 `truncated: true`。
9. **Tauri（示例 App）：能力档按 Tauri 的规则报。** `app.security.capabilities` 非空时只算它点了名的那几份（内联的也算）；只开了某一条命令的单项权限（如 `allow-workspace-apply-patch`）不算整档；不是 capability 的文件不算。读不动的配置给构建警告，那几档按 `absent` 报。

## C. 新增

- Host 接口（TS `PrologueHost`）**没有新增方法或字段**；`ModelNetworkInspect.unanswered`、`searchFiles` 的 `truncated`、`manifest.enterpriseNetwork` / `detached` 原来就是可选字段，这一刀只是 Tauri 那边也填上了。
- Rust：`prologue_host_contract::{grants, ProviderReason, classify_provider_rejection, ModelNetworkPrepareRequest, NetworkChannel, ModelAuthScheme, ModelNetworkMethod, EnterpriseNetworkDeclaration, HostErrorDetail, HOST_PROTOCOL_MAJOR, HOST_PROTOCOL_MINOR}`；`prologue_host_tauri::{init!, init_granted}`。

## D. 注意事项

- **本机模型（回环 / 点名局域网）不用再填假钥匙**：两台 Host 都放行不带钥匙的模型调用（Node 另认 `allowedPrivateHosts` 点名的局域网主机，Tauri 只认回环）。带 `auth` 选项的入口（出图、语音、TypeSafe）传 `auth: "none"` 即可。`startAgentRun` / 会话跑的 `start.credentialRef` 与 `probeModel` 的 `credentialRef` 也已可省（见 [agent-args.md](./agent-args.md) A / B），Agent 跑接本机模型不用再给钥匙引用。
- Work 若在 Node Host 外层自己挡了「图片下载不跟重定向」，可以删掉；Host 已逐跳复核。
- 桌面嵌入方：Tauri 仍显式不走代理、只认内置根，也没有点名局域网主机（`D-19` 余项）。
