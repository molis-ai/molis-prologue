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

**插件和场景包已经共用一套身份和来源**（`kernel` 的 `isPackageIdentity` 与 `PackageSource`：唯一 `id`、没有版本号、
`inline` / `directory` / `git` 任意 ref，只是出处、不分信任档）。技能安装这一册还在用自己的 `SkillSource` 与
`assertPinnedSource`（本机目录或完整 40 位提交），等技能去版本那一刀改成同一个 `PackageSource`。

## 不拥有

真正动手仍走 `tool/` 和 `effect-policy/`。不是 Agent 循环本身。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.skill.maxSummaryChars`（默认 200）、`config.skill.autoSelect`（**默认关**——开着等于替 App 决定「模型可以自己找活干」）。「装多少个」还没有上限，等本模块推进时定。
- **不可配（硬边界）：** 技能改不掉工具闭集；权限岛 ⊆ 父亲 ∩ Host ∩ 策略；正文里的参数按 JSON 字面量填，不按原样拼。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/definition.ts` — 有版本的登记。**按精确引用取，没有「取最新」这个入口**；有限 vs 完整包登记时就分得开；缺能力的不进本轮目录（列出来再说「用不了」等于让模型反复试一件做不到的事）；`autoSelectable` 默认关；注销只影响之后的解析，**进行中的 Run 握着派出时冻住的那一份**。`SkillRegistry.snapshot()` 提供包含嵌套参数、配方、工具需求和来源的隔离定义；composition 在启动时取一次，目录、绑定检查、调用和提醒共享它，后续根信任仍实时检查。
- `core/discovery.ts` — 扫约定目录。**这个模块的入口只有一个「读文件」的 Port**，结构上就没有跑 payload 的可能——挡住「发现时把脚本跑一遍」最可靠的办法是不给它这个能力。目录只有名字和一句说明，正文经资源引用。本 Run 冻住。
- `core/invoke.ts` — 准备意图 + 接受前复验指纹。**权限岛求交，只收窄**；清单要的比给得出的多算扩权尝试，不是「尽力给一部分」；缺密钥在准备阶段就说，**不到对话里去要**。
- `plugin/git.ts` — 默认取包器，经 `SkillFetchPort` 读取或派出所需 Host 操作；包公开 factory/type 的补充合同见 [skill-fetcher-entry.md](../../../../docs/slices/skill-fetcher-entry.md)。

## 旧实现做过什么（行为参考）

下面是 `skill` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **清单。** 身份、状态（active / disabled / tombstoned）、来源（app / directory / git-pack）、触发（人能不能点、能不能自动调）、幂等（none / caller_key / pure）、要不要密钥。
- **三种跑法。** finite：有限步 DAG，有步数上限，**成环就拒绝**，一步失败按 on-error 处理，可以 resume。INLINE 内嵌一小段。FORK 分叉出去另跑。invocation-handle 记这次调用、子调用和 yield，给 Host 对账。
- **发现和安装。** discovery 带预算和截止时间，避免扫技能树扫到天荒地老。register / update / unregister pack，可以钉某个 git commit。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。


Skill 权限岛同样支持本 Run 已装配的 App/场景包工具；仍受原 Run、角色、Session 可见性及实际策略约束。交互式 recipe ask 与直接 Run.cancel 等待 pending 的既有缺口未在本次扩大修复，见 [合同与验收](../../../../docs/slices/skill-contributed-tools.md)。
