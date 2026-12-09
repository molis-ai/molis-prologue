# source

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/source/`](../../../../docs/product/requirements/modules/source.md)
> 进入队列：第 15 段

## 唯一职责

可引用的资料源：摄入、索引、搜索与引用。

## 不拥有

不爬网页当通用 HTTP 后门，不拥有授权根内的项目文件（那是 `workspace/`）。

## 可配与可换

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **插件（可加实现）：** `plugin/` 下的搜索服务 adapter。加一家就是往 `plugin/registry.ts` 那个数组里加一份，或者由 App 从 `createRuntime({ webSearchAdapters })` 递进来（同名盖掉随册发的那份）。
- **可配（`config.<模块>`）：** `config.source`：切块字数（`maxChunkChars`，默认 4000）、块数上界（`maxChunks`，默认 5000）、从授权目录摄入时同时读几份（`maxParallelReads`，默认 `DEFAULT_SOURCE_INGEST_PARALLEL` = 4，夹到 `1..MAX_SOURCE_INGEST_PARALLEL` = 64）；写坏的夹紧并记开发期诊断。这份上界由装配根交给 `createSourceRegistry(purge, defaults)` 当缺省（113-7 R4-09：原来配了不生效），单次 `build` 带的 `limits` 仍盖它。`runtime.ingestSourceFrom` 连子目录一并摄入（守忽略规则、按层列一层读一层，块数满了同时停列停读；`.git` 无条件不进），整份读、长过 `maxChunkChars` 的用 `chunkText` 切成 `路径#n`，不长的一份一块、块号就是路径（113-7 `OM-C12`）。读不了的单个文件 / 子目录跳过、计进 `IndexBuild.skipped`；根不可用、取消（`signal`）、Runtime 关了照实抛，不建一版更少的（R4-09）。摄入读文件不替模型记「看过」。
- **不可配：** 由上层笼子约束（网页摄入与搜索走 `web` 通道过 Host 的 SSRF 闸；撤掉 / 删掉的源引用在出网前失败），本模块无独有硬边界。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/search.ts` — **网页搜索**：adapter 的形状、结果形状、出网前那两步（空查询拒；条数夹到这家的 `maxPerCall`、取整、至少 1，发出去的就是夹过的数）。adapter 可以声明 `method: "GET"`，查询参数放在 `buildBody` 回的 `query` 里、接在地址后面，请求不带体。搜的是还没摄入的公开网页，所以结果**不是 `SourceCitation`**——引用钉死的是「源+版本+块」，指的是一份不会再动的东西；一条搜索结果指的是一个随时会变的网址，两者混成一个类型，下游就没法再判「我手里这段字现在还成不成立」。摘要是**对方写的**，没经过这边任何一道读取的门。走 **`web` 通道**不走 `model`。接线（出网、记账）在装配根，这一册不认识 Host。
- `plugin/tavily.ts` — 随册发的第一家。POST + JSON + Bearer。一条结果没有网址就跳过那一条，别的照常交回；没有结果数组仍是失败。
通过系统工具 `web-search` 调用时，本次工具取消、默认搜索配置的 `signal`、请求超时和 Runtime 关闭都会取消在途 Host 请求。

- `core/source.ts` — 摄入、索引、搜索、引用。本地来源**只接受 Host 签发的不透明根引用**，给路径就等于让调用方自己决定读哪儿。索引**有一块好的就切就绪指针**，坏块隔离进 `quarantined`；一块好的都没有才不切（旧的就绪版本继续服务）；块数超过 `maxChunks` 只收前面那么多、标 `truncated`；取消的半成品**不是就绪**。搜索只认就绪版本，查询按空白分词（首尾空白修剪掉；空的或纯空白的查询命中全部块）、按命中词的比例打分排序，`limit` 夹紧（缺省 10，至少 1）；**游标绑查询和版本**，漂移则重开，不把两版结果混成一页。引用钉死 源+版本+块，那一版被撤之后**在出网前失败**——不能拿旧块继续装。`purge` 可以直接调：没撤过的先撤再清。
- `core/ingest.ts` — 切块、摄入、抓一页。块数到了上限就不再往下读、已切好的照样建一版并标 `truncated`；长网页（抓取那一侧截断了）照样索引前面那一截，同样标 `truncated`。
- `core/extract.ts` — 按提示抽取。原文超过 `maxSourceChars` 按块边界分段（一块本身超窗口的硬切，不劈开代理对）、每段各抽一次各记一次账；**每段发出前都再核一次引用**（中途被撤 / 清掉的源后面的段一个字都不发）并调可选的 `beforeWindow`（装配根接用量预算 `usage.assertCanDispatch()`，耗尽即停，已花的照样记账；不设写死的段数上限），答案按原文顺序接起来；抽出来超过 `maxChars` 截到上限、标 `truncated`。一段都抽不到仍报 `SOURCE_EXTRACT_EMPTY`，**不回落成整页注入**。

## 旧实现做过什么（行为参考）

下面是 旧 `context-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **来源种类是闭集。** provider-kind 只有 local-file、local-folder、public-web、connector。
- **索引清单状态。** staging / ready / quarantined，坏了的进隔离，不假装能搜。
- **硬上限。** max-depth 0–64、max-files 最多 10000、search-limit 1–200、redirect-limit 0–10。
- 真正去扫文件夹、跟跳转、建检索块是 driver 和 Host 的事，本模块把边界钉死。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
