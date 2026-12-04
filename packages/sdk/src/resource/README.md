# resource

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/resource/`](../../../../docs/product/requirements/kernel/resource.md)
> 进入队列：第 5 段（发布）、第 11 段（吸入/血缘/回收）

## 唯一职责

大正文、二进制和多模态内容的有界引用：发布、本机吸入、血缘、过期回收。

## 不拥有

不做 Memory 召回，不做上下文压缩，不做 Prompt cache。那是三件不同的事。

## 可配与可换

- **槽（可换执行逻辑）：** `document-parser`——一份文档**怎么变成可读的正文**（PDF、Office、图片里的字）。
  - **可用性：** ✅ 已建（`slots["document-parser"].impl` 收一组 `DocumentParser`，合同在 `core/parse.ts`）。**没装就明确不可用**，解析次数为零——SDK 不自动装任何解析器，自动装一个就等于替 App 选了依赖。**可选官方默认件**（`D-46`）：`createBasicTextDocumentParser()`（`plugin/basic-text-parser.ts`）认 `text/plain` / `text/markdown` / `application/json`：UTF-8 解码、去 BOM、坏序列换 U+FFFD 不抛，JSON 原样不重排；只解码够用的开头，超 `maxChars` 时多交一个字让这一层截断并标 `truncated`；**整份**只有空白（含空文件）才按合同抛 `RESOURCE_PARSE_FAILED`，开头一段空白、后面有字的照常交回。**经 Runtime 槽解纯文本（113-7 `OM-C12`）**：Node / Tauri Host 按后缀只认图片与 PDF、嗅字节也认不出纯文本，所以 `runtime.parseDocument` / `parseResource` 在类型认不出、而整份是合法 UTF-8 且没有 NUL 时把类型定为 `text/plain`，照常 `pickParser`——装了认 `text/plain` 的解析器（如上面这份）就由它解；没装照合同报 `RESOURCE_PARSER_UNAVAILABLE`、解析次数为零（报错里提示 `createBasicTextDocumentParser`）。`.md` / `.json` 这样走的也是 `text/plain`：要按 `text/markdown` / `application/json` 分派仍需 Host 后缀映射（见 [未做清单](../../../../docs/slices/slimming-batch-113-work-swap/not-done.md)）。`parseDocument` 只读一次 Host（读到 `maxBytes` 为止），Host 认不出类型时按头几个字节再嗅一次。解析层截断不切开代理对（切点落在一半就往回退一个码元）。 **OCR 走的就是这个槽**：它的合同本来就是「字节+类型→文字」，而合同上早写着「扫描件（没有文本层）是失败」——装一份认得 `image/png` 的解析器，那句话就不再是失败。不新开一个 OCR 缝。
- **可配（`config.<模块>`）：** `config.resource.publish`（条数、体积、暂存块；`maxTotalBytes` 只管内存里的——内存发布、Host 吸入、开着的暂存；持久发布另记 `storedBytes`，上限 `maxStoredBytes` 默认不设，写坏的值按没给算并记开发期诊断）、`config.resource.intake`（一批的数量与体积）。
- **不可配（硬边界）：** 未发布的暂存块读不成正式资源；单份 / 一批 / 总容量上限在搬字节、分配之前判（L5）；撤销后那一份零读。
- 错误码分两种：共用的内存池或存盘那一本满了报 `RESOURCE_CAPACITY_FULL`（腾出地方后再发同一份能成），单份、一批、同时打开的数量、声明长度超了报 `RESOURCE_LIMIT_EXCEEDED`。App 按码分，不按消息文字分。发布（含 `publishDurable`）被拒后，暂存还开着、照旧占内存池，不再要就 `discard`。
- 本机吸入的单份上限只看 `config.resource.intake.maxItemBytes`（字节不进 JS，`publish.maxBytes` 管的是内存暂存，不再压低它）；共享总容量在整批发布前和 Host 等待后复核，取消不会被晚发布复活。同批的 `add` / `publish` 可以同时调，按调用顺序一件一件做；一份加不进来只让它自己那次 `add` 失败，已经加进来的照样整批发布。取消时排着的不再做，正在做的那一件收口后一并清理。见 [消费修复合同](../../../../docs/slices/resource-intake-limits.md)。
- 暂存可以不预先给 `byteLength`（流式）：每一笔写按 `maxBytes` 与总容量判（总容量算上已发布的和所有还没发布的暂存已写进来的字节），发布按实际长度记。缺省同时打开的暂存 64 个（`maxOpenStages`）。
- 血缘：原件撤掉 / 过期 / 回收后，派生**照样能当派生用**（`lineageOf` 报 `originDeleted`），永远装不成原件；重启后同样。读回血缘时坏形状、自指、成环的单条跳过（`ledgerFailures` 记 `stored-row-skipped`，不带 id），读完把清理过的账落盘；整份读不出仍报 `STORAGE_RECONCILE_REQUIRED`。
- 同一份同时撤两次（`revoke`），第二次等第一次那一趟，不重复删盘。
- 持久发布（`publishDurable`）连发布时嗅出的 `mediaType` 一起落盘，重开后句柄上还在。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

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
