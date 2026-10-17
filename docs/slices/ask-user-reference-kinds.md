# AskUser 对象引用题的种类由 App 列出

> 状态：done（2026-10-17）。消费侧（Molis 交互线 T2）点名的缺口，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。合同接着 [AskUser 带类型的题](./ask-user-fields.md)；需求见 [等人](../product/requirements/kernel/effect-policy/pending.md)「题可以带类型」。做法同 [数字题的单位](./ask-user-number-unit.md)：App 声明、模型看得见、写错当场失败。

## 完成后能做什么

1. App 在 `config.tool.askUserReferenceKinds` 列出对象引用题能要的种类，每类一个种类名 `kind` 和给人看的名字 `title`（如 `{ kind: "cognia_material", title: "资料" }`）。
2. 配了，`ask-user` 参数里 `refKinds` 的每一项是这几个种类名的 `enum`，说明里写着「kind (title)」。模型不用再猜 App 怎么叫这类对象。
3. 模型写了名单外的种类，打开等待前就失败；工具结果说出哪几个不在名单里、App 有哪几类，模型改了再问。名单里的照常问。
4. 不配时与原来逐字相同：`refKinds` 是任意字符串。

## 当前问题与证据

- Molis 交互线 T2（2026-10-16）要让模型问对象引用题。原来 `refKinds` 的说明只有「in the app's words」，App 没有地方说出自己有哪几类。Molis 的种类名是 `cognia_material`、`image_job`、`shelf_item` 这一类，模型猜不出来；猜错了 App 给不出候选，人没法答。
- 种类的词汇归 App（需求「对象引用的候选与权限归 App」），所以名单由 App 给，SDK 只负责让模型看见、写错时拒绝。

## 调用链与写主人

```text
App 的 config.tool.askUserReferenceKinds
→ resolveModuleConfig：referenceKinds 核名单（1～100 类、种类名不重复、种类名 ≤ 64 字、名字 ≤ 64 字、都是一行）；
  解析完还要 askUserQuestionTypes 含 reference，不然 RUNTIME_OPTIONS_INVALID
→ resolveSystemTools：typedAskUserParameters 把 refKinds 的 items 写成 enum，说明列出 kind (title)
→ ask-user 调用：parseTypedQuestions 读 refKinds，名单外的 TOOL_ARGUMENTS_INVALID，零等待
→ assertQuestionsAreBounded、freezeQuestions → 等待实体落盘（不变）
```

写主人不变：名单是开跑冻结的配置；题上的 `refKinds` 仍归等待实体，落盘读回不变。

## 四层

- **硬边界：** 答案的种类仍须在题的 `refKinds` 里（原来就有）；名单只收紧模型能写的种类，不放宽任何核对。
- **可替换：** 无。
- **App 可配：** `askUserReferenceKinds`，要和含 `reference` 的 `askUserQuestionTypes` 一起配。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`config.tool.askUserReferenceKinds` 与类型 `AskUserReferenceKind`、`QUESTIONNAIRE_LIMITS.maxAppRefKinds` 与 `maxRefKindTitleChars`、`ask-user` 参数里的 `enum` 与说明、解析时的名单核对。
- 不包含：候选对象从哪来、权限（都归 App）；按 Run 换名单（后来由 [名单跟着这一跑走](./ask-user-run-reference-kinds.md) 做掉，开跑时的 `agent.askUserReferenceKinds` 换掉 Runtime 那一份）；读回落盘时按名单再核（名单可能变，落盘的题按打开时的写法读回）。

## 允许修改路径

`packages/sdk/src/composition/core/{config,system-tools-agent,system-tools-context,agent-run-tool-runner,assemble-storage,runtime-facades,index}.ts`、`packages/sdk/src/composition/api/index.ts`、`packages/sdk/src/index.ts`、`packages/sdk/src/tool/core/system.ts`、`packages/sdk/src/effect-policy/core/questionnaire.ts`、`packages/sdk/src/effect-policy/README.md`、`packages/sdk/test/ask-user-fields.test.ts`、`packages/sdk/test/__snapshots__/public-surface.txt`（多一个类型 `AskUserReferenceKind`）、`docs/product/requirements/kernel/effect-policy/pending.md`、`docs/slices/ask-user-fields.md` 的合同表、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：模型从 `enum` 里选种类，等待里的题写着这几类；App 按种类给候选。
- 失败：名单写坏（空、重复、空名字、多行、超长、少字段，或没有 `reference` 题型）建 Runtime 时就失败；模型写了名单外的种类，打开等待前失败，工具结果点名并列出能用的几类。
- 取消：没有新的取消点。
- 恢复：落盘读回不变；名单不参与读回。

## 验证与完成标准

`ask-user-fields.test.ts`：

1. 「App 列了对象种类」：配了名单，`refKinds.items.enum` 等于名单的种类名，说明里有「goal (目标), cognia_material (资料)」；没配时 `refKinds.items` 仍是 `{ type: "string" }`。
2. 「种类名单要配在有对象引用题的 App 上」：没有题型、题型里没有 `reference`、空名单、种类名重复、名字只有空格、种类名带换行、种类名 65 字、少 `title`，都是 `RUNTIME_OPTIONS_INVALID`。
3. 「名单外的种类当场失败」（Agent 循环）：问 `["goal", "image_job"]`，工具结果点名 `image_job`、列出能用的两类，不建等待；问 `["cognia_material"]` 照常建等待，题上写着它。

2026-10-17 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 通过。
- 1～3 在旧实现（`4e8468dd` 的 `src`）上失败，新实现上通过；文件其余 13 条两边都过。
- 全库 `vitest run --maxWorkers=4`（不跑 `desktop-computer-use.live`，它会操作真实桌面）：第一次唯一的失败是公开面快照，多了 `AskUserReferenceKind`，是有意的，`-u` 更新后只差这一行。合起来 349 个文件通过、6 跳过；3949 条通过、21 跳过、0 失败。
