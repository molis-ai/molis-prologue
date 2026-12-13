# `prologue-host-contract`

JS 与原生 Host 必须认同的那一份线协议：命令叫什么、握手长什么样、成功和失败的信封怎么写。

只描述两边怎么说话，不执行。没有操作系统调用、没有数据库、没有密钥实现。

命令按切片增加，只加当前切片真正用到的那几条。现有的是握手、只写凭证、模型发网的准备/执行/取消/查询，以及授权根内的列举、搜索和读取。

**和 JS 侧 `packages/sdk/src/host/core/contract.ts` 一一对应**，协议版本同一对（`HOST_PROTOCOL_MAJOR` / `HOST_PROTOCOL_MINOR`），两端一起发布。握手只看 major，所以线形状一变就升 major（现在是 4，SDK 与原生端须成对升级。3.x 原生端忽略工作区选区，并按旧限制拒绝大文件）。另有几样不属于线协议、但两端得认同一份的东西：

- `ProviderReason` 与 `classify_provider_rejection`：对方拒绝原因的闭集标签和那张短语表（与 JS 的 `classifyProviderRejection` 同表同序）。错误信封除码和消息外只带 `status` / `providerReason` / `retryable`。
- 进程输出窗口（`process_io`）：缺省窗口、夹紧范围、已结束后台命令最多留几扇窗口，与 JS 的 `host/core/process-io.ts` 一一对应（`tauri-contract.test.ts` 对账）。
- `grants`：档名常量（运行期也用）和**构建期** helper（在 `build` 特性后面，`toml` 不进运行期依赖图）。消费 App 的 `build.rs` 调 `grants::emit_host_grants()`，照 Tauri 的规则（`capabilities/`、`tauri.conf.json` 的 `app.security.capabilities` 与内联 capability）推出授予了哪几档，`prologue_host_tauri::init!()` 读进来；插件自己的 `build.rs` 用 `grants::check_permission_tiers` 核 `permissions/default.toml`。
