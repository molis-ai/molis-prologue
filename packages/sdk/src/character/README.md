# character

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/character/`](../../../../docs/product/requirements/modules/character.md)
> 进入队列：第 15 段

## 唯一职责

这次谁在干活：人设、提示词、技能与工具绑定、启用停用。

## 不拥有

不是 Agent 循环。完全关掉仍要能干活——没有它走默认执行者。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.character.includeBuiltIns`（默认关——内置的是样例，不是产品默认）。
- **不可配（硬边界）：** 人设改不掉工具闭集与审批档；档案偏好只和天花板求交，**绝不扩权**（工具取交集、沙箱取更严）。
- **用户可调：** 谁能改哪份档案归消费 App 的权限层（Work 的 `asset:edit:character:<id>`），SDK 不设版本或草稿/发布锁。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/profile.ts` — **只留最新版**的档案 + 冻住。身份就是唯一 `id`：`create` 即可用，同 `id` 再保存就原地覆盖；可带一小段内联 `persona`。**没有 Character 也能跑**：`defaultExecutor` 不是一份隐形的档案，它就是「这一次本来有什么」。冻结 = 偏好 ∩ 天花板 ∩ 可用：工具、技能、MCP、长指令、模型用不了的那几样不冻进来（`freeze({ knownTools })` 给了这台 Runtime 上存在的工具名时，档案里根本不存在的名字也一并滤掉）（模型回落到这一跑本来的），比天花板宽的沙箱夹到天花板——不报错，也绝不扩权。**记忆偏好不写时：这一跑装了记忆（`hasMemoryScene`）就读，不写**（`memoryPolicyOf`）；不绑档案的默认执行者不读（`A-04` 另议）。开跑、接管与派子 Agent 冻的都是那一刻最新的档案（求交夹紧）；注销或覆盖只影响之后的解析，运行中的 Run 握着冻住的那一份。

## 旧实现做过什么（行为参考）

下面是 `character` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **角色快照。** 名字、状态（active / disabled / tombstoned）、skill / tool / mcp-server 绑定、时间戳、prompt-template、开发者指令、permission-profile、memory-policy。字段闭集，不夹带路径或可执行回调。
- **绑定可能不可用。** 某条 skill/tool 可能 missing、disabled、stale、denied。persist-bindings 按版本改绑定，**对不上版本就冲突，不偷偷用过期工具表**。
- **启用、停用、删除都是比版本写入**，走 CAS，避免两人同时改同一角色互相覆盖。
- **可以从目录安装。** catalog-install 对上内容摘要才收下。
- **这次运行用谁。** executor-kind 是「指定角色」还是「默认执行者」；execution-profile 预设 default / worker / explorer，**只是角色侧口味，不代替 Agent 的 plan/build/ask/debug**。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
