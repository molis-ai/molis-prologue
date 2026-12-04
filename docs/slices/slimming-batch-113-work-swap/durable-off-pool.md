# 存盘内容不占资源共用上限；清会话撤掉自己名下的存盘内容；池满单独一个错误码（113 换包前补的一刀，统筹 2026-12-04 定）

原来持久发布（补丁、命令、回退审阅，命令回执，卸到资源里的工具结果）落盘后也记进 `publishedBytes`，发布前按 `config.resource.publish.maxTotalBytes`（默认 64 MiB）判；重启时读回的也算进去。审阅和回执攒多了，内存池被盘上的内容占满，内存发布和 Host 吸入就发不出去了。另外，`sessions.purge` 的预览会数出「跟着作废的资源份数」，实际一份都不撤，删完 Run 记录后这些存盘内容成了没人认领的孤儿。

见 [引用与发布](../../product/requirements/kernel/resource/publish.md)「容量」、[会话生命周期](../../product/requirements/kernel/session/lifecycle.md)「清除预览」与 [resource README](../../../packages/sdk/src/resource/README.md)「可配与可换」。

## A. 必须改

1. **池满换了错误码。** 共用容量满了，原来报 `RESOURCE_LIMIT_EXCEEDED`，现在报新的 `RESOURCE_CAPACITY_FULL`：
   - 内存池（`maxTotalBytes`）满：内存发布 `publish`、暂存 `stage` / `write`、Host 吸入整批发布（`beginIntake(...).publish()`、`publishHostBytes`）；
   - 存盘那一本（App 设了 `maxStoredBytes` 时）满：`publishDurable` 和其他持久发布。

   单份太大、一批超数量或体积、同时打开的暂存太多、写过声明的长度，照旧是 `RESOURCE_LIMIT_EXCEEDED`。Work（#2573）现在按消息文字认池满，换成按 `code === "RESOURCE_CAPACITY_FULL"` 判，删掉文字匹配。消息文字不变，但不是合同。按 `PrologueErrorCode` 穷举的 `switch` 要多一个分支。

除此之外没有删除或改名的导出，没有新增必填参数。

## B. 行为变了

1. **`publishedBytes` 的含义变窄。** 只记内存里的：内存发布、已发布的 Host 吸入。持久发布的不再记在这里，改记在新的 `storedBytes`。类型不变，数会变小。Work 若拿 `publishedBytes` 显示「资源占用」，要改成两本分别显示，或者相加。
2. **`maxTotalBytes` 只管内存。** 持久发布不再按它判，内存池满了也照常发得出补丁审阅、命令回执和回退审阅。暂存阶段的字节在内存里，`stage` / `write` 照旧按它判。
3. **重启后内存池从 0 开始。** 读回的存盘内容只记进 `storedBytes`。
4. **清会话撤掉自己名下的存盘内容。** `sessions.purge(preview)`（和 `Session.purge`、`deleteIfEmpty`、临时会话的清除）在删 Run 记录之前，先撤掉：
   - 这个会话的 Run 记录里记着的资源（命令回执 `receiptRef`、卸到资源里的 `tool-result.resourceRef`）；
   - 效果链上来源是这个会话或它的某一跑的提案的审阅（`reviewRef`）。

   撤的是盘上的那一份，撤完读不回、重启也读不回。
5. **预览数变大。** `PurgePreview.resources` 原来只数 Run 记录里的资源，现在把审阅也数进去：数的是这个会话握着的、清掉它之后它不再握着的那些。一跑里跑了一条命令、写了一次文件的会话，原来是 1，现在是 3（命令回执、命令审阅、补丁审阅）。类型不变。
6. **fork 共用的不撤。** 分叉会把父会话的跑原样交给子会话（同一个跑编号），子会话的 Run 记录里有同一份回执，审阅也认这一跑。清父会话时，还被别的会话握着的跑，它的资源和审阅都留着；最后一个握着它的会话清掉时才撤。预览照旧按「这个会话握着的」数，不扣共用的，所以清父会话时撤掉的可以比它预览上的少。父子会话同时清（各自 `purge` 一起调，或放进同一批 `purgeMany`）时共用的那几份也会撤掉：已经落了清除屏障的会话不再算握着。
7. **清到一半失败再续。** 先撤资源再删 Run 记录。中途失败，会话停在 `purged`/`cleaning`；拿同一个预览再调一次 `purge` 会接着清完，已经撤掉的再撤什么都不做，不重复报错。

## C. 新增

- `ResourceStore.storedBytes`：持久发布的字节数，含重启后读回的。
- `config.resource.publish.maxStoredBytes?: number`：存盘内容的上限。**默认不设**，只受磁盘本身限制。写坏的值（不是至少 1 的数）按没给算，记一条开发期诊断（`tool-timeout-clamped`，带原值），不拒装配；`Infinity` 是明说不设上限。超了报 `RESOURCE_CAPACITY_FULL`，盘上不留这一份（并发两份一起超的，落盘后再判一次，超了当场删掉）。
- `runtime.sessions.previewPurgeMany(refs)` / `runtime.sessions.purgeMany(previews)`：一次清一批会话。一批共用一次 Run 记录扫描。和逐个调结果相同；同一批预览再调一次，返回同一批回执。
- `ResourceStore.revoke` 同时撤同一份两次，第二次等第一次那一趟（原来两次都去删盘上同一条记录，后一次撞版本报错）。
- 错误码 `RESOURCE_CAPACITY_FULL`（见 A.1）。
- `EffectChain.reviewsOf({ session, runs })`：只读，列出来源是这个会话或这几跑的提案的审阅编号。会话清除经装配根用它。

## D. 注意事项

- **Work 侧（A 线）**：
  - 不配 `maxStoredBytes`。
  - 删项目：按自己会话索引里的 `owner.project_id` 找出会话，`previewPurgeMany` 一次、`purgeMany` 一次。这些会话的回执和审阅就一起从盘上清掉了，不用自己收集资源编号。
  - 逐个会话 `previewPurge` + `purge` 也行，但每个会话都要扫一遍整个存储的 Run 记录。实测（真实 Node Host，500 个会话、每个 50 跑）：逐个清约 134 ms 一个，500 个约 67 秒；一次清一批 490 个约 3.2 秒。
  - 显示「资源占用」的地方按 B.1 改。
- **清不了的：** 这一刀之前已经清掉的会话，留在盘上的存盘内容没有归属记录可查，这一刀清不了。要清得另做一个「扫没人认领的存盘资源」入口，没做，记在 [未做清单](./not-done.md)。
- **不变的：** 盘上的记录格式（索引和分块）一个字段都没加；`maxTotalBytes` 的默认值（64 MiB）；Host 吸入（`adoptHostBytes`）仍占内存池；`collectResources()` 对没设保留窗口的存盘内容仍是 0（不做保留期限）。效果链记录本身不随会话清除删掉。
