# 延后了工具，find-tools 就在场

> 状态：done（2026-10-16）。消费侧（Molis）发现的缺陷修复，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。需求见 [工具按需带形状](../product/requirements/modules/tool/deferral.md)「搜索入口跟着延后走」；接着 [`found-tools-declared.md`](./found-tools-declared.md)。

## 完成后能做什么

1. 一轮只要延后了工具，`find-tools` 就**带着名册在场、调得动**，不看开始输入的名单和这一次的角色点没点它。
2. 名单和角色都没点 `find-tools` 时，延后的工具照样有名字可看：先找再调、照名册上的名字直接调，都调得动。
3. 一条都没延后时照旧：`find-tools` 不在请求里，名单没点它的照旧调不到。

## 当前问题与证据

- `visibleToolSpecs` 让系统工具和目录里的工具过同样四道筛（绑没绑、这一轮的名单、这一次的角色、点了的连接），`find-tools` 也在其中。延后只从闭集外面挑，而延后的名字只写在 `find-tools` 的说明里。所以名单或角色没点它，延后照样发生，名册却跟着它一起没了：模型手上的工具少了一截，而它不知道还有别的。硬点 `find-tools`，Model 那道门报「没声明」；它就算声明了，名单没点它时 Tool 那道门也报 `AGENT_TOOL_NOT_ALLOWED`。
- Molis（2026-10-16）：Coding 的 `writers` 角色点了 11 个宿主工具，没有 `find-tools`；Molis 的界限是 `deferToolSchemasBeyond: 20`。给它 10 个动作或 MCP 工具，一轮就是 21 个，动作工具全被延后，名册看不见。Coding 别的角色派出的 Character、外部和 Agent 写出来的插件角色，点的工具一多也会落到这里。

用户 2026-10-16 选在上游修：不在开跑时拒，也不要求每个角色都点 `find-tools`。没选的两条的理由写在需求分册里。

## 调用链与写主人

```text
这一轮给模型的工具
recipe.splitSpecs → visibleToolSpecs（四道筛）→ splitDeferredTools
→ withSearch：延后了东西、而 present 里没有 find-tools → 把闭集里那份 find-tools 加进 present
→ declaredSplit（取过的照常声明）→ toolSpecs：deferred 空就摘掉 find-tools，否则把名册写进它的说明

调用
loop-model-call（提前开跑）/ loop-tools（Tool 那道门）/ loop-reply（明文调用提升）
→ isToolCallable(recipe, name) = isToolAllowed(frozen, name)
                                 ∨ (name = find-tools ∧ recipe.listedToolNames() 非空)
→ invoker → toolRunner.findTools（只在这一轮延后的那几个里找）
```

- 摆不摆出它、收不收它的调用，是同一个判据：这一轮还有只列了名字的（`listedToolNames`，即 `declaredSplit().split.deferred`）。
- 写主人不变：`tools-found` 仍由这一跑的工具执行器写。

## 四层

- **硬边界：** `find-tools` 只在这一轮延后的那几个里找，而它们已经过了名单、角色和连接那几道筛：它交出的形状都是这一轮本来就调得动的，不放宽什么。没延后时照旧摘掉、照旧按名单拦。闭集照旧永远带形状。脚本（`run-script`）里能调哪些系统工具照旧只认名单。
- **可替换：** 无新槽。
- **App 可配：** `deferToolSchemasBeyond` 不变。角色点不点 `find-tools` 不再影响延后的工具看不看得见。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：装配根在延后时补上 `find-tools`；`isToolCallable`，用在 Tool 那道门、提前开跑和明文调用提升三处；同一个 Run 接管换上的角色照同一条。
- 不包含：派出去的子 Agent（它的天花板是闭集，`dispatch-subagent` 的 `tools` 只认系统工具，孩子那一轮从不延后）；`run-script` 的名单；公开面（`isToolCallable` 不导出）。

## 允许修改路径

`packages/sdk/src/agent/core/{start-input,loop-tools,loop-model-call,loop-reply}.ts`、`packages/sdk/src/composition/core/agent-run-recipe.ts`、`packages/sdk/test/tool-deferral.test.ts`、`docs/product/requirements/modules/tool/deferral.md`、`docs/product/requirements/engines/agent/start-input.md`、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：延后了，`find-tools` 带名册在场；先找再调、照名字直接调都调得动。延后的都找过了，名册空了，它就摘掉。
- 失败：没延后时硬点 `find-tools`，照旧被 Model 那道门整批拒，给一次纠正。
- 取消：没有新的取消点。
- 恢复：判据每一轮现算，从 `tools-found` 接上的取过的照旧算声明的。没有新的账。

## 验证与完成标准

`tool-deferral.test.ts`「没点 find-tools 的角色和名单」，界限 3、角色或名单点 `read` 和 5 个目录工具：

1. 角色没点它：第一次请求带 `find-tools`，名册上有 5 个；先找再调，没有纠正，没有 `AGENT_TOOL_NOT_ALLOWED`，找到的下一次请求带着形状。
2. 名单没点它（不绑角色）：同上。
3. 照名册上的名字直接调：名字在名册上、请求里没有它的形状，调用进了工具链。
4. 没延后（界限 10）：请求里没有 `find-tools`，5 个都带着形状；硬点被整批拒。
5. 延后的都找过了：下一次请求 5 个都声明、没有 `find-tools`；再点它被整批拒。
6. 同一个 Run 接管给没点它的角色：下一轮带名册，先找再调都调得动。
7. 子运行：父亲那一轮延后了、带着 `find-tools`；派出去的孩子（角色只点 `read`）请求里只有 `read`。

2026-10-16 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 退出码 0。
- 全库 `vitest run`，除去 `desktop-computer-use.live`（它会操作真实桌面，按用户的规矩不跑）：354 个文件里 348 通过、6 跳过；3938 条通过、21 跳过、0 失败。
- 1～7 里除 4 以外的 6 条，在旧实现（`33274992` 的 `src`）上失败。4 在旧实现上也过：它守的是新行为不越界。7 在旧实现上只败在父亲那一轮没有 `find-tools`；孩子那一半本来就成立，钉的是孩子从不延后。
- 消费侧：Molis 换包后加两条用例，`writers` 加 10 个查询动作，先找再调、照名字直接调各一条，在旧包上失败。不跑真实模型评测。
