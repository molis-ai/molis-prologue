# Host 合同 1:1，第一刀：合同 + 出网 + 能力档（113-7 `HP-28` / `XC-P27` / `D-53` Tauri 部分 / `B-17` 余项 / `D-36` 与 `BLIND-19` Tauri 侧 / `HP-21` 图片重定向逐跳 / `HP-26` 重试字段 / `HP-31`）

**Work 只用 Node Host（`createNodeHost`），不引用 Tauri crate，也没用 `HostGrants` / `init_with_grants`，钩子只用进程内的。** 所以对 Work 来说，这一刀除了跟上 TS Host 合同的类型变化之外，**不用改代码**。下面带「Tauri」或「示例 App」的条目只关心桌面嵌入方。

## A. 必须改

- **模型 adapter 的 `authScheme` 类型**（`ModelAuthScheme`）现在就是 Host 合同那一个，多了 `"none"`。对它做穷举 `switch` 的代码要补一支。
- **Host 协议版本 `1.0` → `1.1`**（`HOST_PROTOCOL_MINOR`）。两端一起发布，不读旧形状。Node Host 自己报新版本；Work 包 Node Host 的两层透传若原样转握手，不用动。
- **Tauri（示例 App）**：Rust 侧删了 `HostGrants` 与 `init_with_grants`。能力档改为构建期从 `capabilities/` 推出来：
  - App 的 `build.rs` 加 `prologue_host_contract::grants::emit_host_grants();`（`prologue-host-contract` 作 build-dependency）；
  - App 的 `main.rs` / `lib.rs` 用 `prologue_host_tauri::init!()`。只授默认档的 App 继续用 `init()` 也行。
- **Tauri 线协议**（只影响自己直接调 IPC 的人）：`model_network_prepare` 改收一份 `request` 结构（`ModelNetworkPrepareRequest`），正文 `body` 和 `workspace_read_bytes` 回的 `bytes` 都是 base64 字符串，不再是数字数组；`network_allow` 多一个必填 `hook`。Rust 契约 crate 删了没人用的 `HandshakeRequest` / `CredentialWriteRequest`。

## B. 行为变了

1. **改图下载可以跟重定向了（两台 Host，含 Node）。** 原来一遇到 3xx 就 `NETWORK_TARGET_DENIED`；现在逐跳跟：不带钥匙和头，可以换到图床 / CDN，但每一跳重新过地址闸和 DNS 逐址核验，跳到云元数据 `169.254.169.254`、私网、原模型来源之外的回环一律 `NETWORK_TARGET_DENIED`，一个字节不发过去。
2. **Tauri：本机模型可以不带钥匙。** 模型通道 `authScheme: "none"`、不给 `credentialRef`，打显式放行了的回环（无密码 Ollama / LM Studio）。原来在 JS 侧就报 `HOST_CAPABILITY_MISSING`。非回环仍在准备时报 `MODEL_NETWORK_FAILED`。
3. **Tauri：`maxResponseBytes` 与 `imageDownloadOf` 生效。** 原来报 `HOST_CAPABILITY_MISSING`。超限报 `MODEL_RESPONSE_INVALID`，`maxResponseBytes: 0` 报 `MODEL_REQUEST_INVALID`。
4. **Tauri：连接表拿到响应头就撤，之后按 `idleTimeoutMs` 计块间静默。** 原来 `timeoutMs` 是整条流的总时长，长流会在吐字中途被掐。
5. **Tauri：重试字段照实填。** 408 / 429 / 500 / 502 / 503 / 504 / 529 → `inspect().retryable: true`，`retryAfterMs` 读 `Retry-After`（秒或 HTTP 日期）；收了 200 的头、一个字节没到就断 → `retryable: true` + `unanswered: true`，错误带 `retryable: true`；吐出过字节的仍不许重发。原来一律 `retryable: false`。
6. **Tauri：拒绝归类。** 不交给调用方的 400 / 413 / 422 在 Rust 里读至多 4 KiB 归进闭集 `providerReason`，错误带 `status` / `providerReason`（Agent 循环的溢出压缩从此在桌面上也能触发）。对方原文不出 Host。
7. **Tauri：钩子通道能出网了**（要 `allowNetwork({ hook: true })`），和模型 / MCP 同一道地址闸：回环、私网、云元数据都拒。原来 Rust 侧不认 `hook`，一律 `NETWORK_CHANNEL_DENIED`。
8. **Tauri：握手里的 `enterpriseNetwork` / `detached` 由原生那侧报**，值不变（`{ proxy: "none", trust: "bundled" }`、`false`）；`searchFiles` 没搜完时带 `truncated: true`。
9. **Tauri（示例 App）：能力档按 `capabilities/` 报。** 只开了某一条命令的单项权限（如 `allow-workspace-apply-patch`）不算整档，握手仍报 `absent`。

## C. 新增

- Host 接口（TS `PrologueHost`）**没有新增方法或字段**；`ModelNetworkInspect.unanswered`、`searchFiles` 的 `truncated`、`manifest.enterpriseNetwork` / `detached` 原来就是可选字段，这一刀只是 Tauri 那边也填上了。
- `errorFromUnknown` 按白名单读 Host 错误信封上的 `status`（400–599）、`providerReason`（闭集）、`retryable`（只认 `true`），别的键一概不看。
- Rust：`prologue_host_contract::{grants, ProviderReason, classify_provider_rejection, ModelNetworkPrepareRequest, NetworkChannel, ModelAuthScheme, ModelNetworkMethod, EnterpriseNetworkDeclaration, HostErrorDetail, HOST_PROTOCOL_MAJOR, HOST_PROTOCOL_MINOR}`；`prologue_host_tauri::init!()`。

## D. 注意事项

- **本机模型（回环 / 点名局域网）不用再填假钥匙**：两台 Host 都放行不带钥匙的模型调用（Node 另认 `allowedPrivateHosts` 点名的局域网主机，Tauri 只认回环）。带 `auth` 选项的入口（出图、语音、TypeSafe）传 `auth: "none"` 即可。**但 `startAgentRun` / 会话跑的 `start.credentialRef` 这一刀仍是必填**——改成可选要动 agent / session / composition 几处，排在后续；在那之前 Agent 跑接本机模型仍要给一把钥匙引用。
- Work 若在 Node Host 外层自己挡了「图片下载不跟重定向」，可以删掉；Host 已逐跳复核。
- 桌面嵌入方：Tauri 仍显式不走代理、只认内置根，也没有点名局域网主机（`D-19` 余项）。
