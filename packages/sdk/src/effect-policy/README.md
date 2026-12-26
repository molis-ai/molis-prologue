# effect-policy

## 派出方补充信息

仅明确标为 `purpose: "information"` 的文本问题和问卷可以由派出方补充。消费 App 根据原交办、材料授权和当前权限决定能否提供，决定和审批仍由本人处理。App 调用 `Runtime.answerAndContinue`，提供正在答复的父 Run、依据引用和同步授权复核。Runtime 从当前任务板核实直属关系和代次，Pending 在原问题上一次提交答案和来源。先提交的答复生效，过期、撤销、换手或复核失败不落答案。补信息永远不批准动作。

来源隔离和最终复核是执行期安全边界。静态类型无法证明当前归属，默认为本人问题可避免把本人决定交给其他会话。无需新插件槽、配置或用户开关。验收使用真实 Node Host，核对在线交付、与本人抢答、拒绝非直属或已撤权的请求，以及正常停机关机后恢复仍为同一条同伴资料。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/effect-policy/`](../../../../docs/product/requirements/kernel/effect-policy.md)
> 进入队列：第 6 段

## 唯一职责

所有会改外界的动作共用的唯一一条门：准备 → 策略求交 → 等人 → Host 复核 → 派出栅栏 → 最多一次 → 回执或对账。规则求值、沙箱档位与审批档（`ApprovalPolicy`）也在这里。

## 不拥有

不自己碰磁盘、进程或网络（Host 执行），不拥有 Diff 内容或命令语义（工作区拥有）。模型出网不在这条链上。

Pending 和 Effect 各自拥有状态，关联审批的联合变化经模块内窄口一次原子提交（不额外单独重写 `authorized` 布尔）；存储只承载类型化快照，`composition` 只装配。`PendingLedger.read(ref)` 可读原作用域内的已终态问题记录（不重新放入 open 集合，不赋予回答资格）。

准备可携带原调用的同步提交检查 `assertCurrent`，在原写队列和 `Host.commitBatch` 提交前拒绝已失效来源（抛错或返回 Promise/thenable 一律拒收）；它只收紧本次准备、不持久化、不授予权限。未知准备结果的私有失败标记阻断同指纹重复提交。

**AskUser 与问答等待合同**：`ask-user` 打开原 Pending 后由 Agent 发独立 `awaiting-input` 事件（不借用 `awaiting-approval` 或虚构 Effect），普通问题答复的 `authorized` 始终为 `false`（绝不进入 Effect 批准通道）；问答默认无期限（`Infinity`），工具执行期限不吞掉用户回答时间；事件订阅与等待注册处理「处理器内立即回答」的真实交错且不丢答案，答案持久化在原 Pending 记录中，详细需求见 [等人](../../../../docs/product/requirements/kernel/effect-policy/pending.md)。

问卷这一段（题型、冻结、上界、逐题校验与取值）在 `core/questionnaire.ts`：带类型的题（文本、数字、日期、日期时间、对象引用）、必填、预填、选项说明与推荐，以及公开纯函数 `validateQuestionnaireAnswer`——App 提交前用它逐题标错，`answer` 用同一把尺做最终判定。

首答在提交前复核运行仍接收、App 授权仍有效。纯问答已提交而 Host 回执丢失时只精确确认同一笔记录，未确认不重写。已答重送以冻结题目和答案为准，不受新运行的长度配置影响。命中同名选项时 `QuestionnairePick.indexes` 保留对应的冻结编号，确保不会把改选当成同一答案。

问卷默认不按题数、选项、说明、引用种类或字段长度限制收题和答题。单选、题型、有效标识符与权限仍须满足。App 可用 `config.tool.questionnaire.maxTextChars` 设上限，有单题 `maxLength` 时可以进一步收紧；预填和提交按同一上限校验。

问卷宽容收题（113-7 `E-01`）：题的 `id` 是一段字母、数字、`_`、`-`（`QUESTION_ID_PATTERN`，`dueDate`、`yaml-lib` 都收，同组唯一）；选择题「其他」**默认开**，只有显式 `allowOther: false` 才关，冻住的选择题总带着 `allowOther`（没写的冻成 `true`）；别的题型的字段（文本题上的 `min`、数字题上的 `allowOther`、非选择题的 `options`……）和交不上的预填冻结时丢掉，不拒整组；选填题（`required: false`）不答就是留空，取值（`picked`）按题序给、没答的在自己的位置上补成空选 / `null`；日期时间题收不带时区偏移的本地时刻（`2026-03-01T09:30`，浏览器 `datetime-local` 的写法）：两边都带偏移才按真实时刻比，有一边不带就按写出来的墙钟比、不管偏移，和机器时区无关。MCP 征求的枚举与是 / 否转出的选择题冻成 `allowOther: false`（对方要的是封闭集合）。仍当场拒的：界颠倒、对象题没说种类、重复或不成形的 `id`、超过 `QUESTIONNAIRE_LIMITS` 的题数 / 选项数 / 字数。

`PendingLedger.read(ref)` 只读原作用域内的精确问题记录（包含已结束问题），不安装现役等待、不授予回答资格或重放执行；活问题恢复与期限仍由原 `restore` / `sweep` 负责。

`EffectChain.reviewsOf({ session, runs })` 只读手里的记录（含已结束的），列出来源是这条会话、或来源是这几跑之一的提案的审阅资源编号，并带上提案的 `origin.run`。不读盘、不改状态。会话清除经装配根用它找出要撤的审阅；链记录本身不随会话清除删掉。

`PendingLedger.readByOrigin({ session, run })` 按同一来源读取全部问题记录，包含已取消和过期项；读取失败明确报错，不当作没有问题。它不恢复等待、不重新判断期限，也不产生回答资格。消费 App 可用原引用展示已结束问题与自己的未提交草稿；草稿不能变成已收到的回答。

**坏行隔离（113-7 R4-10）。** 启动读回时一条效果或等待记录读不出（信封、正文或形状坏了），或和别的记录对不上（还开着的审批题批的那一笔没了；已过期的不列），就单独跳过，别的照常读回；正文读不了是这一处的事（存储不可用）时按整种读不出交回，不把健康的记录逐条标坏；钥匙解不开（坏密文与拿不到钥匙同一个码）先在同一次里重读，仍解不开而别的正文解开了就是这几条坏了，一条都没解开时整种按读不出、这几条带编号列出，`UnreadableRecord.whole: true`（分不清坏密文和钥匙不在，可能是健康记录：App 先修钥匙 / 重启，确认是真坏再清，清掉即墓碑、钥匙回来也读不回），都清掉之后整种当场放行；不再让整类来源读不出（`effectRecoveryIssue` / `pendingRecoveryIssue` 只在整种列不出来时才有）。跳过的那几条在 `unreadableRecords()` 里（编号与元数据里还读得出的会话 / 跑），`readRecovery().unavailable` 里带 `id` / `session` / `run` 列出，启动之后才坏掉的也从那时起记着（这台 Runtime 手里活着的那几条除外：手里那一份就是真值）。元数据读得出、记着已了结、没派出过或是读的，`unknownOutcome: false`；其余（包括元数据读不出）一律按「可能是一笔已派出、结果未知的写」算（底线 #3：读不出不等于没发生）：`get` 与同指纹的 `find`（只对 `unknownOutcome` 的那几条）报 `STORAGE_RECONCILE_REQUIRED`，不当成没有。出口是 `clearUnreadable(ref, proof?)`：可能是未知写的那一条要 App 担保的证明（`known-not-happened` / `person-confirmed-happened`，Host 回执在这里核不了，报 `EFFECT_RECONCILE_REQUIRED`），别的不要证明；从盘上墓碑那一条，挂着的停写与对账随之解除；不是坏行就什么都不做；这台 Runtime 手里活着的记录照实拒（`STORAGE_CONFLICT`），不墓碑它。等审批、原审查却读不出的那一笔照样装回来，批准那一下照旧拒（`rejectIfReviewUnavailable`），不再让整本账读不出；原审查启动时不读，批准时才现查。等它的审批题没了的那一笔收成拒，不再报整类来源读不出。

`PendingLedger.answer(ref, answer, now, { assertBeforeAnswer })` 的 `assertBeforeAnswer` 是写入前的最后一道同步核对：在临界区里、落盘正前方调用，抛错或返回 Promise 都什么都不写。`PendingLedger.readSettlement(ref)` 精确读取一笔等待和它落定时交给执行者的那份结果（含重启前落定的），不装回、不写盘。`endLiveWaits({ park })` 关机时处理本进程里有活等待者的题：只有属于某一跑（`origin.run`）且未被 `park` 点名的那几道随那一跑结束而取消；`park` 点名的和不属于任何一跑的，等待者被摘下（不唤醒、清掉期限定时器与取消监听），题在盘上仍开着——前者留给停放的跑重启后经 `answerAndContinue` / `answerInterrupted` 接续，后者重启后照样答得了。关机随后取消的那几跑再各走一次 `endRun`，没有活等待者的那几道也一并关上。

**等待默认永不过期。** `PendingRequest.ttlMs`、`EffectProposal.approvalTtlMs`/`EffectGate.approvalTtlMs` 不给（或不是有限数）就没有期限，`Pending.expiresAtMs` 那一栏也不在：等待只因回答、显式拒绝、取消或所属那一跑结束而关闭，SDK 不替人设倒计时。只有 App 显式给的有限值才计时，到点按 `expired` 收口（审批记成拒绝），持久记录照旧带墙钟期限、跨重启只换算剩余时间。重启不取消已批未派的 Effect：它保持 `authorized`，同一会话同一跑再 `prepare` 同一指纹拿到的就是原来那一笔、只派一次；那一跑结束（`endRun`）或 App `cancel` 才收回。不是有限数的期限（`Infinity`、`NaN`）按没有期限收下，不落成 JSON 的 `null`。结果真未知的写照旧进对账，不自动重放。

原 Effect 的 `whenSettled(ref, now, signal?)` 消费 Run 取消信号，在未派出时由本模块持久取消并唤醒等待；结论、期限和监听仍归原等待主人，关闭与批准/停止交错按单链提交序裁决。

## 可配与可换

- **槽（可换执行逻辑）：** **不设槽。** 副作用单链是笼子本身，换掉就没有门了。
- **可配（`config.<模块>`）：** `rules`、`approvalPolicy`（`tier: "ask-all" | "ask-external" | "auto"`，默认 `ask-external`，外加可选 `allow` / `deny` 名单与 `neverPrompt`）、`posture`（沙箱档位与开不开网）——规则可配，门不可换。问卷能问的题型由 App 在 `config.tool.askUserQuestionTypes` 声明（它渲染得了哪些），对象引用题能要的种类由 App 在 `config.tool.askUserReferenceKinds` 列出，开跑时的 `agent.askUserReferenceKinds` 可以换掉这一跑的那一份；列了种类、而哪一层都没写题型时按 `["choice", "reference"]`（显式写了题型就照它的，不替它补），题型名单重复的去重（113-7 `OM-C13`）。问卷上界（几题、几个选项、几个字……）由 `config.tool.questionnaire` 逐项覆写（只读 App / Runtime 层，场景包里写的不生效），缺省就是 `QUESTIONNAIRE_LIMITS`，写坏的按正整数生效，不夹到预设上限 并记开发期诊断；上界调低之后，按原来的上界落盘的那一笔照样读回（R4-09）。题型闭集不可配。
- **不可配（硬边界）：** 求值顺序（安全地板：硬拒绝表、带 `floor` 的拒绝、组织和项目的拒绝 → 其余显式拒绝 → 人批过的（`standing`，地板询问免不掉）→ 逃出沙箱 / 点名多要 → 显式询问 → 显式允许 → 没人提到时按种类走默认）、硬拒绝分类表、`neverPrompt` 只把询问变拒绝、逃出沙箱与沙箱内点名多要（档位里没有的）必再问一次，除非有一条批过**那种能力**的批准：写回时从逃出沙箱的那一笔带上 `escalation`、从点名的那一笔带上 `grants`（同一路径或其下、写盖读、出网盖出网），沙箱里批过的不替人批沙箱外。没有任何规则提到时：读和本机写同域默认放行（`reason: "scope-default"`、`via: "scope_default"`；`ask-all` 档下本机写问），跑命令跟审批档（`tier-default`，只有 `auto` 放行），往外送和破坏默认问（`external-default`）。不再有 `default-deny`。

- **App 的统一权限服务（`PermissionPort`，第 2 层实现注入，不是槽）：** `createRuntime({ permissions: { port, identity, deriveIdentity? } })`。挂了它，长期授权只存 App：人「允许（长期有效）」时链把 `applyRemember` 算出的同一条覆盖范围（`match` / `kinds` / `escalation` / `grants`）经 `recordGrant` 交给 App（`origin: "explicit_grant"`），交回的 `grantId` 记在这一笔上（`Effect.grantId`）；`RememberedRules` 不再记，`remembered()` 不含它。「仅允许本次」与 `remember(rule, { run })` 不经 Port；App 自己调的 `remember(rule)`（不绑一轮）是 App 交给这台 Runtime 的规则，照旧记在这里。`recordGrant` 抛错或 reject：这一笔照做，记一条 `permission-record-failed`，不重试。求值时 `evaluate` 过了安全地板才同步问一次 `check`（不 await），回答在各自那一档生效——`deny` 在显式拒绝那一档（`reason: "rule-deny"`，`why` / `detail` 原样带回，`detail` 不落盘）、`candidates` 逐条按「人批过的」判（`matches` + `approvalCovers`，地板询问时同样免不掉；第一条盖得住的放行，带它的 `via` 与 `grantId`；都盖不住往下落）、`ask` / 直接 `allow` 在显式询问 / 显式允许那一档。直接 `allow` 盖不住逃出沙箱、档位外的点名和上传（`surface` 的 `upload`，落到默认档去问）。`check` 抛错按 App 回了 `ask` 处理（`neverPrompt` 下即拒），记一条 `permission-check-failed`。回 `undefined` 完全等于没挂。身份：提案**准备那一刻**按 `origin.run` 查装配根登记的这一跑身份与授权根（`startAgentRun({ identity })`，不给用 Runtime 级那一份；子代理 / 分叉用 `deriveIdentity(父, { kind, session })`，不给沿用父级——孩子的身份在派出时当场认下、按孩子会话在后台落盘（不挡孩子起跑；写坏记 `permission-record-failed`，关机等它写完），续跑认它，重启后的恢复认落盘那一份；哪条会话算孩子只看会话树上的父亲——分叉建孩子会话的那一笔里就写下，App 自己分叉的也算；有父亲、开跑没给 `identity`、又没有记下的身份时说不出是谁，绝不顶替成 Runtime 级身份），定在这一笔上随它落盘（`StoredEffectRecord.permission`），之后的 `check` / `recordGrant` 只读它；没有 `origin.run` 的用 Runtime 级身份；有 `origin.run` 却查不到的（以及落盘时没带身份的旧记录，零迁移）不问 App、按 `ask` 处理，「记住」退化为只批一次并记 `permission-record-failed`。`origin` 只用来查表与诊断。目标按种类给结构化字段（工具、MCP 工具拆 `serverId` / `toolName`、命令 argv、路径带这一跑的授权根 id（原样转交）——不在任何一跑里或那一跑没有根时不给 `rootId`：这样的路径不进长期授权（不调 `recordGrant`，「记住」退化为只批一次并记 `permission-record-failed`；候选在 SDK 一侧判为盖不住；App 的 `deny` / `ask` / 直接 `allow` 照常）、出网拆 scheme / host / port、界面的 `action` 只在上传与 `destructive` 时给）；数据源改写（`other`）没有目标，App 对它没有意见。审批结果 `PendingOutcome.lifespan`：批准时带 `permanent`（带了 `remember` 且交给了 App / 记进了 Runtime）或 `once`（没带 `remember`，或「记住」退化为只批一次）。**撤销**：装配根在 `createRuntime` 时订阅 `onRevoked` 一次、`shutdown` 退订，只有它触发撤销。每笔 Effect 记着它靠的 `grantId`（盖得住的候选，或「记住」后 App 交回的那条），随 Effect 落盘（`StoredEffectRecord.grantId`），重启后照样找得到。撤某个 `grantId` 走同一条写入道：已批未派的改成 `denied`（`reason: "rule-deny"`），派出时被拒、零执行；撤销落在 Host 开派出名额途中的，动手前那道复核拒掉、零执行；`dispatching` 的经它所在那一跑的 `run.cancel()`（原有取消路径：掐前台命令、关网络、停子任务）停下，迟到的结果不再推动那一跑；App 自己派出、没有一跑可取消的记一条 `permission-revoke-failed`；撤过的 `grantId` 之后即使 App 的缓存还交回，也盖不住新的一笔；复用一笔靠某条授权批下、未派出的 Effect 时，此刻求值不再落在同一条授权上（例如 SDK 没在跑时 App 撤了它）就按此刻的结论重新过门；`stopOnRevoke(ref, stop)` 登记的跨时间的那一类（工作区的后台命令与交互进程）叫停。「已拒」没落上盘：本进程照样拒，记一条 `permission-revoke-failed`。放宽、重启、撤别的授权都零中断；排队、停泊等待、子代理续跑到点时重新过门（App 不再交回撤掉的那条），不另登记。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 旧 `policy` 包 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **对着能力 + 目标评规则。** 输入是 approval-policy、能力描述、目标和当前规则集，决定 allow / ask / deny。原因包括硬拒绝、规则拒绝/询问/允许、默认拒绝、审批被关掉。
- **有些事永远不行。** hard-deny 覆盖进程（格式化磁盘、进程爆炸、shell 绕过）、路径（逃出授权根、符号链接逃逸、敏感根）和网络（DNS 乱跳、明文送密钥、连私网/元数据地址）。**这些不靠用户点同意就能放行。**
- **权限快照。** 一次运行钉死的规则集，有内容哈希。sandbox-mode：read_only / workspace_write / danger_full_access。approval-policy：untrusted / on_request / never。
- **回执。** policy-receipt 可 issue / inspect / revoke / assert，状态 active / expired / revoked；过期或撤销后不能再当授权用。sandbox lease 把「沙箱已套上」变成可检查的事实。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

### Trusted per-Run grants

The Runtime may bind trusted App tool/root grants privately to one Session/Run/authorized-root. They use this same effect ledger and evaluator, never caller-provided origin as authority. Cached effects and dispatch require the original live capability; expiry and restart do not recreate grants. Denies, escalation, hooks and Host restrictions remain stronger. A retired `ask` agent mode reads back as `build` plus an `ask-all` approval tier carried on this same scope for that one Run (`approvalTier`); remembered approvals and App allows still win, as under a Runtime-level `ask-all`. Path grants take the whole root (`"."`) or any normalised relative subdirectory (`"src/app"`); the hard-sensitive floor still refuses under any grant.

### 收口证明（`reconcile`）

`reconcile(ref, proof)` 只收口、不再做。`EffectProof` 四种，前三种 Host 也认（`DispatchProof`）：`host-receipt`（Host 回执）、`known-not-happened`（`why` 可选，收成 `failed`）、`person-confirmed-happened`（人确认已经发生，`why` 可选，收成 `completed`、没有 Host 回执，`Effect.confirmedBy: { by: "person", why? }` 记下来源并随这一笔落盘）。App 按自己的记录查明已经发生的，用 `app-confirmed-happened`：收法一样，记 `by: "app"`，不冒充人说的；Host 那一行只记发生了没有。是不是真人、查得准不准，都由给出它的 App 担保。只有这份证明真把它收了口才记 `confirmedBy`；Host 那边没有这一行时也照人说的收成 `completed`。模型与工具没有通向它的入口。每次 `reconcile` 在审计里记一笔 `effect-reconciled`（哪一笔、哪种证明、收成了什么）。装配根在收口之后刷新子任务投影、解开整棵会话树的停写（见 composition README「一跑里的装配杂项」）。

会话交接从 `stored-policy` 取得原 Effect 的只比较操作，不更改派出次数、指纹和对账状态。App 用 `checkFirst` 中的原引用查 `inspectDispatch`，迟到的 Host 回执仍通过原许可记录一次，按原证明合同核销。交接本身不能作为证明。

### 只活一轮的常驻批准

`remember(rule, { run })` 把一条人批过的规则绑到一次 Run 上：只认 `origin.run` 正好是那一次的提案；不落盘、不进 `remembered()`；**不随子代理派出传递给子 Run**（长期授权由 App 权限服务承接）；那一轮到终态由装配根 `releaseRun(run)` 扔掉（「只这一轮」本来就是这个意思；记住的长期批准不受结轮影响），对已经结束的 Run 它什么都不做；`forget` 照样收得回。

`endRun(run)` 是那一轮的收场：装配根在每次 Run 走到终态时叫（关机时对它取消的那几跑等它落盘），关掉那一轮留下还开着的等待（不论有没有活的等待者——离开计划的确认、脚本或配方步骤留下的审批都算，关联的未派出审批跟着取消），并取消它已批未派的 Effect；之后晚到的回答什么都不授权。已派出、结果未知的不动，照旧进对账。按指纹接着用一笔已有 Effect 只在同一会话、同一跑里，而且重新按此刻的规则求值：此刻说拒就拒，旧批准不再算数。需求见[等人](../../../../docs/product/requirements/kernel/effect-policy/pending.md)的「本轮以后都准」。

它**按来源认**，和上面那条「从不拿调用方给的来源当授权」看起来相反，理由是方向：上面那份是**加出来的**授权（这一轮多给了哪些工具、哪个根），拿来源当凭据就能被伪造来源的人借走；这一份只会比一条不绑的 `remember(rule)` **窄**——就算有谁伪造了来源，拿到的也不会多于不绑的那条本来就给所有人的东西。没有来源的提案一律不认。工具那条路上的来源是引擎在过门那一刻记的。

默认那条写回规则（回答审批时 `remember` 不给 `match`，由 `narrowestMatch` 推）：工具按名字记、不锁完整 JSON 参数；命令仍按整条 argv 作前缀（一个开关就能把试跑变成真删）；路径、出网照旧；界面记**这一家**（哪一台、哪个 origin / 应用身份），不锁动作——点过一次之后打字、跳页不再问；上传、收不回的那一下（`destructive`）与占位 scope（`about:blank`、`desktop:no-app`）仍按动作记（`surfaceRememberMatch`），整家的批准也盖不住上传（`standingCoversUpload`）。人批过的那几条只在「已有授权」那一档作数，不在后面当普通允许。人给的 `match` 必须盖得住这一次批的那一笔，盖不住就记最窄的那条。组织 / 项目下发的询问，人记过的批准免不掉。它也带上**那一笔的类别**：同一个应用里批过一次能撤回的点击，不等于批过一次收不回的「发送」——两笔目标一样，差的正是类别。

界面 scope 的形状核（`assertScope`）对浏览器做归一化：首尾空白、大小写、默认端口、末尾那一个 `/`、主机名末尾的点收下并返回规范 origin；带凭据（哪怕是空的 `https://:@a.com`）、路径、查询串或片段的仍拒。规则那一侧的浏览器 scope 在 `freezeRules` 时用同一个函数归一化，插件清单校验后存的也是归一化的值。桌面 scope 仍按原样精确核——`ui-control` 的切应用那一处不取返回值，替它去空白会让写给规范身份的拒绝认不上。

硬拒绝表里的路径还包括真凭据那一类：和 `context` 的硬敏感名单是**同一份判据**（`hitsHardSensitive`），点名（`grants`）里出现这些路径的整笔也硬拒——批过的 `/` 点名盖不住 `~/.ssh`。

硬拒绝表里的 `dd` 只拦 `of=` 打向块设备（`/dev/` 下除 `null`、`zero`、`stdout`、`fd`、`shm`、`pts` 这类之外的、Windows `\\.\` 原始设备与裸盘符）、系统根（`/`、`/boot`、`/etc`、`/private/etc`、`/proc`、`/sys`、`/usr`、`/var`、`/Library`、`C:\Windows` 等），或**相对路径**（命令主体没有工作目录，按落在最坏处判）的那一发；只读、看帮助、写到说得清的绝对路径的 `dd` 策略不拦。**内置的 Node 与 Tauri Host 目前仍整个拒跑 `dd`**（`NEVER_RUN`），等 Host 那一刀放开。

### 归属上的三项关联（BL-162）

`EffectOrigin` 在 `session / run / character` 之外有三项**可选的**：`toolCall`（模型回复里的 tool call id）、`modelCall`（产生这次调用的那一次模型调用，值就是同一跑里的 `usage-recorded.callId`）、`step`（`{ board, node, generation }`：准备那一刻这一跑绑着的那一步——**只认绑定节点**，它在 `running`、代次还是这一跑开尝试时的那一代才有；后代不看，子任务那一步由子 Run 自己盖）。引擎那几条路由引擎盖：来自循环手里的事实（请求上的 `callId`、这一轮的模型调用编号、任务图此刻的状态），不读工具参数、不按时间先后推；App 经 `effects.prepare` 和 `gate.origin` 给的照收（在 `freezeOrigin` 的判据之内）。**三项只作关联，不作授权**，也都**不进指纹**，所以同一指纹的第二次提案拿到已有的那笔、归属仍是第一个提案人的。收和读同一个判据（`freezeOrigin`）：在却不合规的栏进门就拒（`EFFECT_ORIGIN_INVALID`，零写入）；落盘跟着等待和效果走，读回来这一栏在、却读不成，整条记录算损坏，不在才是没有。**编号超长截断**：`toolCall`、`modelCall`、`step.board`、`step.node` 各自非空，超过 `ORIGIN_STAMP_CHARS`（256，和 SDK 里引用 id 的上限一致）个字符的截到那么长再收（不劈开代理对），是同一个取法（`originStamp`）的一部分——服务商或 Host 给的 id 不归我们管，却会写进每笔副作用的账；引擎盖章、App 经 `effects.prepare` / `gate.origin` 给的、从盘上读回的都走它，超长不拒、不挡工具。空串、不是字符串的仍按不合规拒。读板时只认「板不在」（`TASKBOARD_NOT_FOUND`）：那种情况只是不盖 `step`，别的错误照常抛出，不吞。子 Run 的写带子 Run 自己的编号，不映射回父亲；脚本、配方里的步骤没有 `callId`，也就没有这三项。

### 种类、规则与结论的词汇（2026-11-29，五档）

- `EffectKind` 五档，和 Molis Work 的 `EffectClass` 一致：`read | local_write | exec | external_send | destructive`。归不了类的按 `external_send` 算。
- `RuleEffect` 三种：`deny | allow | ask`；`floor: true` 是地板（拒绝谁也盖不过，询问人记住的批准免不掉），`standing: true`（只对 `allow`）是人批过、以后别再问的那一条。组织和项目来源的规则天生是地板。
- `PolicyDecision.via`：`action_as_grant` / `persistent_grant` / `scope_default` / `tier_default`，和权限口的 `via` 同一套名字。用了 App 的哪条授权在 `grantId`，App 拒绝的不透明载荷在 `detail`。`tightening` 把放行与默认那几档都算「没意见」：外层的「按档该问」不递给里层，里层人记住的批准才命中得了。
- `Effect.deniedBy`：只在拒绝了的那一笔上，`person` 是人说了不，`policy` 是规则拦的或审批没人答就关了；随这一笔落盘，重启后还是原来那个。派不出去的那句话只由 `effectNotAuthorized` 写（写文件、路径改动、回退、命令和别的工具同一句）：人拒绝的照实说是人拒绝的，内部的 `reason` 代号不进给模型的字。
- **只留两样安全默认，不读旧词汇**（零迁移）：`effectKindOf` 把认不得的种类读成 `external_send`（归不了类的不能当只读放行），`normalizeRule`（`freezeRules` 和 `remember` 都走它）把认不得的规则结论读成 `deny`（一条坏规则不能变成放行）。0.1.0-rc 之前的 `safe-read` / `mutate-local` / `hard-deny` / `approved` 等旧词汇不再映射，同样落进这两样默认；落盘的旧结论理由认不得，按损坏处理。插件清单与场景包的 `rules[].effect` 只收 `deny`（硬地板加 `floor: true`）与 `ask`。
- 一笔动作只准备一次：登记带 `subjectOf(args)` 的工具（写文件、跑命令、界面动作这几样）由副作用的主人（工作区、界面）送进链，工具那一层只递加严、归属和「该问人时怎么等」；不再有 `OWNER_TOOL_ASK` 那条私下的标记链。
- 交互进程开起来时那一道门也盖住之后往这个会话里写：开进程成功后链上记一条只属于这一跑、只认这一个会话（`stdin` + 会话号）的人批过的允许；地板与显式拒绝照样盖得过它。

副作用链保留唯一状态和持久化入口；`remembered-rules.ts` 管批准规则的 Run 生命周期，`pending-effects.ts` 管关联 Pending 与 Effect 的原子结算，`dispatch.ts` 管 Host 派出、回执和对账（派出许可的有效期跟着 `dispatch({ timeoutMs })` 走、再加 30 秒缓冲，不给按一分钟，只是给 Host 的提示——Host 收口不看过期；派出之后**已知的结果**——做完、明确失败——落盘写不下去就再写一次（第一次撞上 `STORAGE_CONFLICT` 先重读一次盘上那一笔：仍是本进程写下的 `dispatching`、派出次数相同才按新版本重写，别的 Runtime 已收口或记录已删就不覆盖、不重建），仍不行就经装配根记一笔 `ledger-write-failed`，内存里照样是那个结果、不伪造成对账，抛出的是这一下自己的错而不是存储错；盘上留着 `dispatching`，重启时按 Host 派出栅栏重新分类。结果真未知的写照旧进对账，113-7 `E-03`；**读不进对账**：`read` 种类的一笔在开派出、收口、落盘出错或重启后停在 `dispatching` 说不出结果时一律收成 `failed`，并在 Host 那边收口成失败、那一行不停在 `unknown`——底线 #3「纯只读绝不推进对账态」），`surface-scope.ts` 管界面 scope 的形状核与归一化（驱动报的、插件清单声明的、规则里写的三处共用）。拆分不增加派出入口或独立写链。

会话目标复用已经派发的真实写入及完成回执。派发不等于成功，未知结果仍归对账。只向调用者提供引用与种类。

### 应用提交与执行口

受信 App 用 `runtime.effects.submit` 提交自有操作，`answer` 回答待决，`waitForDecision` 等待决定。App 的执行回调只可派出应用自己提交的操作。SDK 保留引擎来源与 Run 权限、时钟、重放、过期和终态释放。`pendings` 只给读取与订阅。领域拥有唯一账本，装配根仅提供时钟和 Runtime 存活检查。详见[受信应用操作](../../../../docs/product/requirements/kernel/effect-policy/chain.md#受信应用操作)。应用负责调用前复核、业务操作与长期偏好，人在应用内决策，Host 负责最终回执。没有变更运行期限和权限模式。

`resolveUnreadable` 仅核销已报告的不可读记录。结果未知的写要求人确认已发生或已查明未发生。只读恢复不能改变已观察的写版本。关机后原待批记录仍可重开，旧句柄的等待以 `RUNTIME_NOT_READY` 结束。请求键确定应用操作的存储地址，提交前后仍核实完整输入和当前政策。多台同时写入同一份目录时，冲突方重新打开最新版本，不按旧快照覆盖。

Runtime 使用握手确定的应用标识隔开 Host 的派发记录。相同请求键在另一应用的执行、检查、核销互不影响，公开回执仍带原键。版本号与进程号不参与分区，重启继续查原记录。

派发地址改变对应 Effect 存储格式 2。发布前零迁移，升级和回退分别使用隔离数据目录。遇到之前的格式会报告不可读，旧版在途写保持需人工对账，不能把新地址无记录当作未发生。

### 用原会话和执行编号回读

按两级来源在当前 Runtime 的已恢复记录与已提交操作中查找。`effects.pendings.readByOrigin({ session, run })` 返回该次执行的原问题，包括已结束的，`effects.readRecovery({ session })` 只查看所选会话及无法确定归属的风险，省略参数查看全量。索引只含编号，按原存储口查验正文，不能恢复回答资格或覆盖新版本。运行中需观察另一进程新建的记录时，按单一写主人约定重开 Runtime。

不可读操作有版本时用原版本核销。信封本身已损坏且无版本时，Host 必须在同一事务内确认仍损坏才可清理。已被其他主人修复的记录不能删除。

原生工作区提案可携带内部审阅发布口，操作账按本次准备的最终决定调用。应当等待的提案在审阅落定前不可见，拒绝或复用不发布。App 接口仍只接收已存在的资源引用，不接收发布函数。

命令执行方式随 PolicySubject、PermissionTarget、最窄 RuleMatcher 和落盘审批保存。显式省略方式的常驻规则保持跨方式。等待审阅发布时不持有操作账写队列，同一操作复用提交，返回时重新检查授权与当前策略。拒绝或取消释放已确认未挂接的材料，丢失提交确认时核对整批原记录。

运行中问答与停放后的重送共享题主和答案判断。按原题型、所属会话与运行、已落选择比较，文字答案保持原文。已落盘的回答不因重送被另一份答案替换。

### 预先同意某一项写后检查

App 通过 `effects.remember` 或权限服务声明[精确匹配](../../../../docs/product/requirements/kernel/effect-policy/rules.md)。只对 SDK 从实际落盘回执派生的前台命令有效。检查不扩展同一程序的普通命令权限，App 提案不得自报 `afterWrite`。运行中撤销仍走原权限服务，持久效果及审批记录保留匹配所需事实。授权时长由 App 与用户决定。

例如应用已经取得用户对一项检查的同意，可以用以下命令登记。`rootRef` 来自本次工作区授权。临时同意可用 `remember` 的 `{ run }` 选项或权限服务的候选授权。换回旧 SDK 前，停用相应声明并回到逐次审批。

```ts
const checked = checkAfterWriteCommand({ executable: "node", argv: ["--check", "src/index.js"], cwd: ".", timeoutMs: 10_000 })
if (checked.ok) {
  runtime.effects.remember({
    source: "user", standing: true, effect: "allow", kinds: ["exec"],
    match: { what: "after-write-check", rootRef, path: "src/index.js", ...checked.command }
  })
}
```

`dispatch` 的 `run` 第二个参数 `late` 收「晚到的结果」：这一笔停在 `reconcile-required` 之后，动手的那一方确知结果，就先关 Host 那一行，再走同一个 `reconcile`。收了口的由 `runtime.effects.subscribeSettled` 告诉 App；收成做成的，同一棵会话树里正在跑的 Run 会收到「已经做完，别再做」。

派出超时和明确需要对账的错误共用同一判断。进程清场据此判断是否还可能存在子进程。普通启动被拒保持失败，未知写不重放。

提交前用 validateQuestionnaireAnswer(pending.questions, answers)。应用配置的答案预算随冻结问题进入同一条存储记录。开题后更改配置不改变这次等待，模型 schema 不新增 maxOtherChars 或 maxReferenceChars。

无 Session 的应用派出按明确 Run 与原操作核对，未知写不阻止可区分的独立请求。恢复记录清除前重新读取，已恢复的活记录不能当坏行清掉，Host 原派出标记仍生效。归属不明时在途 Run 只收到不含其他会话详情的核销提示。
