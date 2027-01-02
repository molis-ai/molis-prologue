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
- `ingestWebPage` 按 `maxChunkChars × maxChunks` 的可索引字符容量读取，多出的内容标明省略。抓取沿用工具时限配置。模型工具的观察预览字节数不限制资料摄入。
- 挂载时每个来源的候选量由 `config.source.maxMountedHits` 控制，缺省 3，可设正整数或 `Infinity` 交给 Context 按当前窗口选。`sources.search` 直接调用仍以当次 `limit` 为准。
- **可配（`config.<模块>`）：** `config.source`：切块字数（`maxChunkChars`，默认 4000）、可选总块数与目录数（`maxChunks`、`maxDirectories`，缺省不设额度）、从授权目录摄入时同时读几份（`maxParallelReads`，默认 `DEFAULT_SOURCE_INGEST_PARALLEL` = 4，可指定正整数或 `Infinity`；按实际文件与剩余块数调度）；写坏的夹紧并记开发期诊断。这份上界由装配根交给 `createSourceOwner(purge, defaults)` 当缺省（113-7 R4-09：原来配了不生效），单次 `build` 带的 `limits` 仍盖它。`runtime.ingestSourceFrom` 连子目录一并摄入（守忽略规则、按层列一层读一层，块数满了同时停列停读；`.git` 无条件不进），整份读、长过 `maxChunkChars` 的用 `chunkText` 切成 `路径#n`，不长的一份一块、块号就是路径（113-7 `OM-C12`）。读不了的单个文件 / 子目录跳过、计进 `IndexBuild.skipped`；根不可用、取消（`signal`）、Runtime 关了照实抛，不建一版更少的（R4-09）。摄入读文件不替模型记「看过」。
- **不可配：** 由上层笼子约束（网页摄入与搜索走 `web` 通道过 Host 的 SSRF 闸；撤掉 / 删掉的源引用在出网前失败），本模块无独有硬边界。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

**已知边界**：从目录摄入（`ingestSourceFrom`）切分长文件时以 `#n` 拼接块标识（文件名本身含 `#` 时需避免冲突），默认目录遍历上限为 `Infinity`，大型目录树请通过 `config.source.maxDirectories` 显式设界。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/search.ts` — **网页搜索**：adapter 的形状、结果形状、出网前那两步（空查询拒；条数夹到这家的 `maxPerCall`、取整、至少 1，发出去的就是夹过的数）。adapter 可以声明 `method: "GET"`，查询参数放在 `buildBody` 回的 `query` 里、接在地址后面，请求不带体。搜的是还没摄入的公开网页，所以结果**不是 `SourceCitation`**——引用钉死的是「源+版本+块」，指的是一份不会再动的东西；一条搜索结果指的是一个随时会变的网址，两者混成一个类型，下游就没法再判「我手里这段字现在还成不成立」。摘要是**对方写的**，没经过这边任何一道读取的门。走 **`web` 通道**不走 `model`。接线（出网、记账）在装配根，这一册不认识 Host。
- `plugin/web-providers.ts` — `deepseek-search`、`brave-search`、`anysearch`。由 App 约束可用工具、目标和授权范围。AnySearch 仅通过固定的匿名 `tools/call` 操作进行无状态搜索，无会话授权或远端工具发现。每次返回协议、原序、摘要、可用片段和用量，丢弃无效记录时保留数量。
- `plugin/tavily.ts` — 随册发的第一家。POST + JSON + Bearer。一条结果没有网址就跳过那一条，别的照常交回；没有结果数组仍是失败。
通过系统工具 `web-search` 调用时，本次工具取消、默认搜索配置的 `signal`、请求超时和 Runtime 关闭都会取消在途 Host 请求。

- `core/source.ts` — 摄入、索引、搜索、引用。本地来源**只接受 Host 签发的不透明根引用**，给路径就等于让调用方自己决定读哪儿。索引**有一块好的就切就绪指针**，坏块隔离进 `quarantined`；一块好的都没有才不切（旧的就绪版本继续服务）；块数超过 `maxChunks` 只收前面那么多、标 `truncated`；取消的半成品**不是就绪**。搜索只认就绪版本，查询按空白分词（首尾空白修剪掉；空的或纯空白的查询命中全部块）、按命中词的比例打分排序，`limit` 夹紧（缺省 10，至少 1）；**游标绑来源登记、查询和索引版本**，漂移则重开，不把两版结果混成一页。引用钉死 源+版本+块，那一版被撤之后**在出网前失败**——不能拿旧块继续装。`purge` 可以直接调：没撤过的先撤再清。
- `core/ingest.ts` — 切块、摄入、抓一页。块数到了上限就不再往下读、已切好的照样建一版并标 `truncated`；长网页（抓取那一侧截断了）照样索引前面那一截，同样标 `truncated`。
- `core/extract.ts` — 按提示抽取。原文超过 `maxSourceChars` 按块边界分段（一块本身超窗口的硬切，不劈开代理对）、每段各抽一次各记一次账；**每段发出前都再核一次引用**（中途被撤 / 清掉的源后面的段一个字都不发）并调可选的 `beforeWindow`（装配根接用量预算 `usage.assertCanDispatch()`，耗尽即停，已花的照样记账；不设写死的段数上限），答案按原文顺序接起来；抽出来超过 `maxChars` 截到上限、标 `truncated`。一段都抽不到仍报 `SOURCE_EXTRACT_EMPTY`，**不回落成整页注入**。

## 旧实现做过什么（行为参考）

下面是 旧 `context-source` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **来源种类是闭集。** provider-kind 只有 local-file、local-folder、public-web、connector。
- **索引清单状态。** staging / ready / quarantined，坏了的进隔离，不假装能搜。
- **硬上限。** max-depth 0–64、max-files 最多 10000、search-limit 1–200、redirect-limit 0–10。
- 真正去扫文件夹、跟跳转、建检索块是 driver 和 Host 的事，本模块把边界钉死。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 本地摄入的配置与授权

Source 登记时复制根和包含、排除模式。Runtime 只能用已登记根，按相对根的路径匹配，排除优先。目录数由 `config.source.maxDirectories` 约束，默认与模块默认块数相同，超出只报告已索引部分。未读原因按类计数。切块标识中的文件名 `#` 写为 `##`，`origin` 原样保留。取消、撤销或过期的并发构建不能切换就绪版。

搜索的 GET 和 POST 均走业务用量结算。逐窗提取器的调用按窗记录 Host 时间和实际回执。

搜索作为工具调用时沿用同一条请求路径，并将真实费用归入发起 Run 的预算。

抽取每窗用同一笔 Model 结算回执汇总，兼容独立消费者返回任意值的 noteUsage。未知分项不补零。

App 与用户可取消网页摄入。`runtime.ingestWebPage({ ref, url, signal: controller.signal })` 使用原请求生命周期，主动取消返回 `cancelled: true`，关机中断报告 `CANCELLED`，不建设或替换就绪索引。自定义 `ingestWebPage` 的 `fetch(url, signal?, assertCurrent?)` 收到同一个信号，异步准备后可在派出前复核来源。

网页仅对有效 `web-page` 发出。来源、目录、公开网页摄入均按开始时的就绪版交接，发布前已经切换时返回 `SOURCE_REVISION_REVOKED`，不覆盖较新的索引。关机不能改写已经发布的结果。

来源引用区分每一次登记，使用 `register` 或 `list` 的完整 `ref`。`ref.revision` 对消费方不透明，不参与排序。`readyRevision` 仍是该来源内就绪的索引版号。`mount.sources` 使用 App 的来源名，开跑从目录解析为本次登记。移除旧引用不会移除新名单。

按引用抽取在入口固定来源版本和分块，每窗派发前在预算回调之后复核原引用。清理先撤权，再等待外部清理确认；同一登记的并发清理共享结果。清理未确认时仍可见已撤销登记，仅在应用明确重试后再次调用清理口。

直接摄入与目录摄入都不默认截掉末尾分块。抽取回答缺省保留全部，显式输出预算继续标记截断，单窗与并发设置不充当总量额度。

应用显式给出的摄入块数一旦装满，后续输入不再读取。search 可带 chunkIds，在当前索引指定的块中搜索，排序及翻页语义不变。抽取按此读取点名材料，一次核对完整引用，每个外发窗口重查不可变版本与撤销状态。

maxChunks 和 maxDirectories 由应用显式指定，任一为零时目录摄入零列举、零读取，回执标明不完整。并发读为每个在途文件预留一个块，满额后不再开始读取。已开始的文件按顺序合并，单个文件的多余内容仍报告截断。
