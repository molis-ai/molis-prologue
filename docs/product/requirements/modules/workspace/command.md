# 命令与有界脚本

> 集合：通用模块 / 工作区 的逻辑说明
> 主人：[工作区](../workspace.md)
> 不拥有：审批、测试是否通过的产品结论、任意 shell 字符串。

## 这是什么

跑一条受控命令：可执行文件加参数，不是一段随便的 shell。输出有界。退出码不是「测试通过」的产品结论，只是执行事实。

例如批准后跑 `pytest` 的可执行文件加参数。超时或取消有明确终态。计划态下这条派出次数必须为零。有界脚本可以跑一小段，有超时和输出上限，不是任意 `eval`。

## 谁可以写

执行回执由工作区写。过门见副作用链。

## 状态与转换

1. **准备。** executable + argv + cwd + 允许的环境变量 + 超时。拒绝 shell 字符串。**工作目录软链越根硬拦**：Node 与 Tauri 两侧在准备命令 `cwd` 时均先解析真实路径（`realpath`）并核验仍在授权根内，根内符号链接指向根外一律报 `ROOT_PATH_DENIED`、零派生进程、零落盘；根内真实目录、尚待创建的安全深路径与 `"."` 仍放行。可再带 `escalate`（跑在沙箱外）或 `grants`（沙箱内点名再要路径 / 网络，见[沙箱落地](../host/sandbox.md)），都进指纹——带了的是另一笔；两样一起给时按出沙箱那一笔算（出沙箱已经盖住点名，`W-05`）。不给超时按 `config.workspace.commandTimeoutMs`（默认不设业务截止）。App 配置或直接调用给 `Infinity` 时，与工具层相同，在准备前换成 `Number.MAX_SAFE_INTEGER` 毫秒以便持久化和传输。保存的检查器声明仍用正整数。模型的 `run-command` 跟这次调用的期限。
2. **过门。** 计划态禁止。危险命令硬拒绝。
3. **执行。** Host 跑。前台默认完整交付，应用可设每流字节额度。超额或宿主无法表示全文时须说明省略并保留执行结果，区分 stdout/stderr、退出码、取消、超时。
4. **回执。** 不冒充测试结论。

## 应有 / 以后（不在任何切片 MVP 内）

- 应有：有界脚本。跑一小段，有沙箱、超时和输出上限，不是任意 `eval`。
- 以后：写 Git、发 PR，都要审批。

## 正常、失败、取消、恢复

- 正常：输出有界且可取消。
- 前台、后台、交互进程都同时排空 stdout/stderr，读取中就保持各流有界：前台回执留头留尾；后台与交互是只留最新字节的滑动窗口（大小是 Host 的选项），从不反压子进程，读慢了丢掉多少明说（`droppedBytes` / `stderrDroppedBytes`）；已经结束的后台命令输出按 Host 的字节和条数配置保留，默认合计 8 扇窗口、256 条，超了从最早结束的那一条起放掉。多字节跨块与上限不得损坏字符；字节游标落在字符中间、早已滑出窗口或超过末尾时，按下一个完整字符或末尾读，不报错、不 panic。done 表示进程和输出均已结束，退出码来自实际进程。
- 失败：不在允许集、超时、想用 shell 字符串。
- 取消：不把已发生的外部作用假装没发生。
- 恢复：未知结果不对自动重做。

## 对照旧版与参考

- 旧版无 shell 命令（basename+argv），对齐 Codex。
- Pi bash 默认弱权限不学。OpenCode plan 放行 bash 不学。
- 学有界输出和取消。不学把退出码当成产品「测试已通过」。

## 怎样才算这块可用

**超时和取消都把整棵子进程树杀掉。** 每条命令自己一个进程组，掐的是**组**不是那一个进程——只杀直接子进程的话，`npm test` 被杀了它拉起来的 vitest 还在跑、还在占端口、还在写文件，「已经停了」就成了一句假话。组已经自己退干净了不算错误。

**Command identity and cancellation.** The command cancellation handle is available during preparation, before any receipt returns. It is separate from the approved operation identity. Fingerprints bind the authorized root, the actual Run when present, and the trusted invocation identity. Re-dispatching the same prepared operation remains at most once; an explicitly new command invocation, including the same check after a fix in the same Run, is a new operation and needs a new approval. Provider tool-call ids are not globally unique operation ids. Direct callers may supply a stable operation key; omitting it retains content idempotency within the actual root/Run.

已经跑完的掐不动，返回 `false`。**那不是失败**，是「没有可掐的」。

真实检查命令成功和失败都能回到同一 Run。命令不是一段随便的 shell 字符串。计划态下次数为零。

## 不等它做完的那三个按钮

后台和交互两套本来就在：Host 有、`WorkspaceMutator` 有、App 经 `createMutator` 也够得着。**缺的一直是模型这边的按钮**——在 `run-command` 下面，一台开发服务器、一次十分钟的构建、一个要回答问题的 REPL 只有一个结局：等到超时被掐。

1. **起一条不等它做完**（`start-command`）。`interactive` 决定它是一条后台命令还是一个来回说话的会话。**诊断模式的名单一样管它**：不管等不等它做完，跑的都是同一条命令。
2. **读输出按游标续取**（`command-output`）。**游标先给**——模型下一次要用它，而它在长输出末尾就找不着了。截过要明说；结束了要说得出退出码。
3. **写 stdin**（`command-input`）。**每一次写单独过门**，不因为进程已经开着就免检：一个开着的 shell 是这套里最容易变成「不过门的通用执行器」的东西。往一条后台命令里写要当场说清楚，不是一次静默的空操作——后者会让模型一直等一个永远不会来的回答。
4. **停掉**（`command-stop`）。整棵进程树。已经停了的再停一次不是错误。

**句柄由起的那一下发，而且记着它是哪一种。** 两种读法不一样（后台按命令 id，交互按会话 id），而模型手上只有一个字符串；不记的话只能猜一个先试，而猜错那一次的错误说的是「没有这个 id」，真正的原因却是问错了地方。

## 沙箱内点名

`run-command` 多一个 `grants` 参数：模型说得出「这一笔还要读哪条绝对路径 / 要出网」，人对着这句话点头，Host 只放开点名的那几处——**它不是出沙箱的口子**。形状在准备入口核第一道（相对路径、空声明都是 `COMMAND_DENIED`，零准备），Host 执行前再核一道。只接 `run-command`；后台与交互会话走同一条准备入口，本册暂不给模型那两个按钮点名。

## 还缺什么

当前没有未补的 `必须`。

以下是 `应有`，**不属于完成门**：
- **命令间 shell 状态复用**（`应有`）：每次仍是新进程，但 cwd、环境、函数、别名接到下一笔，看起来像同一条 shell。

### 连续读取交互与后台进程

Node 与 Rust 的两路输出均使用字节滑窗。调用 backgroundOutput(commandId, cursor, stderrCursor) 或 readInteractive(sessionId, cursor, stderrCursor, waitMs)，按上一次回执分别传回 cursor 与 stderrCursor。后台省略位置时从零请求。交互读取会释放已确认前缀，省略 stderrCursor 时错误流按一次性交付处理。waitMs 只影响交互读取等待新数据的时间。

进程持续写入时，滑出窗口的内容由 truncated 和分流的 droppedBytes、stderrDroppedBytes 说明。消费方按实际吞吐量选择 Host 窗口和读取频率。长 MCP 响应需校验完整性，读慢丢失的片段不能当成完整结果。取消和关闭结束原进程组，不自动重启。

### 前台进度

`run-command` 的 `command-progress` 以工具调用和命令身份关联。授权后 `authorized`，过派出门后 `dispatched`，Host 确认进程已起才有 `running`，观察结束为 `finished`。结束只表示不再更新，成功、退出码和对账归真实回执。过程可报累计原始字节和最近最多三条完整脱敏行。无输出保持静默。取消或撤权后不发新的尾行。命令输出的滚动样本只实时展示，不写入恢复日志，重启沿用命令记录。

### 按需审阅

同一写入器按原计划执行。前台、后台、是否随 Run 继续存活和交互执行是不同授权内容。待审前保存完整快照，交互模式在快照中标明 `interactive: true`。常驻策略直接放行时默认不保存，App 可用 `config.workspace.retainAllowedReviews: true` 显式请求。已有命令回执仍能独立读取。

取消句柄属于一次命令调用，同一计划首次选择的执行方式固定。执行时按已冻结的根、Run、完整命令选项和执行方式识别同一操作。同步返回的 CommandPlan.fingerprint 仅用于比较计划，不是批准凭据。自动记住的命令批准只在同一执行方式有效，App 显式的无模式规则适用于全部方式。

停止意图必须覆盖原始计划仍可重用的整个生命周期。命令总数、取消次数和 Host 是否已经找到进程均不能让派出前取消失效。已经返回的回执不会被迟到通知改写。

停止或关闭的 Host 回执失败，Mutator 仍持有清场责任。交互停止开始后不可继续写。清理单个进程失败仍需尝试清场其他进程，保留未确认的句柄供后续收场。

同意某项路径或网络请求不代表已同意在缺失操作系统隔离时执行。Host 握手和缺失时的授权见[隔离合同](../host/sandbox.md)。

### 工具目录、缓存与各自的临时目录

隔离的命令除了授权的工作区，还能用三样东西。**工具目录**（`commandToolchains`）：App 声明的、每条命令都能读能运行但写不了的目录，例如版本管理器装的语言运行时前缀；缺省没有。**缓存目录**（`commandCaches`）：App 声明的、每条命令都能读写的包管理器缓存；缺省没有。两者只收实际存在的绝对目录，不能是 `/`、主目录或它的上级、Host 存储、`.git` 或受保护路径；缓存还不能在 `node_modules` 里、不能包住本人的 Git 配置；工具目录与缓存目录不能互相包含；不合规的在装配期拒绝。**各自的临时目录**：每条隔离的命令有一个只属于它的可写临时目录，设进 `TMPDIR` / `TMP` / `TEMP`，进程结束即删；macOS 自带的 `mktemp`、`xcrun` 不认 `TMPDIR`，仍写不了系统临时目录。另外，本人的 Git 配置（`~/.gitconfig` 与 `~/.config/git` 下的 `config`、`ignore`、`attributes`，不含那里的 `credentials`）与系统 SSL 配置和证书（`/etc/ssl`）默认只读可见。这些目录里的受保护文件照旧拦截，另拦 cargo 的 `credentials`／`credentials.toml`（只认名为 `.cargo` 的目录，`CARGO_HOME` 另放的要自己别声明它）。Linux 上声明的目录只查前两层的受保护项，避免每条命令遍历整个包缓存。

### 按次扩大工作区范围

用户确认由本机 Host 决定是否提供这个入口。Node 装配选项和 Tauri 原生插件配置均为 `allowCommandEscalation: true`。只在系统隔离已可用且显式启用时握手报告 `commandEscalation: true`。未启用请求 `escalate: true` 在准备阶段返回 HOST_CAPABILITY_MISSING，无待审批和派出。已开启仍须通过原有精确审批链，范围和命令身份进入指纹，普通授权不能代替。Host 独立核对开关，只给该次执行扩大文件访问。默认断网、敏感路径、Host 存储、受保护的可执行文件、撤权、取消和终态规则照旧。优先用 grants 表达只需特定路径的场景。缺失隔离的知情同意是另一个决定。
