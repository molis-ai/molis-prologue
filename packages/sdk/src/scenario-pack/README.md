# scenario-pack

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/scenario-pack/`](../../../../docs/product/requirements/modules/scenario-pack.md)
> 进入队列：第 20 段

## 唯一职责

情景包机制：包从哪来、记忆能写到哪、开关怎么算。

### 三册「装东西」怎么分

现在有三处都在「把外面的东西装进来」，容易看混。分法是**装的是什么**：

| 册 | 装的是 | 装完之后 |
| --- | --- | --- |
| [`skill/`](../skill/README.md) | **一个技能包**：一堆文本文件 | 出现在技能目录里，可以被点名调用 |
| [`plugin/`](../plugin/README.md) | **一包声明**：技能、钩子、工具、MCP 的引用 + 权限说明 | 各域自己去登记（这一册只递过去，不替它们登记） |
| [`scenario-pack/`](../scenario-pack/README.md) | **一套专业剖面**：舰队、计划配置、按模块的配置 | 换掉这套 SDK 的默认剖面（但换不掉硬边界和地板） |

**三册共用一套身份和来源**：身份是一个非空 `id`（推荐 UUID，`kernel` 的 `isPackageIdentity`），
**没有版本号**——升级就是另一个 `id` 的新包，同一个 `id` 重装就是它回来了；展示名可以重名。来源是同一个
`PackageSource = { kind: "inline" | "directory" | "git", ... }`（Git 收分支、标签或提交），**只是出处，
不分信任档**；`official` 至多是展示标签，零行为差异。可执行工具由会话装配，不进入全局登记表。

**「来源说明符要安全」这条规矩三册共用一份**（`skill/core/install.ts` 的 `assertSkillSource`；插件、场景包经
`plugin/core/install.ts` 的 `assertPackageSource` 借它）：本机目录，或者 git 仓库加任意引用（提交、分支、标签、
短 SHA）；只拒会变成 git 参数注入或会跑命令的传输。各写一份的话，放松了其中一处，另外两处会安静地继续严着。

## 不拥有

不拥有被打包的能力本身。

## 可配与可换

App 选择声明式预设、角色和工具实现，用户在应用里选择启用哪些。配置由 Runtime 按既有优先级合并，包无法撤销地板或接管系统工具。官方与第三方都用会话的 DynamicTool。写后检查仍由 Agent 接收 resolveCheck。

## 落点

core 校验预设、绑定角色并提供回滚。plugin 提供官方声明和可选登记项。api 只导出预设、解析与校验合同。Session 拥有当次工具，Tool 负责校验和调用，Runtime 在开跑时组合，Host 强制执行。

## 当前消费合同

```ts
const tools = [{ registration: CODING_TOOLS.symbols, run: findSymbols }]
const session = await runtime.sessions.create({ pack: OFFICIAL_CODING_PACK, tools })
await runtime.sessions.open(session.ref, { tools: [] })
```

原来用 pack.tools 和 executors 的调用方直接交 tools，每项携带自己的 parameterBranches。无需安装包或登记全局执行器。无参数重开保留进程内绑定，换包时只采用本次传入的工具，已启动的 Run 保留快照。只持久化 packId，重启交给 App 的 packResolver 返回 { pack, tools }。未解析时不装载工具，解析错误记录 pack-restore-failed。显式换绑失败保留原绑定。

## 旧实现做过什么（行为参考）

下面是 `scenario-pack` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **包从哪来。** 旧实现 source-kind：local、fixed-git、catalog-draft、app-embedded；现役收成共享的 `PackageSource`（inline / directory / git），不分信任档。路径和签名不写进这层。
- **记忆能写到哪。** memory-scope：session / character / app / owner。
- **能不能写记忆。** memory-write-policy：deny、explicit-only、policy-governed。**没有「默认自动记」这一档。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

同包同名角色的读写权限或已绑定技能不同时，使用不同的 Character 引用，释放时保留其余会话仍引用的档案。换绑时核对已登记和已停用的 Runtime 名字，运行前对当时目录再核一次。显式换包完成后，先前未完成的解析不能再写回会话。

预设提供 skills 时，只有其中已装配且满足权限的技能能进入该 Run 的目录。rules 中的 deny 和 ask 经原有效果链与策略快照生效，不向其他会话传播。工具期限使用该 Run 合并后的 config.tool.maxTimeoutMs，App 的显式配置优先于预设。

受控派出时子会话只继承父 Run 冻结的预设和会话工具，父 Run 的一次性工具覆盖只在派出的首跑使用。子记录与 packId 一起创建，重启后继续先按 packResolver 还原角色。公开会话分叉不接受装配参数。

同一角色只复用同一场景登记且定义相同的档案。按会话生效的动态工具、可用系统工具、目录和包技能清单解析必需能力，换工具或重开重新计算。并发普通打开共享恢复，显式设置工具或清空工具优先于解析器。App 以 rosterOf 返回的引用派发，不拼接角色 id。

解析器暂时不可用时，显式设置的工具（包括空清单）在当前进程中保留。后续打开按新显式选择、已有明确选择、解析器的顺序取用。

重启后续跑预设子任务可省略角色。若显式传入，请在打开子会话后从 `sessions.rosterOf` 取当前引用。已指向其他档案的旧引用不可使用，原派发的权限边界仍然有效。
