# R4-06 effect-policy 小项（E-01、E-03、E-06 余项）

## A. 必须改

无。没有删除或改名的导出与错误码，没有新增必填参数，类型只多一个可选字段（见 C）。

## B. 行为变了

1. **题的 `id` 放宽（E-01）**：`id` 收一段字母、数字、`_`、`-`，最长 64 字（`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`）：`dueDate`、`yaml-lib`、`Deadline`、`1st` 都收。同一组内仍须唯一；带空格、以 `-` 开头、超长的仍拒（`ask-user` 报 `TOOL_ARGUMENTS_INVALID`，`pendings.open` 报 `PENDING_KIND_MISMATCH`）。
2. **「其他」默认开（E-01）**：选择题没写 `allowOther` 时接受 `other`，只有显式 `allowOther: false` 才报 `other-not-allowed`。冻住的选择题（`Pending.questions`、`awaiting-input` 里的题、`readByOrigin` / `read` 读回的题）**总带着** `allowOther`：没写的冻成 `true`。以前落盘、没带这一栏的选择题读回来也是 `true`。界面按这一栏画「其他」即可；按 `allowOther === true` 判断的写法照旧成立。
3. **跨题型字段与坏预填不再拒整组（E-01）**：不属于该题型的字段（文本题上的 `min` / `integer` / `unit`、数字题上的 `allowOther` / `maxLength`、选择题上的 `refKinds` 等）和非选择题带来的 `options`，冻结时丢掉，题照常打开；交不上的预填（选项号不存在、单选给了多个、超长、越界、对象引用题的预填）冻结时丢掉。以前这些都报 `PENDING_KIND_MISMATCH`（`ask-user` 那一路报 `TOOL_ARGUMENTS_INVALID`）。界颠倒、对象题没说种类、重复 `id`、超过 `QUESTIONNAIRE_LIMITS` 的仍拒。`ask-user` 在 App 声明题型时仍拒认不得的字段名、非选择题的 `options` 和写错形状的字段（如文本题上写成数的 `min`）——那是工具入参解析，不在这一刀。
4. **选填题可以不答（E-01）**：`required: false` 的题不出现在答复里时不再报 `unanswered`；`validateQuestionnaireAnswer` 不再为它报问题，`pendings.answer` 的取值（`PendingOutcome.picked`）在答过的那几道之后按题序补上它：选择题 `labels: []`、其他题 `value: null`。必填题漏答照旧 `unanswered`。
5. **日期时间题收本地时刻（E-01）**：`datetime` 题的答案、预填与 `min` / `max` 收不带时区偏移的写法（`2026-03-01T09:30`，浏览器 `datetime-local` 交上来的样子）。比界时不带偏移的按 UTC 读成可比较的键，和机器时区无关；带偏移的照旧按时刻比。答案原样交回，不补偏移。
6. **归属编号超长截断（E-06）**：`EffectOrigin` 的 `toolCall`、`modelCall`、`step.board`、`step.node` 超过 256 字时截到 256 再收（不劈开 emoji），`effects.prepare`、`pendings.open`、工作区写的 `gate.origin` 都不再因超长报 `EFFECT_ORIGIN_INVALID`；引擎盖章时服务商 / Host 给的超长 id 也截断后照盖（以前整项不盖）。空串、不是字符串的仍报 `EFFECT_ORIGIN_INVALID`。读回的归属就是截过的那一份。
7. **派出之后已知结果的落盘（E-03）**：一笔写做完了（或明确失败了），把结果写进效果账时存储出错：先再写一次；仍写不下去，`runtime.ledgerFailures` 记一条 `ledger-write-failed`（`detail` 以 `effect <id>:` 开头），内存里照样记成那个结果。**不再**改成 `reconcile-required`（不再因此让会话树停写、不再要人去对账），做完的那一笔 `dispatch` 正常返回 `completed`，明确失败的那一笔抛这一下自己的错（以前抛存储错）。结果真未知的照旧 `reconcile-required`、照旧抛 `EFFECT_RECONCILE_REQUIRED`（以前此时存储也坏的话抛的是存储错）。重启时盘上那一笔还停在 `dispatching`，按 Host 派出栅栏重新分类：有回执就是那个结果。
8. **派出许可有效期（E-03）**：`openDispatch` 的 `ttlMs` 是这一下的 `timeoutMs` 加 30 秒；不给 `timeoutMs` 仍是一分钟。工具调用（按登记的超时）和工作区前台命令（按命令的超时）已经带上。只是给 Host 的提示，Host 收口本来就不看过期（`HP-20`）；自己实现 Host 的 App 不要按它拒收口。

## C. 新增

- `EffectChain.dispatch(ref, { recheck, run, timeoutMs? })`：可选 `timeoutMs`，这一下最多跑多久（毫秒），派出许可的有效期跟着它走。App 自己派出的长动作可以带上；不带照旧。

## D. 注意事项

- 第 2 条之后，模型或 App 不写 `allowOther` 的选择题都允许「其他」。只想让人从选项里选的题，要显式写 `allowOther: false`。
- 第 4 条：`picked` 里多出来的那几道排在答过的后面，不按题号重排。按 `question` 或 `id` 取，不要按下标。
- 第 7 条：`ledger-write-failed` 里的 `effect` 条目表示内存与盘暂时不一致，进程活着时以内存为准；App 不用为它重试或对账。
- 问卷上限（`QUESTIONNAIRE_LIMITS`：题数、选项数、字数）这一刀没改成可配，仍是固定值、超了仍拒。
