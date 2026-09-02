# ITEM-04 canonical event subscription

## 背景与目标

实现 `WO-ITEM-04-006`：在 accepted canonical event page reader/cursor 之上提供唯一 live subscription iterator。subscriber 从 durable backlog 开始，读到当前末尾后只借助 wake hint 再读 durable truth；slow consumer、取消、重连与并发 `next()` 都有稳定、可恢复的闭合行为。

## 当前行为和问题证据

- `WO-ITEM-04-005` 已 `done/accepted`，当前 `CanonicalEventPageReader`、event/cursor codec 与 safe payload truth 已存在。
- 当前候选已开始形成`event-subscription.ts`、wake Port、backpressure fixture与focused test；实现仍须按WO closed fixture/oracle完成，不能把进行态当accepted。
- accepted `event.ts` 尚无唯一 payload-byte measurement helper；直接 `JSON.stringify` 或 object estimate 会复制 codec owner或产生不一致容量判断。
- source审计确认public `SessionOperationError`只存在于ITEM-04 Contract的结构性统一surface；current source没有central exported class/factory，accepted Session/Event Journal Application也采用source-local private implementation。因此ACT-006不能依赖或新增central factory，必须在`event-subscription.ts`内唯一实现subscription error family。
- 早期fixture的`sha256:${sequence}`与`cursor_N`只是占位形状，不满足accepted Event Journal的domain-separated event digest和filter/generation-bound opaque cursor；它们不能作为`CanonicalEventPageReader`合法输出。
- accepted Domain虽然允许encoded safe payload最多16KiB，`materializeCanonicalEvent`还要求完整event frame最多16KiB；因此16KiB payload本身无法成为durable event，不能用`64 × 16384`证明1MiB queue边界。

## 范围与非目标

唯一允许修改 exact5：

1. `packages/sdk/src/session/domain/event.ts`
2. `packages/sdk/src/session/application/event-subscription.ts`
3. `packages/sdk/src/session/ports/event-subscription-wake.ts`
4. `packages/sdk/test/fixtures/item-04/backpressure-v1.json`
5. `packages/sdk/test/item-04/event-subscription.test.ts`

非目标：不实现 writer、Journal/Lease访问、native/Memory wake adapter、timer/busy loop/EventEmitter、durable ack/consumer group、ITEM-08/17/24 projection或public package binding。

## 用户或调用场景

- subscriber 先重放 backlog，再等待新event并继续交付。
- `next()` 真正交付时才推进 last safe cursor；queued-but-undelivered event允许重连后再次投递。
- caller buffer `1..256` 与 encoded safe payload 1MiB 任一先超限即只终止该subscriber。
- AbortSignal产生稳定cancel error；consumer `return()` clean done；并发第二个 `next()`稳定拒绝而不破坏第一个。
- spurious wake、append/read-arm race、restart、generation/cursor drift全部以重新读取 durable page为准。

## 方案与关键决策

1. 在accepted event codec owner中添加pure payload-byte measure helper；不重新定义safe value grammar。
2. wake Port只携带stream/cursor/AbortSignal和advance hint，不携带event、sequence或receipt。
3. subscription固定用page reader `limit=1`扫描；wake返回后总是重新read。
4. iterator维护scan cursor、last-delivered cursor、pending next与subscriber-local queue；terminal路径统一detach signal、abort wake并释放capacity。
5. Runtime active cap64、per-stream cap16；每个订阅事件上限caller `1..256`，payload bytes总上限1MiB。
6. literal 108-case fixture按五类24/24/20/20/20逐行驱动production，并包含真实behavior mutants与独立byte oracle。
7. `event-subscription.ts`可使用private `EventSubscriptionError`，但它只是八个subscription codes的唯一source-local owner，逐字段符合public `SessionOperationError` closed union；ACT-005 reader的cursor/gap error必须分类后转换为fresh frozen safe error，不透传原对象、stack或raw cause。后续public facade只作结构投影。
8. fixture用test-local Node SHA-256、UTF-8 canonical JSON和公开冻结preimage独立生成accepted event digest、连续`prevDigest`与filter-specific opaque cursor；不得import candidate subscriber或payload measure helper来生成Port input/expected。
9. 合法1MiB边界固定为`128 × 8192 = 1048576` queued payload bytes；一个pending `next()`直接接收第1个event，第2～129个event填满queue，第130个event（第129个queued candidate）触发overflow。8192-byte payload的完整event frame保持低于16KiB。
10. queue/current/high-water与capacity current/high-water没有public snapshot；fixture这些literal只与test-local独立schedule model逐字段比较，不能塞进candidate observed伪装成实现输出。candidate只观察public result/cursor/state与boundary calls；count/byte等边界、Runtime/stream cap及cancel/return release由对应公开error/delivery/call序列的behavior controls绑定。

## 输入、输出与依赖

- 输入：accepted `CanonicalEventPageReader`、`CanonicalEvent`/`EventCursor`、injected `EventJournalWakePort`、closed subscribe input。
- 输出：closed `CanonicalEventSubscriber` / `CanonicalEventSubscription`、stable subscription errors、last-safe cursor recovery facts。
- 依赖：仅 accepted WO-005 source；production/Memory wake adapter是后继，不是本实现输入。

## 文件或模块边界

- Domain helper纯计算、无I/O。
- Application只编排page reader、wake Port、queue/iterator state。
- Application同时唯一生产subscription boundary error；不import不存在的central error factory，也不在其他文件声明第二subscription error implementation。
- Port只声明wake hint能力，不实现adapter或保存cursor。
- fixture/test是唯一验收owner，不修改WO、README、roadmap或其他Item产品文件。

## 验收标准

- exact5 scope，无新增依赖、第二truth或公开binding。
- literal 108 cases全部真实执行，无skip/todo/only。
- backlog/live、cursor、overflow、capacity、cancel/return/concurrent-next、spurious/race/restart与Proxy/error安全边界符合WO。
- 每个scripted page event都通过独立event digest/prevDigest/cursor relation；operation/attempt filters使用各自filter digest cursor。fixture中不残留`cursor_N`或伪SHA。
- 1MiB测试使用合法`128 × 8192` durable events并在下一queued candidate触发；需要观察error/done的row都显式调用public `next()`，`next.resolve`只等待/断言既有调用。
- runner只按明确reader/wake/terminal milestone等待quiescence，不用固定microtask轮数或wall timer。
- candidate observation不含private queue/capacity；独立resource oracle与candidate public threshold controls分层验收，任一层literal漂移都必须失败。
- predecessor event journal/operation regressions保持通过。
- WO §7.6 七门全部exit 0，scoped diff无whitespace问题。

## 验证命令或测试

执行 `WO-ITEM-04-006` §7.6 冻结的七条direct argv；另运行 `node scripts/check-docs.mjs` 和 exact5 `git diff --check`。以WO中的argv为唯一参数事实，不从本spec重写命令。

## 假设与开放问题

- 假设 current accepted page reader/cursor signature与WO source pins一致；漂移则零写停报。
- wake adapter缺失时composition必须声明capability unavailable，不在本任务中用timer降级。
- ITEM-13 real picker、ITEM-02/01 release chain及ITEM-33/34与本任务无依赖，均不提前推进。
