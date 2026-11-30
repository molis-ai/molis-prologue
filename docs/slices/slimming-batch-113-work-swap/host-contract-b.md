# host-contract-b（R5 Host 合同 1:1 · PR-B：进程——`PL-18` stdin、`HP-27` 滑动输出窗口、`HP-15` 的 `waitMs`、#177 余项 Tauri 代理凭据）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- **命令型钩子的脚本改从 stdin 读事件正文。** `commandHook` 不再把正文 JSON 追加成最后一个参数；正文整段写进脚本的 stdin、随即关掉（读到 EOF 即读完），`argv` 原样是登记时写的那几个。只用进程内钩子的 App 不受影响；写过命令型钩子脚本的，把「读最后一个参数」改成「读 stdin」。
- **`openMcpStdio` / `stdioHandshake` 的入参去掉了 `sleep`。** 自己调这两个函数的地方删掉这个字段（字面量里多写它会编译报错）。
- **`McpStdioDiagnostic.reason` 只剩 `"proxy-userinfo"`**，`"env-unreadable"` 没了：读不到进程环境的一侧不再把缺省代理变量一律扣下（见 B3），也就不再报它。对它穷举 `switch` 的去掉那一支。
- **自己包了 Host（`PrologueHost`）、转发 `readInteractive` 的**，把新字段 `waitMs` 一起递下去；转发 `runCommand` / `startBackgroundCommand` / `openInteractive` 的，把 `stdin`、`envWithoutUserinfo` 一起递下去。没递 `waitMs` 不会坏，只是 stdio MCP 退回每次空手而回后歇 10 ms 再读；没递 `stdin` 命令型钩子读不到正文；没递 `envWithoutUserinfo` 缺省名单里带凭据的代理地址会交给 MCP 子进程。
- **Tauri（示例 App）：** `prologue_host_tauri::init()` / `init_granted` / `init!()` 返回的类型现在是 `prologue_host_tauri::HostPlugin<R>`（带插件配置的 `TauriPlugin`），`.plugin(...)` 照用；只在自己写了 `TauriPlugin<R>` 类型标注的地方改名。Rust 直接调 `Processes` 的：`run_command` / `start_background` 末尾多一个 `&SpawnOptions`，`open_interactive` 末尾多一个 `env_without_userinfo: &[String]`，交互读改用 `read_interactive(id, cursor, wait_ms)`。

## B. 行为变了

1. **后台命令、交互进程的输出不再有一辈子 64 KiB 的上限（两台 Host）。** 每一路（stdout、stderr 各一份）是一个只留最新字节的滑动窗口，缺省 4 MiB；子进程从不因为没人读而卡住。原来：Node 后台只留前 64 KiB、之后的全丢；Node 交互 stdout 读满 64 KiB 就暂停子进程等人读；Tauri 后台和交互都只留前 64 KiB——桌面 stdio MCP 聊满 64 KiB 就再也读不到答复。现在：
   - 读得慢于窗口时，旧字节滑出去，`BackgroundOutput` 多两个可选字段 `droppedBytes`（这一次读跳过的 stdout 字节数）、`stderrDroppedBytes`（返回的 stderr 之前丢掉的字节数），`truncated` 同时为真；没丢就不出现。
   - `waitBackgroundCommand` 的回执交窗口里最新的那一段；滑出去过就在正文最前面写 `…[N bytes of output omitted]…`，`truncated: true`（和前台命令的说法一样）。原来交的是开头那 64 KiB。
   - **游标是 stdout 的字节位置**（Node 原来是 JS 字符串下标）。游标只该原样带回，自己算游标的要改。游标早于窗口、落在字符中间或超过末尾时照读（按下一个完整字符或末尾），不再报 `COMMAND_FAILED`。
   - **交互进程的 stderr 交出去一次就放掉**：每次读只给上次读之后来的 stderr（原来每次都给攒下的全部）。stdout 照旧按游标放掉之前的。后台命令的读不放掉任何东西，可以有好几个读的人。
   - 前台命令（`runCommand`）的回执不变，仍是留头留尾的 64 KiB。
2. **`readInteractive` 多一个可选 `waitMs`（两台 Host）。** 给了且游标之后没有新输出、进程也没结束时，Host 等到有新输出（stdout 或 stderr）、进程退出、关掉 / 取消或到点再回。stdio MCP 改用它，不再每 10 ms 读一次；关掉连接会立刻叫醒等着的读。
3. **缺省名单下带凭据的代理变量，由 Host 扣下（两台 Host）。** `openMcpStdio` 不给 `envAllowlist` 时，`HTTP_PROXY` / `HTTPS_PROXY` 及小写都进名单，同时以 `envWithoutUserinfo` 点名：值里带用户名或密码（`http://用户:密码@代理`）时 Host 不交给子进程，干净的照给。原来在 Tauri（WebView 读不到环境）上这四个变量一律不给；现在桌面上干净的代理地址也给得到了。`onDiagnostic` 只在 SDK 这一侧读得到进程环境时（Node）报 `proxy-userinfo`。App 在 `envAllowlist` 里点名的仍原样给。`SSH_AUTH_SOCK`、注入类变量的硬拦不变。
4. **`CommandRequest.stdin`（两台 Host）**：前台、后台命令给了就整段写进 stdin 随即关掉；不给时 stdin 是空的（原来也是）。交互进程不收它（类型上是 `InteractiveRequest`），它的 stdin 用 `writeInteractive` 写。
5. **Tauri：`workspace_read_interactive` 改在阻塞线程上执行**（等 `waitMs` 时不占命令线程）；`wait_background` 不再每 20 ms 看一次，结束即醒。

## C. 新增

- 类型：`CommandRequest.stdin?`、`CommandRequest.envWithoutUserinfo?`、`InteractiveRequest`（`openInteractive` 的入参）、`BackgroundOutput.droppedBytes?` / `stderrDroppedBytes?`、`readInteractive` 入参 `waitMs?`、`McpProcessPort` 对应的 `envWithoutUserinfo?` / `waitMs?`。
- Node Host 选项 `createNodeHost({ processOutputWindowBytes })`：缺省 4 MiB，夹紧到 4 KiB..64 MiB，超限不报错。
- Tauri 插件配置 `tauri.conf.json` → `plugins["prologue-host-tauri"].processOutputWindowBytes`（同一缺省与范围）。
- Rust：`prologue_host_contract::{DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES, PROCESS_OUTPUT_WINDOW_MIN_BYTES, PROCESS_OUTPUT_WINDOW_MAX_BYTES, clamp_process_output_window}`；`prologue_host_tauri::{HostPlugin, HostPluginConfig}`；`testing::SpawnOptions`、`Processes::{with_output_window, read_interactive}`。
- 线协议：`workspace_run_command` / `workspace_start_background` 多 `envWithoutUserinfo`、`stdin`，`workspace_open_interactive` 多 `envWithoutUserinfo`，`workspace_read_interactive` 多 `waitMs`；都是可选参数，协议版本不变（2.0）。

## D. 注意事项

- 本刀兑现了 [未做清单](./not-done.md)「Host 合同」组里的三项：命令型钩子负载经 stdin、事件驱动替换 10 ms 轮询（`HP-15` 的这一部分）、读不到进程环境的 Host 上 MCP 代理变量的值检查（#177）。`HP-15` 其余（无 `rootRef` 的独立启动口、HTTP 超时、自定义鉴权头）、`HP-13`、`HP-24`、Tauri 去 `.no_proxy()` / `allowedPrivateHosts` 仍未做。
- 新 SDK 配老的原生壳（协议同为 2.0）：老壳不认新参数，会忽略——`waitMs` 不等（MCP 退回 10 ms 歇一下再读）、`stdin` 不写（命令型钩子读到空正文而失败）、`envWithoutUserinfo` 不扣（缺省代理变量原样给）。原生壳与 SDK 同一次发布即可。
- 窗口按每一路输出计：一条后台命令最多占 2 × 窗口的内存，直到被读完或回收。开很多长跑后台命令的 App 可以把窗口调小。
