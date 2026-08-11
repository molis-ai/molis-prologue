# WO-ITEM-04-005 canonical event journal

> 本页已完成逐任务 source 审计，但 WO-ITEM-04-003/004 尚未 accepted，且 CTR-ITEM-04-003 没有冻结 producer intent/outbox、stream topology、幂等 journal primitive、cursor codec、payload registry或 terminal/result/usage 与 event 的事务边界。第 4～8 节给出唯一 source owner 必须接受的闭环目标；这些 gap 关闭前，本页不授权写产品 source、fixture或测试。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-005` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / event envelope target `1` / cursor target `1` / payload target `1` / `FX-ITEM-04-004` target `1` |
| 直接前置 | accepted ITEM-02 Journal/Lease primitive；WO-ITEM-04-003/004 当前 `incomplete / blocked` |
| 直接后继 | ACT-006/009/010/011/013/014，ITEM-03/05/08/10/14/16/24/30 的 writer/reader consumer |

## 0. 当前裁决与 exact blockers

**不可开始开发。** accepted `JournalStorePort` 只提供 owner-bound opaque bytes、physical offset CAS与可选 lease fence；它没有 event idempotency ledger、logical sequence、stream generation、cursor或跨 Atomic/Journal 事务。current CTR 同时把 `subscribe` 放进 ACT-005 surface、让 producer传 `expectedSequence`、允许 operation-only read，却没有 stream locator和 response-loss identity。若直接编码，执行者必须发明第二 event owner或把 terminal、usage、resource与 event 做成不可恢复的顺序双写。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-005-01` | WO-ITEM-04-003/004 均未 accepted；不存在可引用的 Operation/Attempt terminal record、exact refs、terminal fingerprint、usage/resource digest binding或 command recovery fact | CTR-ITEM-04-002 / WO-003/004 owner | 先关闭两份 WO 的 source gaps并真实 accepted；本 WO 只消费 exact refs与immutable terminal/event intent，不复制 reducer/repository |
| `BLOCK-04-005-02` | BEH-001称 terminal/resource/event“原子可关联”，但 AtomicStore 与 JournalStore没有跨-store transaction；current Operation aggregate也没有 event intent/outbox | architecture + CTR-ITEM-04-002/003 + BEH-001/005 owner | 接受第 4.2 节 business-fact+intent 同 aggregate、event eventual append 的单一边界，或 ITEM-02先提供真实跨-store primitive；禁止两个顺序write冒充atomic |
| `BLOCK-04-005-03` | `CanonicalEventJournal` 同时含 append/read/subscribe，而 Plan 明确 ACT-005只交付journal、ACT-006交付subscription/backpressure | CTR-ITEM-04-003/004 surface owner | 按第5.2节拆成 ACT-005 writer/page-reader与 ACT-006 subscriber/composite facade；ACT-005 source不得声明subscribe实现 |
| `BLOCK-04-005-04` | public append要求caller提供 `expectedSequence`，与 ITEM-04 sole sequencer冲突；producer race会把物理竞争语义外泄 | CTR-ITEM-04-003 sequencing owner | 接受第5.2节 `appendIntent`：producer只提交durable intent identity，ITEM-04 service在stream lease内分配next sequence；若保留caller CAS，必须明确只允许ITEM-04 internal drain调用而非public producer |
| `BLOCK-04-005-05` | Journal append没有 `idempotencyKey/inputFingerprint`，只在同expected offset response-loss时可inspection；crash后其他event前进会使old intent无法bounded定位 | ITEM-02 Journal Contract owner + CTR-ITEM-04-003 | 推荐给Journal primitive增加full-retained `(owner,streamKey,idempotencyKey,inputFingerprint)→receipt` identity；或接受一个同等durable、bounded、单owner primitive。不得在本WO用Memory map、unbounded scan或第二event ledger补猜 |
| `BLOCK-04-005-06` | `streamRef`没有create/derive owner、Session relation、revision/generation规则；`streamKey` derivation与purge/recreate语义缺失 | CTR-ITEM-04-001/003 stream identity owner | 接受第4.3节一Session一canonical stream、exact derivation/generation和owner-bound locator；否则不能冻结sequence/cursor/replay |
| `BLOCK-04-005-07` | `ReadCanonicalEventsInput`允许只传operationRef，但 Operation ref不能反推出stream，ACT-005也没有Operation index/query dependency | CTR-ITEM-04-003 read owner | 要求`streamRef`必填、`operationRef`仅为同stream filter；或提供accepted read-only Operation→Session→stream locator Port。禁止global scan/第二index |
| `BLOCK-04-005-08` | sequence starts 1，但 sequence↔physical offset、first prevDigest、tail discovery、journal gap/corrupt规则未冻结 | CTR-ITEM-04-003 codec/store owner | 接受第4.4/5.4节 `sequence=physicalOffset+1`、first `prevDigest=null`、contiguous chain与exact inspection；任何不同mapping须source version change |
| `BLOCK-04-005-09` | `eventId` grammar/mint owner及其与intent/idempotency identity关系缺失 | CTR-ITEM-04-003 identity owner | 接受 deterministic `eventId` from producer-owned immutable intent ID或accepted opaque grammar；same identity必须same fingerprint，changed input=`IDEMPOTENCY_CONFLICT` |
| `BLOCK-04-005-10` | event semantic digest、Journal bytes digest、`prevDigest`、cursor digest及 canonical bigint/undefined/object key encoding没有定义 | CTR-ITEM-04-003 wire owner | 接受第5.3节 domain-separated canonical UTF-8 frame与independent digest关系；禁止JSON.stringify平台漂移或把Journal digest当event digest |
| `BLOCK-04-005-11` | `SafeEventValue`只是recursive TS union；没有descriptor closure、depth/node/key/string/array/number限制、encoded 16KiB测量点或 prototype/alias规则 | CTR-ITEM-04-003 payload owner | 接受第5.3节 closed safe-value validator与canonical copy；getter/Proxy fail closed、getter call 0，正文/raw frame/secret/path始终拒绝 |
| `BLOCK-04-005-12` | `kind:string`与`payloadSchemaVersion:number`无registry owner；ITEM-08/10 payload families与`source_event_unknown`没有closed schemas | CTR-ITEM-04-003 + 各producer semantic owner | ITEM-04冻结registry/registration Contract与通用 envelope，producer owner冻结各payload schema；未知source event只能用第5.5节bounded ref-only payload，不能复制raw frame |
| `BLOCK-04-005-13` | `occurredAtMs`由任意caller提供，ACT-005无Clock seam，也未说明eventual outbox应使用business occurrence time还是append time | producer application + CTR-ITEM-04-003 time owner | 接受intent携带already-accepted business ClockReading projection；ACT-005 Clock call 0且不使用`Date.now`。若append time另有用途须另字段/version |
| `BLOCK-04-005-14` | cursor只声明brand；owner、stream/filter digest、last sequence/digest、generation、tamper/gap验证和base64url grammar未冻结 | CTR-ITEM-04-003 cursor owner | 接受第5.6节 cursor V1 exact body/codec及read-before-return verification；cursor不能暴露physical offset或成为write capability |
| `BLOCK-04-005-15` | public error只有4个event code，无法区分 idempotency conflict、lease held/lost、definite storage failure与append outcome unknown；error precedence/安全context缺失 | CTR-ITEM-04-003 error owner | 接受第4.7节closed mapping和precedence；unknown必须`RECONCILIATION_REQUIRED`且不自动换key/sequence重放 |
| `BLOCK-04-005-16` | Lease是否必需、lease key/holder/TTL/renew/release、held interval与physical append fence未定义 | CTR-ITEM-04-003 concurrency owner | 接受第4.6节per-stream lease：key exact derived streamKey、holder runtimeInstanceId、TTL 30000ms target、read-tail→append/inspect期间持有；caller不得传raw fence |
| `BLOCK-04-005-17` | append/read没有AbortSignal/timeout；BEH只描述crash，没有调用前取消、in-flight取消、timeout/response-loss边界 | CTR-ITEM-04-003 behavior owner | 接受第4.8节ACT-005 local durable calls不支持mid-flight abort：pre-call cancel零write，invoke后只按receipt/inspect判断；timeout/transport loss不等于未写 |
| `BLOCK-04-005-18` | terminal ResultResource与Usage receipt均须先生成并绑定Operation terminal，但event payload/intent何时生成、哪些ref+digest可见、event lag是否回滚business fact未定义 | CTR-ITEM-04-002/003 + ITEM-03 usage + ACT-007 resource owner | 接受第3.3/4.2节唯一顺序；event只复制terminal aggregate已验证的safe refs/digests，正文读取0，event lag不回滚terminal |
| `BLOCK-04-005-19` | first content `markReceiving`需要canonical event已append，但WO-003/004没有event receipt/ref/digest binding或重复恢复seam | CTR-ITEM-04-002/003 operation-event boundary owner | 冻结event receipt如何作为下一Operation CAS preimage，或改为producer intent durable即允许receiving；两者必须选一且response-loss可恢复 |
| `BLOCK-04-005-20` | `FX-ITEM-04-004` 不存在，Plan把它列为stable fixture但ACT-005 output/write scope漏掉；无closed schema/count/oracle | ITEM-04 Plan / ACT-005 fixture owner | 把第7.1节path加入ACT-005唯一output与allowlist，接受exact 100 cases及independent oracle；或建立accepted无重叠predecessor |
| `BLOCK-04-005-21` | Plan四产品文件中没有额外adapter path，而Port file需既声明narrow Port又将accepted Journal/Lease映射成实现；模块/exports边界未冻结 | ITEM-04 Plan / CTR-003 module owner | 接受第5.1节本Item惯例：`ports/event-journal-store.ts`可含internal factory+Port，Application只依Port；或新增唯一adapter文件并改Plan/allowlist，不能让service direct Store |
| `BLOCK-04-005-22` | ITEM-24 draft把sequence写成number，ITEM-08/10把event/outbox原子性与buffer语义各自描述，可能形成第二sequencer或类型漂移 | ITEM-24/08/10 consumer owner + CTR-003 source | 在本WO accepted后逐consumer改为opaque cursor/`bigint` sequence/read-only writer capability；consumer不拥有stream head、cursor codec或event writer implementation |
| `BLOCK-04-005-23` | current与本页target都只有caller-supplied source ref/digest；没有accepted producer intent receipt/capability，public caller可伪造“已与terminal同事务”的assertion | CTR-ITEM-04-002/003 + 各producer application owner | writer保持internal injected capability，并由producer service直接传同aggregate内的immutable intent；或冻结可验证的narrow source-intent receipt Port。public facade不得接收raw source assertion，ACT-005不得反向query所有producer repository |

解锁顺序固定为：`WO-003/004 accepted → Architecture/CTR/Behavior关闭02/03/04/06/07/08/18/19/23 → ITEM-02或等价source关闭05 → CTR关闭09～17/21 → Plan关闭20 → consumer conformance关闭22 → 重新pin全部source SHA → 设计评审`。即使设计转为 `ready`，执行也必须等待所有真实predecessor accepted。

## 1. 功能与目标

### 1.1 最终用户结果

本任务最终应交付 ITEM-04 唯一 canonical event writer与paged reader，使所有产品/Agent/Effect/Model路径得到同一组可恢复事实：

- producer只提交typed、bounded、durable event intent；sequence、prevDigest、event digest与cursor只由ITEM-04分配。
- 同一stream sequence从1严格连续；same intent在response loss/restart后返回原receipt，changed fingerprint稳定conflict。
- event正文、binary、raw Provider/Tool frame、secret、绝对路径永不进入journal；大内容只携带exact ResultResource ref+digest。
- Operation/Attempt terminal、Usage receipt与ResultResource先形成各自唯一source truth；event是其durable、可重建投影，不接管这些实体。
- append FIFO、跨runtime由lease+storage CAS裁决；同stream一个winner，不同stream可并行。
- read用opaque cursor恢复同一owner、stream、filter、generation的strict prefix；gap/corrupt/foreign cursor fail closed。
- crash after append before response不自动追加第二event；inspect/idem replay恢复同一sequence/digest/cursor。
- ACT-006只在此journal之上增加subscription/backpressure；ITEM-24只读投影，不能获得writer/sequencer。

覆盖 `S-04`、`S-05`、`REL-05`、`SEC-05`，实现 CTR-ITEM-04-003 与 BEH-ITEM-04-001/005/009/011/013 的 ACT-005 部分。

### 1.2 明确非目标

- 不实现或复制 Operation/Attempt reducer、Operation repository、terminal CAS、Usage ledger、ResultResource manifest/chunk owner。
- 不实现 ACT-006 subscribe/buffer/overflow loop、ACT-009 recovery classifier、ACT-011 Rust storage、ACT-013 Session replay或public facade。
- 不修改 ITEM-02 Journal/Lease实现；第0节要求的primitive amendment必须先由其唯一owner另行accepted。
- 不创建第二event stream/head/index/outbox entity，不用Atomic Map、process memory、filesystem或unbounded journal scan补幂等。
- 不让producer传owner、streamKey、physical offset、sequence、prevDigest、cursor、lease key/holder/fence或Journal handle。
- 不把event投影失败改写成Operation/Attempt/Effect失败，不因event lag重开terminal或自动dispatch/retry。
- 不把Memory fake当跨进程durability/Host security证据；不建立artifact/evidence目录。

## 2. 必要背景与系统边界

### 2.1 唯一 owner矩阵

| 事实 / 模块 | 唯一 owner | 本任务行为 |
|---|---|---|
| Runtime identity / OwnerScope / ExactRef | accepted ITEM-02 kernel | factory只读注入，不重定义/公开owner |
| Journal physical offset/opaque bytes | accepted ITEM-02 Journal | repository mapping消费；不暴露physical offset |
| Lease fence/expiry/Clock continuity | accepted ITEM-02 Lease | repository消费；不公开LeaseStore或raw fence |
| Operation/Attempt transition与terminal aggregate | ITEM-04 ACT-003/004 | 只消费accepted immutable intent/ref/digest；不写第二state table |
| ResultResource manifest/content | ITEM-04 ACT-007/008/016 | event只复制exact ref+manifest digest；content read 0 |
| Usage/cost immutable receipt | ITEM-03 ACT-013 | event只复制terminal-bound exact ref+digest；不重算token/cost |
| canonical event envelope/sequence/digest/cursor/writer | ITEM-04 ACT-005 | 本任务唯一生产 |
| subscription/backpressure | ITEM-04 ACT-006 | 本任务只交paged reader，不声明第二buffer |
| producer semantic payload | ITEM-03/05/08/10/14等各producer | 各自定义kind payload schema；经ITEM-04 registry验证 |
| read-only projection | ITEM-24 / ITEM-04 ACT-013 | 只消费reader/cursor，不获得append/store |

### 2.2 唯一调用链

```text
Producer use-case
→ producer-owned business transaction
   ├→ immutable business fact / terminal refs
   └→ ITEM-04-owned CanonicalEventIntentV1 embedded in same aggregate
→ ACT-005 CanonicalEventJournalWriter（唯一intent drain capability）
→ ACT-005 EventJournalStorePort
   ├→ accepted LeaseStorePort：per-stream sequencing fence
   └→ accepted/idempotency-amended JournalStorePort：one canonical frame append
→ CanonicalEventReceipt
→ producer command marks only that intent projected
→ ACT-005 CanonicalEventPageReader
→ ACT-006 subscription / ACT-013 replay / ITEM-24 projection
```

Application不importHost Store；producer不importevent repository；Domain event codec不做I/O；reader无writer method。`EventIntentDrainPort` 是 producer handoff capability，不是第二queue：pending intent仍在producer唯一aggregate中，ACT-005只接受一条immutable intent并返回receipt。

### 2.3 producer / consumer矩阵

| Producer / consumer | production / consumption | 必须先存在的source fact | 禁止行为 |
|---|---|---|---|
| ITEM-03 ModelCall | text/reasoning/tool/result/usage lifecycle event | accepted frame/resource/usage/Attempt refs+digests | raw chunk/body/reasoning全文入payload；event失败改terminal |
| ITEM-05 Product Function | operation/result status | accepted Operation/Attempt/result refs | 自建sequence或直接Journal append |
| ITEM-08 Agent loop | run/turn/tool/pending/budget typed event | Run/Turn/Operation exact refs与safe projection | 第二outbox sequencer；buffer规则覆盖ACT-006 |
| ITEM-10 Effect | pending/effect prepared/authorized/dispatching/terminal/reconcile event | business aggregate内same-transaction intent | event投影失败回滚effect receipt；重放effect |
| ITEM-14 Tool | tool call/observation/terminal refs | Tool receipt + Attempt binding | Tool executor获得writer store/lease |
| ITEM-24 observability | read/page/project | exact streamRef/cursor | append、sequence assignment、cursor decode |
| ACT-006/013 | subscribe/replay | ACT-005 reader与immutable journal | 改写journal、跳gap、number截断bigint |

### 2.4 source pins

| Source | SHA-256 | 本任务可依赖的事实 |
|---|---|---|
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | P0 event/resource/security/recovery结果 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | sole writer、cursor recovery、resource ref-only、external effect边界 |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-005四产品文件；fixture producer遗漏 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | current public-shaped envelope/read/write；未冻结internal mapping |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | sequence/crash/redaction/single-owner目标；atomic wording有gap |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | Operation pure target；当前未accepted |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | Operation application/repository target；当前未accepted |
| ITEM-02 `contract.md` | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | accepted Journal/Lease exact Contract；无idempotency |
| ITEM-02 `behavior.md` | `05ae1a6fff8201ad03e949addf7bf13106bf21941f353e9a692d05518c821e71` | physical CAS/response-loss/lease行为 |
| `WO-ITEM-02-004.md` | `362020668944c7235c6e8565dd4bad1b81d67efb852213d4aaf94b846c3b7a04` | accepted Journal/Lease implementation handoff |
| `host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | current Store types |
| `storage/journal-store.ts` | `3ac83b707aabe619aedfd618d8d200896a16c6ba13f5994a8539fa870ef052ec` | accepted JS Journal primitive |
| `storage/lease-store.ts` | `45e1ea4e3da7d812d186cf85dbc20a834a3c94745a46bee2c4c79e1eaca1ec8e` | accepted JS Lease primitive |
| `WO-ITEM-03-010.md` | `7410d91ffbafeb7eac920555dad374393daef232dd567055792504757f4e8290` | Model output→event/resource/terminal sink缺口 |
| `WO-ITEM-03-013.md` | `b63094921dd4f7d7ba560a38cbdcc5e45462255df165925feb36bf0fedabcd94` | usage receipt先于terminal CAS并只由terminal binding传播 |

任一pin漂移必须先重审blockers、API、fixture与allowlist。未存在的ACT-005 source无权反向定义Contract。

## 3. 架构位置与调用链

### 3.1 accepted Journal/Lease边界

当前唯一可调用的accepted primitive是：

```ts
interface JournalStorePort {
  append(input: {
    owner: OwnerScope;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
  }): Promise<{ streamKey: string; physicalOffset: bigint; digest: string }>;
  read(input: {
    owner: OwnerScope;
    streamKey: string;
    afterPhysicalOffset?: bigint;
    limit: number;
  }): Promise<{
    entries: readonly { physicalOffset: bigint; bytes: Uint8Array; digest: string }[];
    end: boolean;
  }>;
}
```

- first physical offset是`0n`，append必须exact expected offset，read after offset为exclusive，limit `1..200`。
- entry bytes `1..1MiB`、page bytes `≤1MiB`；ACT-005更窄的event frame cap仍为`16KiB`。
- append response loss后，只能read expected offset：absent且stream未前进才可same bytes retry；same digest重建receipt；different/gap为conflict/corrupt。
- Journal没有idempotency key、logical event ID、generation或cursor，因此第0节05未关闭前不能满足公开same-key lifetime。
- Lease key与Journal `streamKey` exact相同；old fence在expiry/takeover后不能append。ACT-005不得复制Lease Clock或dual-expiry算法。

### 3.2 Operation terminal / Result / Usage / event唯一顺序

source owner必须接受以下推荐边界，或提供byte-equivalent真实transaction primitive：

1. ResultResource owner先publish完整manifest，产出exact resource ref+manifest digest；正文仍只在resource。
2. ITEM-03先幂等commit immutable Usage receipt，产出exact usage ref+receipt digest；orphan receipt在未terminal binding前不可list消费。
3. Operation application一次aggregate CAS把Attempt/Operation terminal、terminal fingerprint、accepted resource/usage refs+digests和`CanonicalEventIntentV1`写入同一business record。
4. terminal CAS成功即business truth；event尚未append只表示projection pending，不能回滚terminal、重写usage/result或自动new Attempt。
5. ACT-005 drain读取immutable intent并append；receipt返回后producer用另一次same-owner CAS只把该intent标为projected并绑定sequence/digest/cursor。
6. crash after append before mark时，必须由accepted journal idempotency/inspect恢复原receipt；event consumer可重复projection但event不可重复append。

`markReceiving`必须由CTR owner另行裁决：推荐以first content intent durable为transition proof，event append可eventual；若坚持receipt-before-receiving，则Operation command必须保存exact event receipt preimage并覆盖append response-loss。WO内不能混用两种语义。

### 3.3 terminal event safe binding

terminal event intent只能从accepted terminal aggregate复制以下allowlist：

```text
sessionRef, operationRef, attemptRef, operationKind,
terminalKind, terminalFingerprint,
resultResourceRefs + manifestDigests,
usageReceiptRefs + receiptDigests,
safe error/reason code, occurredAtMs
```

禁止复制result body/chunks、raw usage/provider response、cause exception、credential/header、filesystem path、Host receipt、lease/owner/fence或unbounded error string。event service不读取ResultResource或Usage repository验证存在性；它验证intent内已绑定ref/digest的closed shape与source receipt。

## 4. 技术逻辑

### 4.1 模块职责

| 文件 | 唯一生产 | 明确不生产 |
|---|---|---|
| `domain/event.ts` | closed intent/event/cursor body types；descriptor-safe validation；canonical encode/decode；event/prev/payload/filter digest纯函数 | I/O、Clock、sequence winner、lease、Runtime error、Operation reducer |
| `application/event-journal.ts` | writer/page-reader factory；validate→store→verify→public receipt/page控制顺序；stable error mapping | Journal/Lease direct import、subscribe loop、producer business CAS |
| `ports/event-journal-store.ts` | owner-bound narrow Store Port与internal factory；stream key/sequence↔offset mapping；lease/Journaling/inspect | public export、payload semantics、Operation/Result/Usage读写、second ledger |
| `test/fixtures/item-04/event-journal-v1.jsonl` | literal closed oracle corpus | candidate生成expected、正文/secret/raw frames |
| `test/item-04/event-journal.test.ts` | pure/application/store/fixture/conformance tests | fake accepted predecessor、network/real key依赖 |

### 4.2 intent/outbox state

本WO不拥有producer aggregate，但要求其source amendment提供closed状态：

```ts
type EventIntentProjectionState =
  | Readonly<{ kind: "pending"; intent: CanonicalEventIntentV1 }>
  | Readonly<{ kind: "projected"; intent: CanonicalEventIntentV1; receipt: CanonicalEventReceipt }>;
```

合法edge只有`pending → projected`且receipt必须绑定same eventId/streamRef/intent fingerprint。same receipt replay为no-op；different receipt、sequence或digest为source mismatch。不存在`failed`后丢弃intent、projected→pending、rewrite payload或另建eventId。扫描pending intent、排程与producer CAS由对应business aggregate owner负责；ACT-005 writer对单intent原子工作。

### 4.3 stream topology目标

推荐source amendment固定：

- 每个exact Session revision family只有一个canonical event stream；`streamRef.kind="event-stream"`。
- `streamRef.id = sessionRef.id`，`streamRef.revision`是journal generation，初始`1`；archive/restore不换generation，purge后不可复用旧ID，migration/repair换generation须显式receipt。
- repository `streamKey = "prologue:event:v1:" + ownerNamespaceDigest + ":" + streamRef.id + ":" + decimal(streamRef.revision)`；全部component先按accepted grammar验证，不拼raw unsafe input。
- producer从accepted Session/Operation source获得streamRef；ACT-005不扫描Session/Operation，也不resolve latest。
- read必须携带exact streamRef；operationRef/attemptRef只是event-level filter并必须属于该stream的accepted relation。
- `journalGeneration = streamRef.revision`；cursor跨generation稳定`CURSOR_INVALID`，不自动跳latest。

如果 source owner不接受上述mapping，必须给出同等唯一stream locator、generation lifecycle与purge/migration规则后才能开工。

### 4.4 sequence / append算法

在第0节05的idempotent primitive accepted后，single append exact顺序：

1. closed descriptor读取writer input；验证event intent/source receipt/ref relation，生成fresh frozen canonical copy。失败=`EVENT_INVALID`，Store/Lease call 0。
2. 计算payload canonical bytes与intent fingerprint；检查same event ID identity。changed fingerprint=`IDEMPOTENCY_CONFLICT`，不取Clock/lease。
3. 进入service per-stream FIFO；不同stream可并行。
4. repository用derived `streamKey`与`runtimeInstanceId` acquire 30000ms target lease；caller无lease字段。
5. 读tail/accepted idempotency record；若same committed identity，验证bytes/event/Journal receipt relation后直接返回原receipt。
6. next logical sequence=`tailPhysicalOffset + 2n`；empty=`1n`。expected physical offset=`sequence - 1n`；first `prevDigest=null`，其后exact previous event digest。
7. pure Domain materialize event并canonical encode；frame bytes必须`1..16384`，计算event digest与journal input fingerprint。
8. Journal append携带current lease fence和accepted durable idempotency identity。sequence conflict必须重新读tail，但不得给同intent换eventId/key或在unknown时盲重放。
9. 验证receipt `streamKey/physicalOffset/journalDigest`与encoded frame exact；malformed=`STORAGE_CORRUPT`。
10. 构造cursor并返回fresh frozen `CanonicalEventReceipt`；release lease只是post-commit cleanup，release response loss不回滚event。

现有Journal primitive无法执行第5/8步的full-lifetime idem，因此这仍是目标控制顺序，不是实现授权。

### 4.5 idempotency / CAS / FIFO invariant

| 场景 | exact结果 |
|---|---|
| same eventId + same intent fingerprint，未写 | 只分配一个sequence并append一次 |
| same identity，已committed | 返回原sequence/digest/cursor；Journal append 0 |
| same eventId/key，changed intent fingerprint | `IDEMPOTENCY_CONFLICT`；lease/Journaling 0 |
| two writer same stream different intent | service FIFO；跨runtime lease序列化；sequence连续无gap |
| two writer different stream | 可并行，互不共享lease/FIFO |
| Journal sequence conflict before append | 重新验证tail与identity；safe same-command继续，不改变intent |
| append response lost | inspect exact assigned offset/idem receipt；same bytes重建，absent+未前进才same bytes retry，different/gap reconcile |
| lease lost before append | append 0；`LEASE_LOST`/accepted mapping，same input可在新fence恢复 |
| lease lost after append | event immutable；inspect/replay原receipt，不append第二条 |
| process restart | 无Memory state依赖；从durable intent + idempotency/Journal inspection恢复 |

CAS术语只指Journal expected physical offset与accepted idempotency primitive；ACT-005不得新增Atomic event head/index。producer projected mark的business CAS归producer owner，不在本WO实现。

### 4.6 lease lifecycle

- lease key exact等于derived `streamKey`，holder exact为verified `runtimeInstanceId`，TTL target `30000ms`。
- acquire发生在读取tail前；held interval覆盖tail/idempotency inspect、event materialize、append、response-loss inspect。
- 本Action不主动renew：若accepted runtime保证单local append在TTL内完成；若不能保证，CTR必须增加threshold/renew计划后再ready。
- release只在known completion/known no-write后best-effort执行；release失败不改变known append result。
- `LEASE_HELD`不得泄漏holder/owner/key/fence；old/foreign/expired fence不能转为caller-visible token。
- Lease使用accepted monotonic/wall continuity；event occurredAt不来自Lease Clock。

### 4.7 stable error precedence与mapping目标

source owner必须接受以下从先到后的唯一precedence；上一层失败使后一层call 0：

1. malformed descriptor/ref/event ID/kind/schema/time/value/size/relation → `EVENT_INVALID`。
2. malformed/cross-owner/cross-stream source receipt → owner-safe `EVENT_INVALID`，不泄漏existence。
3. same identity changed fingerprint → `IDEMPOTENCY_CONFLICT`。
4. cursor grammar/owner/stream/filter/generation mismatch → `CURSOR_INVALID`。
5. cursor指向missing/digest mismatch/noncontiguous entry → `EVENT_GAP`。
6. known tail/current sequence differs → `EVENT_SEQUENCE_CONFLICT`。
7. lease held/lost → accepted `LEASE_LOST`或source新增closed event mapping；safe context无holder/fence。
8. malformed codec/Journal receipt/chain → accepted storage-corrupt→`EVENT_GAP` for read；append不得伪装gap，必须source冻结repair error。
9. append outcome unknown → `RECONCILIATION_REQUIRED`，`retry="after_reconcile"`；不换key、不自动append。
10. definite storage unavailable before write → source必须新增/复用稳定unavailable code；不能误报`EVENT_INVALID`。

current `SessionOperationError`没有足够的append storage/lease distinctions，因此第7～10项未accepted前不能实现。错误context最多含safe exact event/stream/operation/attempt ref与last verified cursor；禁止bytes、payload正文、raw key、owner digest、streamKey、physical offset、lease、path或cause message。

### 4.8 cancel / timeout / crash / restart

- ACT-005 input current Contract没有AbortSignal/timeout；推荐明确为不可mid-flight取消的local durable call。caller在invoke前取消则call 0，invoke后必须等待known receipt或进入reconcile。
- ACT-006的AbortSignal只取消subscriber，不取消journal append，不删除event。
- timeout/transport rejection不是known no-write；只能走idempotency/expected-offset inspect。不能以new key或next sequence“补发”。
- crash before lease/acquire：零write；same durable intent重调。
- crash after lease before append：Journal零write；lease expiry/takeover后same intent恢复。
- crash after append before receipt：inspection重建same receipt；不能回滚frame。
- crash after receipt before producer projected mark：pending intent重投，writer idem replay原receipt，producer CAS mark projected。
- corrupt/gap/different bytes：停止该stream后续append，`reconciliation_required/repair_storage`；不能跳过sequence。
- restart不使用process cache、timer或replayed Model/Tool/Effect调用；external effect call count 0。

### 4.9 read / cursor算法

read exact顺序：validate input/cursor → bind owner/stream/filter/generation → verify cursor anchor entry → Journal read after mapped physical offset →逐entry验证offset/sequence/prevDigest/event digest/filter relation → collect至limit →返回page。

- input必须exact `streamRef`、optional operation/attempt filter、limit target `1..200`、optional cursor；filter数组/OR语义不在V1。
- cursor after semantics为exclusive。无cursor从sequence1开始；page `end`只透传verified Journal end且无过滤后隐藏未扫描entry。
- 若有filter，repository仍读取并验证每条canonical event；target固定`limit=scan budget`，允许returned events少于limit，`nextCursor`指最后scanned event，`end`只在underlying verified page end时为true。
- read不能append/acquiremutation lease/Clock/Operation/Result/Usage read；Journal read是唯一I/O。
- page events、payload、refs fresh recursively frozen，caller mutation不影响后续read。

## 5. Contract

以下是推荐上收至 CTR-ITEM-04-003 的 exact target；在source owner接受前属于proposal，不是可编码API。

### 5.1 Domain target declarations

```ts
export type CanonicalEventId = string & { readonly __brand: "CanonicalEventIdV1" };
export type EventCursor = string & { readonly __brand: "EventCursorV1" };

export type SafeEventValue =
  | null | boolean | number | string
  | readonly SafeEventValue[]
  | Readonly<{ readonly [key: string]: SafeEventValue }>;

export interface CanonicalEventIntentV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly source: Readonly<{
    kind: "business-aggregate";
    ref: ExactRef<string>;
    valueDigest: `sha256:${string}`;
  }>;
}

export interface CanonicalEventRecordV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly prevDigest: `sha256:${string}` | null;
  readonly digest: `sha256:${string}`;
}

export interface CanonicalEvent extends CanonicalEventRecordV1 {
  readonly cursor: EventCursor;
}

export type EventValidationVerdict<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: "EVENT_INVALID" }>;

export function validateCanonicalEventIntent(input: unknown): EventValidationVerdict<CanonicalEventIntentV1>;
export function materializeCanonicalEvent(input: Readonly<{
  intent: CanonicalEventIntentV1;
  sequence: bigint;
  prevDigest: `sha256:${string}` | null;
}>): EventValidationVerdict<CanonicalEventRecordV1>;
export function encodeCanonicalEvent(event: CanonicalEventRecordV1): Uint8Array;
export function decodeCanonicalEvent(bytes: Uint8Array): EventValidationVerdict<CanonicalEventRecordV1>;
export function attachCanonicalEventCursor(input: Readonly<{
  event: CanonicalEventRecordV1;
  cursor: EventCursor;
}>): CanonicalEvent;
```

Domain不export error class、Store/Lease、owner factory、cursor decode detail或mutable builder。validator对unknown boundary读取closed own enumerable data descriptors；对valid输入产fresh recursively frozen copy。

### 5.2 Application target declarations

```ts
export interface AppendCanonicalEventInput {
  readonly intent: CanonicalEventIntentV1;
}

export interface CanonicalEventReceipt {
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly eventId: CanonicalEventId;
  readonly digest: `sha256:${string}`;
  readonly cursor: EventCursor;
}

export interface ReadCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly limit: number;
}

export interface CanonicalEventPage {
  readonly events: readonly CanonicalEvent[];
  readonly nextCursor?: EventCursor;
  readonly end: boolean;
}

export interface CanonicalEventJournalWriter {
  append(input: AppendCanonicalEventInput): Promise<CanonicalEventReceipt>;
}

export interface CanonicalEventPageReader {
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
}

export interface CanonicalEventJournal extends CanonicalEventJournalWriter, CanonicalEventPageReader {}

export function createCanonicalEventJournal(input: Readonly<{
  identity: RuntimeIdentity;
  store: EventJournalStorePort;
  payloadRegistry: CanonicalEventPayloadRegistry;
}>): CanonicalEventJournal;
```

`subscribe`不在ACT-005；ACT-006可声明`CanonicalEventSubscriber`并在public facade组合。`CanonicalEventJournalWriter`只从internal module export并由producer application注入；package public surface默认只暴露reader。若source owner另行接受public writer，input必须改为不可伪造的narrow source-intent receipt，不能接收raw source assertion、expectedSequence或idempotencyKey。

### 5.3 canonical value / wire rules

- event ID target grammar：ASCII `[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}`；mint/derivation仍须source owner接受。
- kind target grammar：lower snake/dot namespace `[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}`，UTF-8 `1..128` bytes。
- payload schema version integer `1..2147483647`，拒绝`-0`、float、NaN、Infinity。
- occurredAtMs integer `0..Number.MAX_SAFE_INTEGER`，拒绝`-0`；只复制producer accepted reading。
- SafeEventValue max depth `8`、total nodes `512`、array items `256`、object keys `128`、key UTF-8 `1..128`、string UTF-8 `0..4096`；number只允许finite safe integer并规范`-0→0`。object key按Unicode code unit升序、duplicate不可能、symbol/accessor/inherited/class/Date/Map/Set/typed array拒绝。
- payload canonical UTF-8 JSON max `16384` bytes；event full frame也max `16384` bytes，测量在canonical copy/encode后、Journal call前。
- optional fields缺失与`undefined`不同；explicit undefined拒绝。bigint只允许sequence，由wire编码为strict decimal string；payload bigint拒绝。
- sequence exact范围`1n..9223372036854775807n`；超界在lease/Journal call前=`EVENT_INVALID`。
- frame exact key order：`schemaVersion,eventId,streamRef,sequence,occurredAtMs,kind,operationRef,attemptRef,safePayload,payloadSchemaVersion,prevDigest,digest`；absent optional keys省略，`prevDigest` first为JSON null。
- `payloadDigest = sha256("prologue.event-payload.v1\\0" + canonicalPayloadBytes)`。
- `intentFingerprint = sha256("prologue.event-intent.v1\\0" + canonicalIntentBytes)`；canonical intent不含fingerprint本身，same eventId必须same fingerprint。
- `eventDigest = sha256("prologue.canonical-event.v1\\0" + canonical frame excluding digest/cursor)`。
- Journal stores canonical frame including event digest but excluding cursor；Journal receipt digest必须独立验证，不替代event digest。
- encode/decode round-trip byte exact；invalid UTF-8、extra/missing/reordered semantics、digest mismatch、sequence/offset mismatch均fail closed。

### 5.4 Store Port target declarations

```ts
export interface EventJournalStorePort {
  append(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: `sha256:${string}`;
    intent: CanonicalEventIntentV1;
  }>): Promise<Readonly<{
    event: CanonicalEventRecordV1;
    encodedEventDigest: `sha256:${string}`;
    replayed: boolean;
  }>>;
  read(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    afterSequence?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      event: CanonicalEventRecordV1;
      encodedEventDigest: `sha256:${string}`;
    }>[];
    end: boolean;
  }>>;
  inspect(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: `sha256:${string}`;
  }>): Promise<
    | Readonly<{ kind: "absent" }>
    | Readonly<{ kind: "committed"; event: CanonicalEventRecordV1; encodedEventDigest: `sha256:${string}` }>
    | Readonly<{ kind: "conflict" }>
    | Readonly<{ kind: "reconciliation_required" }>
  >;
}

export function createEventJournalStore(input: Readonly<{
  identity: RuntimeIdentity;
  journal: JournalStorePort;
  leases: LeaseStorePort;
}>): EventJournalStorePort;
```

`append`在repository持有stream lease并读到tail后调用pure `materializeCanonicalEvent`与encoder；Application不会先猜sequence/prevDigest。`inspect`只有在`BLOCK-04-005-05`的accepted durable idempotency primitive存在后才可实现；不得用每次from-zero scan。Store factory internal-only，不从package public export。event/bytes必须fresh copy，caller mutation不影响write/read。

### 5.5 payload registry与unknown source event

CTR必须定义registry ownership而不是让ACT-005硬编码所有产品语义：

```ts
export interface CanonicalEventPayloadDescriptor {
  readonly kind: string;
  readonly schemaVersion: number;
  readonly maxEncodedBytes: number;
  validate(input: unknown): EventValidationVerdict<SafeEventValue>;
}

export interface CanonicalEventPayloadRegistry {
  get(input: Readonly<{ kind: string; schemaVersion: number }>): CanonicalEventPayloadDescriptor | null;
}
```

factory必须冻结registry snapshot/digest；runtime中不能late mutation。ITEM-04拥有registration rules与envelope安全，producer Item拥有payload fields/meaning。unknown `(kind,version)` append=`EVENT_INVALID`。

`source_event_unknown@1` exact payload target：

```ts
Readonly<{
  sourceKind: string;
  sourceSchemaVersion: number;
  sourceEventRef: string;
  rawResourceRef: ExactRef<"result-resource">;
  rawResourceDigest: `sha256:${string}`;
  reasonCode: "unsupported_kind" | "unsupported_version";
}>
```

sourceKind/ref仍受bounds；raw bytes/JSON/header/body不入payload。若raw resource未accepted/published，不能发该event。

### 5.6 cursor V1 target

cursor是base64url无padding的canonical UTF-8 JSON：

```ts
interface EventCursorBodyV1 {
  readonly v: 1;
  readonly streamRef: ExactRef<"event-stream">;
  readonly filterDigest: `sha256:${string}`;
  readonly lastSequence: string;
  readonly lastEventDigest: `sha256:${string}`;
  readonly journalGeneration: number;
}
```

- root key order exact如上；lastSequence strict positive decimal，无leading zero，转换后`1n..2^63-1n` target。
- filter digest绑定owner namespace、streamRef、optional operationRef/attemptRef与schema；owner digest不直接出现在cursor body。
- decode只验证grammar；read再读取anchor entry并验证sequence/event digest/stream/generation/filter。可重编码但不可把decode当write授权。
- `nextCursor`指最后scanned verified event；empty initial page无cursor，filtered sparse page按第4.9节source裁决。
- foreign stream/generation/filter=`CURSOR_INVALID`；anchor missing/corrupt/chain gap=`EVENT_GAP`。

## 6. 行为与边界

- 所有入口只接受closed own enumerable data descriptor；getter/Proxy trap异常转stable error，getter call 0，输出fresh recursively frozen无alias。
- producer/source receipt必须exact ref/revision/digest relation；ACT-005不接受bare boolean“trusted”、caller owner或free-form evidence。
- safe payload/log/error/fixture全文不得出现secret、Authorization、token、raw prompt/response/tool args、reasoning正文、binary/base64、absolute path、streamKey、owner digest、lease holder/fence或raw idempotency key。
- event payload不能承载Provider raw frame；未知frame先进入bounded ResultResource，再发ref-only `source_event_unknown`。
- terminal/resource/usage/event各有唯一owner；event deletion/rewrite不修正business truth，business retry不重写old event。
- same stream append strictly FIFO；different streams可并行。禁止last-writer-wins、sequence跳号、gap后继续、terminal reopen或event rewrite。
- read-only consumer不能cast/receivewriter；public facade必须以separate capability object投影。
- Memory adapter跑同Contract/error/sequence/cursor suite，但不声明Host kind、encryption、durability或cross-process safety。
- production source禁止 `Record<string, unknown>`、`any`、double cast、`Date.now`、`Math.random`、timer、fetch、process/fs/path/SQL、dynamic eval或silent catch。
- ACT-005无Rust output/consumer；Rust parity属于ACT-011，当前Rust argv真实N/A。

## 7. 验收设计

### 7.1 `FX-ITEM-04-004` closed schema

在BLOCK-20 accepted后唯一path：

```text
packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl
```

第一行exact header：

```ts
interface EventJournalFixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly sourceContractVersion: string;
  readonly eventEnvelopeVersion: 1;
  readonly cursorVersion: 1;
  readonly counts: Readonly<{
    append: 28;
    readCursor: 16;
    recovery: 16;
    concurrencyLease: 16;
    descriptorSecurity: 24;
  }>;
}
```

其后每行exact common schema：

```ts
interface EventJournalFixtureCaseV1 {
  readonly recordType: "case";
  readonly caseId: string;
  readonly category: "append" | "read-cursor" | "recovery" | "concurrency-lease" | "descriptor-security";
  readonly initialJournal: InitialJournalV1;
  readonly command: EventCommandV1;
  readonly schedule: readonly EventScheduleStepV1[];
  readonly expected: EventExpectedV1;
}
```

`InitialJournalV1/EventCommandV1/EventScheduleStepV1/EventExpectedV1`必须是CTR接受的closed discriminated unions，不允许generic object/path/patch/eval。schedule只允许：

```text
validate | fifo.enter | lease.acquire | journal.read | journal.append |
journal.response_lost | journal.inspect | lease.release | producer.mark |
restart | cursor.verify | return
```

expected必须literal列出result variant或stable error、event/Journal digests、sequence/cursor、final literal journal entries、producer mark、Domain/Lease/Journal/read/append/inspect/Clock/Operation/Result/Usage/external effect call counts。不可只写`success:true`。

### 7.2 exact case counts

- `append`: exact `28`。empty/next append、multiple kinds、optional refs、first/next prevDigest、16KiB boundary、same idem replay、changed conflict、semantic/journal digest distinction、filtered refs与typed registry。
- `readCursor`: exact `16`。initial/page/end、exclusive reconnect、sparse filter、operation/attempt filter、foreign stream/filter/generation、bad grammar、anchor missing/digest mismatch、gap/corrupt、limit 1/200/0/201。
- `recovery`: exact `16`。before/after lease、tail read、idem reserve、Journal append、append response、producer mark、release的crash/response-loss与same/new runtime restart；unknown never duplicate。
- `concurrencyLease`: exact `16`。same event same/different fingerprint、same stream two intents FIFO、two runtime lease race、old fence、exact expiry takeover、CAS loser、different stream parallel、late response与gap stop。
- `descriptorSecurity`: exact `24`。missing/extra/symbol/inherited/accessor/class/array/throwing Proxy/getter0/undefined/caller mutation/freeze，invalid ref/id/kind/version/time/number/depth/nodes/key/string/size，secret/body/path/raw frame/forged source receipt。
- total exact `100` case lines + `1` header line。JSONL不能表示getter/Proxy/symbol/-0/bigint时，command用closed constructor discriminant，由test boundary构造，仍只计一个caseId。

### 7.3 independent oracle

- fixture hand-authored；loader先验证每行exact keys/order、header counts、100 unique/sorted case IDs、closed enums与no trailing blank/CRLF drift。
- expected canonical bytes/digests/cursors不得调用candidate Domain/service/repository/helper生成。
- test-only oracle用最小canonical encoder和Node `createHash`实现domain-separated payload/event/filter digest；它不能importcandidate event/hash/cursor helper。
- Journal digest/physical CAS/Lease行为使用accepted `createJournalStore/createLeaseStore`；response-loss wrapper只在real append后丢弃response，不伪造postimage。
- event expected sequence与physical offset由literal cases校验，但public receipt/page全文不得出现physical offset。
- Operation/Result/Usage/Provider/Tool/Effect spies exact call 0；terminal binding cases只输入accepted literal source receipt，不用fake repository伪造owner。
- mutation tests至少杀死：sequence从0、last-write-wins、gap skip、prevDigest忽略、Journal digest冒充event digest、same key changed payload replay、timeout blind retry、event lag回滚terminal、body/raw frame入payload、ITEM-24 writer export。

### 7.4 验收矩阵

| 类别 | 必须通过 |
|---|---|
| positive | typed intent→sequence1/next→receipt→paged read；exact refs/digests/cursor |
| negative | descriptor/ref/kind/schema/value/size/source relation/error precedence，下一I/O 0 |
| idempotency | same identity replay原receipt；changed conflict；restart lifetime不依赖Map/scan |
| CAS/FIFO/lease | same stream one winner continuous；old/expired fence deny；different stream并行 |
| terminal binding | resource→usage→terminal+intent→event→mark；event lag不回滚terminal |
| cancel/timeout | pre-call cancel zero write；post-invoke只按receipt/inspect；unknown不blind replay |
| crash/restart | every fence exact；append-before-response/mark恢复same event；gap stops stream |
| read/cursor | exclusive resume、filter/generation binding、gap/corrupt deny、reader write capability 0 |
| security | closed descriptor/no alias；secret/body/raw frame/path/key/owner/lease/physical offset零泄漏 |

### 7.5 唯一 write allowlist / denylist

Plan接受fixture producer与module boundary后，execution唯一allowlist target：

```text
packages/sdk/src/session/domain/event.ts
packages/sdk/src/session/application/event-journal.ts
packages/sdk/src/session/ports/event-journal-store.ts
packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl
packages/sdk/test/item-04/event-journal.test.ts
```

current Plan漏fixture，因此上述allowlist当前**不生效**。设计阶段本轮只允许本 `WO-ITEM-04-005.md` 与ITEM-04 `README.md`状态投影。

execution exact denylist：

```text
packages/sdk/src/session/domain/operation*.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/event-subscription.ts
packages/sdk/src/session/application/resource-*.ts
packages/sdk/src/session/ports/resource-*.ts
packages/sdk/src/kernel/**
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/testing/**
packages/sdk/src/model/**
packages/sdk/src/function/**
packages/sdk/src/agent/**
packages/sdk/src/tool/**
packages/sdk/src/effect/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

例外仅为设计阶段本页/README；任何ITEM-02 primitive amendment、CTR/Behavior/Plan修订必须由对应owner先单独accepted并重新pin，不能夹进ACT-005 execution。

### 7.6 direct validation argv

下列命令只在全部blockers关闭、五个allowlist文件及accepted predecessor存在后执行。cwd固定`/Users/yijunwang/code/prologue`，env固定`CI=1`、`NO_COLOR=1`；逐元素原样传参，不经shell重组。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/event-journal.test.ts"]
```

- timeout `240000 ms`；success exit `0`，exact 100 cases全部执行，no skip/todo/only。

#### 7.6.2 accepted Journal/Lease regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/journal-lease.contract.test.ts"]
```

- timeout `240000 ms`；success exit `0`；若ITEM-02先accepted idempotency amendment，本argv须追加其focused regression而不能覆盖旧suite。

#### 7.6.3 predecessor Operation regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-ref.test.ts","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout `240000 ms`；success exit `0`。只在WO-003/004 accepted并存在后运行；证明event source没有复制/破坏terminal owner。

#### 7.6.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/identity.ts","packages/sdk/src/host/contract.ts","packages/sdk/src/storage/journal-store.ts","packages/sdk/src/storage/lease-store.ts","packages/sdk/src/session/domain/event.ts","packages/sdk/src/session/application/event-journal.ts","packages/sdk/src/session/ports/event-journal-store.ts","packages/sdk/test/item-04/event-journal.test.ts"]
```

- timeout `240000 ms`；success exit `0`，no emit/diagnostic/ambient tsconfig drift。

#### 7.6.5 direct source-conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const d=fs.readFileSync('packages/sdk/src/session/domain/event.ts','utf8');const a=fs.readFileSync('packages/sdk/src/session/application/event-journal.ts','utf8');const p=fs.readFileSync('packages/sdk/src/session/ports/event-journal-store.ts','utf8');for(const q of ['Date.now','Math.random','fetch(','node:fs','node:path','Record<string, unknown>',': any',' as any','as unknown as'])if(d.includes(q)||a.includes(q)||p.includes(q))throw new Error(q);for(const q of ['JournalStorePort','LeaseStorePort','physicalOffset','streamKey'])if(a.includes(q))throw new Error('application:'+q);for(const q of ['subscribe(','OperationRepository','ResultResourceApi','UsageReceipt','Provider','ToolExecutor','EffectPipeline'])if(d.includes(q)||a.includes(q)||p.includes(q))throw new Error('forbidden:'+q);"]
```

- timeout `60000 ms`；success exit `0`。accepted source若使用不同format，先修订本argv；不能删除gate。

#### 7.6.6 fixture JSONL parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const s=fs.readFileSync('packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl','utf8');if(s.includes('\\r')||!s.endsWith('\\n')||s.endsWith('\\n\\n'))throw new Error('line endings');const xs=s.trimEnd().split('\\n').map((x,i)=>{try{return JSON.parse(x)}catch{throw new Error('line '+(i+1))}});if(xs.length!==101||xs[0].recordType!=='header')throw new Error('records');const expected={append:28,'read-cursor':16,recovery:16,'concurrency-lease':16,'descriptor-security':24};const cases=xs.slice(1);for(const [k,n] of Object.entries(expected))if(cases.filter(x=>x.category===k).length!==n)throw new Error(k);const ids=cases.map(x=>x.caseId);if(new Set(ids).size!==100||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('case ids');"]
```

- timeout `60000 ms`；success exit `0`，101 lines/count/ID exact。

#### 7.6.7 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/domain/event.ts","packages/sdk/src/session/application/event-journal.ts","packages/sdk/src/session/ports/event-journal-store.ts","packages/sdk/test/fixtures/item-04/event-journal-v1.jsonl","packages/sdk/test/item-04/event-journal.test.ts"]
```

- timeout `60000 ms`；success exit `0`。

本Action无Rust output、无直接Rust consumer，Rust compile/test真实N/A。lint须使用未来ITEM-01 accepted direct tooling，不在本WO发明package script。

## 8. 失败与恢复

### 8.1 every-fence恢复表

| 最后known fence | restart inspection | 唯一后续 | 禁止 |
|---|---|---|---|
| intent未durable | producer business aggregate无intent | producer按原business command恢复 | ACT-005合成intent |
| intent pending，lease未得 | producer intent | same intent调用writer | new eventId/key |
| lease得，append未开始 | Journal/idempotency absent | expiry/takeover后same intent | old fence append |
| append可能提交、response lost | idem receipt + exact offset bytes | same bytes重建receipt；不确定则reconcile | blind retry/next sequence |
| append known，producer mark未提交 | committed event + pending intent | idem replayreceipt，再CAS mark | duplicate event |
| producer marked projected | exact receipt | replay原result，write 0 | rewrite payload/cursor |
| journal gap/corrupt | verified prefix + first bad offset内部事实 | stop stream/repair storage | skip gap/continue |
| lease release response lost | committed event receipt | return known result；lease自然过期 | 回滚event |

### 8.2 Definition of Done

- [ ] `DOD-01` 第0节23个blocker均由唯一source owner关闭并重新pin；WO-003/004及任何Journal idem amendment真实accepted。
- [ ] `DOD-02` CTR明确writer/page-reader/subscriber split；consumer拿不到sequence/physical offset/lease/store或second writer。
- [ ] `DOD-03` exact intent/event/receipt/page/cursor/payload registry/API/Port declarations与版本落入Contract，no generic/unbounded T。
- [ ] `DOD-04` business terminal+intent transaction与event eventual projection落入Architecture/Behavior；event lag不回滚terminal/result/usage。
- [ ] `DOD-05` stream/generation/key/sequence-offset/prevDigest/wire/digest/cursor规则byte exact且independent oracle通过。
- [ ] `DOD-06` same identity replay、changed conflict、FIFO/lease/CAS、response-loss/restart不依赖Memory map、unbounded scan或第二ledger。
- [ ] `DOD-07` all descriptor/security/16KiB cases通过；正文/raw frame/secret/path/owner/lease/physical offset零泄漏。
- [ ] `DOD-08` exact 100-case fixture、focused suite、predecessor/Journal regression、ES2024 strict TS、source-conformance、JSONL与whitespace argv全部exit0。
- [ ] `DOD-09` allowlist exact五文件；Git diff无denylist/source owner越界，无artifact/evidence目录。
- [ ] `DOD-10` ACT-006/009/011/013与ITEM-03/08/10/24 handoff记录writer/reader capability、cursor/sequence类型和pending-intent recovery，无未决second owner。

### 8.3 Handoff

执行完成只交付：五个allowlist文件、测试/类型检查/Git diff结果和仍未决问题。ACT-006接收page-reader与cursor，不接收Journal/Lease；ACT-009接收known receipt/gap/reconcile fact，不执行append；ACT-011接收canonical frame/sequence-offset fixture；ACT-013/ITEM-24只接收reader；producer Items只接收narrow writer/intent receipt。

## 9. 开工顺序

1. 保持本WO `incomplete / blocked`，先按第0节解锁顺序关闭source，不写产品/fixture/test。
2. source accepted后重新读取全部pins、direct predecessors和consumer Contract；任何漂移重新审计。
3. reviewer逐项确认第5节exact declarations、事务边界、error precedence、fixture counts和五文件allowlist，再把设计状态改为`ready`。
4. 只有WO-003/004与storage amendment accepted、页首`ready / ready`时，执行者按allowlist实现并运行第7.6节全部direct argv。
5. handoff后才允许设计/执行WO-ITEM-04-006；不得在本WO提前实现subscription或扩到后续Action。
