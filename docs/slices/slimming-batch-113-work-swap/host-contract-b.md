# host-contract-b（R5 Host 合同 1:1 · PR-B：进程——`PL-18` stdin、`HP-27` 滑动输出窗口、`HP-15` 的 `waitMs`、#177 余项 Tauri 代理凭据）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)。

## A. 必须改

- **当前候选使用 4.0**。原生壳和 SDK 成对采用，旧 3.x 不支持选区，握手即拒绝。下条仅说明历史差异。
- **Host 线协议升到 3.0，原生壳和 SDK 必须同一次发布。** 新 SDK 遇到 2.x 的原生壳在握手时就报 `HOST_PROTOCOL_MISMATCH`、零后续命令（和上一刀升 2.0 一样）。原因：老壳会悄悄丢掉 `stdin`（只会拦的命令型钩子就成了什么也不做）和 `envWithoutUserinfo`（带凭据的代理地址交给 MCP 子进程）。自己写了 Host、在握手里报 `protocol.major` 的，改报 `3`。
- **命令型钩子的脚本改从 stdin 读事件正文。** `commandHook` 不再把正文 JSON 追加成最后一个参数；正文整段写进脚本的 stdin、随即关掉（读到 EOF 即读完），`argv` 原样是登记时写的那几个。只用进程内钩子的 App 不受影响；写过命令型钩子脚本的，把「读最后一个参数」改成「读 stdin」。
- **`openMcpStdio` / `stdioHandshake` 的入参去掉了 `sleep`。** 自己调这两个函数的地方删掉这个字段（字面量里多写它会编译报错）。
- **`McpStdioDiagnostic.reason` 只剩 `"proxy-userinfo"`**，`"env-unreadable"` 没了：读不到进程环境的一侧不再把缺省代理变量一律扣下（见 B3），也就不再报它。对它穷举 `switch` 的去掉那一支。
- **自己包了 Host（`PrologueHost`）、转发 `readInteractive` 的**，把新字段 `waitMs` 一起递下去；转发 `runCommand` / `startBackgroundCommand` / `openInteractive` 的，把 `stdin`、`envWithoutUserinfo` 一起递下去。没递 `waitMs` 不会坏，只是 stdio MCP 退回每次空手而回后歇 10 ms 再读；没递 `stdin` 命令型钩子读不到正文；没递 `envWithoutUserinfo` 缺省名单里带凭据的代理地址会交给 MCP 子进程。
- **Tauri（示例 App）：** `prologue_host_tauri::init()` / `init_granted` / `init!()` 返回的类型现在是 `prologue_host_tauri::HostPlugin<R>`（带插件配置的 `TauriPlugin`），`.plugin(...)` 照用；只在自己写了 `TauriPlugin<R>` 类型标注的地方改名。Rust 直接调 `Processes` 的：`run_command` / `start_background` 末尾多一个 `&SpawnOptions`，`open_interactive` 末尾多一个 `env_without_userinfo: &[String]`，交互读改用 `read_interactive(id, cursor, wait_ms)`。`prologue_host_contract::clamp_process_output_window` 改收 `Option<f64>`。

## B. 行为变了

1. **后台命令、交互进程的输出不再有一辈子 64 KiB 的上限（两台 Host）。** 每一路（stdout、stderr 各一份）是一个只留最新字节的滑动窗口，缺省 4 MiB；子进程从不因为没人读而卡住。原来：Node 后台只留前 64 KiB、之后的全丢；Node 交互 stdout 读满 64 KiB 就暂停子进程等人读；Tauri 后台和交互都只留前 64 KiB——桌面 stdio MCP 聊满 64 KiB 就再也读不到答复。现在：
   - 读得慢于窗口时，旧字节滑出去，`BackgroundOutput` 多两个可选字段 `droppedBytes`（这一次读跳过的 stdout 字节数）、`stderrDroppedBytes`（返回的 stderr 之前丢掉的字节数），`truncated` 同时为真；没丢就不出现。子进程自己写出的坏字节按替换符交出，不算丢。
   - `waitBackgroundCommand` 的回执交窗口里最新的那一段；滑出去过就在正文最前面写 `…[N bytes of output omitted]…`，`truncated: true`（和前台命令的说法一样）。原来交的是开头那 64 KiB。
   - **游标是 stdout 的字节位置**（Node 原来是 JS 字符串下标；内存测试 Host 也改成字节）。游标只该原样带回，自己算游标的要改。游标早于窗口、落在字符中间或超过末尾时照读（按下一个完整字符或末尾），不再报 `COMMAND_FAILED`。
   - **交互进程的 stderr 交出去一次就放掉**：每次读只给上次读之后来的 stderr（原来每次都给攒下的全部）。stdout 照旧按游标放掉之前的。后台命令的读不放掉任何东西，可以有好几个读的人。
   - **已经结束的后台命令不再一直占着内存**：它们的输出合起来最多留 8 扇窗口（缺省 32 MiB），超了从最早结束的那一条起整条放掉，之后再读它报 `COMMAND_FAILED`，消息说「finished and its output was released」（和「没有这条命令」分开说；agent 的 `command-output` 照这句给模型）（原来两台 Host 都从不回收，结束的命令一直占着）。已经在等它的 `waitBackgroundCommand` 照样拿到回执；最新结束的那一条不放。开很多后台命令、过很久才回头读最早那一条的 App 会碰到这一条。
   - 前台命令（`runCommand`）的回执不变，仍是留头留尾的 64 KiB。
2. **`readInteractive` 多一个可选 `waitMs`（两台 Host）。** 给了且游标之后没有读得出的新输出、进程也没结束时，Host 等到有新输出（stdout 或 stderr；只来了半个字符不算）、进程退出、关掉 / 取消或到点再回。stdio MCP 改用它，不再每 10 ms 读一次；关掉连接会立刻叫醒等着的读。
3. **stdio MCP 的输出断过时不再拼帧。** Host 报 `droppedBytes` 时，断口前的半行丢掉、跳到下一个换行，之后照常按 id 认领答复——并行的另一笔的答复完好地落在断口之后的照收，断口从不结束请求、也从不发 `notifications/cancelled`。答复真丢在断口里的那一笔等到自己的期限，以结果不明结束（写类工具 `EFFECT_RECONCILE_REQUIRED`，只读的 `MCP_CALL_FAILED`，说明里带「output was dropped」）；只有握手时断了输出会当场 `MCP_CALL_FAILED` 并断开。原来断口两边可能拼成一条读得懂的错答复、被当成功收下。一条答复比窗口还大、又来得比读快时会碰到这一条；调大窗口即可。
4. **缺省名单下带凭据的代理变量，由 Host 扣下（两台 Host）。** `openMcpStdio` 不给 `envAllowlist` 时，`HTTP_PROXY` / `HTTPS_PROXY` 及小写都进名单，同时以 `envWithoutUserinfo` 点名：**值里只要有 `@`** 就不交给子进程（`http:/user:pass@proxy`、反斜杠写法这些 URL 解析器读不成的也算），干净的照给。原来在 Tauri（WebView 读不到环境）上这四个变量一律不给；现在桌面上干净的代理地址也给得到了。`onDiagnostic` 只在 SDK 这一侧读得到进程环境时（Node）报 `proxy-userinfo`。App 在 `envAllowlist` 里点名的仍原样给。`SSH_AUTH_SOCK`、注入类变量的硬拦不变。
5. **`CommandRequest.stdin`（两台 Host）**：前台、后台命令给了就整段写进 stdin 随即关掉；不给时 stdin 是空的（原来也是）。子进程不读就退出、一边读一边狂写 stdout、写到一半被取消，都不挂住，退出码 / 取消照实。交互进程不收它（类型上是 `InteractiveRequest`），它的 stdin 用 `writeInteractive` 写。
6. **Tauri：`workspace_read_interactive`、`workspace_read_background` 改在阻塞线程上执行**（等 `waitMs`、拷几 MiB 的窗口时不占命令线程）；`wait_background` 不再每 20 ms 看一次，结束即醒。

## C. 新增

- 类型：`CommandRequest.stdin?`、`CommandRequest.envWithoutUserinfo?`、`InteractiveRequest`（`openInteractive` 的入参）、`BackgroundOutput.droppedBytes?` / `stderrDroppedBytes?`、`readInteractive` 入参 `waitMs?`、`McpProcessPort` 对应的 `envWithoutUserinfo?` / `waitMs?`。
- Node Host 选项 `createNodeHost({ processOutputWindowBytes })`：缺省 4 MiB，夹紧到 4 KiB..64 MiB，超限不报错。
- Tauri 插件配置 `tauri.conf.json` → `plugins["prologue-host-tauri"].processOutputWindowBytes`（同一缺省与范围；任何 JSON 数都收并夹紧，这一节写错也按缺省起来，从不让插件起不来）。
- Rust：`prologue_host_contract::{DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES, PROCESS_OUTPUT_WINDOW_MIN_BYTES, PROCESS_OUTPUT_WINDOW_MAX_BYTES, FINISHED_BACKGROUND_OUTPUT_WINDOWS, clamp_process_output_window}`；`prologue_host_tauri::{HostPlugin, HostPluginConfig}`；`testing::SpawnOptions`、`Processes::{with_output_window, read_interactive}`。
- 线协议 3.0：`workspace_run_command` / `workspace_start_background` 多 `envWithoutUserinfo`、`stdin`，`workspace_open_interactive` 多 `envWithoutUserinfo`，`workspace_read_interactive` 多 `waitMs`。

## D. 注意事项

- 本刀兑现了 [未做清单](./not-done.md)「Host 合同」组里的三项：命令型钩子负载经 stdin、事件驱动替换 10 ms 轮询（`HP-15` 的这一部分）、读不到进程环境的 Host 上 MCP 代理变量的值检查（#177）。`HP-15` 其余（无 `rootRef` 的独立启动口、HTTP 超时、自定义鉴权头）、`HP-13`、`HP-24`、Tauri 去 `.no_proxy()` / `allowedPrivateHosts` 仍未做。
- 还在跑的后台命令每条最多占 2 × 窗口的内存（stdout、stderr 各一扇），不归「已结束」那个总量管。同时开很多长跑后台命令的 App 可以把窗口调小。
- `Mutator.readInteractive(sessionId, cursor)` 还没有 `waitMs`（工作区模块，不在这一刀）：基于 mutator 的 MCP 口走 10 ms 歇一下再读的退路。
