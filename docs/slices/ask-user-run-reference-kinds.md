# AskUser 对象种类名单跟着这一跑走

> 状态：done（2026-10-17）。消费侧（Molis 交互线 BL-152）点名的缺口，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。接着 [对象引用题的种类由 App 列出](./ask-user-reference-kinds.md)，把那份「不包含」里的「按 Run 换名单」做掉；开始输入的规则见 [开始时指定](../product/requirements/engines/agent/start-input.md)。

## 完成后能做什么

1. 开跑时可以带 `agent.askUserReferenceKinds`，写法与 `config.tool.askUserReferenceKinds` 相同（每类一个 `kind` 和一个 `title`）。
2. 带了，这一跑的模型看到的 `ask-user` 参数里，`refKinds` 的 `enum` 和说明都是这一份；解析时也按这一份核对，名单外的（包括只在 Runtime 名单里的）打开等待前就失败。
3. 不带时与原来逐字相同：Runtime 有名单用 Runtime 的，没有就是任意字符串。
4. 这一跑派出的子任务沿用这一份。

## 当前问题与证据

- 一个 Molis Home 只有一个执行进程、一台 Runtime，却同时服务好几个项目。每个项目装的插件不同，能被引用的对象种类也不同。外部插件装上、卸下都不重建 Runtime。
- 原来名单只能在建 Runtime 时给，Molis 只能给所有项目的并集，或者只给内置插件的种类。给并集，模型会去要这个项目里没有的种类；只给内置的，外部插件的种类问不了。
- 所以名单要在开跑那一刻给：由 App 按这一轮所在的项目算出来。

## 调用链与写主人

```text
App 的 startAgentRun({ agent: { askUserReferenceKinds } })
→ freezeStart：Runtime 的 askUserQuestionTypes 没有 reference 时 AGENT_START_INVALID；
  freezeReferenceKinds 核名单（与 Runtime 那一份同一个函数：1～100 类、种类名不重复、都是一行、各 ≤ 64 字），
  坏了 AGENT_START_INVALID，冻进 FrozenStart（进指纹，同幂等键不同名单就是冲突）
→ visibleToolSpecs：这一跑有名单时，ask-user 的参数由 askUserParametersForKinds 换掉 refKinds 一项
  （延后工具、find-tools 都从这里派生，看到的是同一份）
→ ask-user 调用：agent-run-tool-runner 把这一跑的名单（没有就是 Runtime 的）交给 parseAskUserQuestions，名单外的 TOOL_ARGUMENTS_INVALID，零等待
→ dispatch-subagent：子任务的开始输入带上父亲冻住的名单，在子任务的 freezeStart 里再核一次
```

写主人不变：名单是这一跑冻住的开始输入；题上的 `refKinds` 仍归等待实体，落盘读回不变。

## 四层

- **硬边界：** 答案的种类仍须在题的 `refKinds` 里；名单只决定模型能写哪几类，不放宽任何核对。名单的上界和写法与 Runtime 那一份相同。
- **可替换：** 无。
- **App 可配：** 开跑时的 `askUserReferenceKinds`，要在含 `reference` 题型的 Runtime 上。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`AgentStartInput.askUserReferenceKinds`、冻住与核对、这一跑的 `ask-user` 参数与解析、子任务沿用。
- 不包含：名单从哪来、种类的候选和权限（都归 App）；按 Run 换题型（`askUserQuestionTypes` 仍跟着 Runtime 走，它说的是 App 渲染得了什么，与这一轮在哪个项目无关）；子任务另给一份（子任务只能沿用父亲的）。

## 允许修改路径

`packages/sdk/src/agent/core/start-input.ts`、`packages/sdk/src/composition/core/{config,agent-run-recipe,agent-run-tool-runner,surfaces}.ts`、`packages/sdk/src/effect-policy/core/{questionnaire,index}.ts`、`packages/sdk/src/tool/core/{system,index}.ts`、`packages/sdk/src/effect-policy/README.md`、`packages/sdk/test/ask-user-run-reference-kinds.test.ts`、`docs/product/requirements/engines/agent/start-input.md`、`docs/slices/ask-user-reference-kinds.md` 的「不包含」、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：模型从这一跑的 `enum` 里选种类，等待里的题写着它们；App 按种类给候选。
- 失败：名单写坏，或 Runtime 没有 `reference` 题型，开跑当场 `AGENT_START_INVALID`，一次都不调模型；模型写了名单外的种类，打开等待前失败，工具结果点名并列出这一跑能用的几类。
- 取消：没有新的取消点。名单在开跑前核完，开跑失败时没有半截的 Run、等待或模型请求。
- 恢复：名单冻在开始输入里。落盘的题按打开时的写法读回，名单不参与读回。

## 验证与完成标准

`ask-user-run-reference-kinds.test.ts`：

1. 「给了就换掉 Runtime 那一份」：Runtime 名单是 `goal`，这一跑给 `note`、`ext_card`。模型请求里 `refKinds.items.enum` 是这两类，说明里没有 `goal`；模型问 `goal`，工具结果点名它、列出这一跑的两类，不建等待。
2. 「这一跑名单里的照常问」：问 `ext_card`，建等待，题上写着它。
3. 「不给就照旧」：Runtime 有名单用 Runtime 的；没有就是 `{ type: "string" }`。
4. 「名单写坏、或 Runtime 没开对象引用题」：空、种类名重复、种类名或名字带换行、名字只有空格、种类名 65 字、少 `title`、101 类，以及 Runtime 题型里没有 `reference`，都是 `AGENT_START_INVALID`，模型请求为零。
5. 「派出去的子任务沿用父亲这一跑的名单」：子任务的第一个模型请求里 `enum` 是父亲的两类。

2026-10-17 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 通过。
- 换回旧实现（`d2b3daa3` 的 `src`），1、2、4、5 失败，3 两边都过；只换回 `surfaces.ts` 那一行，只有 5 失败。
