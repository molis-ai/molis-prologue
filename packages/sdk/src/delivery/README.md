# delivery

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/delivery/`](../../../../docs/product/requirements/modules/delivery.md)
> 进入队列：第 15 段

## 唯一职责

同一 App 内两个 Session/Run 之间传话：信封、送达状态、回执。

## 不拥有

不是对外邮件或即时通讯。不接受任意网址当回调。

## 可配与可换

受信接收方可用 `receiveInjection` 在同一信封首次写入时自动接收；原 Session 注入提交后才能完成。已接受注入不再是等待收件的信，不受未接受信封 TTL/扇出限制；普通信封保留原限制，不新增配置绕过这些边界。

- **槽（可换执行逻辑）：** 无。这个模块没有第二家 App 一定要换的执行逻辑。
- **可配（`config.<模块>`）：** `config.delivery`：信封大小（代理 / 给人两档）、跳数、扇出、默认 TTL、终态信封保留几封（`maxEndedEnvelopes`）。默认按真实协作放宽；跳数是防循环，可放宽别关掉。
- **不可配（硬边界）：** 信封出门前的脱敏。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/envelope.ts` — 同一应用里 Session 之间寄信。**送达 ≠ 接受 ≠ 完成**，三个状态各有回执；排队中或已送达可直接答，未终态都可直接完成，终态之后不再动；`cancel()` 幂等（已终态原样返回）；终态信封有界保留，超了先丢最早结束的（内存与存储一起），开着的信不丢。**终态之后来的答复只记录，不再改业务对象**——取消之后来的迟到答复不能写错原来的任务。信里的高置信真密钥在入信时脱敏（正文、附件标题与摘要、历史备注、迟到答复同一处理），路径和普通词照原样送；TTL 用传进来的时刻判，领域不直取系统钟；跳数上限挡「一封信在两个 Session 之间来回弹」。

## 旧实现做过什么（行为参考）

下面是 `delivery` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **信封。** 发送方和接收方只能是 session 或「绑在某 session 上的 agent-run」。带 correlation、可选 parent、TTL、时间。种类 notify / request / response / handoff / status / cancel_request / inject_items。正文要么有上限的内联文本/JSON，要么指向资源；**inject_items 只能当 data 注入，不当指令**。envelope-seal 把形状和 TTL 封死。
- **这条信走到哪。** queued → dispatching → delivered，然后 accepted / rejected / responded，或 expired / cancelled / reconciliation_required。snapshot-claim 表示有人认领，terminal 带 delivery-receipt。
- **改状态要有回执。** mutation-receipt 记改之前的快照、是否重放、CAS 版本。**对不上版本就不能把「已送达」写成「已过期」。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

附件可带有界 `summary` 显示文本，合计沿原受众 body 上限及脱敏边界。原信封保存附件快照并把附件纳入同键内容比较；显示文本不是执行指令或授权。既有行未带摘要时保持缺省，不从 body 猜补。
