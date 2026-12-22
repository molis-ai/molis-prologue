# 沙箱落地

> 集合：通用模块 / Host 的逻辑说明
> 主人：[Host](../host.md)
> 不拥有：策略上的档位定义、审批问不问、工作区授权根怎么选。

## 这是什么

策略说「只读」或「工作区内可写」时，必须在每次碰路径、进程、网络时真挡住。JavaScript 软开关、弹窗、命令文本扫描、容器标签，都不是本块的隔离证据。

例如档位是工作区内可写。Agent 准备读 `../.ssh`。策略可能已经拒绝；即使策略漏了，Host 也必须在解析后挡住，执行次数为零。如果这台机器没有 OS 级隔离，能力表必须写「沙箱不可用」，不能让消费 App 显示已经沙箱。

## 谁可以写

每次执行时 Host 再 assert。能力表由握手发布。测试 Host 走同一声明，但不能声称生产隔离已经成立。

## 状态与转换

1. **按冻住档位拦截。** 只读档拒绝写和命令。工作区内可写档允许隔离命令读取、执行磁盘上的普通文件，默认断网，写入限于工作区、本次临时目录和 App 声明的缓存。危险全开仍受硬拒绝约束。
2. **每次都核。** 路径正规化后再判。符号链接、改名竞赛逃逸失败。
3. **能力诚实。** 没有 seatbelt/bwrap 一类真正挡住时，写不可用。不得让 App 自己宣布已隔离。
4. **换后端。** 本地、容器、远程都要再 assert，不能因为进了容器就跳过。

## 正常、失败、取消、恢复

- 正常时，命令能运行主目录里的工具，不能改写工具或读取下文列出的固定凭据。工作区文件接口与命令工作目录仍限于授权根。
- 失败：软规则自称已沙箱；没有隔离还报已有。
- 取消：进行中的本机操作可取消。
- 恢复：不确定结果对账，不自动再执行。

## 对照旧版与参考

- 旧版 P0 = 可证明边界 + capability truth；完整 OS isolation 应有。
- Codex 用 OS 沙箱；OpenCode 官方写明 permission 不是沙箱；Pi 无内置隔离。学「Host 真挡住」。不学询问当隔离，也不学容器跳过检查。

## 怎样才算这块可用

真实桌面 Host 能挡住越权写入和敏感文件读取。没有 OS 隔离时能力表写不可用。Mock 不能单独证明隔离。

## 每次执行前再核一遍

**JavaScript 不能自己宣布已隔离。** 所以档位要落到 Host 上，而且 Host 在**每一次**写、跑命令之前再核一遍当前档。

1. **档位是 Host 的状态。** App 经 `declareSandbox` 声明；和出网放行同一个路子——**这是收紧，不是授权**。
2. **默认最严。** 一次都不声明就是 `read-only`，写和命令直接拒。
3. **每次执行前核，不是开始时核一次。** 只在开始核一次，等于把跨过边界之后的每一步都放行了。
4. **判据照 [`effect-policy/posture`](../../kernel/effect-policy/sandbox.md)**：只有 `read-only` 拒写和命令；`workspace-write` 是「授权根内可写」，命令归策略和能力档管——沙箱档不再拒一次，那会变成第二套判据。
5. **绕开 JS 也拒得住。** 判据是直接打 Host 的公开入口、一步 JS 的门都不走，它仍然拒。

## 沙箱内点名扩权

读取普通文件无需点名。命令可用 `grants` 申请额外的写入路径或网络。显式声明的路径（绝对路径加 `read` / `write`）仍按原规则核验、审批和记录。`escalate` 单独申请按次扩大写入范围，仍受硬边界保护。

1. **形状归 Host 合同，两道边界各核一次。** 工作区准备时核第一道（绝对路径、非空、去重排序），Host 执行前再核一道——绕开 JS 直接打 Host 入口的也一样，坏声明零进程。
2. **档位里没有的才算多要。** 全开档下的路径、已开网时的网络本来就有，不再问；其余问一次（`sandbox-grant`）：显式 allow 和沙箱里批过的批准盖不过，只有当时一并批了这些点名的批准（带盖得住的 `grants`，或带 `escalation`）免得掉；点名里有真凭据路径的整笔硬拒；`never` 把它变成拒绝。
3. **进指纹、进 Review、跟提案落盘。** 带点名的是另一笔；人看到的、Host 收到的是同一份；重启读回来还在。
4. **能力诚实。** 缺失时遵守本册 D-28 知情同意要求。点名授权不能替代知情同意。

调用方两个：App 经 `prepareCommand({ grants })`；模型经 `run-command` 的 `grants` 参数。同一条准备入口、同一道门。

## 命令怎么找、能动什么、拿到什么环境

- **可执行文件。** 裸名按子进程环境里的 `PATH` 找；带 `/` 的相对路径是工作目录下的本地脚本（`./scripts/test.sh`、`node_modules/.bin/tsc`），在授权根里按读的规则解析成真实路径再起——指到根外的符号链接、受保护目录（`.git/hooks`、`.prologue`）里的、根外的绝对路径都拒（`D-20`）。
- **`PATH` 只丢 `.`、空项和相对项**：它们相对子进程的目录，也就是授权根。绝对项一律留下，`$HOME` 下的工具链和根里的 `.venv/bin` 不因为根恰好包着它们就被抹掉（`HP-23`）。一个都不剩时不给 `PATH`（空串也是一个空项）。
- **硬拒绝名单**：`sudo` / `su` / `mkfs` / `dd` / `chown` / `shutdown` / `reboot` 在所有档位下拒。`rm` / `rmdir` / `chmod` 只在每一个路径操作数都落在授权根里、不是根本身、不碰受保护元数据时放行——越界删照旧拒（`D-20`）。带 `..` 段的操作数一律拒（`<链到根外的目录>/..` 字面上在根里、内核却走到根外）；`chmod` 照 GNU 读法认模式（`chmod -w u+x` 里 `u+x` 是文件），拿不准的都当路径核。名单按文件名认，`./tools/sudo` 和链到它的脚本一样拒。
- **环境**：名单里点了名的变量才给；其中注入类（`LD_*`、`DYLD_*`、`NODE_OPTIONS`、`RUBYOPT`、`PERL5OPT`）、看名字就是密钥的（`*_KEY`、`*_SECRET`、`*_TOKEN`、`*_PASSWORD`、`*_CREDENTIAL(S)`、`AWS_ACCESS_KEY_ID`）和 `SSH_AUTH_SOCK` 点了名也拿不到；`PYTHONPATH`、`AWS_REGION`、`GITHUB_REF`、`CARGO_HOME` 这类研发普通变量照给（`HP-23`）。仍然不经 shell。
- **收口与输出**：直系进程退了，给一小段宽限（1 秒）就交退出码，留下占着管道的子孙随这一笔清掉；前台默认保留完整输出，超过应用显式配置的每流 `foregroundOutputBytes` 时标记 `truncated`，额度容纳时留头尾并注明省略的 UTF-8 显示字节，两头切在完整字符上（`D-20`）。

## 怎样才算这块可用（补充）

原有那几条之外：**Host 处在只读档时，绕开 JS 直接调写入口仍被它自己拒掉，且盘上一个字节没动**；**一次都不声明时停在最严的默认**；**点名扩权：一条放行的命令一旦点名要根外路径就问人，点头之后真进程真的读到了它，Host 收到的和人看到的一字不差；绕开 JS 直接给 Host 一份坏声明零进程**（`workspace-node.live.test.ts`）；**`PATH` 里有 `.`、空项、相对项时，根里同名的可执行文件不会被跑到，绝对项照常找；注入类、密钥类与 `SSH_AUTH_SOCK` 点了名也拿不到**（`host-command-path.test.ts`、`crates/prologue-host-tauri/tests/command_path.rs`）；**硬拒绝名单与越界删在前台、后台、交互三条路上都拒，文件留着；根里的 `rm` / 本地脚本照常跑**（`host-command-hard-deny.test.ts`、`crates/prologue-host-tauri/tests/command_path.rs`）。

## 操作系统命令隔离与缺失时的选择（D-28）

Host 在握手时按本机实际启动结果报告隔离能力。前台、后台及交互进程由同一 Host 入口启动。沙箱内的进程默认可以读取和运行全盘普通文件，包括主目录下的工具和数据，无需 App 逐目录声明。写入限于授权工作区、每条命令自己的临时目录和 [`commandCaches`](../workspace/command.md)。已有的按次写授权、Git 诊断与检出、默认断网和 CONNECT 规则不变。普通命令能看到工作区及其上级的 `.git`，其中只可读 `HEAD`。

**凭据保护（D-59）。** 固定凭据和 Host 存储直接关系到密钥隔离和 Host 路径边界。命令目录和文件状态在启动时才确定，类型检查和构建检查无法代替运行时检查。Linux 从命令目录开始遍历，先检查根路径本身及其各段，防止从受保护目录内部开始就漏掉保护。落在硬敏感路径或 `.git` 内的挂载不能派出。命令能改工作区自己的 `node_modules`（装依赖、开发服务器的缓存，用户 2026-12-22 定），其他可写目录里的只读（防误改；命令把那棵树整个挪进来就不受这条限制，它本来也能改那里的其他文件），工作区本身就在 `node_modules` 里时也只读；`rm`、`rmdir`、`chmod` 的操作数可以是 `node_modules` 或其中的普通路径，`.git` 和受保护的名字照旧拒。其余相邻配置照常可读。

**App 自己的凭证由 App 点名。** App 在本机开服务时，它的凭证文件不在上面的固定名单里，命令读得到；本机端口一放开，命令就能拿它冒充用户。`commandPrivatePaths` 逐条命令返回这些文件或目录的绝对路径，按 Host 存储的规则保护：不能读、运行、改，也不能随上级目录挪走。Linux 只遮命令启动时已经存在的路径。原生 Host 没有这个选项，它也不放开本机端口。

**`node_modules` 里的受保护名字照旧受保护（macOS）。** 命令能把整个文件夹挪进来，名字在这里说明不了内容从哪来，所以不因为「包是公开的」就放行读写。代价是带 `key.pem`、`.npmrc` 这类文件的包：npm 跳过这些文件、照常装完；pnpm 建不出就整个失败，所以只在 `node_modules/.pnpm/` 里放行新建，不放行读、改、删（挪进来的文件夹里因此也能多出一个新的 `.env.local`；命令本来就能改项目脚本，这没有多给什么），装完后 `rm -rf node_modules` 会留下它们，要由用户自己删，重装不受影响；yarn 和 bun 装不上这类包。克隆整个文件夹是一次系统调用，沙箱看不见里面的名字，因此只许从命令本来就能写的目录克隆。Host 存储的上级目录，以及 `.cargo`、`.config`、`.config/git` 这几个目录本身，也不能被挪走、删除或克隆：里面的凭据靠两段名字认，离开原来的目录就认不出来。代价是命令删不掉项目自己的空 `.cargo`、`.config`。Linux 按挂载遮挡，跳过 `node_modules`，没有这一条。

探测失败不妨碍建 Runtime 和普通读写，但未获知情授权不得执行外部命令。App 展示风险并取得用户同意后，可在 Node Host 装配时提供 `sandboxUnavailable: "user-approved"`，运行中用 `setSandboxUnavailableConsent(approved)` 改；改动管之后派出的命令，撤回时还在跑的命令一并停下（撤回的授权停下它放行的事）。这一声明只在能力缺失时有意义，不会改变能力表，也不能满足 `require: ["sandbox"]` 或关闭已提供的隔离。启动失败不再次执行；唯一的例外是上面所说的 Linux 沙箱在命令开始前没建起来，那时命令确实没跑过，Host 换一份遮挡清单在沙箱里重新启动，绝不裸跑。

Node 与 Rust/Tauri 在同一平台使用相同规则。**macOS** 的 Seatbelt 在每次访问时对全盘路径匹配[硬敏感判据](../../kernel/context/ignore.md)，无需遍历。**Linux**（x64、arm64）通过 [Bubblewrap](https://manpages.debian.org/testing/bubblewrap/bwrap.1.en.html) 和 `scripts/linux-seccomp.c` 生成的过滤器隔离命令。根文件系统只读，`/dev`、`/proc`、`/run`、`/sys` 单独隔离。Host 先挂载命令目录，再按具体路径遮挡。

- **固定位置始终保护。** 每条命令启动前直接检查 Host 存储根和主目录下的 `.ssh`、`.aws`、`.config/gcloud`、`.azure`、`.gnupg`、`.vault-token`、`.terraform.d`、`.npmrc`、`.netrc`、`.pypirc`、`.pgpass`、`.git-credentials`、`.config/git/credentials`、`.cargo/credentials`、`.cargo/credentials.toml`。无需列出主目录。已存在的目录用空的只读 tmpfs 遮住，文件用只读的 `/dev/null` 遮住。`.ssh` 整目录受保护。
- **按名称匹配只在工作区和可写目录内生效。** 包括只读 Git 诊断的工作区、当次 `TMPDIR`、缓存和按次授权的可写目录。每条命令只遍历一次重叠部分，不跟随符号链接，跳过 `node_modules` 和已遮住的目录。真实 `.env`、私钥名等按现有判据处理，保留 `.env.example`、独立的 `.pub` 和公开证书（含 `cacert.pem`）。对工作区上级直接检查 `.git`，不遍历上级目录。
- **Linux 的范围限制。** 工作区和可写树以外，仅按名称命中的路径不会被遮住。例如另一个未扫描项目的 `.env` 和 `.git/config` 可能可读。跳过的子树和枚举后新出现的路径也没有自动的名称保护。固定位置不受遍历范围影响。这个差异只涉及沙箱进程，工作区文件接口仍逐次核验路径。

Linux 的按路径挂载方式与 [Claude Code 的 sandbox-runtime](https://github.com/anthropics/sandbox-runtime#readme) 和 [Codex CLI](https://developers.openai.com/codex/sandboxing) 使用的 Bubblewrap 机制相同。具体保护范围以上述规则为准。为保持网络隔离，Host 从 [`/proc/net/unix`](https://man7.org/linux/man-pages/man5/proc_pid_net.5.html) 在遍历完目录、启动 Bubblewrap 之前最后一刻取得已绑定的绝对路径，核实仍是套接字后遮挡，不遍历所在目录。获准联网时只挂入当次 CONNECT 中继。列出之后、Bubblewrap 挂载之前，别的程序可能关掉服务、删掉套接字文件，Bubblewrap 在只读根上建不出挂载点，命令一行未跑就退出。Node Host 让沙箱建好后、命令开始前先在 4 号描述符上报一声（`/bin/sh` 固定脚本随即 `exec` 成命令本身，不解释任何参数）；没报就退出说明命令从未开始，Host 重新列一遍再启动，最多五次，期间的启动器输出不交给调用方。五次都失败时报 `COMMAND_FAILED`，带上 Bubblewrap 的原话。原生 Host 目前还没有这一步。

验收时用 `pnpm exec vitest run packages/sdk/test/host-isolation-linux.test.ts packages/sdk/test/host-command-directories.live.test.ts packages/sdk/test/host-sandbox.live.test.ts packages/sdk/test/host-sandbox-socket-race.live.test.ts` 检查实际遍历过的目录、隔离命令能读到的内容和网络。用 `pnpm quality:rust` 核对原生 Host。真实 Bubblewrap 行为须在 Linux 验证。

探测实际执行并确认成功，缺少系统工具、内核能力或用户命名空间时照实报告缺失。当前只有 macOS 支持显式启用按次扩大至整个工作区外写入。Linux 仍可按次点名额外路径。缺失时，受信原生 App 可调用 `set_sandbox_unavailable_consent(app, approved)` 更新知情同意，规则与 Node 相同。每次新建原生 Host 默认未同意。WebView 无此授权写口，已安装的系统隔离不受影响。

前台、后台和交互在直系进程退出但同进程组仍运行时保留取消通路。取消或关闭时停止同组工作，未取消的后台子进程沿用 HP-23 的收尾宽限。已回收的主进程号不用于单独发信号。

### 本机端口（macOS，Node Host）

macOS 的隔离连本机端口一起关：命令起不了开发服务器，也跑不了会起本地服务的测试。App 用 `network.commandLocalPorts` 按授权根逐条回答开不开，默认不开。开了的命令能监听、能连本机任何端口，出不了本机。Linux 不需要：每条命令的回环本来就是它自己的。

- **问两次。** 审查前问一次，结果写进 `CommandDispatchContext.localPorts`；起进程前再问一次，已撤回就以 `COMMAND_DENIED` 不起。系统收不回已经给出去的端口，App 撤回时要按 `commandId` 自己取消那些带着 `localPorts` 的命令；前台命令要由 App 在请求里给出 `commandId` 才跟得住。取消结束整个进程组；命令自己脱离会话的后台程序（`setsid`、`detached`）不在组里，停不到，它带着的端口也收不回。
- **先用 `commandPrivatePaths` 点名 App 自己的本机凭证。**
- **等于放开本机上的一切服务**，没有口令的本地数据库、能再往外连的本机代理都在内；命令监听所有地址时，同一局域网也能连上。Seatbelt 写不出「只留某个端口不放」，也写不出「监听所有地址但只许本机连」（2026-12-22 实测），所以这两条是给 App 和用户的说明，不是可以调的选项。交互进程（stdio MCP、语言服务）不在内。
- **联网命令的中转认凭证。** 原来只靠「这个端口只有那一个子进程能连」。放开后别的命令也够得着它，所以每次中转带自己的随机凭证，放在子进程的代理环境变量里，没带的回 407。Git 会把用过的代理口令交给本人的凭据助手（钥匙串），Host 对这个地址清掉配置里的助手；命令自己用 `git -c credential.helper=…` 指定的不管。Tauri Host 不提供本机端口，它的中转没有凭证。

**挡不住的。** macOS 上，同一用户的进程能用 `sysctl(KERN_PROCARGS2)` 读到其他非系统程序的环境变量，Seatbelt 没有规则管得住它（2026-12-22 试过按名称、正则、整类拒绝）。沙箱里的命令因此可能读到本人终端里启动的程序所带的密钥，也读得到上面那份中转凭证；凭证挡得住误用和扫端口，挡不住存心去翻的程序。pnpm 不能克隆文件时用硬链接装包（常见于 Linux 的 ext4），原地改写这样的文件会连带改到它的缓存和其他项目的同一份。

### Windows 命令生命周期

原生 Job 只管理进程树。Node 与 Tauri 在收到缺失隔离的知情同意后从受信安装位置调用同一个程序，安装方式见 [Host 合同](../../../../../packages/sdk/src/host/README.md)。缺少命令所需的启动程序时不派出，Job 不提升系统隔离能力声明。应用的进程权限、单次审批、原有路径保护和取消机制仍然生效。
