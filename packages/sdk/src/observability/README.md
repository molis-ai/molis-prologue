# observability

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/observability/`](../../../../docs/product/requirements/modules/observability.md)
> 进入队列：第 4 段（错误与审计）、第 10 段（证据）、第 13 段（夹具）

## 唯一职责

对外投影：审计摘要、指标分轨、隐私开关、完成证据、回放夹具。出门前脱敏。

## 不拥有

只读，不得回写执行状态，也不得卡住执行。错误的类型和错误码在 `kernel/`，这里管投影。

## 可配与可换

- **槽（可换执行逻辑）：** `exporter`——审计投影往外送（每跑的脱敏时间线 + Runtime 自身失败记录，成批、送前再脱敏、炸了只记 `exporter-failed`）。内置 `plugin/line-exporter.ts` 只做 JSONL 序列化，I/O 由 App 的 `emit` 出。`audit` sink 仍是一个**注入口**，不是槽——两者并存。
  - **可用性：** `exporter` ✅ 已建（`slots.exporter.impl` 收一份 `AuditExporter`）；没挂就报 `unavailable`，调用次数为零。
- **可配（`config.<模块>`）：** 隐私开关、指标分轨。
- **不可配（硬边界）：** 出门前脱敏。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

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

## 开场 Memory 的同步观测

`AuditSink.memoryPhase?` 是现 audit 注入口的可选同步方法，返回 `undefined`；只观察 taskRecall 与 openingMemoryPreparation，保留 Session/开场 receipt 及实际 task receipt 的安全身份。Observability 重建冻结闭集记录并复用原脱敏规则，身份不安全时丢观察；sink 同步异常及外国 JS thenable 拒绝不改变业务，不等待、不重试。原 `record` 仍必需，AuditEntry/seq、Run 投影和 exporter 不变。App 可选择装配与本机单调钟采样，硬隐私和失败隔离不可关闭；无新的 slot、时钟或网络。精确边界、未执行/缺失及工程证据见[二阶段合同](../../../../docs/slices/memory-strategy.md#开场-memory-二阶段同步观测)；App 接线与性能仍待验收。

## 打开操作的持久来源合同

Run 类通过 Session 的只读未结束记录口与当前活动来源合并，等待与未知副作用仍各由自己的主人提供。三类错误独立报告，查询不回写状态、不自动执行。具体持久 Run 接线见 [Run 恢复合同](../../../../docs/slices/run-recovery.md)；Effect/Pending 的跨进程部分不由此冒充完成。
