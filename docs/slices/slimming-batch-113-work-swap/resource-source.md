# R4-16 资源 / 资料源 / 媒体类型（PL-02、PL-23、PL-24、PL-25、PL-32、PL-33）

## A. 必须改

没有删除或改名的导出、错误码，没有新增必填参数。**有一处类型放宽**（#199 之后的例外之一，只放宽）。

### A1. `byteLength` 变成可选的那一处，以及没变的那些

对照公开 API 快照（本刀前后的 diff，以及 #199 至今的 diff）与源码逐个核过：全部公开类型里只有 `ResourceDeclaration.byteLength` 一处从 `number` 改成可选，其余带 `byteLength` 的公开类型都没变。

| 公开类型 | 现在 | 什么时候是 `undefined` | 调用方怎么处理 |
|---|---|---|---|
| `ResourceDeclaration.byteLength`（`ResourceStore.stage(declaration)` / `stageDerived(declaration, …)` 的**入参**） | 可选：`number` 或 `undefined` | 声明时不给：边产出边写、事先不知道多长的「流式暂存」。SDK 这时不在分配阶段判长度，改为每一笔 `write` 按单份上限 `maxBytes` 与共享总容量（已发布的，加上所有还没发布的暂存已写进来的字节）判，`publish` 时按实际写了多少记长度。给了的话照旧：超限在分配阶段失败，写满它才能发布。 | 只自己构造声明、传给 `stage` 的：不用改。**消费 App 里把 `byteLength` 当 `number` 读的地方（上限判断 / 分配缓冲区 / 累加）**，凡拿到的是一份 `ResourceDeclaration`（例如包了一层 `ResourceStore`、或把声明转手传递）的，要处理 `undefined`：做**上限判断**时，`undefined` 必须拒绝，或改为像 SDK 那样每一笔写时累计判，**不能当 0**（当 0 等于放过任意大的流）；**分配缓冲区**时不能按它预分配，要随写入增长，或发布后经 `readChunk` 流式读；做**累加统计**时跳过这一份并标为「长度未知」，发布后改用 `ResourceHandle.byteLength`。 |
| `ResourceHandle.byteLength`（`stage(…).publish()` / `publishDurable()`、`publishHostBytes` / `publishHostBatch`、`ResourceStore.inspect()`（即 `runtime.resources.inspect()`）的返回） | 仍为 `number`，必有值 | 不会。流式暂存发布后，它就是实际写进来的字节数。`inspect()` 找不到时是整个返回 `undefined`，不是这个字段。 | 不用改。 |
| `HostBackedInput.byteLength`、`IntakeItem.byteLength` | 仍为 `number`，必有值 | 不会 | 不用改。 |
| Host 合同 `IntakeReceipt.byteLength`、`IntakeSource.byteLength`、`PatchReceipt.byteLength` | 仍为 `number`，必有值 | 不会 | 不用改。 |
| `SpeechReceipt.byteLength`；`SystemToolInput` 里语音结果与 `readImage` 结果的 `byteLength` | 仍为 `number`，必有值 | 不会 | 不用改。 |
| `ModelEvent`（`type: "turn-changes"`）的 `changes[].byteLength`、`AgentLoopInput.turnChanges()` 的 `byteLength`、`ChangeEvidence.byteLength` | 仍为 `number`，必有值 | 不会 | 不用改。 |

## B. 行为变了

1. **媒体类型多认几种（PL-02）**：`ftyp` 主 brand 是 `M4A ` / `M4B ` 的报 `audio/mp4`（原来一律 `video/mp4`）；新认 `audio/flac`、`video/webm`（DocType 为 `webm` 的 EBML）、`image/svg+xml`（跳过 BOM / XML 声明 / 注释 / DOCTYPE 后第一个元素是 `<svg`）、`application/zip`，头里有 `word/` 条目的 ZIP 报 `application/vnd.openxmlformats-officedocument.wordprocessingml.document`。只看前 4096 字节。本机吸入时这几种原来是 `application/octet-stream`，资源库发布时原来是 `undefined`；按 `mediaType` 选解析器、选附件的地方会因此选中。
2. **批量吸入一份失败不连坐（PL-23）**：`IntakeBatch.add()` 一份加不进来（越根、过大、读到一半文件变了）只让这一次 `add` 失败，这批仍是 `open`，已加进来的照样 `publish()`。原来那一份没进暂存时，`publish()` 整批报 `RESOURCE_BATCH_FAILED`、全部丢弃。`publish()` 对已加进来的那几份仍是全成或全不成。
3. **吸入可以同时调（PL-23）**：同一批上同时调多次 `add` / `publish` 不再报 `RESOURCE_BATCH_FAILED`（"already has an operation in progress"），按调用顺序一件一件做；排队期间批被取消或已发布的，轮到时报 `RESOURCE_BATCH_FAILED`（"This intake batch is cancelled…"）。
4. **吸入单份上限只看 `config.resource.intake.maxItemBytes`（PL-23）**：不再取它和 `config.resource.publish.maxBytes` 的较小者，缺省从 8 MiB 变成 32 MiB。`ResourceStore.adoptHostBytes` 不再按 `maxBytes` 拒。总容量 `publish.maxTotalBytes` 照判。
5. **原件撤掉后派生照样能用（PL-24）**：`resources.revoke(原件)`（或过期回收）之后，它的派生 `assertUsableAs(派生, "derived")` 不再报 `RESOURCE_LINEAGE_BROKEN`；`lineageOf(派生)` 照旧 `rootedInOriginal: false`、`brokenAt` 指着原件，另带 `originDeleted: true`。拿派生冒充原件（`as: "original"`）仍报 `RESOURCE_LINEAGE_MISMATCH`；被撤的那一份自己仍读不出。重启后同样（撤销不再从落盘血缘里抹掉以它为父的边）。成环的派生仍报 `RESOURCE_LINEAGE_BROKEN`。
6. **血缘读回坏行隔离（PL-24）**：盘上血缘里一条坏形状、自指或成环的边，一个坏原件 id、一条坏保留窗口，不再让 `createRuntime` 报 `STORAGE_RECONCILE_REQUIRED`；单条跳过，`runtime.ledgerFailures` 每条记一笔 `stored-row-skipped`（不带 id），读完把清理过的账落盘。父母找不到的边不算坏：孩子按 5 当派生用，不记诊断。整份血缘记录形状不对（三张表不是数组）仍报原错。
7. **暂存放宽（PL-25）**：`config.resource.publish.maxOpenStages` 缺省 16 → 64。
8. **持久发布带媒体类型（PL-25）**：`publishDurable()` 落盘时记下 `mediaType`，重开后 `inspect()` 的句柄上还在（原来是 `undefined`）。之前落的老记录读回来仍是 `undefined`。
9. **资料源有好块就就绪（PL-32）**：`sources.build` / `ingest` / `ingestSourceFrom` 有坏块（超 `maxChunkChars`、没出处、重复 id）也切就绪指针，坏块照旧列在 `quarantined`；一块好的都没有才不切。原来有一块坏的就不就绪，搜索一直报 `SOURCE_INDEX_NOT_READY`（`ingestSourceFrom` 每个文件一块，任一文件超 4000 字即如此）。
10. **块数超界截断（PL-32）**：`sources.build` 超 `maxChunks` 不再报 `SOURCE_INGEST_DENIED`，`ingest` 不再报 `SOURCE_LIMIT_EXCEEDED`；只收前面那么多，回执与 `build` 带 `truncated: true`，`ingest` 装满后不再读后面的条目。
11. **长网页照样索引（PL-32）**：`ingestWebPage` 抓回的页被截断时不再进隔离名单，前面那一截照样建版本，回执与 `build` 带 `truncated: true`。
12. **直接真删（PL-32）**：`sources.purge(ref)` 对没撤过的源不再报 `SOURCE_NOT_FOUND`（"revoke it first"），先撤再清；撤的那一刻起引用在出网前报 `SOURCE_REVISION_REVOKED`。
13. **资料源搜索（PL-32）**：查询按空白分词，按命中词的比例打分（0–1）、按分排序（同分保持原顺序）；原来要整句连着出现才算命中、分数恒为 1。单个词的查询结果不变；查询首尾空白修剪掉，空的或纯空白的查询命中全部块（原来纯空白只命中含同样空白的块）。`limit` 夹紧：`NaN` 按缺省 10、小于 1 按 1、小数取整、`Infinity` 即全部（原来给 0 会回空页、游标原地不动）。
14. **按提示抽取（PL-33）**：抽出来超过 `maxChars` 截到上限并带 `truncated: true`，不再报 `SOURCE_EXTRACT_FAILED`；原文超过 `maxSourceChars` 按块边界分段、每段各调一次抽取器、各记一次账，非空答案按原文顺序用空行接起来，`usage` 是各段之和（有一段不知道就是不知道），不再报 `SOURCE_EXTRACT_FAILED`。取消在每段发出之前问；每段发出前都再核一次引用，中途被撤 / 清掉的源后面的段不发、报 `SOURCE_REVISION_REVOKED`；`runtime.extractFromSource` 每段发出前还问一次用量预算（`config.model.tokenBudget`），耗尽即停、报 `MODEL_BUDGET_EXCEEDED`，已花的照样记账。段数不设写死的上限。只点了后面几块的引用现在取得到那几块（原来按块数取最前面那几块，常报 "names no chunks"）。一段都抽不到仍报 `SOURCE_EXTRACT_EMPTY`。
15. **网页搜索条数夹紧（PL-33）**：`webSearch.search` / 模型的 `web-search` 工具给的 `limit` 超过这家 `maxPerCall` 时夹到上限照常搜（发出去的就是夹过的数），小数取整、小于 1 按 1，不再报 `SOURCE_SEARCH_INVALID`。`assertWebSearchLimit` 回的是夹过的数、不再抛。空查询仍报 `SOURCE_SEARCH_INVALID`、出网为零。
16. **Tavily 缺网址的结果跳过（PL-33）**：一条没有 `url`（或不是对象）的结果跳过，别的照常交回；原来整次报 `SOURCE_SEARCH_FAILED`。
17. **Node Host 吸入不读到 EOF**：签发只读到 fstat 报的长度，暂存最多读到签发长度再多一个字节；签发之后被灌大的文件在暂存时照旧报 `RESOURCE_INTAKE_DENIED`，但不再先把整份搬进暂存。

## C. 新增

- `LineageWalk.originDeleted?: boolean`：链断在上游一份已经没了的资源上。
- `ResourceDeclaration.byteLength` 改为可选：不给就是流式暂存，每一笔写按 `maxBytes` 与总容量判（总容量算上已发布的和所有还没发布的暂存已写进来的字节，几份同时开着的流式暂存合起来也不能超），发布按实际长度记。
- `IndexBuild.truncated?: boolean`、`IngestReceipt.truncated?: boolean`、`Extraction.truncated?: boolean`。
- `extractFromSource` 入参 `beforeWindow?: () => void`：每段发出前调一次，抛出即停（`runtime.extractFromSource` 已接用量预算，App 不用自己传）。
- `WebSearchAdapter.method?: "POST" | "GET"`、`WebSearchBody.query?: Record<string, string>`：只认 GET 的搜索服务声明 `method: "GET"`，查询参数放 `query`（按 URL 解析后追加进 `endpoint` 的查询串，地址带 `#…` 片段也不丢），请求不带体、不带 `content-type`。

## D. 注意事项

- `ResourceDeclaration.byteLength` 变成可选：见 A1 那张表。
- `SOURCE_LIMIT_EXCEEDED` SDK 已不再抛，码暂留在 `PrologueErrorCode` 里以免改 App 类型；下一次允许改 App 接口时删。
- 原件撤掉后派生仍能当派生用：App 若要「删原图连带删缩略图」，要自己把派生也 `revoke`。
- 抽取分段会多调几次抽取器：原文多长、点了几块由调用方决定，每段都进同一本用量账。
