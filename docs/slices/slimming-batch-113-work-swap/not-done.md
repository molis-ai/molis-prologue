# 113-7 未做清单（换包前对照）

已合入的各刀里，明确「另行处理」、没做的项。统筹在换包前对着本表判断哪些是 Work 需要的：需要的排进后续刀，不需要的留给下一批。新的未做项随各刀合入追加在对应分组下，不改别人的行。

## 编排与子代理（#184 及其后）

- **XC-P09 / XC-P10 无板派活**
  - 现状：`dispatch-subagent`、`session-send`、`session-inject` 仍要求这一跑绑了任务板，否则报 `TASKBOARD_NOT_BOUND`；App 钩子 `admitDispatch` 照问。
  - 要做的：把派活改成不依赖任务板（板只作可选标签），并去掉 `admitDispatch`。需要单开一刀重构派活路径。
- **分叉免任务板快路径**（`D-52` / `OM-O01` 余项）：只读分叉仍走普通派活。
- **只活一轮的记住规则传给孩子**：`RememberedRules.boundToRun`（`remember(rule, { run })`）不随派出传给子代理。长期授权在 App 那一侧，不受影响。
- ~~**无角色的孩子读记忆**（`A-04` 记忆部分）：没有角色的子代理从不读记忆。~~ **换包前补做**（[assistant-clone-memory](./assistant-clone-memory.md)）：不带角色的子任务是助理分身，父亲读就读。
- **任务图节点的失败策略给默认**（`OM-O05` 余项，[taskboard-schedule](./taskboard-schedule.md)）
  - 现状：`NodeProposal.onFailure` 必填，模型工具 `board-plan` / `board-revise` 的参数表也要求它；缺了整张拒。
  - 要做的：改模型工具参数表与 `failurePolicy()`（agent / tool 那两份文件），App 那条路要么保持必填、要么改类型为可选（会改公开类型形状）。
- **R4-11 余项**（[subagent-recovery](./subagent-recovery.md)）
  - 停放在题上的孩子重启后仍投影为 `reconcile-required`（等回答交出）；题过期之后步骤按 `blocked` 收，但孩子要 App `recoverRun` 关掉那一跑才有终态。要改得让 `releaseParkedRun` 顺手补孩子的终态，会碰会话恢复那条路（`composition/core/session-recovery.ts`）。
  - 转向超长只截断，没有「卸进 Resource、给孩子一个引用」那一支（合同 `OM-O03` 的另一选项）。
  - `OM-O07` 的精准路由只做了续跑子代理的任务凭据监听（按板 + 本步及其上几步过滤）；`assertSubagentAuthority` 每次核对仍读一遍登记表（`registry.list()` 会刷新全表投影），没改。
  - 只读同根共享按派出时冻住的沙箱判，不逐个看工具的效果种类：锁只管 SDK 工作区里的写，App 自带执行器或 MCP 在工作区之外的写不归它管。
  - ~~板上恢复「Run 其实已有终态」那一支（终态落盘了、收场那一笔没写）不动节点、也不看子树里有没有未知写，就把孩子的步骤交还派出方——本刀之前就是这样，没改。现状：孩子子树里还开着未知写时，步骤照样回到派出方手里、节点留在原状态。要做：这一支也过 `unknownWritesCheck`，有未知写时节点进 `needs-reconciliation`、不交还（`attempt-recovery.ts` 的 `recoverBoard`）。~~ **已由 #214 做掉**（[recovery-isolation](./recovery-isolation.md) B7）。
  - 未知写按会话判会把同一会话里别的跑也算进来（保守误算）：`unknownWritesCheck` 认的是「这一跑」或「子树里的会话」，模型建出的会话只记了「建它的会话」，不知道是哪一跑建的，所以同一会话里一跑干净的被截断尝试，会因为同会话另一跑（或它建的会话）的未知写进对账。要收窄：session-links 那一行多记建它的那一跑，判的时候只看这次尝试那一跑往下的子树。
  - ~~两次恢复之间 held 判断翻转的窄窗口：`closeInterruptedAttempt` 先转节点、最后收尝试；若第一次转了节点（比如判「没有」→ `blocked`）后断掉，到下一次恢复之前子树里新出现了未知写（或反过来被对账收掉），第二次会按新的判断收尝试，节点与尝试的状态对不上（节点 `blocked`、尝试 `needs-reconciliation`，或反之）。要做：收尝试时按节点已经落下的状态定（节点已在 `blocked` / `needs-reconciliation` 就跟着它），或把节点与尝试并进同一笔写。~~ **#214 做了一部分**（[recovery-isolation](./recovery-isolation.md) B10：节点已在 `needs-reconciliation` 时尝试跟着它）；余项见下方「恢复与坏行隔离」组的「两次恢复之间翻转只收了一半」。
  - ~~坏的 session-links 行静默少一条边：`createSessionCreatorLinks.hydrate` 遇到形状不对的行直接跳过、不留痕，于是那条模型建出的会话重启后成了自己一棵树，它的未知写不再让建它的那一步进对账。要做：跳过时记一条 `ledger-write-failed` 类的痕（或按读不全处理，像效果账读不全那样一律算有未知写）。~~ **已由 #214 做掉**（[recovery-isolation](./recovery-isolation.md) B9）。
- **只读 / 幂等的队列作业重启后自动重排**（`OM-O04` 合同原文余项）：上一个进程死在半路的那一条读回来一律待对账，靠 `resolveReconcile` 收口；没有按作业种类声明「只读可自动重排」的入口（Runtime 自己的外部检查那一道重启后另起一代，不受影响）。
- **App 复核不通过（`refused`）的外部条件仍要对账**：检查器只读，按 AGENTS §3.5.1 #3 也可改成这一项 `failed`；R4-12a 只改了瞬时出错那一路，这一路留着待定。
- **stderr 字节位置是重编码算的**（R4-12a）：Host 交回的是已解码文本，位置靠重新按 UTF-8 编码数字节；原始输出里有非法 UTF-8 时位置会偏（只会漏看或重看一段，不会越过 Host 窗口），且每次轮询都把整窗重编码一遍。要准、要省，得 Host 直接报字节位置。
- **模型看不到、也带不回 `errCursor`**（R4-12a）：`await-commands` 工具只交 stdout 游标，模型两次调用之间新写进 stderr 的行会漏看（每次从当时的 stderr 末尾起算）。要改工具层的入参与返回，另起一刀。
- **stderr 新文本可能从一个字的中间开始**（#211 评审低项 1）：`newText` 按字节位置切 stderr，位置落在多字节字符中间时，交回的那一段开头会出一个替换字符（U+FFFD）。只影响显示，不漏行。要准得和上一条一起由 Host 直接报字节位置，或切之前退到字的边界。
- **`resolveReconcile(ref, "retry")` 对已在排队的条目原样返回**（#211 评审低项 2）：调用方分不清「刚重排」与「本来就排着」。这是有意的：重排是幂等的，重复点「重试」不该重排第二次，也不该报错；要区分得改返回形状（下一接口窗口）。
- **`waitPage` 不再做整页 `verify()`**（#211 评审低项 3，已认可）：逐行删除仍按版本守卫，依据写在代码注释与 [queue-background-waits](./queue-background-waits.md) B8。记在这里只为换包对照，不算欠账。

## 写后检查

- **XC-P19 写后检查命令免二次批准**
  - 现状：写后检查的命令仍单独过一次审批。在那之前，App 可以给检查命令加一条 allow 规则。
  - 要做的：在 effect-policy / workspace 里定一个「App 声明的命令预先授权」的合同。

## Host 合同（排进 Rust / Host 合同 1:1 后续刀）

- MCP `refresh_token` 持久化进 Host 凭证库（`HP-13`）：现在只在进程内存里，重启要重新授权。
- MCP 无 `rootRef` 的独立启动口、HTTP connect+idle 超时、自定义鉴权头（`HP-15` / `HP-16` 余项；注：`readInteractive` 的 `waitMs` 事件驱动已落 `#197`，仅 `Mutator.readInteractive` 仍走 10 ms 退路）。
- Tauri 去 `.no_proxy()` 与 Tauri 的 `allowedPrivateHosts`（`D-19`）：需要先做钉地址的 CONNECT。
- HP-24 写队列按根分片、二进制安全检查点、惰性加载。

## 模型与 agent 循环

- `D-50` 余项：`cacheRead` 计价、`priceEstimator`、~~默认模型超时 60 秒 → 180 秒~~（已由 #209 做掉，[streaming-append](./streaming-append.md) B3）（工具超时夹紧与 180 秒上限已落 `#190`，`maxTurns` 默认 20 与护栏默认 30 秒已落 `#201`）。
- 中途换到不支持 `reasoningEffort` 的协议仍会失败（agent 循环按目标套默认值）。
- **`ask-user` 工具入参解析仍拒认不得 / 形状错的字段**（R4-06 遗留）：agent 侧解析模型给的 `ask-user` 参数时，认不得的字段名、非选择题带的 `options`、形状错的字段仍整次拒。按 AGENTS.md §3.5.1 宜宽容丢弃（剥掉认不得的、忽略不适用的），只在必需字段缺失或无法理解时拒。
- **`hand-off` 的 `drop` 在内置循环里不过滤历史**（R4-01 遗留）：闭集照核、`handed-off` 事件与工具结果写着丢了哪几类，但接着发给新角色的历史没有按它删（`filterHistory` 公开却没被循环调用）。要做：交接成功后按 `dropped` 过滤这一跑之后发出的历史。详见 [behaviour-tail](./behaviour-tail.md) D 节。

## Context

- `C-03` 按窗口算的不可信数据上限（注：`mount.textResources` 超 2 万字自动分段已落 `#201`）、`C-05` 记忆超预算时省略而不报错（都要 agent 拼请求时配合）。
- `C-04` 嵌套规则从根到叶叠加（统筹已定要做）；压缩出处 80 字符上限改为可配（统筹已定）。

## Workspace（R4-08 之后）

- **`W-04` 只在要问人时才生成完整审查快照**：现在每笔补丁 / 命令在过门前都发一份审查资源（`reviewRef` 是提案的一部分，进账、进恢复核对，App 也可能拿它给已放行的写入看差异）。改成按需生成要动副作用链的准备顺序，并和 App 对齐「放行的写入没有 `reviewRef`」。
- **摄入跳过的文件不留痕**：`runtime.ingestSourceFrom` 跳过的文件（超过整份读上限、二进制、读不了的）不出现在 `IndexBuild.quarantined` 里。放进去要经 `sources.build`，而那里「有隔离项就不切就绪」，这一版就整个不可用了；只在交回的对象上补又和这条语义相抵。走开发期诊断（`runtime.ledgerFailures`）需要一个 Work 可见的诊断种类（`AuditKind` 新值），#199 之后不再改 Work 接口，统筹定为留待下一批接口窗口；本批保持现状。
- **`W-07` 的检索正则放宽本刀撤回**：判据（`assertPatternIsSafe`）与原来逐字一致，单个 `?`（`https?`）、`(?:` / `(?<名>` 前缀、里外都有界的组、带分隔符的重复（`(\.\w+)+$`、`([a-z]+-)*[a-z]+`）照旧误拒。语法判据补不完——三轮下来每补一处就冒出新的漏判（`\p{` 不闭合、无 `u` 旗的 `{…}`、`[^]`、单个 `?` 与必经项重叠、分隔符与有界项相交……）。根本解法是把检索正则放进 worker 并掐时（或换线性引擎），另起一刀。旧判据自己的那条正则在「`(` 后接一长串量词字符」上是平方级的（两万字符约 0.2 秒），也一并归那一刀。
- **`W-04` 大文件 / 二进制检查点按摘要回退**：回退审查要两端完整正文（`RewindReview.files[].current/restored.text`），Host 给不出时整次拒。按摘要回退要改这个公开形状。

## 记忆

- 候选决定流程（accept / promote / settleInto / close）每一步仍各问 App 一次（#183 之外）。
- 投递终态信封的有界保留（#176 去掉了淘汰）：要另行设计，同时保住幂等键和回复目标。

## 会话与 Run 落盘（R4-20 之后）

- **首字前的串行写**（`OM-C14` 余项）：开一次 Agent 跑，第一个字出来之前仍有几次串行写盘（开始记录、注入 / 排队消费、权限快照之外的几笔），`onSteer` 也仍逐条刷盘，没有并进模型边界那一笔。R4-20 只改了跑起来之后的过程落盘（流式文字先推、过程块追加写）。
- **块大小与并块时机写在 session 模块里**（只有流式文字时约 8 千字一块；没并的字节追上 Run 记录、或块数到 `max(32, 已并条数 / 8)` 就并），没进 `config.session`：它们管写放大与恢复读量，不随场景变；真要配会给 `ResolvedConfig` 加字段。

## 资源与资料源（R4-16）

- **抽取允许空结果**（`PL-33` 余项）：一段都抽不到仍报 `SOURCE_EXTRACT_EMPTY`。改成回空正文要删这个错误码，属于 App 要跟着改的变化。
- **跨 `original` / `derived` 复用**（`PL-24` 余项）：拿派生当原件、拿原件当派生仍报 `RESOURCE_LINEAGE_MISMATCH`。这是「只授权看预览」那道身份核对，放开要先问用户。
- **扫没人认领的存盘资源**（[durable-off-pool](./durable-off-pool.md)）：清会话现在会撤掉自己名下的回执和审阅，但这一刀之前清掉的会话留在盘上的存盘内容已经没有归属记录可查，清不了。要清得另做一个入口，扫一遍盘上的存盘资源、和现存会话的 Run 记录与效果链对账。等 Work 真遇到再排。
- **几个会话共用一份审阅、临时会话导出再导入成常驻会话**（[durable-off-pool](./durable-off-pool.md)，#238 评审）：清会话按「跑」判断共用，不按「审阅」判断。App 让两个会话的效果共用同一个 `reviewRef`，或把自己的资源当审阅挂在某个会话名下时，清这个会话会一并撤掉。从临时会话导出、再 `importSession` 成常驻会话时，两边握着同一批跑，但 `leaveEphemeral` 只看临时会话、Run 记录扫描只看常驻会话，清其中一个会提前撤掉共用的那几份。Work 两种都没用。要做的话，在 `reviewsOf` 里按跑的持有者再过滤一次，或在会话生命周期文档里写明审阅归 `origin` 所指的会话。
- **撤已经不在的内存资源时逐个扫全部块记录**（#238 评审，旧代码）：`revoke` 对每个编号都调 `publishedRecords.destroy`，索引不在时会把全部块记录列一遍。Run 记录里多数是内存发布的工具输出，重启后或回收后已经不在，清会话时每个编号各扫一次，总代价约为「编号数 × 块数」。要改：这次进程里认得是内存资源、或从没见过的编号跳过扫描，或者给块记录按资源编号前缀列。改之前先在块数上千的 Node Host 上量一次带资源的批量清除。
- **DOP-03、DOP-05 的并发用例靠自然调度交错**（#238 评审）：DOP-03 要两份持久发布的预检都在任何一份装上之前过；DOP-05 临时会话那例要父会话停在 `leaveEphemeral` 之后、子会话插进来。现在没有显式卡住交错点，实现里多一个 `await` 时可能悄悄变成先后各做一份，用例仍绿。临时会话那例改回不标「正在清」时会变红，说明现在确实走到了竞争分支。要做就加测试钩子卡住交错点。
- **批量发布按条部分成功**（`PL-23` 余项）：`publish()` 对已加进来的那几份仍全成或全不成；按条返回成败要改 `publish()` 的返回形状。
- **删掉 `SOURCE_LIMIT_EXCEEDED`**：SDK 已不再抛，码留在 `PrologueErrorCode` 里，下一次允许改 App 接口时删。这是对 [AGENTS.md](../../../AGENTS.md) §6.12「零死代码」的**有意例外**：#199 之后本批不再改 App 要跟着适配的类型，删一个错误码就是那种改动。
- ~~**`config.source` 没接上**：装配根建资料源时没把 `config.source` 递进去，`ingestSourceFrom` 按模块缺省（单块 4000 字）建版本，一个文件整份当一块，超 4000 字的文件进隔离名单、搜不到（现在其余文件照样就绪）。要在装配根接上配置并按 `chunkText` 切块。~~ **已由 #213 做掉**（[assembly-config](./assembly-config.md) B14）。

## 工具并发与截断（R4-04）

- **§6.12 零死代码的有意例外，下一接口窗口删**：`intoWaves`、`ToolRegistration.lockOn`（内置调度不再按锁波排）与错误码 `TOOL_PARALLEL_LIMIT`、`CODE_MODE_RESULT_TOO_LARGE`（不再产生）仍公开——#199 之后不改接口，这一刀只停用、没删。
- **池宽夹紧的诊断单独起名**：现在复用 `tool-timeout-clamped`（`AuditKind` 是封闭联合，新增成员会让穷举 `switch` 编译失败）；下一接口窗口可改成 `tool-parallel-clamped`。
- **并发池是滑动窗口，场景包里配错 `maxParallel` 没有诊断**（R4-04）：池宽数的是「已开跑、还没按顺序交回」的调用，排在前面的一条慢时后面已完成的也占着位（不是按波次整批放行）；`config.tool.maxParallel` 写坏时只在 Runtime 装配看 App 那一层记诊断，场景包配置里写坏的照样按 1 跑、不记。要给包层也记，得在会话开跑求配置时补一笔开发期诊断。

## 界面控制与测试替身（R4-18 之外）

- **模型那条路的观察问人**：`surface-observe` 在调用器里走不造 Effect 的只读路径，手里没有等人的门，规则对看这一眼说「问」时模型那边仍当场拒。要做的：只读路径给有主人的读递一道带 `awaitApproval`（等人时停表）的门，并给 `surface-observe` 登记 `subjectOf`。在 `tool/core/invoke.ts`。
- **`createMemorySurface` 不核 `UiExpectedTarget`**：替身的 `observe` / `perform` 不拿交进来的原身份比对，也不在每次注入前调 `assertCurrent()`；真驱动有这条义务，替身比它宽。
- **`assess()` 判不出来按收不回办**（`PL-34`「抖动不无故升级」）：README 把它列为不可配掉的一条，本刀没动，待定。
- **JPEG / WebP 截图超界不缩**：没有解码器，仍整份失败。

## 官方默认件（R4-19）

- **纯文本类型在 Host 侧认不出**：`createBasicTextDocumentParser()` 已有，Node Host（`packages/sdk/src/host/plugin/node-workspace.ts` 的 `mediaTypeOf`）与 Tauri Host（`crates/prologue-host-tauri/src/workspace.rs` 的 `media_type_of`）按后缀只认图片与 PDF，资源库嗅字节也不认纯文本。R4-09 起经 Runtime 槽（`runtime.parseDocument` / `parseResource`）认不出类型的合法 UTF-8 文本按 `text/plain` 派给槽里的解析器，所以这份解析器已经可达；仍缺的是按 `text/markdown` / `application/json` 分派（`.md` / `.json` 现在也当 `text/plain`）。要做的：两侧 Host 各加 `txt` → `text/plain`、`md` / `markdown` → `text/markdown`、`json` → `application/json` 的后缀映射（TS 与 Rust 1:1，改完跑 Tauri 契约测试），属 Host 改动，不在本刀范围。`parseResource` 那条没有后缀可用：资源库按魔数嗅不出纯文本，认不出类型的合法 UTF-8 文本一律按 `text/plain` 派（同上）；要按 Markdown / JSON 分派得由登记时声明类型，资源合同里还没有这个字段。
- **循环 stop / 待对账收工时不 abort 摘要那一跑**：`ContextCompactor` 合同只给 `signal`（这一跑的取消信号）；循环因 `control.stop`、进待对账而收工时，压缩那一层按取消结算、不提交摘要，但不会 abort 同模型压缩器开的那一跑，它会自己跑完或超时（用量照记在 Runtime，不再归父 Run）。父 Run 被取消时，摘要那一跑会被取消，但它已经产生的用量同样只记在 Runtime、不归父 Run（父 Run 已收场，不改写它的账）。要做的：给压缩入参一个「这一次压缩作废」的信号（合同里加可选字段），属改接口。
- **`text/x-markdown` 等同族写法没收**：SDK 里没有哪条路会产出它们，等 Host 映射定下来再一起定。
- **`createBasicTextDocumentParser` 在 `maxChars` 为 `NaN` 时交回空文本**：`Math.max(1, NaN)` 仍是 `NaN`，窗口算成 `NaN`，于是只解码了空的一段、又因整份不是空白而不报错，交回 `""`。正常装配下 `maxChars` 来自 `config.resource.parse`（已夹紧），只有直接调解析器、自己传了 `NaN` 才碰得到。要修：非有限数按默认上限处理。

## 恢复与坏行隔离（R4-10，[recovery-isolation](./recovery-isolation.md)）

- **缺原审查没有真的「重建预览」**（`E-04` 余项）：缺原审查的待审只是不再拖垮整本账，批准那一下现查、读不通照旧拒；要一份新预览得在新的一跑里重提。真重建要能从效果记录还原入参，而入参本来就只在审查里。
- **清掉坏行不动 Host 派出栅栏**：`effects.clearUnreadable` 只墓碑 SDK 这一侧；坏行的指纹读不出，Host 里按指纹记着的那一行（若有）留着，同一笔若被重新提出，Host 仍可能按「已派出、结果未知」拦。
- **整种列不出来没有清掉的出口**：效果账整种列不出时每一棵树停写、Run 记录整种列不出时每条会话开跑报 `SESSION_HISTORY_UNAVAILABLE`，都只能修好存储后重启。
- **各本账读回仍一本接一本**（`OM-C17` 余项）：并起来读时读回等待撞上过「读的时候那一行变了」，原因没查清，退回串行；子任务的逐条检查已按有界并发（8 路）读。
- **没有会话的 App 派出效果不停写**：说得出 Run、说不出会话的坏行可以判，但 App 自己派出、根本不属于会话的那几笔，停写这道门本来就不管，本刀没改。
- **两次恢复之间翻转只收了一半**（R4-11 余项 4）：节点已在 `needs-reconciliation` 时尝试跟着它；反过来（上一次判「有」、这一次判「没有」）尝试照此刻判断收，节点留在 `needs-reconciliation` 等 App 对账。没有把节点与尝试并进同一笔写。
- **子任务投影没认点了名的 `unplaced` 会话**（评审低项）：整本账读不出、说不出归属的坏行、会话树整张读不出已和板上那一道一致；会话树里单独坏了一行（那条会话挂在哪儿说不清）时，板上与停写把它的未知写算进每一棵树，登记表投影还只看各自会话——投影要按树根认，而取完整的树会回头刷新投影（成环）。要做：给登记表一个不经投影的边来源。
- **停放那道题一时读不通也放走那一跑**（评审低项）：`readSettlement` 抛错时不分「这道题坏了」和「存储一时读不了」，都按读不出放走（板上按被截断收，留痕）。要分：存储级错误留着停放、下一次查看再读。
- **会话树那一行元数据都坏了时删不掉**：清除那条会话时逐行删要读元数据核身份，坏到元数据读不出的那一行删不掉、留着（照旧按说不清挂在哪儿算）。窄口 `SessionLinkRowStore` 没有按编号整条删的口子。
- **钥匙一时拿不到时不在本进程里自愈**（复评中-1 余项）：启动时整本没解开、之后钥匙回来了，本进程里那几笔仍按读不出（停写），要么 App 清掉那几条、要么重启重读；运行期重读不把它们装回（装回要和这一进程里已经在跑的效果合并，没做）。
- **清除时整表列不出会留孤儿子行**（复评 L4）：清除会话那一次会话树表列不出来时，只删得到这条会话自己那一行和本进程知道的边，盘上别的「它建的会话」那几行留着。
- **信封坏的会话自身那一行删不掉**（复评 L5）：清除会话时它自己在会话树表里那一行信封坏了（`get` 读不出），删不掉、照旧按说不清挂在哪儿算。
- **list 与读正文之间被别的进程墓碑**（复评 L6）：逐行读时一行在列出之后、读正文之前被别处墓碑，读到的是 `STORAGE_CONFLICT`，按源级错误整次失败（启动时让 `createRuntime` 失败，重开就好），没有按「已经没了」跳过。
- **`rowIdOf` 的前缀在非 global 作用域可能认错**（复评 L7）：按 `<作用域>.<行编号>.v<版本>` 认行编号，作用域本身带点时 Host 报 `damaged` 的那一条可能认出别的作用域的编号。只影响留痕里的编号，不影响收紧。
- **`settledUnreadable` 遇到说不清挂在哪儿的会话没按每一棵树**（复评 L8）：人确认已经发生的那一条，提醒只发给按已知的边找到的那棵树。
- **子任务登记表坏行时的谱系天花板是粗的**：说不清哪条会话是那个孩子，所以没有派出谱系、也不是模型建的会话（包括 App 自己建的根）都挂父级沙箱天花板，直到 App 清掉那一行；派出深度（`maxDepth`）不跟着收紧。
- **登记表逐行容错只用在子任务与会话树**：别的几本账（资源、目标、产物、板、投递、等待）读回时一行坏了仍整本失败、让 `createRuntime` 失败，原来就这样，本刀没扩。
- **子任务登记表全是坏密文时没有出口**（复评第三轮 L1）：登记表里每一条正文都钥匙解不开（包括只有一条）时，分不清坏密文和钥匙不在，按源级错误让 `createRuntime` 失败，App 没有清掉那几条的口子（`subagents.clearUnreadable` 要先建得起 Runtime）。和改动前（main）一样，不是退化；修钥匙后重启照常。
- **钥匙串先拒两次再放行时，前几条好记录被判坏**（复评第三轮 L4）：同一次读回里每条只重读一次；原生钥匙串对头几条连拒两次、之后几条放行时，头几条按「别的解开了、它没解开」算成单条坏行（可清），实际是健康记录。重启重读照常装回；App 清掉它们之前应先重启确认。
- **删过程块中途失败会留孤儿块**（复评第三轮 L2 余项）：`recoverRun(…, 0)` 删掉 Run 记录之后、删完这一跑的过程块之前失败，再 `recoverRun(…, 0)` 按已清处理（那一条已不在），剩下的过程块不再有人删，直到清除整条会话。

## 已在后续刀清掉（供换包对照）

- **R4-11 余项里的三条**：板上「Run 其实已有终态」那一支过 `unknownWritesCheck`、坏的 session-links 行不再静默少边（按说不出归属保守处理并留痕）、登记表投影按两种边认子树——已落 R4-10（[recovery-isolation](./recovery-isolation.md) B7–B9）。翻转窗口见上一组。

- **工具超时夹紧与两档默认**（`D-50` 部分）：已落 `#190`（`tool-timeouts.md`）。
- **`HP-03` 模型点了不存在的工具名不杀整轮**：已落 `#195`（`agent-args.md` B10）。
- **命令型钩子负载经 stdin 传（`PL-18`）、`readInteractive` 事件驱动 `waitMs` 替换 10 ms 轮询（`HP-15` 部分）、读不到进程环境的 Host（Tauri）上 MCP 代理变量值检查（`envWithoutUserinfo`，`#177` 余项）**：已落 `#197`（`host-contract-b.md`）。
- **开跑入口与协议线路上认不得的 `zone` 改为忽略/规整，不再拒跑（`C-03` 余项）**：已落 `#201`（`agent-loop-defaults.md` B5）。

## 装配：资源 / MCP / 探活 / 配置（R4-09）

- **`guardrailOnError` 缺省仍是 `trip`**（`D-46`「护栏单次超时默认不绊停」未做）：统筹已定不改缺省。等下一批接口窗口有「护栏被跳过」的专门信号再议——现在改成放行，App 分不出「护栏判过放行」与「护栏没判成被跳过」。
- **`RECIPE_NO_EXPANSION` 不再产生**（有配方的 Skill 点 `fork` 改为就地跑）：码留在 `PrologueErrorCode` 里，下一次允许改 App 接口时删。这是对 [AGENTS.md](../../../AGENTS.md) §6.12「零死代码」的**有意例外**，理由同 `SOURCE_LIMIT_EXCEEDED`。内部的 `assertRecipeMayNotDispatch` 与它的用例已删。
- **凭据名只认 Runtime 见过的**：Host 合同没有「列出凭据」的口，`credential-names` 只记经 `runtime.credentials` 写入 / 替换 / 查看过的标签；进程重启后、以及 Node Host `envCredentials` 给的那几把，要 App 再 `inspect` 一次才认得。要「开箱即认」得给 Host 合同加一个只列名字的口（TS ↔ Rust 1:1），属 Host 合同变更。
- **`observationTtlMs` 没进 `config`**：仍在 `createRuntime({ surfaces: { limits } })`。挪进 `config["ui-control"]` 会让同一个旋钮有两个入口，而旧入口是公开形状、本批不能删；下一接口窗口一起挪。
- **Runtime 级「带分派的执行器」**（`OM-C11` 后半）：本刀只做了探活与场景包缺技能降级（后者早已是 `missingSkills` 跳过），`skillRefOf` / `runtimeCreateSystemToolRunner` 接统一 `ToolRegistry` 与分区作用域未做。
- **`OM-C13` 其余几项**：`maxReportSummaryChars` 放宽、无完整 taxonomy 时单独覆写记忆预算，不在本刀。
- **`parseDocument` 没有对应解析器时先读后报**：单次读的代价——类型由 Host 在那一次读里给出，读之前不知道该挑哪个解析器，所以那一次读最多读到 `config.resource.parse.maxBytes`（认得出类型却没解析器的、认不出而按 `text/plain` 却没装文本解析器的都一样，解析次数仍为零）。要先判得给 Host 合同加一个不读正文的「这是什么类型」口，属 Host 合同变更。资源引用那条路（`parseResource`）不读就判：类型认得出时先挑解析器，认不出而没装文本解析器时直接报不可用。
- **长文件块号 `路径#n` 可能撞名**：`ingestSourceFrom` 把长文件切成 `路径#0`、`路径#1`…，不长的文件块号就是路径；授权根里真有一份叫 `a.md#1` 的文件、同时 `a.md` 被切块时两块同号，后进的那块被隔离（`quarantined`，"duplicate chunk id"），搜不到。要根治得换块号格式（例如路径与序号分字段），会改已经发出去的引用，留到下一次允许改引用格式时。
- **场景包的对象种类名单进不了模型看到的 `ask-user` 形状**：`ask-user` 的参数形状（`refKinds` 的枚举与说明）在装配时按 Runtime 层 `config.tool.askUserReferenceKinds` 定一次；包层的名单只在这一跑的执行器里核参数，模型看到的仍是 Runtime 那份（或任意字符串）。按会话给形状要让系统工具的形状随 Session 配置走，不在本刀。开跑时显式给的 `agent.askUserReferenceKinds` 不受影响。
- **`ingestSourceFrom` 只按块数停，目录数没有上界**（#213 评审低项 1）：目录很多、可读文本很少的树会被整棵列完，只能靠 `signal` 取消。可考虑给列目录的层数或目录数一个可配上界（进 `config.source`）。
- **本刀已清**：R4-16 记的「`config.source` 没接上」——装配根已把 `config.source` 递给资料源注册表，`ingestSourceFrom` 按 `chunkText` 切块（见 [assembly-config](./assembly-config.md) B13、B14）。

## 113-7 收口汇总

收口时（文档收尾那一刀）补登的条目：前面各组没有合适位置的放这里。

- **合同 §6.1 `workspace-secret-scan` 那一行作废，测试保留**（[slimming-batch-113.md](../slimming-batch-113.md) §6.1 第 1 组）：合同把 `workspace-secret-scan.test.ts` / `.live.test.ts` 列为「锁死已删规则」整删。`D-31` 删掉的是假测试密钥正则硬拦等几项；写前拦**真**密钥（`HARD_SECRET_PATTERNS`，关不掉、减不掉）仍在源码里，属于底线 #1 / #2 的拒绝测试，所以测试保留。live 那份现在在 [workspace-node.live.test.ts](../../../packages/sdk/test/workspace-node.live.test.ts) 的 `workspace-secret-scan` 段（#216），非 live 那份仍是 [workspace-secret-scan.test.ts](../../../packages/sdk/test/workspace-secret-scan.test.ts)。这一条不算「没做」。
- **合同 §6.1 `ask-user-fields.live` 迁出 evals 那一处过时，不迁**（同上 §6.1 第 4 组）：合同把它列进「长期僵尸 `MINIMAX_API_KEY` 外网 live」，实际它不出网，是真实 Node Host、真实磁盘上带类型问卷跨重启落盘读回的测试，不依赖任何密钥，所以留在测试树里。现在在 [agent-node.live.test.ts](../../../packages/sdk/test/agent-node.live.test.ts) 的 `ask-user-fields` 段（#216）。
- **下一批接口窗口候选（前面各组没记过的）**：
  - 删错误码 `GUARDRAIL_FAILED`：护栏超时只在 SDK 内部构造这个错误、取其消息交给 `guardrailOnError`，App 收不到这个码。
  - 轮次用尽的码由 `TOOL_FAILED` 改为 `AGENT_BUDGET_EXCEEDED`（与其余预算同一类终态，见 [agent-loop-defaults](./agent-loop-defaults.md) D 节）。
  - AGENTS.md §3.7.1 槽表里护栏「支持 `warn-and-continue`」的措辞与实现对齐：实际是 `guardrailOnError: "allow"` 时单条超时 / 出错跳过、不加告警字段，缺省仍 `trip`。AGENTS.md 的改动由统筹 / 用户定。
  - 其余候选已记在各组：`SOURCE_LIMIT_EXCEEDED`、`RECIPE_NO_EXPANSION`、`TOOL_PARALLEL_LIMIT`、`CODE_MODE_RESULT_TOO_LARGE`、`intoWaves` / `lockOn`、池宽夹紧诊断起名、摄入跳过超限文件的诊断种类、「护栏被跳过」的专门信号、`observationTtlMs` 挪进 `config`。
