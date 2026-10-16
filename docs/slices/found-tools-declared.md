# 延后的工具调得动；检查器说出参数形状

> 状态：done（2026-10-16，#28 合入 `e4afd1a7`；消费侧换包与重跑见下面第 6 项）。消费侧（Molis）发现的缺陷修复，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。需求见 [工具按需带形状](../product/requirements/modules/tool/deferral.md)；检查器口见 [`taskboard-collaboration.md`](./taskboard-collaboration.md)「外部条件：检查器口」。

## 完成后能做什么

1. 延后的工具**不搜也调得动**：模型照 `find-tools` 说明里的名字直接调，调用进工具链，参数仍按真 schema 核。
2. `find-tools` 交出过形状的，**这一跑之后的请求照常声明**它；接着这段历史的下一跑（等待结束、重启之后）也声明。
3. App 的检查器可以说出参数形状：`board-wait` 的 `params` 按各检查器的 schema 写类型；登记时先按点名那个检查器的 schema 核，再轮到它自己的 `checkParams`。

## 当前问题与证据

- 延后的工具谁都调不到。b3b64181（2026-09-20）在 Model 那道门核「模型叫的是不是这次请求声明的」，延后的名字不在声明里，整批报 `MODEL_TOOL_NOT_DECLARED`。`tool-deferral.test.ts` 那条「延后了的工具照样调得动」只断言工具结果里没有 `find-tools`，被拒的调用不产生工具结果，所以一直是绿的。搜过也没用：找到的形状只写进一条工具结果，之后的请求仍不声明它。
- Molis（MiniMax-M3，2026-10-16）：Coding 的执行角色给 4 个动作工具时一共超过 20 个工具，全被延后；替身模型按名字直接调用延后的只读动作，执行 0 次；真实模型改用 `run-command` 去调。
- `board-wait` 的 `params` 没有类型（`description` 之外什么都没有）。同一评测里，`params` 里的数组被写成 `{"item": …}`、布尔值被写成 `"true"`：现行措辞 3 次 T2 都是，3 次 T3 里 2 次；同一位置的字符串都对。检查器口的合同本来写着 `describe` 回「参数 schema」，实现时改成只由 `checkParams` 核（「SDK 没有通用的 JSON schema 校验器」），而 Model 模块的 structured 子集就是一个。

## 调用链与写主人

```text
延后工具的调用
loop-model-call → prepareWire({ tools, listedTools })
→ restoreToolNames：声明的 ∪ 只列名字的；只列名字的原名也认
→ loop-tools（名单、预算）→ invoker（目录里按名字找）

取过的形状
find-tools → toolRunner.findTools → runCells.foundTools += 新交出的
→ Run 事件 tools-found { names }
→ 下一次请求：recipe.toolSpecs() = 没延后的 + 取过且这一轮仍可见的
→ 下一跑（history: "session"）：会话投影 ConversationTurn.toolsFound → runCells.foundTools

检查器的参数形状
createRuntime({ conditionCheckers }) → checkerParamsOf（list + describe().params，assertSchemaSupported）
→ resolveSystemTools({ checkerParams }) → board-wait 的 on[].params = anyOf
登记：validateExternal → describe() 包了一层 → validateAgainst(params, schema) → App 的 checkParams
```

- 写主人：`tools-found` 由这一跑的工具执行器写进它自己的事件账；会话投影只读。检查器的 schema 归 App。
- 这本账**只多声明，不拦**：没取过的照样能调（不学「取过才准调」，见需求分册）。

## 四层

- **硬边界：** 闭集照旧永远带形状。只列名字的不上线（请求体不变大）。Model 那道门对名单之外的名字照旧整批拒。每一轮只在这一轮可见的里面取：停用、授权收回、换角色之后，取过的也不再声明。检查器的 schema 核不了（用了 structured 子集之外的关键字）就开不起 Runtime。
- **可替换：** 无新槽。协议 adapter 照旧给 `mapToolNames`，只列名字的也走同一份映射。
- **App 可配：** `deferToolSchemasBeyond` 不变。检查器给不给 `params`、给不给 `list()` 由 App 定；不给就和原来一样。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`prepareWire` 的 `listedTools`；Run 事件 `tools-found`；`ConversationTurn.toolsFound`；`CheckerDescriptor.params`、`ConditionCheckers.list()`；`board-wait` 按检查器写类型；登记时按 schema 核。
- 不包含：按用过的排（需求分册里的「以后」）；不接历史的独立起跑带上取过的；把 Tool 那道门的参数核对做深（它仍只核必填与多余字段）；Molis 那边的检查器 schema 与换包（在 Molis 另开 PR）。

## 允许修改路径

`packages/sdk/src/model/core/{adapter,types}.ts`、`packages/sdk/src/model/README.md`、`packages/sdk/src/agent/core/{loop-contract,loop-model-call}.ts`、`packages/sdk/src/composition/core/{agent-run-recipe,agent-run-launch,agent-run-drive,agent-run-tool-runner,start-agent-run,assemble-storage,assemble-orchestration,checker-params}.ts`、`packages/sdk/src/session/core/conversation.ts`、`packages/sdk/src/orchestration/core/external-checks.ts`、`packages/sdk/src/tool/core/{system,deferral,index}.ts`、相关测试与公开面快照、`docs/product/requirements/modules/tool/deferral.md`、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：延后的不搜也调得动；搜过的下一次请求带着形状，名册上不再列它；检查器的参数按类型写。
- 失败：模型叫的名字既没声明也没列出 → 照旧 `MODEL_TOOL_NOT_DECLARED`，给一次纠正。参数不合检查器的 schema → `WAIT_CONDITION_INVALID`，说出哪一项，检查器自己的规则不看，零等待。
- 取消：没有新的取消点。
- 恢复：跨调用的只有「取过哪几个」，在 `tools-found` 上。接着历史起跑的那一跑照它接上；不接历史的独立起跑不带——模型没见过那次搜索。

## 验证与完成标准

1. 延后的工具不搜直接调：没有「没声明」的纠正，调用进了工具链。通过：`tool-deferral.test.ts`「延后了的工具照样调得动」（在旧实现上失败）。
2. 只列名字的不上线，原名、线上名都认，别的名字照旧整批拒。通过：`model-tool-names.test.ts`。
3. 搜过的下一次请求带着形状、名册上不再有它，还没搜的仍只在名册上；`tools-found` 只记一次。通过：`tool-deferral.test.ts`「找到过的工具」。
4. 接着这段历史的下一跑照样声明，独立起跑不带；停用之后不再带。通过：同上。
5. `board-wait` 的 `params` 是各检查器 schema 的 `anyOf`（标题 id@version，都是对象时外层写 object）；`{"status": {"item": …}}` 在登记时被拒、说出 `$.status`，检查器自己的规则不看；没列出检查器的照旧不带类型；核不了的 schema 开不起 Runtime。通过：`taskboard-external-checks.test.ts`「检查器说出参数形状」。
6. 消费侧预测（Molis 换包后用同一个模型、同样的任务重跑 P3c 评测，每个任务 3 次，和不带类型的第 9～11 轮对照）：`params` 里的 `{"item": …}` 和字符串布尔值都降到 0 次；延后的动作工具不再改用 `run-command` 去调。结果回填在这里，对不上也照实写。

2026-10-16 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 与 SDK build 退出码 0。
- 全库 `vitest run`，除去 `desktop-computer-use.live`（它会操作真实桌面，按用户的规矩不跑）：354 个文件里 348 通过、6 跳过；3931 条通过、21 跳过、0 失败。
- 1～5 的新用例与改紧的那条，在旧实现（e5123369 的 `src`）上 7 条失败。「停用之后不再带」那条在旧实现上也过：旧实现本来就不声明延后的工具，它守的是新行为不越界。
- 6，Molis 换包（molis-ai/molis-work#581，这份 main 打的包）后重跑，同一模型 MiniMax-M3、同样的四个任务与措辞，每个任务 3 次（Molis 第 12～14 轮；对照第 9～11 轮，只换了包）：
  - `params` 里的 `{"item": …}` 与字符串布尔值：12 次里 0 次（第 9～11 轮 T2 3 次、T3 2 次）。登记等待 12 次都一次写对，没有被退回的参数。预测对上。
  - 延后的动作工具：没有改用 `run-command` 去调。第一轮先 `find-tools` 取形状的有 5 次；接着历史的下一跑，找过的直接调（`tools-found` 接上了）。预测对上。
  - 通过：T1 3/3、T2 3/3、T3 1/3、T4 3/3（第 9～11 轮 2/3、0/3、0/3、3/3）。T3 剩下的 2 次是等完以后说要调「Judge job」、却没调任何工具就结束：没有拒绝，也不是调不到（第 13 轮先 `find-tools` 再调过）；Molis 记为拿不准，不在这里修。
  - 记录在 Molis 的 `specs/prologue-adoption/spec.md` §6.0e。
