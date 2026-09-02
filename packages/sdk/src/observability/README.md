# observability

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/observability/`](../../../../docs/product/requirements/modules/observability.md)
> 进入队列：第 4 段（错误与审计）、第 10 段（证据）、第 13 段（夹具）

## 唯一职责

对外投影：审计摘要、指标分轨、隐私开关、完成证据、回放夹具。出门前脱敏。

## 不拥有

只读，不得回写执行状态，也不得卡住执行。错误的类型和错误码在 `kernel/`，这里管投影。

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
