# 命令起不来就报 `COMMAND_FAILED`，被信号结束就说没有退出码：不写 `exit undefined`

> 状态：工程通过（2026-10-19）。不进队列：消费 App（Molis Work）接写后检查时实测发现的缺陷，接着 [`coding-diagnose-command.md`](./coding-diagnose-command.md)。

## 完成后能做什么

- 命令起不来（可执行文件不在 `PATH` 上、没有执行权限）：Node Host 的前台 `runCommand` 和后台、交互进程、Tauri Host 一样报 `COMMAND_FAILED`（`That executable could not be started.`），不交回执。模型的 `run-command` 这一步失败；写后检查写 `not checked: COMMAND_FAILED: That executable could not be started.`，写入照样成功。
- 命令被一个信号结束（检查器爆堆 abort、被 OOM 杀掉、`kill -9`）：
  - `run-command` 的观察第一行写 `exit none (a signal ended it)`；
  - 写后检查写 `command: …`、`not checked: no exit code (a signal ended it)`，再附 Host 封过顶的 stderr（`FATAL ERROR: … heap out of memory` 往往就在那里），不附 stdout；
  - 同一条观察里的诊断提醒写 `"status":"exit none (a signal ended it)"`，和工具结果一个说法。
- 一张回执说成哪个词只有一处：`composition/core/command-outcome.ts` 的 `exitOutcome(receipt)`。`run-command`、`command-output`、诊断提醒、写后检查都用它。

## 当前问题与证据

- 两处观察把回执的退出码直接拼成字：`after-write-check.ts` 的 `` `exit ${receipt.exitCode}` ``、`system-tools-workspace.ts` 的 `String(receipt.exitCode)`。实测（Molis vendored 包、真实 Node Host，检查器的可执行文件写成一个不存在的名字）：写入的观察以 `command: molis-no-such-checker a.js\nexit undefined` 结尾。`exit undefined` 读起来像一个退出码，模型会把它当成检查的结论。
- 「起不来」的回执只有 Node 前台一处交：
  - Node 后台（`host/plugin/node-processes.ts` 的 `startBackgroundCommand`，判据是 `child.pid === undefined`）和交互进程起不来都报 `COMMAND_FAILED`；
  - Tauri 的前台、后台和交互（`crates/prologue-host-tauri/src/processes.rs` 的 `run_command` 与 `spawn_background`）也报 `COMMAND_FAILED`，`tests/command_path.rs` 的 `assert_not_run` 钉住；
  - 只有 Node 前台把 `error` 事件当成「结束了，没有退出码」，交回一张 `exitCode` 为空的回执。

  所以同一个不存在的程序，在 Node 上是 `completed`、有回执，在 Tauri 上是 `failed`、没有回执：同一份合同两种说法。
- 改完以后，回执没有退出码（又不是取消、超时）的来源只剩一个：一个信号结束了它。Node 前台 `close` 的 `code` 是 `null`，Tauri 的 `status.code()` 是 `None`。所以分开「起不来」和「被信号结束」不用改 `CommandReceipt`，也不用改每一台 Host。现役的 Host 是 Node、Tauri、内存三台，没有「远端」Host。
- 诊断提醒（`agent-run-drive.ts`）写 `exited ${check.exitCode ?? "unknown"}`、`timed out`、`cancelled`，和同一条观察里的工具结果说法不同。后台命令的 `command-output` 写 `finished with exit unknown`。

## 调用链与写主人

```text
run-command    → runCommand(plan) → 起不来：COMMAND_FAILED（这一步失败，effect 记 failed，没有回执）
                                  → 回执 → exit <exitOutcome>
诊断提醒        → evidence.checksSoFar() 里没通过的 → "status":"exit <exitOutcome>"
command-output → BackgroundOutput → finished with exit <exitOutcome>
写后检查        → runCommand(plan) → 起不来：not checked: COMMAND_FAILED: …（不存回执）
                                  → 取消 / 超时 → not checked: stopped / timed out（不变）
                                  → 没有退出码 → command: … / not checked: no exit code (NO_EXIT_CODE) / stderr
                                  → 其余 → command: … / exit N / stdout / stderr（不变）

exitOutcome(receipt) = stopReason | cancelled | timed-out | none (NO_EXIT_CODE) | N
```

- 起不来的判定归 Host：`NodeProcesses.runCommand` 照后台那样看 `child.pid`，是 `undefined`、或 `spawn` 当场抛错（和后台的 `spawnFor` 一样接住），就把 `running` 里的表项清掉，以 `COMMAND_FAILED` 拒绝；`error` 监听留着，免得它成了没人接的错误。
- 说法归 `composition/core/command-outcome.ts`：`NO_EXIT_CODE` 只放原因（`a signal ended it`），`exit none (…)`、`not checked: no exit code (…)` 由各处自己加；`exitOutcome` 和它放在一起。两者都不进公开入口，`run-command` 不从写后检查的模块 import。

## 四层

- **硬边界：** 不变：检查不能让写入失败；回执照实记下派出过的那一笔。新增：起不来的命令不交回执，每一台起真进程的 Host 都报 `COMMAND_FAILED`；没有退出码的命令不被说成有一个退出码；同一张回执在工具结果和提醒里说法一样。
- **可替换 / App 可配 / 用户可调：** 无。

## 包含

- Node Host 前台起不来报 `COMMAND_FAILED`，`spawn` 同步抛错（argv 里有 NUL 字节，`ERR_INVALID_ARG_VALUE`）也算起不来；`CommandReceipt.exitCode`、`PrologueHost.runCommand` 的说明写明这一条。
- 共用的 `exitOutcome` 与 `NO_EXIT_CODE`，四处观察文字。
- 跟着变旧的说明：
  - `observability/core/evidence.ts` 的 `exitCode` 说明，和「全部检查没有可用结果」那句 `why`（`never started` 改成 `was ended by a signal`）；
  - `hooks/plugin/transport.ts` 讲 `PATH` 的那段说明。
- 测试，真实 Node Host：
  - `run-command` 跑 `sh -c 'kill -KILL $$'`，跑一个不存在的可执行文件；
  - 写后检查的检查器被信号结束（stderr 先写一行 `FATAL ERROR`），检查器起不来；
  - 诊断提醒和工具结果说同一句话；
  - 前台起不来不占着命令 id，argv 里带 NUL 的也一样。
- 文档：本文件、[`host-command-path.md`](./host-command-path.md) 的「对调用方的影响」、切片索引。

## 不包含

- Host 知道是哪个信号时要不要放进回执（例如 `exit none (SIGKILL)`）：要改 `CommandReceipt` 和每一台 Host，另开一刀。
- 同样把没有退出码拼成字的另外两处，说法不同，不在这一刀里：
  - `hooks/plugin/transport.ts:119` 写 `exited without a code`；
  - `skill/plugin/git.ts:62` 写 `exit none`。
- 早就有的问题，记下不修：
  - 内存 Host 遇到没脚本的可执行文件回退出码 `127`，不报 `COMMAND_FAILED`（`testing/api/memory-host.ts`）。它的脚本也写不出 `exitCode` 为空的回执（`exitCode ?? 0`），所以信号那一条只在真实 Node Host 上有证据。
  - Tauri 前台 `run_command` 先把命令 id 登记进 `running` 再 `spawn`；`spawn` 失败时直接返回 `COMMAND_FAILED`，表项不清（`processes.rs` 的 `command.spawn().map_err(…)?`）。之后对这个 id 的取消会回 `true`，同一个 id 再跑一次会回一张「已取消」的回执。
  - Tauri 前台等子进程时 `try_wait` 出错就跳出等待，回执的退出码为空。这时会被说成 `a signal ended it`，其实是没等到它的结局。
- 后台命令的输出（`BackgroundOutput`）只有退出码，没有停下的原因：被 `command-stop` 掐掉的那条照样说成 `none (a signal ended it)`。

## 对调用方的影响

- Node Host 上起不来的前台命令不再有回执，`runCommand` 以 `COMMAND_FAILED` 拒绝。经过它的几处跟着变：
  - 模型的 `run-command`：这一步失败（`COMMAND_FAILED`），effect 记 `failed`，没有 `command-receipt` 事件；
  - 写后检查：`not checked: COMMAND_FAILED: That executable could not be started.`，没有回执；
  - 命令型钩子（`commandHook`）：`COMMAND_FAILED` 原样往上抛，钩子总线照样按失败算（拒绝）；
  - `skill/plugin/git.ts` 取包：`COMMAND_FAILED` 原样往上抛，不再是 `SKILL_FETCH_FAILED (exit none)`。
- 诊断提醒的 `status` 改成和工具结果一样的说法：`exit 2`、`exit timed-out`、`exit cancelled`、`exit none (a signal ended it)`（原来是 `exited 2`、`timed out`、`cancelled`、`exited unknown`）。
- `command-output`：`finished with exit none (a signal ended it)`（原来是 `finished with exit unknown`）。
- 证据账的 `ran-checks` 缺口：`why` 里的 `never started` 改成 `was ended by a signal`。

## 允许修改路径

- 源码：
  - `packages/sdk/src/composition/core/{command-outcome,after-write-check,system-tools-workspace,agent-run-drive}.ts`；
  - `packages/sdk/src/host/plugin/node-processes.ts`；
  - 只改说明：`packages/sdk/src/host/core/contract.ts`、`packages/sdk/src/hooks/plugin/transport.ts`；
  - 说明和一句 `why`：`packages/sdk/src/observability/core/evidence.ts`。
- 测试：`packages/sdk/test/{coding-diagnose-after-write,command-buttons,reminder}.live.test.ts`、`packages/sdk/test/{host-command-path,command-timeout-order}.test.ts`。
- 文档：`docs/slices/{README,command-no-exit-code,host-command-path}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：有退出码的照原样写。
- 失败：
  - 起不来：Host 报 `COMMAND_FAILED`，不交回执；`run-command` 这一步失败，写后检查写 `not checked: COMMAND_FAILED: …`，写入不变。
  - 被信号结束：回执照常记下；`run-command` 写 `exit none (a signal ended it)`，写后检查写 `not checked: no exit code (a signal ended it)` 并附 stderr。
- 取消、超时：不变，先于这两条判；提醒里的说法改成 `exit cancelled`、`exit timed-out`。
- 恢复：无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm build`。
2. 真实 Node Host：
   - `command-buttons.live.test.ts`：两条从 `start-command` 那一组移出来，各 30 秒超时。
     - `run-command` 跑 `sh -c 'kill -KILL $$'`，观察正好是 `exit none (a signal ended it)`；
     - 跑一个不存在的可执行文件，以 `COMMAND_FAILED` 拒绝。
   - `coding-diagnose-after-write.live.test.ts`：
     - 检查器被信号结束：观察以 `command: sh -c …`、`not checked: no exit code (a signal ended it)`、`stderr:\nFATAL ERROR: …` 结尾，不含 `undefined`；盘上是写入的内容，回执挂在 `c1:diagnostics`；
     - 检查器起不来：观察以 `not checked: COMMAND_FAILED: That executable could not be started.` 结尾；盘上是写入的内容，没有回执。
   - `reminder.live.test.ts`：`run-command` 跑 `sh -c 'kill -KILL $$'`。工具结果是 `exit none (a signal ended it)`；下一轮请求里的提醒写 `"status":"exit none (a signal ended it)","exitCode":null`；请求里没有 `exited`、`unknown`。
   - `host-command-path.test.ts`：
     - 前台找不到的那 11 条改成期望 `COMMAND_FAILED`（合同变了，不是放宽）；
     - 新增一条：带命令 id 起不来之后，取消这个 id 回 `false`。
3. 内存 Host：措辞有意改了，不是放宽。`reminder.live.test.ts` 的 `exited 2`、`timed out` 两条与 `command-timeout-order.test.ts` 的 `"status":"timed out"` 改成新的说法。
4. 变异：
   - Node 前台不判 `child.pid`；
   - 拒绝前不清 `running`；
   - `run-command` 改回直接拼退出码；
   - 写后检查改回 `exit ${receipt.exitCode}`；
   - 提醒改回 `exited … unknown`。

   每一处都有用例变红。

每一刀必须有一个**真实可运行的消费者入口**：`packages/sdk/test/*.live.test.ts` 或同等脚本，只走 `@prologue/sdk` 公开入口，跑在真实 Host 上（真实网络、真实磁盘、真实进程）。

内存假 Host 只能证明状态机和拒绝路径，**不算完成证据**。缺 Key 或缺环境时真实证据没跑，切片里必须写「未跑」，不得用跳过或 Mock 顶替。

## 落地记录

- 第一版（`dec70675`）只改了两处文字。它把「起不来」和「被信号结束」合成一句 `no exit code: the command could not start, or a signal ended it`，并以为要分开就得改 `CommandReceipt` 和每一台 Host。评审指出其他几条路早就报 `COMMAND_FAILED`，只有 Node 前台交回执。这一版改成 Host 拒绝，说法只剩信号一种。
- 变异五处（见上），每处都有用例变红。
- Tauri 那一侧没改代码。这台机器上没有 Rust 工具链，`cargo test --test command_path` 未跑；Tauri 起不来报 `COMMAND_FAILED` 是读 `processes.rs` 与 `tests/command_path.rs` 确认的。
