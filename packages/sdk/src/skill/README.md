# skill

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/skill/`](../../../../docs/product/requirements/modules/skill.md)
> 进入队列：第 14 段

## 唯一职责

可安装的技能包：定义、发现、调用。有限步骤或内嵌/分叉执行。

## 不拥有

真正动手仍走 `tool/` 和 `effect-policy/`。不是 Agent 循环本身。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/definition.ts` — 有版本的登记。**按精确引用取，没有「取最新」这个入口**；有限 vs 完整包登记时就分得开；缺能力的不进本轮目录（列出来再说「用不了」等于让模型反复试一件做不到的事）；`autoSelectable` 默认关；注销只影响之后的解析，**进行中的 Run 握着派出时冻住的那一份**。
- `core/discovery.ts` — 扫约定目录。**这个模块的入口只有一个「读文件」的 Port**，结构上就没有跑 payload 的可能——挡住「发现时把脚本跑一遍」最可靠的办法是不给它这个能力。目录只有名字和一句说明，正文经资源引用。本 Run 冻住。
- `core/invoke.ts` — 准备意图 + 接受前复验指纹。**权限岛求交，只收窄**；清单要的比给得出的多算扩权尝试，不是「尽力给一部分」；缺密钥在准备阶段就说，**不到对话里去要**。

## 旧实现做过什么（行为参考）

下面是 `skill` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **清单。** 身份、状态（active / disabled / tombstoned）、来源（app / directory / git-pack）、触发（人能不能点、能不能自动调）、幂等（none / caller_key / pure）、要不要密钥。
- **三种跑法。** finite：有限步 DAG，有步数上限，**成环就拒绝**，一步失败按 on-error 处理，可以 resume。INLINE 内嵌一小段。FORK 分叉出去另跑。invocation-handle 记这次调用、子调用和 yield，给 Host 对账。
- **发现和安装。** discovery 带预算和截止时间，避免扫技能树扫到天荒地老。register / update / unregister pack，可以钉某个 git commit。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
