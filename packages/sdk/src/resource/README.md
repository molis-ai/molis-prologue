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
  - **可用性：** ✅ 已建（`slots["document-parser"].impl` 收一组 `DocumentParser`，合同在 `core/parse.ts`）。**没装就明确不可用**，解析次数为零——SDK 不内置任何一个解析器，内置一个就等于替 App 选了依赖。 **OCR 走的就是这个槽**：它的合同本来就是「字节+类型→文字」，而合同上早写着「扫描件（没有文本层）是失败」——装一份认得 `image/png` 的解析器，那句话就不再是失败。不新开一个 OCR 缝。
- **可配（`config.<模块>`）：** `config.resource.publish`（条数、体积、暂存块）、`config.resource.intake`（一批的数量与体积）。
- **不可配（硬边界）：** 未发布的暂存块读不成正式资源。
- 本机吸入的单份上限取当前 publish/intake 配置较小者；共享总容量在整批发布前和 Host 等待后复核，取消不会被晚发布复活。同批 add/publish 不并发，取消等待在途操作后清理。见 [消费修复合同](../../../../docs/slices/resource-intake-limits.md)。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/publish.ts` — 暂存、原子发布、分块读。两种背书：**字节在 JS 里**（函数输出那种）和**字节在 Host 里**（本机吸入那种）。后者的同步 `read` 报 `RESOURCE_HOST_BACKED`，不谎称「没发布」。
- `core/media-type.ts` 住在 `kernel/`，不在这儿：Host 吸入那侧和这儿的发布那侧**共用同一份魔数嗅探**。两份的话，同一张 PNG 在两条路上会得到两个答案。发布时嗅一次记在句柄上，**认不出就留空、不猜**——没有它的话，`stage()` 进来的东西只有一个粗粒度的 `mediaKind`，任何解析器都选不中。
- `core/intake.ts` — 一批本机吸入的编排。**字节不经过这一层**：它只拿引用、长度和摘要，读回也只能经 Host 分块。
- 字节真值在 `host/`：能力 `resource.intake`，Node Host 有，内存 Host 与桌面 Host 诚实报 `absent`。

## 旧实现做过什么（行为参考）

下面是 旧 `session` 的大结果 + 旧 `storage` 的内容权威 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **分块存。** result-resource 把超大文本/二进制/JSON 分块，用途包括模型输入、导出。
- **保留策略三种。** 跟会话走、到期、或钉住。
- **谁说得清内容。** resource-content-authority 和 resource-reference-txn 管分块内容、引用事务和清理。**清不干净是 `PURGE_UNCERTAIN`，不能假装没了。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
