# AskUser 数字题的单位

> 状态：done（2026-10-16）。消费侧（Molis 交互线）点名的缺口，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。合同接着 [AskUser 带类型的题](./ask-user-fields.md)；需求见 [等人](../product/requirements/kernel/effect-policy/pending.md)「题可以带类型」。

## 完成后能做什么

1. 模型问数字题时可以写 `unit`（自己的写法，如「分钟」）。App 挨着输入框写出来，配上 `max`，人看得见「不能超过 240 分钟」。
2. 答案仍是不带单位的数：「30 分钟」照旧 `not-a-number`，超过 `max` 照旧 `too-large`。SDK 不换算。
3. 只有数字题收；写在别的题型上当场失败并点名，和 `integer` 一样。一行、1～24 个字，不然打开等待前就被拒。
4. 落盘读回都带着：重启之后读回的题和打开时一字不差。

## 当前问题与证据

- Molis 交互线 T1（2026-10-16）要在问卷里问「专注多久」，界限 240 分钟。数字题只有 `min`、`max`、`integer`，单位只能写进题干（「开多久（分钟）？」）。题干里的单位 App 读不出来，就没法挨着输入框写，也没法说出「不能超过 240 分钟」。
- 模型手上知道单位（它是问的人），App 不知道；所以这一项从模型那里来，放在题上。

## 调用链与写主人

```text
ask-user 的参数（App 声明了 number 题型才有 unit 这一栏）
→ parseTypedQuestions：TYPED_KEYS 收 unit，textField 读成字符串
→ assertQuestionsAreBounded：OWN_FIELDS 只许数字题；一行、1～24 字
→ freezeQuestions → 等待实体（effect-policy）落盘
→ 重启读回：stored-policy 的 parseQuestionFields 读 unit，再核一次
```

写主人不变：题归等待实体，`unit` 是题上的一项，和 `integer` 同一条路。

## 四层

- **硬边界：** 答案的校验不看 `unit`；它不改值、不换算。
- **可替换：** 无。
- **App 可配：** 照旧由 `askUserQuestionTypes` 决定数字题对模型可不可见；没声明 `number` 的 App，`ask-user` 的参数里没有这一栏。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`PendingQuestion.unit`、`QUESTIONNAIRE_LIMITS.maxUnitChars`、`ask-user` 参数里那一栏、解析、核对、落盘读回。
- 不包含：单位换算、日期题的单位、按单位核答案。

## 允许修改路径

`packages/sdk/src/effect-policy/core/{questionnaire,stored-policy}.ts`、`packages/sdk/src/composition/core/system-tools-agent.ts`、`packages/sdk/src/tool/core/system.ts`、`packages/sdk/test/ask-user-fields.test.ts`、`docs/product/requirements/kernel/effect-policy/pending.md`、`docs/slices/ask-user-fields.md` 的合同表、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：数字题带单位，等待里的题写着单位；答案作为数交回同一个 Run。
- 失败：单位写在别的题型上、空、多行、超长，打开等待前就失败，工具结果说明原因，模型改了再问。
- 取消：没有新的取消点。
- 恢复：落盘读回带着单位；读回再核一次，核不过整条不可用（和别的字段一样）。

## 验证与完成标准

`ask-user-fields.test.ts`：

1. 「数字题的单位只用来显示」：文本题带单位被拒；空、只有空格、带换行、25 字的单位被拒；数字题带「分钟」打开后题上有它；「30 分钟」照旧 `not-a-number`，241 照旧 `too-large`，30 通过。
2. 「声明了只列声明过的题型」：声明 `choice, date` 时参数里没有 `unit`；声明 `choice, number` 时有，是字符串。
3. 「数字题带单位」（Agent 循环）：模型问带单位的数字题，等待里的题写着单位；答 25，工具结果的值是数 25。
4. 「跨重启」：会议问卷的时长题带单位，重启读回和打开时一字不差。

2026-10-16 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 退出码 0。
- 1～3 在旧实现（`be78f726` 的 `src`）上失败。4 在旧实现上也过：旧的也不丢它没有的字段，这一条守的是新字段读回不丢。
- 全库 `vitest run`，除去 `desktop-computer-use.live`（会操作真实桌面，按用户的规矩不跑）：第一次 354 个文件里 21 个超时（机器负载 20 以上，别的会话在构建），这 21 个用 `--maxWorkers=2` 重跑 20 个通过，剩下的 `mcp-lifecycle.live`（300ms 的握手时限）单独跑 19 条全过。合起来 348 个文件通过、6 跳过；3940 条通过、21 跳过、0 失败。
