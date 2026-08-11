# WO-ITEM-04-006 canonical event subscription / backpressure

> 本页已完成逐任务 source 审计，但直接前置 WO-ITEM-04-005 仍为 `incomplete / blocked`；accepted Journal没有live wake/watch，CTR-ITEM-04-004也没有冻结独立subscription input、iterator lifecycle、buffer byte oracle、cursor恢复或生产wake adapter。第4～8节是唯一source owner需要接受的闭环目标；gap关闭前，本页不授权产品source、fixture或test写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-006` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / subscription target `1` / cursor target `1` / queue policy target `1` / `FX-ITEM-04-005` target `1` |
| 直接前置 | WO-ITEM-04-005：当前 `incomplete / blocked`；必须先交付accepted event envelope/page reader/cursor/measurement seam |
| 直接后继 | ACT-009/010/011/013/014、OperationHandle、ITEM-08 Agent projection、ITEM-17 waitAny/waitAll、ITEM-24 read-only diagnostics |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-006只应把ACT-005 durable page reader组合成live、bounded、cursor-resumable AsyncIterator；它不能碰writer、Journal physical offset、sequence或payload truth。current accepted Journal只有`append/read`，无通知/等待Port；直接实现只能调用`setTimeout`轮询、把writer接进内存EventEmitter，或永远在journal end处结束，三者都不满足跨runtime/restart live delivery。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-006-01` | WO-ITEM-04-005仍有23个source blocker，且ACT-005 event/page-reader产品文件、fixture均不存在 | CTR-ITEM-04-003 / WO-005 owner | 先关闭WO-005全部blocker并accepted其event envelope、reader、cursor、stream generation与error Contract；ACT-006只import，不复制codec/reader |
| `BLOCK-04-006-02` | current `CanonicalEventJournal`与`CanonicalEventReader`都含subscribe，Plan却把durable append/read归ACT-005、live subscribe归ACT-006 | CTR-ITEM-04-003/004 surface owner | 接受第5.2节writer、page-reader、subscriber与read-only composite四个窄surface；writer永不进入ACT-006 factory或read-only consumer |
| `BLOCK-04-006-03` | `SubscribeCanonicalEventsInput extends ReadCanonicalEventsInput`意外要求page `limit`，而OperationHandle.events不暴露limit；unbounded live stream中limit含义未定义 | CTR-ITEM-04-004 API owner | 接受第5.2节独立Subscribe input，移除page limit；subscription内部固定reader scan limit 1，不能让consumer控制prefetch batch |
| `BLOCK-04-006-04` | OperationHandle.events只有after/buffer/signal，没有streamRef；Operation ref不能反推出stream，bufferLimit optional default也未冻结 | CTR-ITEM-04-002/003/004 + ACT-014 handle owner | handle construction必须绑定accepted exact streamRef+operationRef，events只追加该filter；buffer缺省target 64。禁止global scan、latest Session lookup或第二operation index |
| `BLOCK-04-006-05` | accepted Journal/ACT-005 target没有cursor-aware wake/watch/sleep capability；Application禁止直接timer，单靠page reader在end后无法live等待 | CTR-ITEM-04-004 + runtime/Host wake capability owner | 接受第5.3节`EventJournalWakePort.waitForAdvance`；Port只给hint，durable reader仍是真相。禁止`setTimeout/setInterval`、busy loop或writer-ownedEventEmitter |
| `BLOCK-04-006-06` | wake Port没有production adapter owner，且in-process notification会漏另一个Runtime/进程append及arm-before-append竞态 | ITEM-04 Plan/ACT-011 + composition owner；必要Host primitive归ITEM-02 | 冻结Memory实现归ACT-010、native/cross-runtime实现归ACT-011/Host adapter及唯一composition wiring；Port必须atomic compare-and-arm或等价bounded poll，不能只监听本process |
| `BLOCK-04-006-07` | current reader event没有accepted canonical payload byte measurement seam；重新`JSON.stringify`会复制WO-005 wire owner，Journal page又可达8MiB | CTR-ITEM-04-003 event codec owner | WO-005先export第5.4节pure payload byte measure；subscription reader固定limit1并只用该oracle计queue bytes。不得用object estimate、raw payload stringify或Journal bytes |
| `BLOCK-04-006-08` | “first of 256 events/1MiB”未定义equal-boundary、trigger event、queued vs delivered、overflow后queue/producer行为 | CTR-ITEM-04-004 queue owner | 接受第4.4节exact enqueue算法：equal cap合法，下一event触发；pending next直接delivery不计queue；overflow清subscriber queue、journal/writer零影响 |
| `BLOCK-04-006-09` | cursor只描述reconnect；没有scanCursor、lastDeliveredCursor、filtered sparse page、queued-undelivered与generation drift关系 | CTR-ITEM-04-003/004 cursor owner | 接受第4.5节双cursor算法；ack边界只在`next()`交付，overflow/cancel从last safe cursor恢复，queued events可at-least-once重投 |
| `BLOCK-04-006-10` | AsyncIterable未冻结lazy start、`next/return/[Symbol.asyncIterator]`、terminal error一次性、并发next或return race | CTR-ITEM-04-004 iterator owner | 接受第4.3/5.2节exact iterator state machine；同时pending next最多1，第二个稳定`SUBSCRIPTION_CONCURRENT_NEXT`且不终止第一个 |
| `BLOCK-04-006-11` | AbortSignal已abort、active read/wake/delivery、consumer `return()`与overflow/gap的优先级及listener cleanup未定义 | CTR-ITEM-04-004 cancel owner | 接受第4.6/4.8节：signal abort为error，consumer return为clean done；所有terminal path detach listener/abort wake/release capacity exactly once |
| `BLOCK-04-006-12` | Subscribe input无timeout，BEH/consumer又要求timeout；若ACT-006自己采Clock/timer会建立第二deadline owner | CTR-ITEM-04-004 + ITEM-17/24 consumer owner | 冻结ACT-006 timeout真实N/A、无限等待直到event/abort/error；ITEM-17 wait与ITEM-24 export分别拥有deadline并用AbortSignal取消，不把timeout写进cursor |
| `BLOCK-04-006-13` | current stable error只含cursor/gap/overflow/cancel，无法表达malformed input、global capacity、concurrent next或wake unavailable；`SessionOperationError`也没有`streamRef` context，precedence缺失 | CTR-ITEM-04-004 error owner | 接受第4.8节closed error set/mapping/字段合法性，给central error code union追加4个code与optional safe `streamRef`；不得新建第二public error owner，也不得用raw exception、EVENT_GAP或overflow掩盖无live capability |
| `BLOCK-04-006-14` | 只有per-subscriber上限，App可创建无界subscriber使总内存/listener数无界 | CTR-ITEM-04-004 capacity owner | 接受target Runtime active cap64、per-stream cap16与`SUBSCRIPTION_LIMIT_EXCEEDED`；composition每Runtime只建一个service/capacity registry |
| `BLOCK-04-006-15` | Subscribe input/filters/AbortSignal的closed descriptor、opaque signal验证、caller mutation与output freeze未定义 | CTR-ITEM-04-004 boundary owner | 接受第5.2/6节exact descriptor policy；普通字段fresh copy/freeze，signal只作opaque standard capability且不读reason，trap映射safe invalid |
| `BLOCK-04-006-16` | `FX-ITEM-04-005`不存在，Plan stable fixture有path但ACT-006 output/write scope漏掉，且无schema/count/oracle | ITEM-04 Plan / ACT-006 fixture owner | 把第7.1节fixture加入ACT-006 output/allowlist并接受exact108 cases；或建立accepted无重叠producer |
| `BLOCK-04-006-17` | Plan仅有application/test两文件，无法放置窄wake Port；把Host/wake interface写进Application会破坏层级 | ITEM-04 Plan / CTR-004 module owner | 加`packages/sdk/src/session/ports/event-subscription-wake.ts`为ACT-006唯一output；Application只import该Port与ACT-005 reader |
| `BLOCK-04-006-18` | ITEM-08 input仍为string cursor、page limit及`bufferSize 1..1000`，Plan还把event source误指CTR-ITEM-04-005（ResultResource） | ITEM-08 CTR-004/Plan/ACT-007 consumer owner | 对齐ITEM-04 EventCursor、无live limit、buffer `1..256`；更窄Agent projection queue可另限但不得替换canonical overflow/cursor；prerequisite改CTR-04-003/004 |
| `BLOCK-04-006-19` | ITEM-17 waitAny/All依赖项误写CTR-ITEM-04-005，afterCursors是unbounded `Record`；deadline/cancel如何关闭1..8 subscriptions未冻结 | ITEM-17 CTR-015/ACT-014 owner | 改为消费CTR-04-003/004 read-only subscriber、closed exact target entries；ITEM-17拥有timeout并在所有return/error path cancel余下subscription，不持久化cursor |
| `BLOCK-04-006-20` | ITEM-24 draft把canonical sequence投影成number、diagnostic cancel要求“last committed cursor”，CTR-04-009的`PROJECTION_CURSOR_INVALID`映射owner不明确 | ITEM-24 CTR-001/002/012 + CTR-ITEM-04-009 owner | sequence保持bigint/opaque safe projection，ITEM-24 adapter只映射error不解析/mint cursor；last cursor来自ACT-006 delivery boundary，sink cursor不是canonical cursor |
| `BLOCK-04-006-21` | ACT-013 finite readonly replay依赖ACT-006，但其through/range应只分页读取；若复用live wake会在range end错误等待 | CTR-ITEM-04-011 / ACT-013 owner | 明确finite replay只消费ACT-005 page reader/cursor；ACT-006只供live follow。若保留依赖，只可复用type/composite facade，不调用wake |

解锁顺序固定为：`WO-005 accepted → CTR/Plan关闭02～05/07～15/17 → production wake owner关闭06 → Plan关闭16 → consumer owners关闭18～21 → 重pin全部source SHA → 设计评审`。设计即使转为ready，execution仍必须等待WO-005真实accepted及其产品source存在。

## 1. 功能与目标

### 1.1 最终用户结果

本任务最终交付ITEM-04唯一live event subscriber，使App、OperationHandle、Agent投影、wait组合与diagnostics可以：

- 从exact stream/filter/cursor先重放durable backlog，再持续等待新journal事实；连接本身不是事实源。
- 每个subscriber独立维护有界queue；最多caller bufferLimit且不超过256 events，同时canonical encoded safe payload总和不超过1MiB。
- slow consumer溢出时只终止该subscriber并返回last safe cursor；producer、writer、journal与其他subscriber继续。
- cursor只在event真正由`next()`交付时推进；prefetched/queued事件在consumer crash后允许从旧cursor再次交付，不谎称exactly-once。
- signal abort稳定取消；consumer主动`return()`clean close；timeout由上层owner用AbortSignal实现。
- same stream多个subscriber互不ack/阻塞；不同stream并行；Runtime/stream总数有硬上限。
- restart只使用caller保存的ACT-005 cursor重新subscribe，不持久化subscriber/waiter/queue。
- event envelope/payload/ref/digest不改写、不重新redact、不读ResultResource；ITEM-24只获read-only composite。

覆盖 `S-08`、`REL-02`、`REL-06`、`DX-03`，实现CTR-ITEM-04-004与BEH-ITEM-04-009，并为A-41/AC-27提供唯一cursor source。

### 1.2 明确非目标

- 不实现、调用或暴露CanonicalEventJournalWriter、EventJournalStorePort、JournalStorePort、LeaseStorePort或physical offset。
- 不复制WO-005 event/cursor/filter codec、sequence/generation、safe payload validator或page read算法。
- 不创建durable subscription、ack、consumer group、offset store、waiter repository、second cursor或delivery guarantee ledger。
- 不实现ITEM-08 Agent event projector、ITEM-17 waitAny/All deadline/composition、ITEM-24 sink/redaction或ACT-013 finite replay。
- 不对producer施加blocking backpressure；overflow是subscriber-local terminal error。
- 不使用system clock、timer、network、filesystem、SQL、EventEmitter或process-global unbounded listener registry。
- 不读取event正文/resource/usage/result owner；不生成artifact/evidence目录。

## 2. 必要背景与系统边界

### 2.1 唯一owner矩阵

| 事实 / 模块 | 唯一 owner | 本任务行为 |
|---|---|---|
| event envelope/sequence/digest/payload/cursor codec/page reader | ITEM-04 ACT-005 | read-only import accepted source；不重算/复制 |
| live subscription iterator/queue/capacity/overflow | ITEM-04 ACT-006 | 本任务唯一生产 |
| wake hint capability | ITEM-04 CTR-004 Port；adapter由ACT-010/011/composition | 本任务定义窄Port并消费，不把hint当event |
| Journal bytes/physical offset | accepted ITEM-02 | ACT-006直接调用0 |
| OperationHandle stream/filter binding | ITEM-04 ACT-004/014 | 消费ACT-006subscriber，不让handle定位repository |
| Agent event projection | ITEM-08 | 消费reader/subscriber；不改canonical identity |
| waitAny/waitAll deadline/1..8 composition | ITEM-17 | 消费subscriber；不建cursor store |
| telemetry/audit projection/backpressure | ITEM-24 | sink queue可独立但不得改变canonical cursor/overflow |
| ResultResource/Usage/terminal | ITEM-04 ACT-007 / ITEM-03 / ACT-004 | subscription只透传safe refs；repository/content calls 0 |

### 2.2 唯一调用链

```text
App adapter / OperationHandle / ITEM-08 / ITEM-17 / ITEM-24
→ CanonicalEventSubscriber.subscribe(exact stream/filter/after/buffer/signal)
→ ACT-006 EventSubscription iterator
   ├→ ACT-005 CanonicalEventPageReader.read(limit=1)：durable truth/backlog
   ├→ ACT-005 measureCanonicalSafeEventPayloadBytes：queue byte oracle
   └→ ACT-006 EventJournalWakePort.waitForAdvance：non-authoritative wake hint
→ bounded queue or pending next()
→ exact CanonicalEvent + cursor
→ consumer-owned projection / cursor persistence / deadline
```

writer append只使underlying wake adapter可观察到stream advance；ACT-006从不持writer callback。wake可以spurious，返回后必须重新read durable page；wake不能携带event/payload/sequence或commit receipt。

### 2.3 producer / consumer handoff

| Consumer | ACT-006交付 | Consumer自己拥有 | 禁止依赖 |
|---|---|---|---|
| OperationHandle.events | operation-bound subscriber，default buffer64 | handle lifecycle与App projection | stream lookup/latest、writer/repository |
| ITEM-08 | canonical events/cursors/errors | Agent payload projector、更窄projection queue | sequence number转换、1000-event canonical buffer |
| ITEM-17 waitAny/All | up to8 independent subscriptions | timeoutMs/deadline、target aggregation、untrusted snapshot | waiter store、cursor signer、terminal=correct |
| ITEM-24 | read-only page+subscribe composite | redaction/sink/audit receipt、projection error | append capability、sink cursor替换canonical cursor |
| ACT-013 replay | only shared event/cursor types | finite through/range loop | live wake at finite end |
| App adapter | event/cursor/last-safe error | UI state、cursor durability、reconnect policy | raw journal/transport/body |

## 3. 架构位置与调用链

### 3.1 source pins

| Source | SHA-256 | 本任务可依赖的事实 |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO完整性、层级、安全、无artifact |
| `requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | S-08、REL-02/06、DX-03、A-41/AC-27 |
| `architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | cursor为truth、subscriber非事实源、wait只组合ITEM-04 |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-006两文件owner；wake Port/fixture output遗漏 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | current subscribe/filter/buffer/error；limit/default/iterator未冻结 |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | slow subscriber overflow、journal继续、single owner |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | Operation/Attempt pure target；未accepted |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | OperationHandle/service target；未accepted |
| `WO-ITEM-04-005.md` | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | direct predecessor exact target与23 blocker；未accepted |
| ITEM-02 `contract.md` | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | accepted Journal只有append/read，无wake |
| `host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | accepted Host Port exact surface |
| `storage/journal-store.ts` | `3ac83b707aabe619aedfd618d8d200896a16c6ba13f5994a8539fa870ef052ec` | page/entry capacity与无notification实现 |
| ITEM-08 `contract.md` | `7b3d0486e09de9aeded201b27fec747156b8f9111a9db5a3b28d267f740f3deb` | Agent subscribe current drift |
| ITEM-08 `plan.md` | `23fb9431bb5129d9294f64b3a24a33506a4e194c9600494a3fe4f40f143611e0` | event prerequisite ID drift |
| ITEM-17 `contract.md` | `6edcfdfcfd03faad0b95a2d120d592a443c3157b24548aa7d2eafb638067beac` | waitAny/All cursor/deadline consumer |
| ITEM-17 `plan.md` | `b762442f331de21e5259c716a5e6570604ebbb4fcd5acae5b2f1e36fdc000523` | ACT-014 wrong CTR dependency |
| ITEM-24 `contract.md` | `1fc76d7d9537ad18fa9006fadc4cd65a8f2a6f271c4f7136f63cf9591c79b30a` | read-only diagnostics/current number drift |
| `WO-ITEM-04-013.md` | `9b9c2af83aef11a4f1e7cdbc1fc66520bc1f185a44fdc26c2531a061a8c42165` | finite replay placeholder consumer |

任一pin漂移必须重审API、queue、wake、consumer和allowlist。ACT-006 source不存在，不拥有反向定义Contract的权力。

### 3.2 accepted与target边界

ACT-006只能依赖WO-005 accepted后的：

```ts
interface CanonicalEventPageReader {
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
}
```

其中read必须已验证owner、stream、filter、generation、sequence、digest与cursor；after exclusive，limit `1..200`。ACT-006固定传`limit:1`，不import EventJournalStorePort或cursor decoder。

WO-005还必须最小增加pure internal measurement seam：

```ts
export function measureCanonicalSafeEventPayloadBytes(event: CanonicalEvent): number;
```

返回accepted canonical safePayload UTF-8 encoding的integer byte length，范围`1..16384`；不含cursor、raw Journal bytes或JS object estimate。若source owner坚持计算full envelope bytes，必须同步修改Contract“1MiB encoded safe payload”措辞、fixture与capacity常量后再ready。

### 3.3 wake不是truth

`EventJournalWakePort`只解决“reader到end后何时再读”：

- wait input绑定exact streamRef、last scanned cursor与internal AbortSignal。
- Port必须先比较durable position再arm，或用等价bounded polling，保证append发生在read-end与arm之间也会resolve。
- `advanced`只是“可能有新entry”；spurious resolve合法，subscriber重新read。
- Port不返回event/sequence/cursor，不保存consumer offset，不确认delivery。
- adapter crash/unavailable终止subscriber，不能回退busy loop或假装journal end。
- Memory fake只证明Contract；cross-runtime/native truth由后续real adapter gate证明。

## 4. 技术逻辑

### 4.1 模块职责

| 文件 | 唯一生产 | 明确不生产 |
|---|---|---|
| `application/event-subscription.ts` | input normalization、lazy iterator、pump、queue/capacity、cancel/overflow/error mapping、factory | event codec、Journal/Lease、writer、timer、consumer projection |
| `ports/event-subscription-wake.ts` | `EventJournalWakePort`/outcome exact type | adapter实现、event bytes、cursor parser、store handle |
| `fixtures/item-04/backpressure-v1.json` | literal schedules/expected queue-cursor-calls | candidate-generated oracle、正文/secret |
| `item-04/event-subscription.test.ts` | scripted reader/wake、iterator/fixture/conformance tests | fake durable writer/Host security claim |

### 4.2 constants与preimage

source owner必须接受或明确替代以下target constants：

```ts
export const DEFAULT_EVENT_SUBSCRIPTION_BUFFER_LIMIT = 64;
export const MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT = 256;
export const MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES = 1_048_576;
export const MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME = 64;
export const MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM = 16;
```

durable preimage只有exact stream/filter/after cursor与ACT-005 journal prefix；subscriber state全部ephemeral：

```text
state, scanCursor, lastDeliveredCursor, initialAfter,
queue[event + payloadBytes], queuedPayloadBytes,
pendingNext?, terminalError?, capacityReservation?, wakeAbort?
```

无revision、CAS、lease、idempotency key或command fact。cursor/generation/preimage验证只由每次ACT-005 read完成。

### 4.3 iterator state machine

```text
created
  └─ first next → active
active
  ├─ event delivery → active
  ├─ consumer return → closed-clean
  ├─ signal abort → closed-cancelled
  ├─ queue cap exceeded → closed-overflow
  └─ cursor/gap/wake/reader failure → closed-failed
closed-* → subsequent next = {done:true,value:undefined}
```

- subscribe同步closed-validate/copy input，返回fresh iterator；没有first `next()`则reader/wake/capacity call均0。
- iterator实现`next()`、`return()`与`[Symbol.asyncIterator](){return this}`；不实现custom `throw()`。
- active时最多一个unresolved `next()`。第二个立即reject `SUBSCRIPTION_CONCURRENT_NEXT`，不关闭iterator、不影响第一个。
- terminal error只reject一个pending/next call；随后iterator done。consumer `return()`幂等且永不返回SUBSCRIPTION_CANCELLED。
- capacity reservation在first next、任何reader/wake前取得；所有terminal path exactly once release。

### 4.4 reader/pump与backpressure exact顺序

1. first next确认signal未abort并reserve Runtime/stream capacity。
2. pump调用page reader，input是normalized stream/filter、`after=scanCursor`、`limit=1`。
3. 验证page closed relation：events length `0..1`；empty non-end必须有different nextCursor；event cursor/nextCursor与filter一致。malformed=`EVENT_GAP`。
4. `scanCursor = page.nextCursor ?? scanCursor`；filtered empty page继续read，end page进入wake。
5. 若有pending next，event直接delivery：先更新lastDeliveredCursor，再resolve；queue count/bytes不增加。
6. 无pending next时测量payload bytes。只有`queue.length < bufferLimit`且`queuedBytes + eventBytes <= 1_048_576`才enqueue；等于上限合法。
7. 触发event不enqueue。subscriber原子进入overflow、保存last safe cursor、clear queue/bytes、abort wake、release capacity；writer/journal/其他subscriber call 0。
8. page end时调用wake.waitForAdvance；advanced后回step2，cancelled走cancel close，failure走unavailable。

pump可在consumer暂时不调next时继续填queue，因此slow consumer会真实触发overflow；它不能因queue接近上限阻塞writer。每次read limit1使temporary delivery工作集为queue+one bounded event，不会加载accepted Journal最大8MiB page。

### 4.5 scan cursor / delivery cursor

- `scanCursor`是最后verified scanned event；可越过filter不匹配或已queued但未delivery的event，只用于下一次read/wake。
- `lastDeliveredCursor`只在`next()`即将resolve某event时更新；这是consumer可安全持久化的ack边界。
- input `after`视为caller已确认cursor。若本subscription尚未delivery，overflow/cancel error的`lastDeliveredCursor`可回填input after；二者都 absent时error不带该字段。
- queued event不推进lastDelivered。consumer crash或next response已到但cursor未durable时，从旧cursorrestart可能at-least-once redelivery；绝不声称exactly-once。
- overflow后重连使用error.lastDeliveredCursor，queued/trigger event由journal再次读取；不制造gap。
- filter/generation在subscription lifetime冻结。cursor mismatch=`CURSOR_INVALID`；anchor missing/digest/sequence chain corruption=`EVENT_GAP`；不自动切换generation/latest。

### 4.6 cancel / return / timeout

- signal作为opaque standard capability；只读取`aborted`并调用add/remove abort listener，不读取/回显`reason`。
- already-aborted input：subscribe structural validation可完成，但first next在capacity/reader/wake前reject `SUBSCRIPTION_CANCELLED`。
- active abort：停止新read，abort outstanding wake，discard queue，reject pending next或保存一次terminal error；last safe cursor按4.5。
- consumer `return()`：clean close、discard queue、pending next resolve done、wake cancel、listener detach、capacity release；不生成error。
- reader调用本身无AbortSignal；若abort发生在reader in-flight，已返回的malformed/gap事实先按4.8映射，正常event不再delivery，随后cancel。
- ACT-006无timeout/deadline/Clock/timer。上层timeout必须abort；timeout错误码与progress snapshot归上层，不归subscription。

### 4.7 idempotency / CAS / concurrency

- subscribe/read/wake均read-only；idempotency key、CAS、lease、rollback真实N/A，writer/Journal append call exact 0。
- same input创建的两个subscriber是两个独立consumer，各自可收到同event；这不是duplicate journal event。
- one subscriber仅pump拥有scanCursor/queue mutation权；next/return/abort经single FIFO critical section序列化，禁止last-writer-wins。
- different subscribers不共享ack/queue；同stream最多16、Runtime最多64，失败reservation不启动reader/wake。
- wake可合并多次append或spurious；reader循环决定exact order。并发append顺序完全沿用ACT-005 sequence。
- overflow/cancel后late reader/wake resolution必须被generation token丢弃，不能复活closed iterator或delivery late event。

### 4.8 error precedence与stable mapping target

source owner必须接受以下唯一precedence；上一层失败令下一I/O 0：

1. malformed closed input/filter/buffer/signal → `SUBSCRIPTION_INVALID`。
2. first-next Runtime/stream cap exceeded → `SUBSCRIPTION_LIMIT_EXCEEDED`。
3. observed abort before next I/O → `SUBSCRIPTION_CANCELLED`。
4. reader cursor grammar/owner/stream/filter/generation mismatch → `CURSOR_INVALID`。
5. reader anchor/sequence/digest/gap或malformed page → `EVENT_GAP`。
6. wake/reader definite live capability unavailable且无gap → `SUBSCRIPTION_UNAVAILABLE`。
7. enqueue超过event/byte cap → `SUBSCRIPTION_OVERFLOW`。
8. second unresolved next → `SUBSCRIPTION_CONCURRENT_NEXT`，只reject第二call。

同一async fence的确定规则：reader已返回并被验证为gap时gap先于随后observed abort；正常page尚未delivery而abort已observed时cancel先于delivery；overflow与abort由service FIFO先accepted的step获胜。fixture以literal schedule证明，不依赖wall clock。

| code | retry | recovery | safe context |
|---|---|---|---|
| `SUBSCRIPTION_INVALID` | `never` | `fix_input` | no rejected value |
| `SUBSCRIPTION_LIMIT_EXCEEDED` | `same_input` | `retry_as_new` | required safe stream ref |
| `SUBSCRIPTION_CONCURRENT_NEXT` | `never` | `fix_input` | none；iterator remains active |
| `CURSOR_INVALID` | `never` | `refresh_ref` | safe stream ref only |
| `EVENT_GAP` | `never` | `repair_storage` | last safe cursor optional |
| `SUBSCRIPTION_UNAVAILABLE` | `same_input` | `retry_as_new` | required safe stream ref + last safe cursor optional |
| `SUBSCRIPTION_OVERFLOW` | `same_input` | `retry_as_new` | required safe stream ref + lastDeliveredCursor optional |
| `SUBSCRIPTION_CANCELLED` | `never` | `retry_as_new` | lastDeliveredCursor optional |

error/code/context fresh frozen，无stack/raw cause/payload/event bytes/owner/streamKey/physical offset/Abort reason/path。current `SessionOperationError`需先追加`SUBSCRIPTION_INVALID | SUBSCRIPTION_LIMIT_EXCEEDED | SUBSCRIPTION_CONCURRENT_NEXT | SUBSCRIPTION_UNAVAILABLE`与optional `streamRef: ExactRef<"event-stream">`，沿用accepted `retry`/`recovery`枚举并按上表冻结字段合法性；实现者不能新建第二error shape，也不能复用`EVENT_INVALID`或`RECONCILIATION_REQUIRED`猜语义。

## 5. Contract

以下是推荐上收至CTR-ITEM-04-004/009的exact target；source accepted前是proposal，不是编码授权。

### 5.1 ACT-005最小source amendment

```ts
export function measureCanonicalSafeEventPayloadBytes(event: CanonicalEvent): number;
```

pure、同步、non-throwing for accepted CanonicalEvent；若Port返回malformed event则ACT-006映射`EVENT_GAP`。函数不读取cursor/ResultResource/clock，不分配unbounded bytes，不从package public export。

### 5.2 subscriber/application declarations

```ts
export interface SubscribeCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly bufferLimit: number;
  readonly signal?: AbortSignal;
}

export interface CanonicalEventSubscription extends AsyncIterableIterator<CanonicalEvent> {
  next(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  return(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  [Symbol.asyncIterator](): CanonicalEventSubscription;
}

export interface CanonicalEventSubscriber {
  subscribe(input: SubscribeCanonicalEventsInput): CanonicalEventSubscription;
}

export interface CanonicalEventReader
  extends CanonicalEventPageReader, CanonicalEventSubscriber {}

export function createCanonicalEventSubscriber(input: Readonly<{
  identity: RuntimeIdentity;
  reader: CanonicalEventPageReader;
  wake: EventJournalWakePort;
}>): CanonicalEventSubscriber;
```

`CanonicalEventJournalWriter`与internal writer/page composite不在本文件export。ACT-014 public read-only projection只暴露`CanonicalEventReader`；internal producers持有单独writer capability。

OperationHandle target mapping：

```ts
export interface OperationHandle {
  events(input?: Readonly<{
    after?: EventCursor;
    bufferLimit?: number;
    signal?: AbortSignal;
  }>): CanonicalEventSubscription;
}
```

handle factory已冻结exact streamRef+operationRef，调用时注入filter；buffer absence使用64，explicit undefined拒绝。public caller不能覆盖stream/operation/owner。

### 5.3 wake Port declarations

```ts
export type EventJournalWakeOutcome =
  | Readonly<{ kind: "advanced" }>
  | Readonly<{ kind: "cancelled" }>;

export interface EventJournalWakePort {
  waitForAdvance(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    after?: EventCursor;
    signal: AbortSignal;
  }>): Promise<EventJournalWakeOutcome>;
}
```

Port factory/adapter不在ACT-006。Port input无owner、sequence、generation、timeout、listener callback或payload；owner由adapter composition绑定，cursor由ACT-005 internal codec验证。`advanced`可spurious但不能在已advance时永久等待；cancelled只响应internal signal。

### 5.4 closed boundary rules

- Subscribe root exact required keys`streamRef,bufferLimit`；optional `operationRef,attemptRef,after,signal`。missing/extra/symbol/inherited/accessor/class/array/Proxy trap拒绝。
- refs与cursor grammar只调用accepted ACT-005 validator/reader；ACT-006不trim/coerce/decode。
- buffer primitive integer `1..256`，拒绝`-0`、float、boxed number、NaN/Infinity。
- explicit undefined与absence不同并拒绝；handle optional wrapper在构造exact downstream input前处理absence。
- signal必须是可安全调用`aborted/addEventListener/removeEventListener`的AbortSignal capability；访问/attach trap映射invalid，listener attach最多1、remove exactly1。
- CanonicalEvent从reader原样fresh frozen delivery；subscription不改变kind/payloadSchemaVersion/ref/digest/cursor，不复制payload正文。

## 6. 行为与边界

- queued payload byte cap按accepted canonical payload encoder，不按UTF-16 length、object count、JSON.stringify或cursor大小。
- queue只持CanonicalEvent frozen refs；不deep clone ResultResource body、不resolve resource/usage/result/error cause。
- event/log/error/fixture不得含secret、credential、raw prompt/reasoning/tool args、binary/base64、绝对路径、URL token、owner digest、streamKey、physical offset或Abort reason。
- unknown safe event kind仍按canonical envelope透传；subscription不静默丢弃、不生成`source_event_unknown`、不解释producer语义。
- subscriber local overflow不触发writer/producer retry、Operation/Attempt变化、telemetry推断或journal deletion。
- ITEM-24 projection sink自己的bounded queue可以更窄，但sink gap不能改canonical cursor/error；ITEM-08 projection同理。
- Memory wake fake不得声称cross-process/native notification；production adapter未accepted时模块capability必须unavailable，不能silent polling fallback。
- source禁止direct Store/Lease/Host import、timer、fetch、filesystem/path/process env、EventEmitter、unbounded Map/listener、`Record<string, unknown>`、`any`、double cast或dynamic eval。bounded active-capacity Map可用但entries永不超过64并在close删除。

## 7. 验收设计

### 7.1 `FX-ITEM-04-005` closed schema

在BLOCK-16 accepted后唯一path：

```text
packages/sdk/test/fixtures/item-04/backpressure-v1.json
```

root exact schema：

```ts
interface EventSubscriptionFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: string;
  readonly constants: Readonly<{
    defaultBufferLimit: 64;
    maxBufferLimit: 256;
    maxPayloadBytes: 1048576;
    maxRuntimeSubscriptions: 64;
    maxStreamSubscriptions: 16;
  }>;
  readonly deliveryReconnectCases: readonly SubscriptionCaseV1[];
  readonly backpressureOverflowCases: readonly SubscriptionCaseV1[];
  readonly cancelLifecycleCases: readonly SubscriptionCaseV1[];
  readonly concurrencyWakeCases: readonly SubscriptionCaseV1[];
  readonly descriptorSecurityCases: readonly SubscriptionCaseV1[];
}
```

每case exact common keys：

```ts
interface SubscriptionCaseV1 {
  readonly caseId: string;
  readonly category: "delivery-reconnect" | "backpressure-overflow" | "cancel-lifecycle" | "concurrency-wake" | "descriptor-security";
  readonly initialJournal: SubscriptionJournalV1;
  readonly input: SubscriptionInputV1;
  readonly schedule: readonly SubscriptionScheduleStepV1[];
  readonly expected: SubscriptionExpectedV1;
}
```

所有nested types是closed discriminated unions，不允许generic object/path/patch/eval。schedule只允许：

```text
subscribe | next.begin | next.resolve | reader.page | wake.arm |
wake.advance | wake.spurious | signal.abort | consumer.return |
source.advance | restart | assert
```

`source.advance`只改变scripted durable page-reader fixture，不调用candidate writer。expected必须literal列result/events/cursors/error/state、queue count/bytes/high-water、capacity/runtime/stream counts、reader/wake/measure/listener attach/remove/next/return calls，以及writer/Journal/Lease/Clock/Operation/Result/Usage/external effect exact 0。

### 7.2 exact case counts

- `deliveryReconnectCases`: exact24。initial/backlog/live、after exclusive、filter sparse、multiple pages、empty wake、spurious wake、queued redelivery、response-loss/restart、generation/cursor/gap。
- `backpressureOverflowCases`: exact24。buffer 1/64/256、exact count cap、257th trigger、exact1MiB、+1byte trigger、pending direct delivery、queue drain/refill、producer/other subscriber unaffected。
- `cancelLifecycleCases`: exact20。already-aborted、read/wake/queued/pending-next abort、clean return、double return、error once then done、listener attach/remove、timeout N/A viaexternal abort。
- `concurrencyWakeCases`: exact20。two next、next/return、abort/reader、abort/overflow、lost-wake window、spurious/coalesced wake、16/64 caps、different stream并行、late result generation token。
- `descriptorSecurityCases`: exact20。missing/extra/symbol/inherited/accessor/class/array/Proxy/getter、undefined、buffer 0/257/-0/float、invalid refs/cursor/signal、caller mutation/frozen output、secret/body/path no-leak。
- total exact108 cases；constructor-only hostile values用closed discriminant在test构造，各caseId只计一次。

### 7.3 independent oracle

- fixture hand-authored；loader先验证exact root/nested keys、counts、unique/sorted case IDs、closed enums/constants，无candidate default读取。
- scripted page-reader按literal event/cursor/filter/generation rows返回；不得importcandidate subscriber/pump生成expected。
- payload byte oracle用test-only minimal canonical safe-value encoder+TextEncoder逐literal计算，不importcandidate measure helper；边界bytes在fixture固定。
- wake fake实现compare-and-arm、spurious/coalesced/cancel schedule；不调用candidate queue，也不使用wall timer。
- independent model逐step维护scanCursor/lastDelivered/queue bytes/capacity/listener counts；candidate只作为observed对象。
- writer、JournalStore、LeaseStore、Operation/Result/Usage/Provider/Tool/Effect spies exact0。
- source-conformance证明Application只importACT-005 reader/measure与wake Port；wake Port文件不importHost/Store；public/read-only consumer没有writer token。

### 7.4 验收矩阵

| 类别 | 必须通过 |
|---|---|
| positive | backlog→live wake→ordered delivery；filter/generation/cursor exact |
| backpressure | count/byte equal boundary、trigger event、last safe cursor、producer unaffected |
| cancel/timeout | signal error、return clean、external timeout abort；listener/capacity清理exact |
| concurrency | one pending next、late result token、per-stream/runtime cap、independent subscribers |
| crash/restart | queue不持久化；caller cursor重连；queued/response-loss at-least-once，无new event |
| error | exact precedence/mapping、once then done、safe context/no raw cause |
| security | closed descriptor、no alias、bounded map/queue；secret/body/path/raw frame零泄漏 |
| ownership | writer/Store/Lease/Clock/Result/Usage/Operation calls0；ITEM-24 read-only |

### 7.5 唯一write allowlist / denylist

Plan接受wake Port与fixture producer后，execution唯一allowlist target：

```text
packages/sdk/src/session/application/event-subscription.ts
packages/sdk/src/session/ports/event-subscription-wake.ts
packages/sdk/test/fixtures/item-04/backpressure-v1.json
packages/sdk/test/item-04/event-subscription.test.ts
```

current Plan只列application/test，因此allowlist当前**不生效**。设计阶段本轮只允许本`WO-ITEM-04-006.md`与ITEM-04 `README.md`状态投影。

execution exact denylist：

```text
packages/sdk/src/session/domain/event.ts
packages/sdk/src/session/application/event-journal.ts
packages/sdk/src/session/ports/event-journal-store.ts
packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl
packages/sdk/test/item-04/event-journal.test.ts
packages/sdk/src/session/domain/operation*.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/resource-*.ts
packages/sdk/src/session/ports/resource-*.ts
packages/sdk/src/kernel/**
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/model/**
packages/sdk/src/agent/**
packages/sdk/src/subagent/**
packages/sdk/src/observability/**
packages/sdk/src/testing/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

例外只有设计阶段本页/README。WO-005 measure seam、Plan/Contract/Behavior或consumer修订必须由各owner先单独accepted并重pin，不能夹进ACT-006 execution。

### 7.6 direct validation argv

以下命令只在全部blocker关闭、四个allowlist文件与accepted WO-005 source存在后运行。cwd固定`/Users/yijunwang/code/prologue`，env固定`CI=1`、`NO_COLOR=1`；executor逐元素传参，不经shell重组。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/event-subscription.test.ts"]
```

- timeout`240000 ms`；success exit`0`，exact108 cases、no skip/todo/only。

#### 7.6.2 accepted event-journal predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/event-journal.test.ts"]
```

- timeout`240000 ms`；success exit`0`，durable reader/cursor/measure无回归。

#### 7.6.3 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/identity.ts","packages/sdk/src/session/domain/event.ts","packages/sdk/src/session/application/event-journal.ts","packages/sdk/src/session/ports/event-journal-store.ts","packages/sdk/src/session/ports/event-subscription-wake.ts","packages/sdk/src/session/application/event-subscription.ts","packages/sdk/test/item-04/event-subscription.test.ts"]
```

- timeout`240000 ms`；success exit`0`，no emit/diagnostic/ambient tsconfig drift。

#### 7.6.4 direct source-conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const a=fs.readFileSync('packages/sdk/src/session/application/event-subscription.ts','utf8');const p=fs.readFileSync('packages/sdk/src/session/ports/event-subscription-wake.ts','utf8');for(const q of ['CanonicalEventJournalWriter','EventJournalStorePort','JournalStorePort','LeaseStorePort','physicalOffset','streamKey','.append(','Date.now','Math.random','setTimeout','setInterval','fetch(','node:fs','node:path','EventEmitter','OperationRepository','ResultResourceApi','UsageReceipt','Record<string, unknown>',': any',' as any','as unknown as'])if(a.includes(q)||p.includes(q))throw new Error(q);for(const q of ['event-journal.js','event-subscription-wake.js'])if(!a.includes(q))throw new Error('application import:'+q);for(const q of ['host/','storage/','event-journal-store'])if(p.includes(q))throw new Error('wake port:'+q);"]
```

- timeout`60000 ms`；success exit`0`。若accepted import命名变化先修订argv，不能删gate。

#### 7.6.5 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/backpressure-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','deliveryReconnectCases','backpressureOverflowCases','cancelLifecycleCases','concurrencyWakeCases','descriptorSecurityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root keys');const expected={deliveryReconnectCases:24,backpressureOverflowCases:24,cancelLifecycleCases:20,concurrencyWakeCases:20,descriptorSecurityCases:20};for(const [k,n] of Object.entries(expected))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(expected).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==108||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('case ids');"]
```

- timeout`60000 ms`；success exit`0`，root/count/IDs exact。

#### 7.6.6 direct ownership/consumer Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const a=fs.readFileSync('packages/sdk/src/session/application/event-subscription.ts','utf8');const t=fs.readFileSync('packages/sdk/test/item-04/event-subscription.test.ts','utf8');for(const q of ['MAX_EVENT_SUBSCRIPTION_BUFFER_LIMIT = 256','MAX_EVENT_SUBSCRIPTION_PAYLOAD_BYTES = 1_048_576','MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_RUNTIME = 64','MAX_ACTIVE_EVENT_SUBSCRIPTIONS_PER_STREAM = 16'])if(!a.includes(q))throw new Error(q);for(const q of ['writerCalls: 0','journalAppendCalls: 0','leaseCalls: 0','clockCalls: 0'])if(!t.includes(q))throw new Error(q);"]
```

- timeout`60000 ms`；success exit`0`，容量常量与zero-owner calls静态存在；behavior仍由fixture逐row断言。

#### 7.6.7 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/application/event-subscription.ts","packages/sdk/src/session/ports/event-subscription-wake.ts","packages/sdk/test/fixtures/item-04/backpressure-v1.json","packages/sdk/test/item-04/event-subscription.test.ts"]
```

- timeout`60000 ms`；success exit`0`。

本Action无Rust output；cross-runtime Rust/native wake adapter归后续accepted owner，因此本WO Rust argv真实N/A。lint使用未来ITEM-01 accepted direct tooling，不发明package script。

## 8. 失败与恢复

### 8.1 every-fence table

| 最后known fence | 可恢复事实 | 唯一后续 | 禁止 |
|---|---|---|---|
| subscribe未first next | normalized input only；I/O 0 | first next或return | eager wake/listener leak |
| capacity reserved，reader未返 | journal durable cursor | await result；abort后discard normal event | persist subscriber |
| event scanned未queued/delivered | scanCursor ephemeral | same active pump继续；crash用caller cursor重读 | ack scanCursor |
| event queued未delivered | journal event + old lastDelivered | active next交付；crash重连可redeliver | claim exactly-once |
| next resolved、consumer cursor未durable | event已交付但external ack unknown | caller以last durable cursor重连，允许duplicate | SDK猜consumer received |
| queue overflow | journal intact + last safe cursor | new subscription after cursor | writer rollback/drop event |
| wake armed时append | compare-and-arm contract | wake→durable read | lost wake/永久等待 |
| signal abort / consumer return | journal intact | explicit new subscribe | resume same closed iterator |
| process crash | no subscriber state survives | caller cursor restart | recoverMemory queue/waiter |
| generation/gap | verified prefix | repair/refresh source owner | jump latest/skip sequence |

### 8.2 Definition of Done

- [ ] `DOD-01` 第0节21个blocker全部由唯一owner关闭并重新pin；WO-005真实accepted。
- [ ] `DOD-02` CTR拆清writer/page-reader/subscriber/read-only composite；ACT-006 import/运行期writer与Store calls均0。
- [ ] `DOD-03` exact subscribe/iterator/wake Port/constants/error declarations进入Contract/Plan，OperationHandle stream/default闭合。
- [ ] `DOD-04` wake adapter有Memory与production owner；compare-and-arm/lost-wake/cross-runtime capability truth明确。
- [ ] `DOD-05` queue count/byte、scan/delivery cursor、overflow/cancel/return/concurrent-next算法逐step与fixture一致。
- [ ] `DOD-06` timeout/idempotency/CAS/lease/crash/response-loss/restart边界明确，无timer/waiter store/second cursor。
- [ ] `DOD-07` ITEM-08/17/24及ACT-013 consumer漂移关闭；read-only consumer无法取得writer。
- [ ] `DOD-08` exact108 fixture cases、focused/predecessor Vitest、ES2024 strict TS、两项Node gate、JSON count与whitespace全部exit0。
- [ ] `DOD-09` execution diff exact四文件，无denylist、upstream、consumer、artifact/evidence越界。
- [ ] `DOD-10` errors/events/fixture无secret/body/path/raw frame/owner/store/Abort reason，outputs frozen/no alias。

### 8.3 handoff

完成后只交四个allowlist文件、测试/类型/Git diff结果和未决问题。ACT-009接收subscriber failure/gap fact但无recovery执行权；ACT-010实现同Contract Memory wake；ACT-011实现native/cross-runtime wake；ACT-013只取finite page reader；ACT-014组合OperationHandle与read-only facade；ITEM-08/17/24只获得subscriber/reader。

## 9. 开工顺序

1. 保持本WO`incomplete / blocked`，按第0节先关闭WO-005、CTR/Plan/wake与consumer source，不写产品/fixture/test。
2. source accepted后重读所有pins、实际WO-005 exports与production wake owner；任何漂移重审。
3. reviewer确认第5节API/Port、4.3～4.8算法、108-case oracle和四文件allowlist后，才可把设计状态改为ready。
4. 只有页首`ready / ready`且WO-005 accepted时，执行者按allowlist实现并运行第7.6节全部direct argv。
5. handoff后才进入WO-ITEM-04-007；不得在本WO实现ResultResource、consumer projector、wait或public facade。
