# resource

`AppResources.claimModelImage(ticket)` 只领取当前原生宿主签发的一次性图片授权。发布沿用资源容量、过期、撤销和附件绑定。应用只得到资源引用，不能借此读图片字节。回执无效或关闭后才到达时释放暂存。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/resource/`](../../../../docs/product/requirements/kernel/resource.md)
> 进入队列：第 5 段（发布）、第 11 段（吸入/血缘/回收）

## 唯一职责

大正文、二进制和多模态内容的有界引用：发布、本机吸入、血缘、过期回收。

## 不拥有

不做 Memory 召回，不做上下文压缩，不做 Prompt cache。那是三件不同的事。

## 可配与可换

- **槽（可换执行逻辑）：** `document-parser`——一份文档**怎么变成可读的正文**（PDF、Office、图片里的字）。
  - **可用性：** ✅ 已建（`slots["document-parser"].impl` 收一组 `DocumentParser`，合同在 `core/parse.ts`）。**没装就明确不可用**，解析次数为零——SDK 不自动装任何解析器，自动装一个就等于替 App 选了依赖。**可选官方默认件**（`D-46`）：`createBasicTextDocumentParser()`（`plugin/basic-text-parser.ts`）认 `text/plain` / `text/markdown` / `application/json`：UTF-8 解码、去 BOM、坏序列换 U+FFFD 不抛，JSON 原样不重排；只解码够用的开头，超 `maxChars` 时多交一个字让这一层截断并标 `truncated`；**整份**只有空白（含空文件）才按合同抛 `RESOURCE_PARSE_FAILED`，开头一段空白、后面有字的照常交回。**经 Runtime 槽解纯文本（113-7 `OM-C12`）**：Node 与 Rust 文件按 txt、md/markdown 和 json 分派纯文本、Markdown、JSON。已声明类型需要匹配的解析器。未知格式中的有效文本及无格式资源仍交给 `text/plain` 解析器。文本后缀不掩盖二进制签名与非法文本。`parseDocument` 只读一次 Host（读到 `maxBytes` 为止），Host 认不出类型时按头几个字节再嗅一次。解析层截断不切开代理对（切点落在一半就往回退一个码元）。 **OCR 走的就是这个槽**：它的合同本来就是「字节+类型→文字」，而合同上早写着「扫描件（没有文本层）是失败」——装一份认得 `image/png` 的解析器，那句话就不再是失败。不新开一个 OCR 缝。
- **可配（`config.<模块>`）：** `config.resource.publish`（条数、体积、暂存块；`maxTotalBytes` 只管内存里的——内存发布、Host 吸入、开着的暂存；持久发布另记 `storedBytes`，上限 `maxStoredBytes` 默认不设，写坏的值按没给算并记开发期诊断）、`config.resource.intake`（一批的数量与体积）。
- **不可配（硬边界）：** 未发布的暂存块读不成正式资源；单份 / 一批 / 总容量上限在搬字节、分配之前判（L5）；撤销后那一份零读。
- 错误码分两种：共用的内存池或存盘那一本满了报 `RESOURCE_CAPACITY_FULL`（腾出地方后再发同一份能成），单份、一批、同时打开的数量、声明长度超了报 `RESOURCE_LIMIT_EXCEEDED`。App 按码分，不按消息文字分。发布（含 `publishDurable`）被拒后，暂存还开着、照旧占内存池，不再要就 `discard`。
- 本机吸入的单份上限只看 `config.resource.intake.maxItemBytes`（字节不进 JS，`publish.maxBytes` 管的是内存暂存，不再压低它）；共享总容量在整批发布前和 Host 等待后复核，取消不会被晚发布复活。同批的 `add` / `publish` 可以同时调，按调用顺序一件一件做；一份加不进来只让它自己那次 `add` 失败，已经加进来的照样整批发布。取消时排着的不再做，正在做的那一件收口后一并清理。注意：`parseDocument` 当前先按 `maxBytes` 单次从 Host 读入字节再嗅探/校验 MIME 类型。
- 暂存可以不预先给 `byteLength`（流式）：每一笔写按 `maxBytes` 与总容量判（总容量算上已发布的和所有还没发布的暂存已写进来的字节），发布按实际长度记。缺省同时打开的暂存 64 个（`maxOpenStages`）。
- 血缘：原件撤掉 / 过期 / 回收后，派生**照样能当派生用**（`lineageOf` 报 `originDeleted`），永远装不成原件；重启后同样。读回血缘时坏形状、自指、成环的单条跳过（`ledgerFailures` 记 `stored-row-skipped`，不带 id），读完把清理过的账落盘；整份读不出仍报 `STORAGE_RECONCILE_REQUIRED`。
- 同一份同时撤两次（`revoke`），第二次等第一次那一趟，不重复删盘。
- 持久发布（`publishDurable`）连发布时嗅出的 `mediaType` 一起落盘，重开后句柄上还在。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/publish.ts` — 暂存、原子发布、分块读。两种背书：**字节在 JS 里**（函数输出那种）和**字节在 Host 里**（本机吸入那种）。后者的同步 `read` 报 `RESOURCE_HOST_BACKED`，不谎称「没发布」。
- `core/media-type.ts` 住在 `kernel/`，不在这儿：Host 吸入那侧和这儿的发布那侧**共用同一份魔数嗅探**。两份的话，同一张 PNG 在两条路上会得到两个答案。发布时嗅一次记在句柄上（只看前 4096 字节；认 PNG / JPEG / GIF / WebP / SVG / PDF / WAV / MP3 / OGG / FLAC / M4A·M4B / MP4 / WebM / ZIP / DOCX），**认不出就留空、不猜**——没有它的话，`stage()` 进来的东西只有一个粗粒度的 `mediaKind`，任何解析器都选不中。
- `core/intake.ts` — 一批本机吸入的编排。**字节不经过这一层**：它只拿引用、长度和摘要，读回也只能经 Host 分块。
- 字节真值在 `host/`：能力 `resource.intake`，Node Host 有，内存 Host 与桌面 Host 诚实报 `absent`。

## 旧实现做过什么（行为参考）

下面是 旧 `session` 的大结果 + 旧 `storage` 的内容权威 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **分块存。** result-resource 把超大文本/二进制/JSON 分块，用途包括模型输入、导出。
- **保留策略三种。** 跟会话走、到期、或钉住。
- **谁说得清内容。** resource-content-authority 和 resource-reference-txn 管分块内容、引用事务和清理。**清不干净是 `PURGE_UNCERTAIN`，不能假装没了。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

文档读取前按配置层合并预算，只有有限数能替换下层的解析上限。基础解析器在预算外最多额外返回一个完整码点，让解析入口准确标记截断。超字节限不调用插件。

内存压力复用同一个生命周期与物理销毁入口。Runtime 在 `config.resource.publish.collectAtRatio`（默认 0.8）起按真实 Host 时间回收过期且不被租约持有的内存资源。持久产物、无到期声明的写回执和仍有效的内容不会因为内存压力被淘汰。App 明确保留策略。公开读取给出独立字节块。

工具长文本只在同一个 Runtime 内以原授权范围回读。Resource 将来源绑定到已发布的内存块，同一会话、角色、授权根、来源仍可见才交付有界的 UTF-8 页。撤销、回收或关闭后编号无效。不能根据编号枚举或读取 App 其他资源。

暂存的预留或实占与已发布内存共算水位，同一引用的 GC 和撤销共用进行中的销毁。撤销先隐藏，纯 GC 物理失败保留原始过期记录供重试。

观察的读权限钉住本次实际绑定的身份，外层和内层的授权缺一不可，同名声明不得扩大旧结果的可读范围。

ResourceStore.reservedBytes 按内存已发布加上打开的暂存计算。内置 Runtime 在 Host 吸入发布前先作压力回收和预检，容量竞争并未结束，还要在发布返回后复核。

工作快照在推荐回读前通过同一 ObservationAccess 复核作用域、绑定和资源存活，不额外开放元数据或字节。有效期和回收仍归 resource。

read-resource 与 grep-resource 的每个派生页传递源资源身份，嵌套工具复用同一套来源记录。在页生成后、后续模型请求与新页派出前按当前状态复核；撤权或到期不沿用旧观察。

### 应用操作和内部写入

应用只在 Runtime 上使用 beginIntake、resources 与 collectResources。resources 提供 stage、stageDerived、inspect、read、readChunk、lineageOf、lifeOf、lease、releaseLease、expireAt、revoke 与容量读取。用 await resources.lifeOf(ref) 和 await resources.lineageOf(ref) 查询 Host 当前时刻的状态和来源。原 resourceLeases 的租约改由 resources.lease 和 releaseLease 操作。每次重开都要由引用方重新申明。应用决定保留期、租约和容量配置，用户在应用选择材料和授权目录。插件和调用者均不能改写发布状态、来源与销毁事实。

资源和血缘存储实例、Host 字节采纳、内部授权核验、恢复与回收时钟只由原写主人掌握。用 Runtime.beginIntake(rootRef) 取代独立吸入工厂，用 resources.stageDerived 与 lineageOf 读写实际的来源。消费方拿到的引用、句柄和观察不共享内部可变状态。已撤销的读不再交付，关闭前拿到的操作句柄也不能在关闭后继续发布。回收和出网策略遵守原有租约、到期与不可重放要求。

解析使用提交时的文件、引用和预算，解析期间原件失效或应用关闭时不再发布。通过文件原件引用读取时，Host 提供的内容身份必须仍然吻合。租约的释放只影响签发它的 Runtime。持久化写入若丢失确认，仅在看得到同一完整资源时采纳，清理阶段不遗漏可能已经落盘的内容。

持久对象的来源随索引与正文原子提交，关机无需等这笔回执。单独的图只持有非持久对象的来源和到期声明。只在等待 App 的写前授权时允许中止等待。此时保存未成会报告 STORAGE_UNAVAILABLE，解除阻塞后可重试 shutdown。解析期间发生撤权或文件变更时不发布，原件后续变更也不冒充历史字节。

持有者以 lease.id 释放本实例的租约。第一次发放才从 Runtime 取独立实例标识，以免同一进程关后重开时旧的释放误中新的租约。时钟仍由 Host 提供，重开后需重新申明租约。

以全文资源代替内联文本确认工作区观察时，当前作用域、源、工具权限和 App 观察预算必须支持从首字节到 EOF。SDK 不夹高预算，不提前执行 Hook，实际回读仍逐次复核。

只在工具确认整读时核对能否分页。此前已交付的授权预览不因分页预算而失效，材料撤回、绑定变更和撤权仍由历史复核处理。

本机来源由当前 add 持有，直至 stage 成功消费或 discard 归还。失败和取消都只归还本项来源，其他批次不受影响。

失败的 add 若未清理成功，批次保留来源，后续重试 cancel 或 publish 时再次清理，不能静默报告成功。

已接收的 Host 来源只从对应资源的撤销路径清理。取消成功之后不再把旧编号交给 Host。并发取消等待同一轮清理，部分失败只保留未确认项。

### 单项保存与回收

每份资源只写自己的来源和到期设置。已持久化的资源仍以已发布句柄内的来源为准，单独写回的只有到期设置。写者合并尚未派发的变更，同一批按观察到的修订号原子提交，提交失败保留变更并向关机方报错。撤销保留最小清除标志，其他行不受影响。重启诊断损坏行、环和自指，正常条目独立恢复。租约由应用重新声明。

当批次丢失回执，只有每条完整的原写后置条件都匹配才认定整批成功。其他实例已更改的条目不会以新版本覆盖。报告竞争发生的保存失败并保留独立变更供结算，重试关机不会重放过时的到期设置。

资源回收与期限变更使用原版本提交，失效的血缘索引按项丢弃。仍然存在的子项自存来源。

丢失写回执且暂时无法回读时，保留原批次供下一次结算核准。撤回要依据核准后的版本，不能因本地尚无版本跳过。

重启时逐条隔离不可读记录并在 Runtime 留下脱敏诊断。局部读取不授权清除、覆盖或自动重放。

纯内存暂存的 discard 释放正文，下一次成功的 collect 一次报告为已清除，随后 lifeOf 返回 undefined。暂存句柄不可复用。已发布、持久派出或结果未知的资源仍由原销毁流程清理，物理状态不确定时保留回收责任。
