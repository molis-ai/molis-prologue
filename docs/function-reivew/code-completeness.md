# 现役代码完整度

对照源码、测试和队列勾选。不看「主线是不是绿了」，看代码本身做到哪一层。

现役 SDK 大约 3.5 万行 TypeScript、0.46 万行 Rust、2.7 万行测试（1359 条）。四个模块仍是空 README：`data-source`、`plugin`、`scenario-pack`、`ui-control`。编排里没有心跳、队列、harness、隔离评审的源文件。这些和队列里还没勾的段是对齐的。

## 代码实际分三层，队列几乎都叫完成

**1. 接到真实 I/O 的（完整度高）**

Host（Node 全套 + Tauri 命令层：握手、钥匙串、存储、网络闸、工作区读、补丁、命令）、Model 两条协议、Session 落盘加密、Agent 循环、副作用链、Tool 读/写/改/命令、Context 打包、Resource 吸入发布、Function、AppData。这些有真实磁盘、真实进程或 MiniMax 证据，和队列 `[x]` 匹配。

**2. 领域状态机完整、进了装配根，但库在进程内存里（文档标完成，完整度是逻辑层）**

Goal、TaskBoard、投递、Character、Memory、Artifact、Source 索引、钩子总线、MCP 注册表。规则是真的（非法图整张为零、Goal 绿了也不算验收、投递终态后迟到只记录），测试很多是纯函数和内存表，再加一条工作台接线。

对照代码：

- Memory / Goal / TaskBoard 是内存 `Map`。记忆队列自己也写了还没落盘。
- TaskBoard 只有进图和改节点状态，没有调度器去跑节点上的 Agent。图不会自己干活。
- MCP 的 stdio / HTTP 只是类型，传输要 App 注入握手，没有真实 MCP 进程。连接项标未完成是对的；调用项标完成只覆盖「提案进同一条门」。
- Source 有网页种类，摄入实现走授权根读文件；公开网页没做。
- 钩子只有进程内回调，事件点是工具前/后/失败和会话起停，没有命令型或 HTTP 钩子，也没有压缩前/后、用户提交提示那些点。

**3. 名字在、执行器没有（闭集比执行面宽）**

系统工具名单里有抓网页、有界脚本、离开计划，执行器里没有对应分支，落到「不可用」。转向、任务图吸入计划、浏览器/桌面控制不在名单或没有执行器。这和「未装配显示不可用」一致，但闭集「能被模型点名且有人干活」并不完整。

## 按模块对照进度

| 模块 | 队列 | 代码 | 公允完整度 |
|---|---|---|---|
| host | 完成 | Node 实做 + Rust 约 2.8k 行 | 高。JS 对 Tauri 窗口握手仍未完成 |
| composition / runtime / kernel | 几乎完成 | 装配根把各域接起来 | 高 |
| session / model / agent / tool / workspace / effect-policy / context / resource | 完成 | 有状态机也有 I/O | 高，若干跨重启和应有档未做 |
| function / app-data | 完成 | 有实现，干净包能起 | 高 |
| skill / hooks / subagent | 完成 | 有实现并进闭集 | 中高。Skill 无 git 导入；钩子无外部命令 |
| mcp | 连接未完成、调用完成 | 注册表 + 注入握手 | 中。没有自带传输 |
| orchestration Goal / Board | 完成 | 内存图和承诺 | 中。不调度执行 |
| memory / artifact / delivery / character / source | 完成 | 内存库 + 部分接线 | 中。Source 无网页；Memory 不落盘 |
| data-source / plugin / scenario-pack / ui-control | 未开始 | 零 TypeScript | 空，和队列一致 |
| heartbeat / queue / harness / 隔离评审 | 未开始 | 无文件 | 空，和队列一致 |

## 进度文档高估了什么

1. 把「状态机 + 接到 Runtime 上的字段」写成产品完成。工作台完成证据是人调用 Goal / 图 / 投递 API 走完一条，不是 Agent 按任务图自己跑完一个项目。
2. Host 完整度是 Node 真加上 Tauri 命令层，不是桌面 App 全链路。写入和命令在 Node 上是真进程真磁盘；Rust 侧有 mutation，但 JS 还没对窗口握过手。
3. 测试行数不能当实现行数。大约 1.1 万行测试对 1.8 万行实现，比例健康；其中不少是内存表的合同测试，证明规则，不证明落盘或真 MCP。
4. 公开入口导出了大量「自己 new 一个注册表」。这对测试方便，也说明不少能力的完成是可单独造出来的域对象，不一定经过一次真实 Run。

## 进度文档没撒谎的地方

- 空模块没有标完成。
- MCP 连接、Runtime 对 Tauri 窗口握手留了未完成。
- 分册里标应有、以后的（完整 OS 隔离、写前扫密钥、有界脚本、网页抓取、用量对方报数）多数写在备注里，没假装做完。
- 没把 Archive 三十多万行改名充数。这是另一套薄实现。

## 结论

代码完整度：编码 Runtime 内核完整，工作台 / Skill / 函数等域模型完整，大约四分之一产品面还是空的。

若一百分是「旧版能力矩阵里仍要具备的功能，在真实 Host 上按完成门全部成立」：现在大约五十五到六十五。Host / Model / Session / Agent / Effect / Workspace / Tool 能到八十；Goal / Memory / MCP / Source 大约四十到六十；DataSource / Plugin / 后台 / 桌面控制接近零。

队列作为「做了哪些状态机」基本可信；作为「每一项都达到分册可用定义里的真实 Host、跨重启、闭集可执行」不可信。差距主要在：内存库当完成、闭集有名无执行器、传输和桌面全链路还没接上。


## 一次横向梳理：插件层是这次查出问题最多的地方

对照的是 AGENTS.md §3.7 的四层（硬边界 / 插件 / App 可配 / 终端用户可调）。查法是**先写一条会失败的测试，再改**。

**槽的状态是报给人看的，不是拿来判的。** 十个槽里有五个（`guardrail`、`context-compaction`、`collaboration`、`hook-transport`、`document-parser`）直接读 `slots[x].impl`，从不看解析出来的状态。后果正是这一册自己写下的那句话——「只报状态不拦调用的话，`disabled` 就是一句谎话」：App 明确关掉一槽，回执照实报「已关闭」，那段逻辑照跑。`unavailable` 同理，一槽声称要某个 Host 能力、那能力不在，它的实现照样跑。已加 `slotImpl`，所有消费点改走它。

**退到回退时跑的是主实现。** 一槽退到 `fallback`，回执报的是回退的名字和版本，而代码读的仍是主实现的 `impl`——「挂着回退的牌子跑主实现」，事后按回执追根本追不到真正跑的那一段。同一个 `slotImpl` 一起修掉。

**`host` 是个假开关。** Host 由 `createRuntime({ host })` 传入，槽里那一行是装配根硬填的。但 App 写 `slots: { host: { disabled: true } }` 时，回执照实报「已关闭」，而每一次读盘、每一次出网仍然走那个 Host。已列进 `ASSEMBLED_ONLY_SLOTS`：类型上没有位子（编译期就红），运行期也当场拒。

**两处 README 和代码不符。** `resource/` 说「槽：无」，实际拥有 `document-parser`（合同就在它自己的 `core/parse.ts`）；`agent/` 只认领了 `agent-loop`，漏了 `guardrail`。两条都补上了。

钉子：`slot-wiring.test.ts`——① 要跑哪一份实现只能问 `slotImpl`（声明表那一段除外，那时还没有状态可问）；② 闭集里每个槽都得有一个模块 README 认领。

## 顺带查出来的两处「同一个码盖住两种处境」

**二进制文件报的是 `WORKSPACE_READ_FAILED`。** 而 `WORKSPACE_NOT_TEXT` 注册着从没被抛过。这两件事调用方该做的完全不同：前者换个工具就行（按资源吸入、走 `read-image`），后者是真出了事（权限、坏盘、路径不对）。Node 与 Tauri 两个 Host 都改了。

顺着这一条往下查，又翻出两件更糟的：

- **Node 侧根本不报错，它把坏字节悄悄换掉。** 只判空字节的话，一段 Latin-1、或者一个被截断的多字节序列都漏得过去，然后 `buf.toString("utf8")` 把每个坏字节换成 U+FFFD 若无其事地交出去——**改坏的字节没法被发现**，模型照着一份被悄悄改过的内容去改文件。这句话本来就写在同一个文件里按字节读那一段的注释上，按文本读那一段当时没照做。Tauri 侧会报错，但报的是 `WORKSPACE_READ_FAILED`——同一个 Host 里，空字节和解不开的字节给了两个答案。
- **两道判据缺一不可。** 空字节**是合法的 UTF-8**，所以只靠解码判会让带空字节的文件被当成文本交出去；而解码失败挡的是另一头，那些文件里没有空字节。两个 Host 现在都是两道判据、同一个码。

**对一个已终态的 Run 下指令，报的是 `AGENT_CONTROL_INVALID`。** 和「你说的话不对」（空转向、太长）共用一个码。已分开：终态那一档用 `RUN_NOT_RUNNING`——它本来就是为这一档注册的，注释里还写着「留给第 9 段」，而第 9 段早已交付。

钉子：`error-codes.test.ts`——每个注册的码要么真的有人抛，要么写明「声明早于实现」并指到具体是哪一段。现在只剩 `MEMORY_SCOPE_DENIED` 一条挂着（第 20 段）。

## 这次没查出问题的几项

完成标记两个方向都对得上：没有「标 `[x]` 但目标包是空的」，也没有「标 `[ ]` 但功能已经在了」。`ResolvedConfig` 的叶子键全部有人读。六个有副作用的 Host 方法全部在 `effects.dispatch` 里面。域代码不碰 `node:fs`、不直取系统时钟与随机源；公开入口没把 `node:` 带进 WebView 包。175 个值导出没有一个是死的。

## 还没动的两处

**`WORKSPACE_READ_FAILED` 仍然盖着四种处境**：是目录、超过 64KB、不是常规文件、字节读的偏移不合法。其中前两种按 `modules/workspace/root.md` 的说法和「二进制」是同一类——「二进制或过大走资源引用，或明确不支持」：调用方该换一条路走（目录去 `list`、过大去取行窗或按字节读），而不是把它当故障。这次只把已经注册、却从没被抛过的那一个（`WORKSPACE_NOT_TEXT`）用起来了；再分出「是目录」「过大」两个码是往公开错误面上加东西，留给下一次动这一册时一起定。眼下的实际影响有限：消息文本会原样到模型手里，能读懂该怎么做，错的只是那个码。



`composition/core/runtime.ts` 3522 行，`createRuntime` 本身 2010 行，其中 `startAgentRun` 一个方法 543 行。它是装配根，接线本来就该落在这儿（§3.6），而且里面按「一、二、三、四」分了段、每段都有说明；已经抽出去的有 `resolveAssemblyPhase`、`subagentDispatcher`、`sessionControlSurface`、`skillInvoker`。这次只合并了一处真重复：挂附件的血缘核对闭包原来写了两遍，而它的注释明写「固定串意味着消息正文里写上同一串就能把图片替到那里去」——两份各写一遍的东西，改一处忘一处时不会有任何提示，而这一处忘了是个安全洞。
