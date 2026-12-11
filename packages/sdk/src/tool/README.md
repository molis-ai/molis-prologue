# tool

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/tool/`](../../../../docs/product/requirements/modules/tool.md)
> 进入队列：第 7 段

## 唯一职责

工具的形状和一次工具调用：目录登记、参数核对、过门后执行、观察回灌、并行调度、系统工具闭集。

参数核对只看 schema 声明了的：必填在不在、类型对不对。**没声明的键不拒，按白名单剥掉**：schema 列了 `properties` 且没把 `additionalProperties` 设成 `true` 或一份 schema，就只把声明了的键交给执行器（系统、App、插件、MCP 工具一视同仁；`board-wait` 的检查器参数同理）；没列 `properties` 或明说开放的，原样交。系统工具 schema 不带 `additionalProperties: false`。唯一拒的是改落点的键：落在工作区里的系统工具（`WORKSPACE_TOOL_NAMES`）没声明 `workspace` 却被点名时拒，不悄悄改落到这一跑自己的根上。

## 不拥有

工具拿不到无限 Host 能力。`execute` 回调不是安全门。写入类工具的真正写入发生在过门之后。

原问题等待、持久答案、独立Run输入事件与取消/重启的现役消费合同见 [AskUser](../../../../docs/slices/ask-user.md)。该合同不把UI或第二套等待状态搬入模块。

`board-wait` 的 `deadlineMinutes` 可省略。模型只在需要限时时传入分钟数。

`ask-user` 文本题的题干与答案默认不限长。可选的单题 `maxLength` 只约束这道题的答案。

## 可配与可换

同步子任务在关系提交后先收口原派出 Effect，再由执行器 afterDispatch 收取原结果；Host 许可不跨越子任务执行与人工等待。子 Run 仍拥有预算、审批和取消，无新阈值或权限。见[同步子任务等待合同](../../../../docs/slices/model-facing-gaps.md)。

- **槽（可换执行逻辑）：** `tool-executor`——工具**怎么**执行；`tool-source`——工具**从哪来**（**闭集里还没有**）。
  - **可用性：** `tool-executor` ✅ 已建（Runtime 级 + Run 级两处，Run 级优先）；`tool-source` 📋 已设计未建。**别读成「今天就能换」**——判据和整张表见 [AGENTS.md §3.7.1](../../../../AGENTS.md)。
- **可配（`config.<模块>`）：** `config.tool.observation`（默认 200 行 / 32KB；超了留开头一半、结尾一半，中间一行省略说明，全文进资源）、`config.tool.maxParallel`（同一轮只读且幂等的调用最多几个同时飞，默认 `DEFAULT_TOOL_LIMITS.maxParallel` 即 4；小于 1 或不是数按 1 并记 `tool-timeout-clamped`；设 1 即逐个跑）、`config.tool.maxTimeoutMs`（超时天花板，默认 180 秒）、`config.tool.quickTimeoutMs`（系统工具快的那一档，默认 30 秒，不高过天花板；这两档写坏了——不是数、不到 1、带小数——按缺省或取整并记 `tool-timeout-clamped`，不拒装配）、`config.tool.questionnaire`（`ask-user` 与问卷的上界，逐项覆写 `QUESTIONNAIRE_LIMITS`，夹到 `1..1 000 000`；只读 App / Runtime 层，场景包里写的这一项不生效）、`config.tool.deferToolSchemasBeyond`、`config.tool.surface`（界面动作一次打字 / 路径上限，默认 8192 / 1024，内置执行器在 `agent` 模块）。系统工具超时分两档：跑命令、`await-commands` / `await-subagents`、`invoke-skill` / `run-script`、抓网页 / 联网搜、出图 / 说话 / 听写、`surface-act`、列 / 读 MCP 资料跟天花板走，其余用快的那一档；等人的那一段都不计时。工具里自带时限的那几样不比这次调用自己的期限活得久（减一点余量）：`run-command` 交给 Host 的命令时限就是它（命令跑过它时交回 `timed-out` 的回执），`await-commands` / `await-subagents` 等到它就照常交回「还在跑」，再调一次接着等；都不报工具超时。任何一条登记的超时高过天花板就按天花板登记，记一条开发期诊断（`ledgerFailures` 的 `tool-timeout-clamped`），不拒（113-7 `T-01`）。工具名单与绑定支持三级：Runtime 全局目录、Session 级场景包与临时动态工具（`sessions.create({ pack, tools })` / `sessions.open(ref, { pack, tools })`），以及 Run 级临时动态工具覆盖与收窄名单（`startAgentRun({ tools, agent: { toolNames } })`）——动态工具按规范名确定性排序以保持入模工具面稳定，不污染全局目录或包注册表，仍走同一条 `ToolInvoker` / `HookBus` / `EffectChain` 笼子。
- **不可配（硬边界）：** `SYSTEM_TOOL_NAMES` 系统工具闭集——插件不能移除；`dispatch-subagent` 的 `tools` 可省（省略就承接这一跑授权的全部，点名只收窄，永不比这一跑宽），`network` 只能关；`cacheSafeFork: true` 只留只看不动的 `read` 工具（其余与会改状态的那几样滤掉）、`mode: "plan"`（即 `read-only`）、`sandbox: "read-only"`，出网跟这一跑。

### 种类与过门（2026-11-29，五档）

- 登记的 `effectKind` 是五档之一：`read | local_write | exec | external_send | destructive`（旧名字登记时按 `effectKindOf` 读成新档）。闭集按真实副作用定级：读文件 / 搜索 / 抓网页 / 联网搜 / 转写 / 停命令 / 等待 / 看界面、提问（`ask-user`）、编排壳（`dispatch-subagent` / `run-script` / `invoke-skill` / `hand-off` / `steer-subagent`）、建会话 / 分叉、任务图那几样、离开计划都是 `read`；写文件、改文件、发消息给别的会话、归档、注入是 `local_write`；`surface-act` 登记为 `external_send`（真正的种类由界面那一侧按动作定：动手是 `external_send`、只看不碰是 `read`、下载是 `local_write`、收不回的是 `destructive`）；跑命令、`start-command`、`command-input` 是 `exec`；`generate-image`、`speak` 仍是 `external_send`；MCP 工具一律 `external_send`。
- `read` 那一档不造 Effect：显式拒绝与 App 的数据作用域钩子照样拦得住，开跑前复核这一跑还在不在（`recheckInput`，没给就不复核），提问停表等回答、派活在超时之外收结果。编排壳零外层弹窗，壳里每一步真正动手的叶子各自从调用器进来、各过一次门。只有同参同果的只读（`read` 且 `idempotent: true`）才同时飞（流里提前开跑、流后并发段）、才算「再调一次就拿得回」。
- `ToolRegistration.subjectOf?(args)` 取代旧的 `gate: "broker" | "owner"`、`ToolRunner.ownedTools` 与 `asksUser`：带它的登记由副作用的主人（工作区、界面）把这一笔送进链，调用器只递加严、归属和等人的办法；钩子看到的地板是 `subjectOf(args)` 认出来的那条路径 / 那条命令的结论。闭集里的 `write` / `edit` / `run-command` / `start-command` / `command-input` / `surface-act` 带它，但**只有这一跑的工具真由内置执行器去做时**装配根才保留它；App 自带执行器或公开的 `createToolInvoker()` 那一侧调用器拿到的是去掉 `subjectOf` 的登记（`gatedByBroker`），门留在调用器这一层按工具名过——换执行器换的是怎么执行，不是要不要过门。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/catalog.ts` — **一本 2 态 `ToolRegistry`（`active | disabled`）**。登记项以稳定的 `name` 为身份，**没有版本号、没有形状指纹锁、没有永久墓碑**：同名改形状直接 `update`（热重载），`unregister()` 拿掉登记、名字随即空出来可以重新登记（重装）。持久授权按工具名认，热重载或多一个可选参数不让它作废。盖系统工具的名字只许比原来更严（`forbidsSystemShadow`）；**插件和场景包贡献的工具干脆占不走系统工具的名字**（清单 / 包校验就拒），免得系统工具的调用被一份贡献的执行器接走。一次 Run 只看得见自己会话包里的、和不属于任何包的目录登记（`createToolInvoker({ visible })`），别的会话的包贡献的同名登记答不了这一跑的调用；自己会话包里的登记钉在绑包那一刻那一份（`pinFrozenToolCatalog`），和这条会话的执行器出自同一份声明。幂等只有一个开关 `idempotent?: boolean`：`true` 按参数回放；不给就按钥匙回放——调用方的 `idempotencyKey`，没给就是这次工具调用的编号（这一跑 + 模型调用编号 + 工具调用编号；少了哪一样就没有钥匙，每次都是新的一笔——一次 Run 之外建的调用器因此从不推钥匙）。非幂等的调用只把叫到执行器之后的终态记成回执，被拒、被取消、还在等人的不回放。
- `core/concurrency.ts` — **同一轮哪些调用可以同时飞**（113-7 `T-04` / `D-63`）。`runsConcurrently(registration)`：只读且幂等（`read` + `idempotent: true`）的可以，其余一律是屏障（写、命令、要问人的、提问、派活；认不出的名字也算屏障）。Agent 循环（流里提前开跑与流后补跑，`agent/core/loop-concurrency.ts`）和 `invokeAll` 共用这一份；池宽 `toolPoolWidth(config.tool.maxParallel)`。`invokeAll` 按段跑：并发段最多池宽个同飞，屏障独占、按原序；结果按请求顺序交回；一条普通失败只是那一条的失败观察（不再报 `TOOL_PARALLEL_LIMIT`、不再发 `TOOL_NOT_DISPATCHED`），一笔结果未知（`EFFECT_RECONCILE_REQUIRED`）之后不再开新的屏障（底线 #3）——读（`read`）抛这个码不算，照普通失败处理；改这一跑自己状态的只读（`update-todo`、`sleep`）不标幂等、不同飞；透传 `signal` / `onAwaiting*`，取消之后不再开新的、在飞的只读结果丢掉并说明。`intoWaves`（按 `lockOn` 切锁波）仍公开给自己排批的 App，内置调度不按它排。
- 对账只认调用器核实的写：效果账上，这笔写已派出且结果仍然未知。单凭执行器返回的错误码无法证明写过。纯读报 `EFFECT_RECONCILE_REQUIRED` 时，模型收到失败观察，同批后续调用照常执行。脚本和有限配方传递内层写的核实结果，内层步骤或外层编排先超时，都保留此前成功步骤的脱敏回执。外层到期时同时通知正在执行的步骤，核实那笔写的派出状态；未返回的执行器不能拖住对账。
- `core/head-tail.ts` — **头 + 尾截断**（113-7 `T-05`）。`clipHeadTail(text, { maxLines, maxUnits, unit })`：开头 `ceil(maxLines/2)` 行、结尾 `floor(maxLines/2)` 行；单位（UTF-8 字节或 JS 字符）开头最多一半、结尾最多一半，一头用不完让给另一头；切口不劈开一个字。省略那一行 `…(N lines, M bytes omitted)…`（按字计为 `characters`，单数不加 s）。观察（`invoke.ts`）与 `run-script` 的结果（`code-mode.ts`，超 `maxResultChars` 不再抛 `CODE_MODE_RESULT_TOO_LARGE`，`CodeRun.resultTruncated`）共用。
- `read-image` 从授权根读取 PNG、JPEG 或 WebP。Host 将文件暂存为资源，`ToolRunner` 可用 `{ text, imageRef }` 交付这张已发布的图片。工具事件保留文字，Agent 在构造下一轮请求时绑定图片引用。见[工作区图片合同](../../../../docs/product/requirements/modules/workspace/root.md)。
- `core/invoke.ts` 的窗口图：按头几个字节认 PNG / JPEG / WebP（`windowPictureMediaType`），类型交给 Host 暂存并原样带到模型消息 `image.mediaType`；认不出或超过单图上限（4 000 000 字节，L5）不停这一轮，观察第一行明说图没发、为什么，这一步只交字。截图暂存期间关闭调用器或取消当次调用，Host 销毁这次暂存，资源库已发布字节数保持原值。已完成的写操作仍返回内联文字回执。
- `core/deferral.ts` — **工具按需带 schema**。一份登记进模型时带着完整 JSON Schema，一条几百 token，接三四台 MCP 就有上百条而一轮里真会用的通常两三个。延后的**不是「不存在」**：名字和那一句话照样进，省掉的只有形状。`find-tools` **按得分排**：查询的每个词各自打分（名字正好是它 › 名字里有它 › 说明里有它），一个词都没命中的不回。**闭集不延后**（硬边界，不看配置），搜索入口自己也永远带着形状。**默认关着**，由 `config.tool.deferToolSchemasBeyond` 打开。没有「取过才准调」那道闩——那要一本跨不过重启和分支的账。

## 旧实现做过什么（行为参考）

下面是 `tool` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **工具长什么样。** manifest：id、版本、输入输出 schema、副作用级别（safe_read / mutating_local / mutating_external / user_visible_effect）、超时、并行还是串行、需要哪些能力。attachment 把进程里的实现挂到登记上。
- **一次调用。** prepared → 可能 awaiting-approval → authorized → dispatching → observing → 终态，和 effect 成对，输入有哈希。broker 按策略评 allow / ask / deny 再往下派。
- **一波工具怎么排。** tool-wave / schedule 并行或串行，带锁键。completion-order 记谁先完成。sibling-cancel：一个失败要不要取消兄弟。
- **内置那几把。** ask-user、read-file、search-files、write-file、run-command、web-fetch。都是登记 + 实现挂接，**写文件和跑命令仍走 Host 的补丁/进程口，不在 JS 里直接 syscall**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 命令回执消费

ToolCallRequest 与 ToolRunner 可传递可选 callId，关联本轮工具结果；它和 `modelCallId` 一起是非幂等工具默认的回放钥匙（见上），从不授予权限。执行器替换语义不变。
