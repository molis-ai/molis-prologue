# artifact

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/artifact/`](../../../../docs/product/requirements/modules/artifact.md)
> 进入队列：第 15 段

## 唯一职责

工作产物的类型与查询、变更意图、收获与晋升。

## 不拥有

不写文件（`workspace/` 写），不做资料库页面。变更仍过副作用链。

## 可配与可换

应用用 Runtime.artifacts 登记类型，决定是否可退和是否晋升候选。标题为文本，索引仅限有限数、布尔和字符串，关联由同一产物目录解析，新写正文指向本范围可读资源。类型表初始为空。每次启动由 App 声明类型。展示与确认时机归 App 决定，按展示时读取的 version 做条件写。公开读取不共享可变状态，重开加载仅 SDK 调用。授权后撤回、版本冲突均不覆盖另一次成功。存储确认丢失只读回原身份，无法确定时返回 STORAGE_RECONCILE_REQUIRED 并停止该项后续写入，重启后核对。

本模块无独立插件槽，收获与晋升不设自动阈值。变更和回退守住原身份、基础版本和当下可用性。仅改标题不要求恢复失效的历史关联或正文。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/artifact.ts` — 类型表、实例、变更、收获晋升。**未登记的类型 fail-closed，不猜**：一个「差不多是知识」的类型被当成知识收下，之后查询、权限、晋升都会按知识那套走，而它其实不是。大正文只存引用；索引是 App 给的标量元数据，SDK 不按键名（`primaryKey`、`tokenCount`）或长度猜密钥和正文。轻量改动（改标题、换正文引用）一步 `update` 提交，可带 `expectedVersion` 做条件写（同一条资产上的改动排队执行，两笔同时按同一版改只成一笔，后到的零写入）；旧 preview / commit 调用方改为 get 后传 expectedVersion，冲突返回 STORAGE_CONFLICT；**不能回退的类别要说出来，不假装成功**。类型登记幂等（同名以新的一份为准）。收获**默认停在候选**，晋升是 App 的 `promote(ref)` 入口（幂等，已发布原样返回），不在任何 Agent 工具上——模型不能自己把候选标成已发布。

## 旧实现做过什么（行为参考）

下面是 `artifact` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **快照长什么样。** 类型、标题、publication（draft / published / archived）、引用、snapshot-owner、时间戳，最后挂 snapshot-asset（内容是 result-resource）。字段闭集，不夹带路径、授权或可执行回调。
- **改之前先立意图。** mutation-intent 对着某一版产物，要对上期望版本和策略版本，带过期时间；preview 也是一份 result-resource，再用 mutation-intent-hash 把改动钉死。**预览和哈希对不上，意图就不成立。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

创建或收获的写入不明时，读取 STORAGE_RECONCILE_REQUIRED 的 subject。重开后在原应用范围按该产物引用核对，不能根据标题匹配或直接重发。

重启时逐条隔离不可读记录并在 Runtime 留下脱敏诊断。局部读取不授权清除、覆盖或自动重放。

## 可选的图稿格式

`@prologue/sdk/illustration` 只生成内存中的作品内容。单独导入才加载画笔。入口为 `api/illustration.ts`，实现位于 `core/illustration/`。不自动登记作品、改写文档、发送请求或执行脚本。技法摘要、详细说明和检查工具供应用按需提供。模型交付完整稿，应用选择接受时机。具体边界见[绘图约定](../../../../specs/illustration/spec.md)。
