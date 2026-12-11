# AskUser 带类型的题：一份问卷里问文本、数字、日期和对象

状态：done（2026-10-09 实现；2026-10-12 与消费 App 采用修正、输入回执第一刀合成同一份 SDK 后复验，见文末）。消费 App 的需求书是 Molis Work `specs/ai-interaction-experience/spec.md` §5、§7.1、§15.2；本文只冻结 SDK 这一刀的范围和验收，产品需求不在这里重写。

## 为什么现在做

[等人](../product/requirements/kernel/effect-policy/pending.md)已经要求「一组题仍是同一个等待实体」，[AskUser 合同](ask-user.md)让 Agent 真停、真续。消费 App 现在要让模型在**同一笔等待**里问到完成一件事所需的信息：一个日期、一个数、一段说明、从 App 里挑一个对象，并说明候选的差别和推荐。现有问卷只有冻结的纯文字选项：模型只能把「请输入日期」写成一道没有选项的题（做不到），或者拆成几次 `ask-user`（人被连问几轮）。选项写成 `{label, description}` 时说明被丢掉。这是真实消费者的阻塞，不是为将来预留。

## 用户结果

1. 模型调用 `ask-user`，在一组题里混合选择题与文本、数字、日期、日期时间、对象引用题；可以标必填、给预填、给选项说明与推荐。
2. App 只在自己声明能渲染的题型上收到题；模型用了 App 没声明的题型，工具当场失败并说明可用的题型，不静默丢字段、不改变题意。
3. App 在提交前能一次拿到**每一道题**的问题（题号、`id`、机器原因），标到对应字段；提交时 SDK 照同一套规则做最终校验，失败零变化。
4. 人提交后，答案作为同一次工具结果回到原 Run：选择题照旧给冻结的标签，其他题给校验过的值。

## 合同

### 题目（`PendingQuestion`，全部新增字段可选）

| 字段 | 含义 | 约束 |
| --- | --- | --- |
| `id` | 题的稳定名字，模型用它对答案 | `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`（2026-11-30 起收 camelCase / kebab-case，113-7 `E-01`；原来是 `^[a-z][a-z0-9_]{0,31}$`），同一组内唯一；`ask-user` 的 `id` 说明写出的是校验用的同一个常量（`QUESTION_ID_PATTERN`，2026-10-18 加：只写「像 "deadline"」时，模型写出 `yaml-lib` 这样的 id 会被拒） |
| `type` | `choice`（缺省）、`text`、`number`、`date`、`datetime`、`reference` | 缺省即现在的选择题，旧记录与旧调用不变 |
| `required` | 缺省 `true` | `false` 的题可以答空 |
| `help` | 这道题的说明 | ≤ 500 字 |
| `options[].description`、`options[].recommended` | 选项差别与推荐；推荐理由写在说明里 | 只在选择题；说明 ≤ 300 字 |
| `default` | 预填值，只是界面起点 | 选择题是选项编号列表；文本、日期、日期时间是字符串；数字是数；对象引用不许预填 |
| `multiline`、`maxLength` | 文本题 | `maxLength` 是可选的单题答案上限，取正整数。App 可用 `config.tool.questionnaire.maxTextChars` 限制文本答案及单题上限。两者均省略时不限长。 |
| `min`、`max`、`integer` | 数字题是数；日期与日期时间题是 ISO 8601 字符串 | `min` ≤ `max` |
| `unit` | 数字题答案的单位，模型的写法（如「分钟」），只用来显示（2026-10-16 加，见 [`ask-user-number-unit.md`](./ask-user-number-unit.md)） | 只在数字题；一行、1–24 字 |
| `refKinds`、`maxCount` | 对象引用题要哪几类对象、最多几个（`multiple` 时） | `refKinds` 1–10 个、每个 ≤ 64 字；`maxCount` ≤ 20；App 配了 `askUserReferenceKinds` 时只能取名单里的种类（2026-10-17 加，见 [`ask-user-reference-kinds.md`](./ask-user-reference-kinds.md)） |

`options` 只属于选择题；非选择题的 `options` 为空、不带 `allowOther`。上界沿用 `QUESTIONNAIRE_LIMITS`，新增的上界加进同一个冻结对象。

**宽容收题（2026-11-30，113-7 `E-01`）：** 选择题的 `allowOther` 缺省为 `true`（只有显式 `false` 才关），冻住的选择题总带着这一栏；不属于该题型的字段（上表「约束」一栏写着「只在 X 题」的那些，以及非选择题的 `options`）冻结时丢掉、不拒整组；交不上的预填（选项号不存在、超长、越界、对象引用题的预填）冻结时丢掉、不拒整组。

### 答案（`QuestionnaireAnswer`）

仍是「每题恰好答一次」。选择题 `{ question, indexes, other? }`，选填题允许 `indexes: []`；其他题 `{ question, value }`：

- `text`：字符串，去掉首尾空白后必填题非空。有长度上限时，按提交字符串的长度校验；
- `number`：有限数，`integer` 时为整数，在 `[min, max]` 内；
- `date`：`YYYY-MM-DD`，是真实日期，在界内；
- `datetime`：ISO 8601 日期时间，时区偏移（或 `Z`）可省——不带偏移的是本地时刻（浏览器 `datetime-local` 的写法，2026-11-30 起）；在界内（答案与界两边都带偏移才按真实时刻比较；有一边不带就按写出来的墙钟比、不管偏移，和机器时区无关）；
- `reference`：`[{ kind, id, label }]`，`kind` 在 `refKinds` 里、不重复，个数 ≥ 1（必填）且 ≤ `multiple ? maxCount : 1`；
- 选填题可答 `value: null`，也可以不答（2026-11-30 起）：不答就是留空，取值（`picked`）按题序给，没答的在自己的位置上补成选择题空选、其他题 `null`。

`QuestionnairePick` 加 `id?`、`type?`、`value?`；选择题的 `labels` 照旧从冻结选项取。工具结果仍是 `{"kind":"questionnaire","picked":[…]}`（输入回执第四刀起多带问题编号，2026-10-19 起键叫 `answered`：见 [输入回执（四）](./input-board-refs.md) I12、I17）。

**对象引用的信任**：对象目录与权限归 App。SDK 只核形状、种类与个数；「对象存在、这个人有权限」由 App 在调 `pendings.answer` 之前核（Host 最终强制，和副作用链同一原则）。模型不给候选、不给预填，SDK 结构上也不收。

### 公开入口

- `validateQuestionnaireAnswer(questions, answers)`：纯函数，返回全部问题 `{ question, id?, reason, message }[]`，`reason` 是闭集。App 提交前用它标字段；空数组表示可以提交。
- `pendings.answer` 用同一个函数做最终校验，有问题时抛 `PENDING_KIND_MISMATCH`（沿用现有错误码与「零变化」语义），消息是第一条问题。
- 配置 `config.tool.askUserQuestionTypes`：App 能渲染的题型。**不配时 `ask-user` 的 schema 与现在逐字相同**（纯文字选项，只有选择题）；配了（至少含 `choice`）就给模型带类型的 schema：选项成为 `{label, description?, recommended?}`，`type` 只列配了的题型。Run 级配置按现有配置链冻结；用了不在名单里的题型 → `TOOL_ARGUMENTS_INVALID`，消息列出可用的题型。

### 不变

- 一个等待种类（`questionnaire`）、一个工具（`ask-user`）、一本等待账；不新增事件。
- 冻结、过期、取消、重启恢复、「普通答案不授权」全部沿用 [AskUser 合同](ask-user.md)。
- 人选择「不回答」：App 调已有的 `pendings.cancel`；工具结果是取消错误，模型据此继续。
- MCP 征求（`mcp/core/elicit.ts`）不在这一刀。

## 模块与四层

- `effect-policy`：题目形状、冻结、上界、逐题校验与取值（新文件 `core/questionnaire.ts`，从 `pending-state.ts` 拆出问卷这一段完整职责）；落盘形状守卫（`stored-policy.ts`）。
- `tool`：`ask-user` 的参数按题型名单生成（`resolveSystemTools`）。
- `composition`：解析模型参数、把配置接到解析与 schema；把模型可读的错误留在工具这一层。
- 硬边界：冻结题目；答案只取人提交的值，预填不进答案；模型不给对象候选；上界。
- 可替换：无。
- App 配置：`askUserQuestionTypes`、已有的 `inputWaitTtlMs`。
- 终端用户：怎么填、选哪个对象、是否回答，归 App 界面。

允许修改：`packages/sdk/src/effect-policy/{core,api}/`、`packages/sdk/src/tool/core/system.ts`、`packages/sdk/src/composition/core/{system-tools-agent.ts,config.ts,assemble-storage.ts,agent-run-tool-runner.ts,system-tools-context.ts}`、`packages/sdk/src/index.ts`、对应测试、本合同、需求册与模块 README。不改其他系统工具、审批、MCP、事件。

## 验收

2026-12-10 变更（Molis Work）：移除模型工具说明及问卷校验中的默认 2000 字符上限。题干继续完整传给 App。验收覆盖超过 2000 字符的题干和答案、显式单题上限，以及 App 配置的答案边界：超出一字符时等待保持打开，改到边界值后可提交。

| 场景 | 证据 |
| --- | --- |
| 旧行为不变 | 不配题型时 `ask-user` 的注册与现有逐字相同；现有问卷用例全过 |
| 带类型的题 | 每种题型的有效答案取到正确值；必填空、越界、格式错、种类错、个数超、重复、非选择题给编号、选择题给 value，各自报对应原因且零变化 |
| 逐题问题 | `validateQuestionnaireAnswer` 一次返回多道题的问题；与 `answer` 的判定一致 |
| 能力感知 | 名单外的题型 → `TOOL_ARGUMENTS_INVALID` 列出可用题型；名单生成的 schema 只含名单内题型 |
| 预填不是答案 | 带 `default` 的题不提交就没有值；对象题带 `default` 被拒 |
| 落盘与恢复 | 真实 Node Host：带类型的问卷落盘、关闭、新 Runtime 读回题目并作答，工具结果带值；坏形状的记录整条不可用 |
| 消费可用 | `pnpm pack` 后干净安装，公开类型与 `validateQuestionnaireAnswer` 可用 |

验证命令：`pnpm --filter @prologue/sdk typecheck`、`pnpm --filter @prologue/sdk build`、`pnpm --filter @prologue/sdk exec vitest run test/questionnaire.test.ts test/ask-user*.test.ts <受影响用例>`，以及上面的真实 Node Host 用例。消费 App 的实操由 Molis 那份需求书验收。

## 与 A0 采用修正、输入回执第一刀合成（2026-10-12）

本刀与 [消费 App 升级时补的三处](./micro-compaction-receipts.md)（`c4b9fde3`）同基点，和 [输入回执第一刀](./steer-receipts.md) 合进同一提交线，消费 App 只取一份包。唯一文本冲突在 public-surface 快照（生成物），重新生成后对另一侧只多本刀的七个名字。

- 两份 `tsc`、SDK build 通过；合成后 SDK 全量 330 个文件：323 通过、6 跳过，3670 条通过、21 条跳过（缺 Key / 环境）。唯一失败是 `agent-budget.live` 的墙钟用例在 `--maxWorkers=4` 下第二次请求没赶在到点前发出，单独复跑 3/3 通过，与本刀无关。
- 「消费可用」一行：从合成提交 `pnpm pack` 的包装进独立目录，只经 `@prologue/sdk` 公开入口调用 `validateQuestionnaireAnswer`，有效答案零问题，日期不存在、非整数、对象种类不在名单各报对应原因。
- 未跑：真实 Provider（本机无 Key，`ask-user-fields.live` 的真实模型段跳过）。消费 App 的问卷界面与对象授权由消费方验收。
