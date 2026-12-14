# `prologue-host-contract`

JS 与原生 Host 必须认同的那一份线协议：命令叫什么、握手长什么样、成功和失败的信封怎么写。

只描述两边怎么说话，不执行。没有操作系统调用、没有数据库、没有密钥实现。

命令按真实需要演进，涵盖握手与时钟、凭据（写入/替换/删除/检查/元数据枚举）、网络放行与模型/工具/MCP/Hook 出网（准备/执行/取消/查询，含 `authScheme: { mcpHeader }`）、派出栅栏（open/close/inspect/settle）、沙箱声明、加密原子存储（含 `batchAction: "compare" | "discard"` 与 Base64 `secureBody`）、私有物理日志（`log_*`）、原生资源吸入（`intake_*`）、授权根内文件读写与监听（`workspace_authorize/list/read/read_bytes/watch/unwatch`；工作区内容检索由 SDK 侧经 `listDir` + `readFile` 完成，无原生 `workspace_search` 命令）、补丁/路径变更/检查点回退、受控命令（前台/后台/交互及独立 `cursor`/`stderrCursor` 字节游标）以及跨进程租约（`lease_*`）。

**和 JS 侧 `packages/sdk/src/host/core/contract.ts` 一一对应**，协议版本同一对（`HOST_PROTOCOL_MAJOR` / `HOST_PROTOCOL_MINOR`），两端一起发布。握手只看 major，所以线形状一变就升 major（当前是 **5.0**：凭据元数据枚举、命令独立双字节游标、Base64 `secureBody` 与双端 Host 对等；4.x 为文本选区与显式整读拒绝条件，SDK 与原生端须成对升级，旧主版本在握手报 `HOST_PROTOCOL_MISMATCH`）。另有几样不属于线协议、但两端得认同一份的东西：

- `ProviderReason` 与 `classify_provider_rejection`：对方拒绝原因的闭集标签和那张短语表（与 JS 的 `classifyProviderRejection` 同表同序）。错误信封除码和消息外只带 `status` / `providerReason` / `retryable`。
- 进程输出窗口（`process_io`）：缺省窗口、夹紧范围、已结束后台命令最多留几扇窗口，与 JS 的 `host/core/process-io.ts` 一一对应（`tauri-contract.test.ts` 对账）。
- `grants`：档名常量（运行期也用）和**构建期** helper（在 `build` 特性后面，`toml` 不进运行期依赖图）。消费 App 的 `build.rs` 调 `grants::emit_host_grants()`，照 Tauri 的规则（`capabilities/`、`tauri.conf.json` 的 `app.security.capabilities` 与内联 capability）推出授予了哪几档，`prologue_host_tauri::init!()` 读进来；插件自己的 `build.rs` 用 `grants::check_permission_tiers` 核 `permissions/default.toml`。
