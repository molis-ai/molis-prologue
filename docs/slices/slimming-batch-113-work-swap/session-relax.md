# R4-05 session 放宽（S-01、S-02 归档读、S-03、S-04、S-05、S-06、S-07、S-08）

## A. 必须改

### 删除或改名的导出

| 删除 / 改名 |
|---|
| `MAX_OBJECTIVE_CHARS`、`MAX_OBJECTIVE_CONDITIONS`（experimental）→ `DEFAULT_OBJECTIVE_LIMITS`（`{ maxChars: 500, maxConditions: 8 }`）与类型 `ObjectiveLimits`；实际上限改走 `config.session.maxObjectiveChars` / `maxObjectiveConditions` |
| `SessionExport.digest` 删除：`buildExport` / `exportPackage` 不再写它，`readExport` / `sessions.import` 不再核它（旧包上的 `digest` 当认不得的键忽略） |

### 改了形状的类型

- `RunCompletion`（`collectRun` 的返回）从 interface 改成联合：跑到终态时同以前（`state`、`terminal`），收集到上限时是 `{ ref, text, reportedModels, usage, truncated: true }`，`state` / `terminal` 为 `undefined`。按 `result.truncated` 或 `result.state === undefined` 分支。
- `RewindPlan` 多一个必有字段 `scope`。App 自己拼 `RewindPlan` 的要补上；从 `previewRewind` 拿的不用动。
- `Runtime.sessions.previewRewind` 入参改为联合：缺省（`conversation-and-files`）仍要 `rootRef`；`scope: "conversation-only"` 时 `rootRef` 可省。`Runtime.sessions.rewind` 的 `rootRef` 改为可选（计划里有要回的文件时仍须给）。
- `planRewind` / `applyRewind` 的 `workspace` 改为可选（有检查点时仍须给，缺了报 `ROOT_NOT_FOUND`）。

## B. 行为变了

1. **续聊开场归属（S-01）**：原件按账的自然顺序归属：每句认领最早一条同文开场，重复发同一句（如两次「继续」）不再报 `SESSION_HISTORY_UNAVAILABLE`，多出来的同文开场按无身份开场排除并计入 `omitted`。`readOpening` 抛错、回 `unavailable`、形状不对或原件对不上账时**仍然**拒绝续聊（`SESSION_HISTORY_UNAVAILABLE`，零派发）：账里的开场是钩子改写后的样子，可能带着旧自动记忆。
2. **归档会话可读可导出（S-02）**：`conversation()` 与 `exportPackage()` 在归档会话上照常返回，不再报 `SESSION_NOT_ACTIVE`；不恢复归档、不写盘。已清除的仍拒绝。`startAgentRun` 对归档会话仍报 `SESSION_NOT_ACTIVE`（读排队键表时），在历史读取、钩子、召回与幂等提交之前。
3. **`collectRun` 超限不杀 Run（S-03）**：超过 `maxTextChars` / `maxEvents` 时不再 `run.cancel()`、不再抛 `MODEL_RESPONSE_INVALID`，而是停止这次收集，返回截到 `maxTextChars` 的文字与 `truncated: true`；原 Run 照常跑完，在它结束前调用方的 signal 仍能取消它。调用方 signal 取消与观察器抛错仍取消原 Run。
4. **导入不核摘要（S-04）**：重排键序、重新格式化、改过 `sessionId` 的包照常导入；账缺终态、事件或条目坏了仍报 `SESSION_EXPORT_INVALID`。认不得的 `formatVersion` 照常读（以前靠摘要对不上间接拒）。
5. **App 条目（S-05）**：`appendEntry` 的数据里 `undefined` 属性按 `JSON.stringify` 忽略（数组里记成 `null`），不再报 `SESSION_ENTRY_INVALID`；返回与读回的 `data` 就是去掉 `undefined` 后的那份。条数到 `config.session.maxEntries` 时先进先出丢最老的，新条目照记，序号接着最后一条往上数（不复用）。导入、分叉带来的条目同样先进先出，导入不再因条数超限拒包。单条超 `maxEntryBytes` 仍拒。
6. **标签与标题（S-05）**：`updateMetadata` 不再因空白、换行、超长、超数报 `SESSION_METADATA_INVALID`：换行与控制字符收成一个空格、标签截到 64 字 / 标题截到 200 字（按字符，不拆 emoji）、空白标签丢掉、超过 32 个只留前面的。只有标签 / 标题不是字符串时仍报 `SESSION_METADATA_INVALID`。
7. **分叉摘要（S-06）**：调用方给的或摘要器生成的摘要超过 `config.session.branchSummaryChars` 时截断到上限，不再报 `SESSION_FORK_INVALID`（调用方给的）、也不再扔成「没有摘要」（生成的）。交给摘要器的 `older` 里，同一轮连续的正文增量合成一条 assistant 记录。
8. **目标（S-07）**：描述超长截断到 `config.session.maxObjectiveChars`（默认 500），不再拒；条件超过 `maxObjectiveConditions`（默认 8）仍报 `SESSION_OBJECTIVE_INVALID`。`checks-passed` 的 `argv` 改为逐个参数比较：以前 `["a b"]` 与 `["a", "b"]` 会被当成同一条命令，现在不算。
9. **输入记录坏行隔离（S-08）**：会话输入记录里单独坏掉的一行不再让 `inputQueue()`、`queueInput()`、开跑带走等整份报 `STORAGE_RECONCILE_REQUIRED`；坏行被跳过（不排队、不参与去重），写回时原样保留。整份读不出来仍报原错。
10. **（已被 [errors-exports](./errors-exports.md) A2 取代：离线恢复句柄已删除。）离线恢复检查（S-08）**：`NodeRecoveryInspection.sessionTerminations` 的最后复核重读本页、只比其中的终止记录；同页其他会话在检查期间被写，不再报 `STORAGE_CONFLICT`（终止记录变了、或期间有会话在本页上被清除，仍报）。
11. **上限夹紧**：`config.session.maxEntries` / `maxEntryBytes` / `branchSummaryChars` / `maxObjectiveChars` / `maxObjectiveConditions` 给 0 或负数时按 1 算、小数取整，`NaN` 回落到模块默认，`Infinity` 即不设上限。

## C. 新增

- `Session.deleteIfEmpty(): Promise<boolean>`：还没有任何 Run（含没跑完的）、待收注入、App 条目和输入记录的会话一步清除、免预览，回 `true`；有内容或其间被写过就什么都不动、回 `false`；已清除（含别的句柄清的）回 `true`。标签、标题、收藏不算内容。
- 回退 `scope`：`previewRewind({ session, to, scope: "conversation-only" })` 只拿回对话视野，工作区不碰、不要 `rootRef`；导出类型 `RewindScope`。
- 回退 `force`：`sessions.rewind({ …, force: true })` 在预览之后文件又被改过时也照样回退（不报 `CHECKPOINT_STALE`），会盖掉那些改动。缺省不开。
- `ObjectiveCondition`（`checks-passed`）的 `argvPrefix?: boolean`：`true` 时 `argv` 按前缀认（`["test"]` 认 `test --run`）。
- 配置 `config.session.maxObjectiveChars`、`config.session.maxObjectiveConditions`。

## D. 注意事项

- `force: true` 只给人看过「文件在预览后又变了」并选了「仍然回退」的那一次用；SDK 不弹确认，确认归 App。
- `deleteIfEmpty()` 返回 `false` 时会话原样还在；不要拿它当「清除失败」重试，要清有内容的会话仍走 `previewPurge` → `purge`。
- `argvPrefix: true` 是宽松证据：前缀匹配可能被一次范围更窄的运行满足（如 `["test"]` 认 `test --grep one`）；要求整套通过的目标不要开。
- 输入队列 `takeQueued`（开跑带走排队输入）这一刀没放宽；R4-13（[composition-misc.md](composition-misc.md) B8）起，开跑途中被撤回或被别处带走的那一条这一跑不带、不进模型，开跑照常，不再 `STORAGE_CONFLICT`。
