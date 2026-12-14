# skill

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/skill/`](../../../../docs/product/requirements/modules/skill.md)
> 进入队列：第 14 段

## 唯一职责

可安装的技能包：定义、发现、调用。有限步骤或内嵌/分叉执行。

### 三册「装东西」怎么分

现在有三处都在「把外面的东西装进来」，容易看混。分法是**装的是什么**：

| 册 | 装的是 | 装完之后 |
| --- | --- | --- |
| [`skill/`](../skill/README.md) | **一个技能包**：一堆文本文件 | 出现在技能目录里，可以被点名调用 |
| [`plugin/`](../plugin/README.md) | **一包声明**：技能、钩子、工具、MCP 的引用 + 权限说明 | 各域自己去登记（这一册只递过去，不替它们登记） |
| [`scenario-pack/`](../scenario-pack/README.md) | **一套专业剖面**：舰队、计划配置、按模块的配置、贡献的工具 | 换掉这套 SDK 的默认剖面（但换不掉硬边界和地板） |

**「来源说明符要安全」这条规矩三册共用一份**（`skill/core/install.ts` 的
`assertSkillSource`）：本机目录，或者 git 仓库加任意引用（提交、分支、标签、
短 SHA）；只拒会变成 git 参数注入或会跑命令的传输。各写一份的话，放松了其中
一处，另外两处会安静地继续严着。

## 不拥有

真正动手仍走 `tool/` 和 `effect-policy/`。不是 Agent 循环本身。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.skill.maxSummaryChars`（默认 `DEFAULT_SKILL_SUMMARY_CHARS` = 8 000；写坏的夹到至少 1 并记开发期诊断，113-7 `OM-C05`）、`config.skill.maxBodyChars`（仅显式指定时限制模板和填参后长度，默认不按长度拒绝）、`config.skill.autoSelect`（**默认关**——只管要不要把目录预先摆进提示；`find-skills` / `read-skill` 一直可用）。
- **不可配（硬边界）：** 技能改不掉工具闭集；权限岛 = 清单 ∩ 父亲 ∩ Host，只收窄（温和求交，不报错）；schema 声明了 `properties` 时只填声明过的参数名；取包每条 git 命令都带 `SAFE_GIT_FLAGS`（`core.hooksPath=/dev/null`、子模块与 LFS 过滤器关闭、`protocol.allow=never` 只开 https / ssh / 人点名的本地路径、凭据助手清空、`core.sshCommand=ssh`），环境只透传 `PATH` 与代理变量——不给 `HOME` / `XDG_CONFIG_HOME`（用户级 git 配置进不来），也不给任何 `GIT_*`；Host 还会按硬名单剥掉 `SSH_AUTH_SOCK`、`LD_*` / `DYLD_*`、`NODE_OPTIONS`、`GITHUB_*` 与各种 `*_TOKEN`。**私有 Skill 仓库只能走 HTTPS（凭据由 App 提供），不支持 SSH agent 认证**；认证失败时错误消息会这样说。git 自己连网、不经 Host 出网通道，所以 `createGitSkillFetcher({ egress })` 在起 git 之前用 Host 那同一把地址判断（`assertResolvedAddressesArePublic`）核主机：私网、链路本地、云元数据拒，回环跟 App 给 Host 的回环开关走，名字解析出的所有地址都核；拒了就是 `NETWORK_TARGET_DENIED`，git 一次都不起。重定向关闭（`http.followRedirects=false`）。DNS 重绑定在这条路上钉不住（git 会自己再解析一次）。**本机 git 来源（绝对 / 相对路径、`file://`）由 git 直接读，不过 Host 的路径闸**：只收 App 自己选定的本机路径，绝不转发从不可信处拿到的本机路径（目录列表、场景包声明、模型输出）；要按授权根读，用 `kind: "directory"`。
- **用户可调：** 谁能改哪份 Skill 归消费 App 的权限层（Work 的 `asset:edit:skill:<id>`），SDK 不设版本锁。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/definition.ts` — **只留最新版**的登记：身份就是唯一 `id`，同 `id` 再登记就原地覆盖、保存即生效；形状由 `recipe` 是否存在推出（有配方 = `bounded`）；`SkillResource.kind` 是可选自由标签；缺能力的不进本轮目录，其余全部可发现；注销或覆盖只影响之后的解析，**进行中的 Run 握着派出时冻住的那一份**。`SkillRegistry.snapshot()` 提供包含嵌套参数、配方、工具需求和来源的隔离定义；composition 在启动时取一次，目录、绑定检查、调用和提醒共享它，后续根信任仍实时检查。
- `core/discovery.ts` — 扫约定目录。**这个模块的入口只有一个「读文件」的 Port**，结构上就没有跑 payload 的可能——挡住「发现时把脚本跑一遍」最可靠的办法是不给它这个能力。目录只有名字和一句说明，正文经资源引用。
- `core/invoke.ts` — 准备意图 + 接受前复验指纹。**权限岛温和求交，只收窄**：清单里有、这一跑没有的工具就是不给；缺密钥在准备阶段就说，**不到对话里去要**——「配好了没有」按凭据**名字**答：Runtime 记下经 `runtime.credentials` 写入 / 替换 / 查看过的标签，用到时再向 Host `inspectCredential` 核一次状态，明文从不经过 JS（113-7 `OM-C05`；Host 没有列凭据的口，重启后要 App 再 `inspect` 或写一次才认得）。有配方的技能点了 `fork` 也就地跑完（回执 `mode: "inline"`），不再报 `RECIPE_NO_EXPANSION`。`fillSkillBody` 字符串原样填、其余按 JSON；有 schema 先校验、只认声明过的名字为占位；无 schema 也收参数，但只进 `$ARGUMENTS`。回执带 `contentFingerprint`，说清跑的是哪一份内容。
- 有限配方在某一步取消、或已派出的写结果未知时停止，错误保留原码，带上前面成功步骤的编号、工具名与脱敏回执摘要；仅已核实的未知写进入对账。
- `core/install.ts` — 装包：来源说明符只守注入；扫描命中进安装结果的 `warnings`，不拒装。
- `plugin/git.ts` — 默认取包器，经 `SkillFetchPort` 读取或派出所需 Host 操作；包公开 factory/type 的补充合同见 [skill-fetcher-entry.md](../../../../docs/slices/skill-fetcher-entry.md)。

## 旧实现做过什么（行为参考）

下面是 `skill` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **清单。** 身份、状态（active / disabled / tombstoned）、来源（app / directory / git-pack）、触发（人能不能点、能不能自动调）、幂等（none / caller_key / pure）、要不要密钥。
- **三种跑法。** finite：有限有序清单，App 选步骤数。先整份核对授权和不可扩张的工具范围，按快照逐步执行，失败或取消保留已执行回执。INLINE 内嵌一小段。FORK 分叉出去另跑。invocation-handle 记这次调用、子调用和 yield，给 Host 对账。
- **发现和安装。** discovery 带预算和截止时间，避免扫技能树扫到天荒地老。register / update / unregister pack，可以钉某个 git commit。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。


Skill 权限岛同样支持本 Run 已装配的 App/场景包工具；仍受原 Run、角色、Session 可见性及实际策略约束。交互式 recipe ask 与直接 Run.cancel 等待 pending 的既有缺口未在本次扩大修复，见 [合同与验收](../../../../docs/slices/skill-contributed-tools.md)。

工具结果回读只承认原始注册。每次注册或更新产生新的不可变引用，快照独立持有目录，按当前角色清单和所需工具复核。注销、换装、移出清单均不能继续读取旧结果。

平台升级的 [Skill 声明](../../../../docs/product/requirements/modules/skill/discovery.md)由 skill 解释。parseSkillMarkdown 在授权后拆声明与正文，发现只交目录和逐文件问题。相同名称的候选由 App 分配身份。读取经已有 Workspace 或 App 的目录读取口。元数据的工具、适用范围与连接器都是提示，不能扩大本轮权限。

行内正文、回执、调用事件与实时授权见[调用](../../../../docs/product/requirements/modules/skill/invoke.md)。正文在授权后才取，预览与模型上下文分别按各自预算处理。

公开 `discoverSkills({ read, ... })` 接受原有异步数组读取器或逐份返回 `{path,text}` 的异步迭代器。索引与输入正文分离，保留必要元数据、摘要、冲突和坏文件提示。摘要预算归 App，目录项数不设额外限制。Runtime 扫描沿同一入口逐份传递。

### 从任务路由迁到明确选择

`router` 与对应路由类型已退役。登记只校验声明、相对路径和身份。说明、参考材料和用途的业务长度及数量归消费方。目录读取不取参考正文，技能安装和调用权限不变。用户或模型可决定是否采用任意条目。传空名单就没有技能可见。

```ts
const visible = runtime.skills.catalog({ capabilities, ids: selectedIds }).entries
await runtime.startAgentRun({ ...request, agent: { ...request.agent, skillNames: visible.map(entry => entry.id) } })
```

`fromRoot` 的声明可以在应用里只读发现。进入模型前还要过授权和实时信任，按数据交付，不能提升为开发者指令。`find-skills` 按显式条件检索，只有查询发起者选择数量时才按该值截取。

删除 MAX_RECIPE_STEPS。应用需要业务额度时按自己的 steps.length 判定，预检仍调用 precheckRecipe。会新增动态步骤或进行工具发现的系统入口留给外层 Agent。

安装用 installSkill({ ..., limits: { maxBytes } }) 可只指定 UTF-8 字节预算，maxFiles 同理。不传则不设业务上限。SkillFetcher 仍收到数字，未选的维度为 Infinity。授权目录与敏感路径保护始终有效，目录深度不作为授权判断。

installSkill({ ..., signal }) 把可选取消信号传到 fetch(source, limits, signal) 和 commit(pack, signal)。同一 installed 对象与 id 只允许一个在途安装。真实存储写主人须在提交点复核取消和目标不存在并原子创建，提交成功照实回执。

App 选择安装源和工作区下的专用暂存目录。检出通过 SkillFetchPort 的同一条 Host 命令链执行。临时 Git 元数据仅供此次检出，不能写项目仓库，不能作为 Skill 文件返回。未经授权的仓库、取消、启动失败均不触发第二条执行路径。

脚本与配方各自预检并固定输入，按原权限求交。两者共用 tool 的串行执行器、步骤间取消、超时前回执、普通失败停止和已核实的未知写传播。脚本的循环、表达式与显式预算仍由脚本解释。配方保持静态，不引入循环或新执行后端。
