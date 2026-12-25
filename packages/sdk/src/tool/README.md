# tool

`ask-user` 仅在明确声明 `purpose: "information"` 时允许派出方补充信息。直属子任务的模型声明要求区分补事实和本人决定。选择 `person` 或没有标明用途的提问仍归本人，审批与选择授权对象沿用原通道。

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/tool/`](../../../../docs/product/requirements/modules/tool.md)
> 进入队列：第 7 段

## 唯一职责

工具的形状和一次工具调用：目录登记、参数核对、过门后执行、观察回灌、并行调度、系统工具闭集。

参数核对只看 schema 声明了的：必填在不在、类型对不对。**没声明的键不拒，按白名单剥掉**：schema 列了 `properties` 且没把 `additionalProperties` 设成 `true` 或一份 schema，就只把声明了的键交给执行器（系统、App、插件、MCP 工具一视同仁；`board-wait` 的检查器参数同理）；没列 `properties` 或明说开放的，原样交。系统工具 schema 不带 `additionalProperties: false`。唯一拒的是改落点的键：落在工作区里的系统工具（`WORKSPACE_TOOL_NAMES`）没声明 `workspace` 却被点名时拒，不悄悄改落到这一跑自己的根上。

## 不拥有

工具拿不到无限 Host 能力。`execute` 回调不是安全门。写入类工具的真正写入发生在过门之后。

原问题等待、持久答案、独立 Run 输入事件与取消/重启的消费合同见 [`effect-policy/README.md`](../effect-policy/README.md) 与 [等人](../../../../docs/product/requirements/kernel/effect-policy/pending.md)。该合同不把 UI 或第二套等待状态搬入模块；工具执行期限不吞掉用户回答时间。注意：`ask-user` 的 `refKinds` 声明随 Runtime 配置冻进 schema，而场景包覆盖在调用期复核。

`board-wait` 的 `deadlineMinutes` 可省略。模型只在需要限时时传入分钟数。

`ask-user` 文本题的题干与答案默认不限长。可选的单题 `maxLength` 只约束这道题的答案。

## 可配与可换

同步子任务在关系提交后先收口原派出 Effect，再由执行器 `afterDispatch` 收取原结果；Host 许可不跨越子任务执行与人工等待。子 Run 仍拥有预算、审批和取消，无新阈值或权限。

- **槽（可换执行逻辑）：** `tool-executor`——工具**怎么**执行（Runtime 级默认 + `startAgentRun({ runTool })` 按次覆盖）。
  - **可用性：** `tool-executor` ✅ 已建（`slots["tool-executor"].impl` 收一份 `ToolRunner`）。完整槽位状态表见 [architecture.md §16.2](../../../../docs/product/architecture.md#162-插件槽形态与当前落地状态)。
- `fetch-page` 与资料网页摄入只用 Host 的 web 通道发送无凭据 GET，超时沿本次工具期限，取消关闭请求，异步准备时立即停止等待，迟到的句柄由 Host 回收，不会发出请求。失败状态、206 局部响应和无法作为文本读取的页面不会变成观察正文或资料版本。`config.tool.observation` 控制预览，超出时沿资源池容量保存全文。超出两者明确失败。`runtime.ingestWebPage` 复用该通道，使用资料切块约定。
- **可配（`config.<模块>`）：** `config.tool.observation`（默认 200 行 / 32KB；超了留开头一半、结尾一半，中间一行省略说明，全文进资源）、`config.tool.maxParallel`（同一轮可并发的读调用最多几个同时飞，默认 `DEFAULT_TOOL_LIMITS.maxParallel` 即 4；小于 1 或不是数按 1 并记 `tool-timeout-clamped`；设 1 即逐个跑）、`config.tool.maxTimeoutMs`（超时天花板，默认不设业务截止）、`config.tool.quickTimeoutMs`（系统工具快的那一档，默认跟随长档，不高过天花板；这两档写坏了——不是数、不到 1、带小数——按缺省或取整并记 `tool-timeout-clamped`，不拒装配）、`config.tool.questionnaire`（`ask-user` 与问卷的上界，逐项覆写 `QUESTIONNAIRE_LIMITS`，按正整数生效，不夹到预设上限；只读 App / Runtime 层，场景包里写的这一项不生效）、`config.tool.deferToolSchemasBeyond`、`config.tool.surface`（界面动作一次打字 / 路径上限，默认不额外限制，内置执行器在 `agent` 模块）。系统工具超时分两档：跑命令、`await-commands` / `await-subagents`、`invoke-skill` / `run-script`、抓网页 / 联网搜、出图 / 说话 / 听写、`surface-act`、列 / 读 MCP 资料跟天花板走，其余用快的那一档；等人的那一段都不计时。工具里自带时限的那几样不比这次调用自己的期限活得久（减一点余量）：`run-command` 交给 Host 的命令时限就是它（命令跑过它时交回 `timed-out` 的回执），`await-commands` / `await-subagents` 等到它就照常交回「还在跑」，再调一次接着等；都不报工具超时。任何一条登记的超时高过天花板就按天花板登记，记一条开发期诊断（`ledgerFailures` 的 `tool-timeout-clamped`），不拒（113-7 `T-01`）。工具名单与绑定支持三级：Runtime 全局目录、Session 级场景包与临时动态工具（`sessions.create({ pack, tools })` / `sessions.open(ref, { pack, tools })`），以及 Run 级临时动态工具覆盖与收窄名单（`startAgentRun({ tools, agent: { toolNames } })`）——动态工具按规范名确定性排序以保持入模工具面稳定，不污染全局目录或包注册表，仍走同一条 `ToolInvoker` / `HookBus` / `EffectChain` 笼子。
- **不可配（硬边界）：** `SYSTEM_TOOL_NAMES` 系统工具闭集——插件不能移除；`dispatch-subagent` 的 `tools` 可省（省略就承接这一跑授权的全部，点名只收窄，永不比这一跑宽），`network` 只能关；`cacheSafeFork: true` 只留只看不动的 `read` 工具（其余与会改状态的那几样滤掉）、`mode: "plan"`（即 `read-only`）、`sandbox: "read-only"`，出网跟这一跑。

### 种类与过门（2026-11-29，五档）

- 登记的 `effectKind` 是五档之一：`read | local_write | exec | external_send | destructive`（旧名字登记时按 `effectKindOf` 读成新档）。闭集按真实副作用定级：读文件 / 搜索 / 抓网页 / 联网搜 / 转写 / 停命令 / 等待 / 看界面、提问（`ask-user`）、编排壳（`dispatch-subagent` / `run-script` / `invoke-skill` / `hand-off` / `steer-subagent`）、建会话 / 分叉、任务图那几样、离开计划都是 `read`；写文件、改文件、发消息给别的会话、归档、注入是 `local_write`；`surface-act` 登记为 `external_send`（真正的种类由界面那一侧按动作定：动手是 `external_send`、只看不碰是 `read`、下载是 `local_write`、收不回的是 `destructive`）；跑命令、`start-command`、`command-input` 是 `exec`；`generate-image`、`speak` 仍是 `external_send`；MCP 工具一律 `external_send`。
- `read` 那一档不造 Effect：显式拒绝与 App 的数据作用域钩子照样拦得住，开跑前复核这一跑还在不在（`recheckInput`，没给就不复核），提问停表等回答、派活在超时之外收结果。编排壳零外层弹窗，壳里每一步真正动手的叶子各自从调用器进来、各过一次门。只有成功的幂等读（`read` 且 `idempotent: true`）才标记为可重新读取。仅声明 `concurrentRead` 的读每次正常执行，微压缩保留原观察。
- `ToolRegistration.subjectOf?(args)` 取代旧的 `gate: "broker" | "owner"`、`ToolRunner.ownedTools` 与 `asksUser`：带它的登记由副作用的主人（工作区、界面）把这一笔送进链，调用器只递加严、归属和等人的办法；钩子看到的地板是 `subjectOf(args)` 认出来的那条路径 / 那条命令的结论。闭集里的 `write` / `edit` / `run-command` / `start-command` / `command-input` / `surface-act` 带它，但**只有这一跑的工具真由内置执行器去做时**装配根才保留它；App 自带执行器或公开的 `createToolInvoker()` 那一侧调用器拿到的是去掉 `subjectOf` 的登记（`gatedByBroker`），门留在调用器这一层按工具名过——换执行器换的是怎么执行，不是要不要过门。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/catalog.ts` — **一本 2 态 `ToolRegistry`（`active | disabled`）**。登记项以稳定的 `name` 为身份，**没有版本号、没有形状指纹锁、没有永久墓碑**：同名改形状直接 `update`（热重载），`unregister()` 拿掉登记、名字随即空出来可以重新登记（重装）。持久授权按工具名认，热重载或多一个可选参数不让它作废。盖系统工具的名字只许比原来更严（`forbidsSystemShadow`）；**插件和场景包贡献的工具干脆占不走系统工具的名字**（清单 / 包校验就拒），免得系统工具的调用被一份贡献的执行器接走。一次 Run 只看得见自己会话包里的、和不属于任何包的目录登记（`createToolInvoker({ visible })`），别的会话的包贡献的同名登记答不了这一跑的调用；自己会话包里的登记钉在绑包那一刻那一份（`pinFrozenToolCatalog`），和这条会话的执行器出自同一份声明。副作用链的回放由 `idempotent?: boolean` 决定。`true` 按参数回放；不给就按钥匙回放——调用方的 `idempotencyKey`，没给就是这次工具调用的编号（这一跑 + 模型调用编号 + 工具调用编号；少了哪一样就没有钥匙，每次都是新的一笔——一次 Run 之外建的调用器因此从不推钥匙）。非幂等的调用只把叫到执行器之后的终态记成回执，被拒、被取消、还在等人的不回放。
- `core/concurrency.ts` 的 `runsConcurrently` 同时供 Agent 和 `runtime.createToolInvoker().invokeAll` 使用。`ToolRegistration.concurrentRead` 可为布尔值或按参数判断的同步纯函数。函数收到剥离未声明字段后的参数深拷贝，每次调用至多判断一次，复制或判断失败时串行。仅读调用可并发，未声明时沿用 `idempotent: true` 的默认并发行为。连续可并发的读按 `config.tool.maxParallel` 执行，结果按请求顺序交回。写入、命令、提问、派活和未知工具等按原序独占。普通失败各自返回观察，取消后不启动新调用，结果未知的写入进入对账。
- 对账只认调用器核实的写：效果账上，这笔写已派出且结果仍然未知。单凭执行器返回的错误码无法证明写过。纯读报 `EFFECT_RECONCILE_REQUIRED` 时，模型收到失败观察，同批后续调用照常执行。脚本和有限配方传递内层写的核实结果，内层步骤或外层编排先超时，都保留此前成功步骤的脱敏回执。外层到期时同时通知正在执行的步骤，核实那笔写的派出状态；未返回的执行器不能拖住对账。
- `core/head-tail.ts` — **头 + 尾截断**（113-7 `T-05`）。`clipHeadTail(text, { maxLines, maxUnits, unit })`：开头 `ceil(maxLines/2)` 行、结尾 `floor(maxLines/2)` 行；单位（UTF-8 字节或 JS 字符）开头最多一半、结尾最多一半，一头用不完让给另一头；切口不劈开一个字。省略那一行 `…(N lines, M bytes omitted)…`（按字计为 `characters`，单数不加 s）。观察（`invoke.ts`）与 `run-script` 的结果（`code-mode.ts`，超 `maxResultChars` 不再抛 `CODE_MODE_RESULT_TOO_LARGE`，`CodeRun.resultTruncated`）共用。
- `read-image` 从授权根读取 PNG、JPEG 或 WebP。Host 将文件暂存为资源，`ToolRunner` 可用 `{ text, imageRef }` 交付这张已发布的图片。工具事件保留文字，Agent 在构造下一轮请求时绑定图片引用。见[工作区图片合同](../../../../docs/product/requirements/modules/workspace/root.md)。
- `core/invoke.ts` 的窗口图：按头几个字节认 PNG / JPEG / WebP（`windowPictureMediaType`），类型交给 Host 暂存并原样带到模型消息 `image.mediaType`；认不出或超过 `config.tool.maxImageBytes`（可选，App 优先于场景包，`Infinity` 取消额外上限，仍受实际资源容量约束）不停这一轮，观察第一行明说图没发、为什么，这一步只交字。截图暂存期间关闭调用器或取消当次调用，Host 销毁这次暂存，资源库已发布字节数保持原值。已完成的写操作仍返回内联文字回执。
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

工具到期同步通知取消，监听可以异步收尾。最多再等一次当前登记期限，外层超时会更早结束这段等待。等待结束不替 Host 断言结果，按原 Effect 对账。

**结果晚到，Runtime 自己记账。** 执行器不等了、但还会知道那一笔结果的，把 `lateOutcome(promise)` 交出来（什么时候交都行，只要还没收尾），回 `happened` / `not-happened` / `unknown`。那一笔从「结果不明」按它收口：做成了的带 Host 原来那张回执。一交出来，那一笔就按「还不知道」记，不管执行器接着抛什么错、或被叫停后返回什么话。**只认明确交出来的**：过了期限才返回一段文字、或停下之后抛错，都说明不了做没做成，仍留给人核对；人已经定了的以人为准。只管调用器自己准备的那一笔，带 `gate` 的由主人收口。MCP 按协议在取消之后不再理会迟到的答复，这一类仍要人核对。

调用器关停或信号取消后禁止首次开始调用，包括已通过审批、仍在等待 Host 许可的调用。

### 固定与按需声明

`config.tool.pinnedToolNames` 固定可见形状，不授予权限。`deferToolSchemasBeyond` 打开后同一份注册为名册、查找、校验和执行供数。确认端点支持后可开启 `deferLoading` 对接协议原生按需声明，默认沿用通用声明。搜索结果携带受控名称，执行仍必须经过 ToolInvoker。

`apply_patch` 使用 [Patch 的 files 与 edits 合同](../../../../docs/product/requirements/modules/workspace/patch.md)。批次在读写屏障上独占。每个文件的路径由工作区逐项送入原有副作用链。

大结果进入 Resource 前按已配置的水位检查有无到期内存可收。已执行写操作的正文保存超额、附图容量不足或暂存失败由 `storageError` 表达，保留头尾与幂等结果。

`read-resource` 和 `grep-resource` 在已有调用器里按只读工具求值。仅工具长文本有本次授权下的来源，查找结果中的工具形状不可旁路重取。两者均不要求启动工作区，原结果有工作区绑定时须仍有该授权。

工具观察允许内部执行器附带独立低信任正文，仍过同一门。事件仍按工具观察预算截取，模型上下文由 Agent 按窗口处理。

写后检查由 Agent 在写入确认后通过应用回调解析，动态工具和普通工具的声明、调用均不再携带 `afterWriteCheck`。普通工具不能获得写后检查身份。

### 问卷声明

`config.tool.allowModelTextLimit` 默认 `true`，App 选 `false` 可关闭模型指定的文本长度。该选项只影响模型的 `ask-user`。场景包不能替换 Runtime 的引用种类，题型采用合并后的配置。模型和执行器看到同一次运行的题型、文本约束和引用种类，选择、填写、引用选择器和候选权限属于 App。见 [Pending](../../../../docs/product/requirements/kernel/effect-policy/pending.md)。

读取产生的版本记录随成功观察确认。工具结果未能交付、取消、关闭或未能保留全文时，不确认这次读取。

`config.tool.discovery` 下的 `pageSize` 是未指定 `find-tools.limit` 时的页大小。宽查询可连续翻页。`rosterSize`、`summaryChars` 只影响提示名册，0 隐去对应预览，Infinity 展开。每次只在本次剩余的可见工具内搜索，形状始终从同一登记读取，不能扩大权限。查找串行执行，沿用读取交付确认，未成功交付的页面不会进入发现记录。原生模式静态名册标明初始范围，动态区只放剩余数，其余协议随可见集合刷新名册。

`runCodeScript` 和 `prepareCodeScript` 接受部分 `limits`。例如 `{ maxCalls: 40 }` 只约束执行次数，未声明不另设预算。直调仅在提供 `maxMs` 时需要单调时钟 `now`，可明确要求 `maxResultChars` 的预览。Agent 使用 `config.tool.code` 按需设置调用次数、时长与深度；只在外层 `tool.observation` 生成预览和原文引用。应用可按场景和用户偏好设置，未装配的工具、未批准的副作用、取消与撤权始终由同一执行链处理。

内层已有回执时，编排观察随同写工具沿用资源不足降级，交付步骤数量、未留存原因、勿重做提示和有权限的预览。普通读取失败保持原语义。

系统 `search` 默认按字面。`regex: true` 选择同一个工作区的逐行正则搜索，取消和超时不会交回半份成功结果。

board-wait 的 checker 和参数分支标题使用同一个完整 id。工具名不承载版本语义。

批量调用在首项启动前固定每个请求和参数，排队时编辑调用方对象不会改变实际执行。无法复制的参数仅影响该项。快档来自系统工具声明，和普通档一起在 Run 启动时按 App、场景包、模块默认值解析。期限只作用于本次执行，长输出的回读仍以原工具登记与当前授权为准。

脚本与配方各自预检并固定输入，按原权限求交。两者共用 tool 的串行执行器、步骤间取消、超时前回执、普通失败停止和已核实的未知写传播。脚本的循环、表达式与显式预算仍由脚本解释。配方保持静态，不引入循环或新执行后端。

单次与批量调用在第一次等待前各自固定输入。对象键的先后顺序不构成一次新操作，数组次序有意义。自定义工具同名的 idempotencyKey 参数由工具声明解释，与请求的重发键分开。派活和收信使用非空文字，不要求键符合磁盘寻址格式。

同一 ToolInvoker 中，非幂等工具的同一重发键只对应一份经 Hook 确定的操作内容。并发重发等待原回执，参数改变报 RUNTIME_IDEMPOTENCY_CONFLICT。需要发起另一笔时用新键。工具层不会缓存派发前的拒绝或取消。副作用链仍保留原状态，派发前复核失败后即使条件恢复，同键也不会重新执行。需重新申请时使用新键。已执行结果未知先对账。幂等工具仍按实际参数认领。
