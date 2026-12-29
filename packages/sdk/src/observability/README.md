# observability

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/observability/`](../../../../docs/product/requirements/modules/observability.md)
> 进入队列：第 4 段（错误与审计）、第 10 段（证据）、第 13 段（夹具）

## 唯一职责

对外投影：审计摘要、指标分轨、隐私开关、完成证据、回放夹具。出门前脱敏。回放按 Session 的首个运行终态分类，护栏绊停为 `tripped`。只有 `failed` 读取该事件的错误码。

## 不拥有

只读，不得回写执行状态，也不得卡住执行。错误的类型和错误码在 `kernel/`，这里管投影。

## 可配与可换

- **槽（可换执行逻辑）：** `exporter`——审计投影往外送（每跑的脱敏时间线 + Runtime 自身失败记录，成批、送前再脱敏、炸了只记 `exporter-failed`）。内置 `plugin/line-exporter.ts` 只做 JSONL 序列化，I/O 由 App 的 `emit` 出。`audit` sink 仍是一个**注入口**，不是槽——两者并存。
  - **可用性：** `exporter` ✅ 已建（`slots.exporter.impl` 收一份 `AuditExporter`）；没挂就报 `unavailable`，调用次数为零。
- **可配（`config.<模块>`）：** 隐私开关、指标分轨。
- **可配（调用处给）：** 事件账订阅缓冲 `createEventLog({ maxBuffer })`（缺省 4 096）；卡片手上带多少 `emitCard({ limits })`（缺省 50 条、8 192 字，超了全量进引用、留预览）；审计投影内存窗 `createAuditProjection(sink, { maxEntries })`（缺省 1 000，每条照样交给 sink）。卡片类型开放，App 和插件可发自己的类型。
- **不可配（硬边界）：** 出门前脱敏。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 `observability` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **关键审计种类。** 握手、凭证生命周期、策略允许/拒绝、审批、effect 准备/派发/终态、密钥扫描、安全删除、迁移切流。audit-gate 决定是提交前必须记上，还是提交后可补记。
- **隐私档。** privacy-profile：standard 或 private。redaction 按 schema 把不该出门的字段抹掉。
- **出门前扫密钥。** secret-scan 找 credential / private_key / token，决定 allow / block / unavailable。**扫不到不能假装没问题。**
- **错误目录与遥测上限。** 把内部错误编成可对外的目录条目；telemetry 有 in-flight 上限，避免把半截事件堆爆。sink 可以是内存实现，合同不变。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

## 打开操作的持久来源合同

Run 类通过 Session 的只读未结束记录口与当前活动来源合并，等待与未知副作用仍各由自己的主人提供。三类错误独立报告，查询不回写状态、不自动执行。具体持久 Run 恢复合同见 [`session/README.md`](../session/README.md)；Effect/Pending 的跨进程部分不由此冒充完成。

存储守卫的写后清理失败只在 Runtime 审计中记录类别和安全提示。原提交回执或失败原因仍按 Host 与授权边界返回。

Agent 的 Host 进程清理失败用 process-cleanup-failed 通知，保留失败码，不改已提交的业务终态，不携带路径或原始输出。

记录近期命令回执的窗口滚动时，同步推进本轮的增量读取位置。Agent 只取新检查，公开 `checksSoFar()` 与 `settle()` 的只读快照和完成判定不变。
