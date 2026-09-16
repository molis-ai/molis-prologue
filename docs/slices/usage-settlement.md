# 用量快照归并与实际记账事件

2026-09-16 已正式验收：当前Codex直接实现并精确集成6路径，完整258文件3204项、typecheck、SDK构建及正式dist构建通过。`/tmp/flyleaf-usage-projection/consumer/usage-consumer.mjs` 在独立安装包、真实Node Host、磁盘及本机HTTPS上运行16条消费（model/agent × reported/partial/estimated/budget/concurrent/cancel/broken/refused），均验证原账、终态顺序、实际请求数和关机重建回放零重计。并发使用两请求真实交错。初始取消fixture因同步执行在订阅前结束，改成显式派出闸制造真实帧间取消；未放宽结果。最终引用和逐字diff见同目录integrated-paths.json/accepted-source.diff。Flyleaf用量呈现和真实桌面尚未接入，不据此宣布整版完成。

2026-09-16，Flyleaf V0.1资源用量消费前置；在固定文本资料writer释放后串行实施。Model拥有用量，Session/Agent只在原派出路径记录和发事件；Flyleaf只做安全显示，不能自己修正SDK账或解析Provider帧。

## 可复现问题

`/tmp/flyleaf-usage-projection/partial-usage-probe.mjs` 使用公开SDK、真实Node Host和本机HTTPS/SSE，先message_start报input=100/output=0/cacheRead=20/cacheWrite=5，后message_delta只报output=7。Agent成功结束但Runtime.spentTokens=7、unknownCalls=1；直接Session.startRun成功结束却忽略报告，按请求/帧字节估算。两条路径各1次真实请求，日志agent-baseline.log/model-baseline.log。

原Agent parserEmit用后一个部分receipt替换整份；单次Run固定记录estimate。现有`usage`是Provider的流式快照，缺少单次实际记账事件，消费方不能把每条快照相加冒充总计。官方[流式协议](https://platform.claude.com/docs/en/build-with-claude/streaming)明确message_delta计数是累计，示例也允许只带output。不能把两帧相加，也不能用缺失字段抹掉已报告值。

## 行为与边界

1. Model层提供同一次模型调用内的纯快照归并：新字段有已知值时替换旧同字段，缺失/unknown保留已知旧值；输出累计0→3→7的最终值是7。缓存读写独立保留；费用无法换算保持unknown，不做价目表。计数必须非负有限整数，非法数不成为reported。这个函数不是跨次相加器，不改变现有UsageLedger跨次累计算法。
2. Agent和单次Run都以同一归并结果记原UsageLedger：确有报告时保留reported/unknown，整次完全没有报告才沿原按字节估算；每个实际被现役记账的调用只记一次，Host时间填入原明细。并发Run不能共享归并状态；新的尝试/模型调用不能继承前一调用的快照。已有重试/备选的派出/零派出判据保持，不重写循环或更改费用/缓存累计口径。
3. 保留现有`ModelEvent {type:"usage",receipt}`流式更新，新增明确实际记账事实`{type:"usage-recorded",callId:string,receipt:UsageReceipt}`。callId来自本次原Host模型请求的稳定不透明身份；不含路径/密钥，不另造请求账。只有在原UsageLedger真实record后发，单次成功、已派出取消/失败的原记账路径及Agent既有备选记账对应记录，零派出不造用量。不得从Provider宣称或模型文本直接发该事实。
4. 原Run事件账完整保留usage-recorded，且在本Run终态事件之前。单次模型调用需要先结清该次计量再发布终态，不能在已经持久终态后追加丢失事件；流式正文仍及时到达。不要通过不结束Run或新持久表解决顺序问题。重建后的Session.replay拿到同一callId/receipt，零网络/零重新记账。已有旧账没有该事件时，Flyleaf明确无法取得最终计量，不能猜快照分界。
5. 预算仍由原Runtime/Agent控制。复查发现已派出备选的旧路径只记Runtime账、不记Run预算且换目标前不再查预算；将同一实际记账同步原Run预算，并在备选目标准备前复查，防止一轮内越过预算。已收帧后网络抛错也必须在失败/取消终态前记录已知用量；未派出不记录，允许自动重试的失败尝试仍沿原重试口径。报告100+7使原input/output spentTokens=107、unknownCalls=0；缓存字段照原约定另列而不在本刀重定义累计单位。达到上限后下一调用派出为零。unknown不补零、估算不改成reported；不扩大到商业计费、跨设备累计或另存应用账。

## 允许路径与验证

生产允许model/core/usage.ts、types.ts及必要原core/API导出；agent/core/loop.ts；session/core/run.ts，若实际事件序列化需要则限定export.ts/records.ts中事件支持。不改composition大装配根、资源/权限/工具协议、Provider选择或UI。writer不能改文档与队列。新事件为现有公开ModelEvent联合扩展，不新增包或状态机。

生产测试覆盖实际双协议报量、Anthropic分帧累计与缓存保留、两次实际模型调用各一笔/不重计、单次与Agent都优先reported、完全无报告estimated/部分unknown、取消和已派出故障、预算后的零派出、并发隔离和真实Session重建回放；既有旧usage更新观察保持。只有需要的现役fixture作精确适配，不放松断言。

Node24.14下定向Vitest、根typecheck、SDKbuild；主会话复用独立本机HTTPS消费者核账/事件/预算和干净包重建。公开SDK可用后Flyleaf仅消费usage-recorded按Run/callId投影，重复观察不二次累计。父子、摘要和Runtime范围分别注明，不把Runtime总量归某个当前Run。

2026-09-16 08:39：固定文本资料前置已正式验收。当前合同的隔离Grok writer启动即因HTTP 402 `Grok Build usage balance exhausted`退出1，未留下源码改动。用户随后明确要求“继续，不使用grok”，由当前Codex直接按本合同实现。候选/原始快照在`/tmp/flyleaf-usage-projection`，最终公开包验收脚本usage-consumer.mjs已准备；不再等待或调用Grok。
