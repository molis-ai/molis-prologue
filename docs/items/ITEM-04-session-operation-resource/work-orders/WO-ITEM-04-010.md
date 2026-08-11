# WO-ITEM-04-010 技术任务书

> 本页已完成逐任务 source 审计，但 ACT-004～009、ITEM-02 MemoryHost/FaultHost/VirtualClock 尚未形成 accepted execution source，ACT-010 也没有 accepted testing Contract、semantic fault schedule、closed fixture producer和可维护的文件拆分。第 4～7 节给出 source owner 必须接受的唯一闭环目标；这些 gap 全部关闭前，本页不授权写产品、测试 source 或 fixture。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-010` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前唯一 owner | ITEM-04 testing adapter / parity harness；production state 仍分别归 ACT-002～009 |

## 0. 当前裁决与 exact blockers

### 0.1 裁决

ACT-010 的真实职责是：把 accepted Session、Operation/Attempt、canonical Event、ResultResource、retention/GC 与 recovery application/Port 装配成一个**测试专用、确定性、能力诚实**的 Memory implementation，并让它运行与 production adapter 相同的 Contract/fixture corpus。它不是新的 Session/Operation/Event/Resource 状态 owner，不得复制 reducer、codec、cursor、preimage、recovery classifier或public facade。

当前只有 ACT-002 Session service 已 `done/accepted`；ACT-003～009 的设计仍 `incomplete / blocked`，ITEM-02 的 MemoryHost、FaultHost、VirtualClock 虽然设计 `ready`，execution 仍 `blocked`。因此本 WO 必须保持 `incomplete / blocked`。

### 0.2 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-010-01` | ACT-004～009 均未 accepted；其 API、Port、codec、error、fixture和transaction boundary仍是target，不是可导入source | 对应 WO-004～009 与 ITEM-04 CTR/BEH owner | 依次完成并接受 WO-003～009；ACT-010只import accepted exports，不把本页候选声明当source |
| `BLOCK-04-010-02` | ACT-010 Plan漏列ACT-003，但Memory parity必须执行Operation/Attempt pure transition fixture并防止repository内第二state table | ITEM-04 Plan / ACT-010 dependency owner | 将accepted ACT-003加入direct predecessor和fixture registry；不得只依赖ACT-004间接猜测 |
| `BLOCK-04-010-03` | ITEM-02 `WO-009` MemoryHost design-ready但execution blocked，当前没有accepted `createMemoryHost` source | ITEM-02 ACT-009 | 完成并接受 MemoryHost；本WO只消费其能力诚实语义，不复制Host/store kernel |
| `BLOCK-04-010-04` | ITEM-02 `WO-010` FaultHost design-ready但execution blocked；其八点只覆盖Host Atomic/Journal/Schema/Secure mutation，不覆盖ITEM-04 semantic Ports | ITEM-02 ACT-010 + ITEM-04 ACT-010 | 先接受 FaultHost；再由ITEM-04接受第5.3节仅针对semantic Port的closed fault vocabulary，禁止扩写FaultHost或用generic Proxy |
| `BLOCK-04-010-05` | ITEM-02 `WO-012` VirtualClock design-ready但execution blocked；当前无accepted testing clock export | ITEM-02 ACT-012 | 完成并接受 VirtualClock；ACT-010只注入accepted `ClockPort`，无Date/timer/第二Clock owner |
| `BLOCK-04-010-06` | Plan未把ITEM-02 ACT-009/010/012列为ACT-010 direct predecessors | ITEM-04 Plan / ACT-010 dependency owner | 把三项加入exact predecessor；execution必须等待其accepted SHA，不以文档ready替代source |
| `BLOCK-04-010-07` | Plan只列一个source和一个test，却要求实现至少四类Memory semantic adapter、共享coordinator与fixture；硬塞单文件会混合职责且无法建立唯一allowlist | ITEM-04 Plan / ACT-010 file owner | 接受第7.6节exact七文件拆分；public testing factory仍只有`session-operation-resource.ts`，四个内部模块不导出package surface |
| `BLOCK-04-010-08` | 没有 `FX-ITEM-04-018` 或等价fixture ID；`memory-parity-v1.json`不存在且无producer | ITEM-04 Plan / ACT-010 fixture owner | 将第7.1节fixture设为ACT-010唯一output，加入allowlist并登记stable fixture ID；不能由ACT-011或ACT-014成为第二producer |
| `BLOCK-04-010-09` | CTR表只有production CTR-001～007，没有ACT-010 testing factory、capability truth、restart control、inspection或fault Contract | ITEM-04 Contract / ACT-010 testing surface owner | 接受第5节byte-exact testing declarations和SemVer边界；不得把Memory types塞回production CTR-001～007 |
| `BLOCK-04-010-10` | 未冻结factory export名、exact option keys、返回surface、deep-freeze/alias与factory failure | ITEM-04 Contract / ACT-010 | 接受`createSessionOperationResourceMemory`及第5.1/5.2节全部declarations；extra/inherited/accessor/symbol输入在任何dependency访问前拒绝 |
| `BLOCK-04-010-11` | 未冻结 RuntimeIdentity、owner、namespace与restart identity relation | ITEM-04 Contract + accepted Kernel identity owner | 接受第4.4节same/new-runtime约束；Memory factory不接受独立owner override或caller namespace |
| `BLOCK-04-010-12` | `Mock不声明encryption/durability`只是自然语言，未形成closed capability receipt | ITEM-04 Contract / ACT-010 | 接受第5.2节exact capability object，固定`kind=memory`、`securityEvidence=none`、`durability=process-memory-only`、`processRestart=false`、`crossProcess=false` |
| `BLOCK-04-010-13` | Memory stores没有accepted容量上限及满载错误；无限Map/queue违反bounded SDK边界 | ITEM-04 Contract / ACT-010 | 接受第4.3节六个固定上限与`STORAGE_UNAVAILABLE`映射；options不允许caller扩大上限 |
| `BLOCK-04-010-14` | 未冻结semantic mutation point、phase、occurrence、delegate-error与one-shot语义 | ITEM-04 Contract / ACT-010 | 接受第5.3节16个point IDs、两phase及support table；未知/不支持组合在delegate访问前`RUNTIME_OPTIONS_INVALID` |
| `BLOCK-04-010-15` | source未定义after-commit receipt loss如何映射回各Application的unknown/reconciliation语义 | 对应 CTR-001～007 + ITEM-04 ACT-010 | 每个accepted Port先给response-loss inspection/error；第4.7节mapping逐项byte-exact引用，不新建公共generic transport error |
| `BLOCK-04-010-16` | 没有Memory view crash/reopen lifecycle；若保留Map后称“process restart proof”会产生虚假能力声明 | ITEM-04 Contract / ACT-010 | 接受第5.4节`crashAndReopen`，明确只重建application view、保留同进程logical state、丢弃ephemeral waiter，`processRestart=false`永久不变 |
| `BLOCK-04-010-17` | ACT-009要求Operation/Event/Resource old-or-new consistent window，current source未给Memory adapter如何取得一个generation | ACT-009 `RecoveryStatusSourcePort` owner + ACT-010 coordinator | ACT-009先接受consistent window Port；ACT-010 coordinator实现同一个accepted generation，不做sequential read拼接 |
| `BLOCK-04-010-18` | accepted Session service需要`SessionRepository`与`SessionEffectsPort`，但ACT-010未冻结claim ledger、opaque provision/destroy、response loss与inspection实现 | ACT-002 source Contract + ACT-010 adapter | byte-exact实现accepted interfaces；不改3-codec/claim/fact算法，不保存key bytes，不声称Keychain/AEAD |
| `BLOCK-04-010-19` | Operation aggregate repository/lease/API尚无accepted export；无法写Memory Operation store | ACT-003/004 | accepted single aggregate、command fact、CAS/lease/FIFO/recovery API后，ACT-010只实现Port，所有postimage由Domain proposal产生 |
| `BLOCK-04-010-20` | canonical event store/wake API尚无accepted stream/generation/sequence/cursor/wake semantics | ACT-005/006 | accepted writer/page-reader/subscriber/wake Ports后，Memory adapter共享同codec/cursor且wake不成为event truth |
| `BLOCK-04-010-21` | ResultResource semantic store尚无accepted staging/chunk/index/manifest/publish/read inspection API | ACT-007 | accepted exact Port后实现bounded plaintext-process-memory test store；不复用SecureContent无read primitive伪装resource store |
| `BLOCK-04-010-22` | retention reference-close、purge、Host destroy/cleanup、GC lease/cursor Ports尚无acceptedtransaction boundary | ACT-008 | accepted exact Ports后实现同一control revision/ledger/lease；不修改immutable content manifest或顺序delete伪装atomic |
| `BLOCK-04-010-23` | Recovery capability truth与consistent source没有Memory producer/consumer handshake | ACT-009 + ACT-010 | coordinator只生产accepted safe window；capability truth固定为Memory honest verdict，不伪造Host attestation/command proof |
| `BLOCK-04-010-24` | 未冻结Memory-only factory/fault/state/parity canonical preimages与digest framing | ITEM-04 Contract / ACT-010 | 接受第4.6节四个domain separator、length framing、sort与safe digest fields；禁止`JSON.stringify`/object enumeration作truth |
| `BLOCK-04-010-25` | safe inspection shape缺失；raw Map/body/keys/lease token可能被test API泄露 | ITEM-04 Contract / ACT-010 | 接受第5.5节bounded counts/digests/fault observation；inspection永不返回raw record、bytes、paths、secret、token或errors |
| `BLOCK-04-010-26` | 没有closed parity fixture schema、exact suite registry、case count或source digest pin | ITEM-04 Plan/Contract / ACT-010 fixture owner | 接受第7.1～7.3节：9个predecessor suites共1050 rows + ACT-010 exact96 rows；accepted predecessor digest逐项钉死 |
| `BLOCK-04-010-27` | 没有candidate-independent oracle与mutation kill list；同一Memory实现自算expected会假绿 | ACT-010 test owner | 接受第7.4节literal oracle与12个mutants；expected不得import candidate constants/reducer/codec/digest helper生成 |
| `BLOCK-04-010-28` | testing factory、Port、Application三层error precedence没有冻结 | ITEM-04 Contract/Behavior | 接受第4.8节层级；factory只拥有options/capability failure，domain/application错误仍由原CTR唯一owner产生 |
| `BLOCK-04-010-29` | cancel/timeout未说明；Memory harness若用real timer/sleep会与VirtualClock漂移 | ITEM-04 Behavior / ACT-010 | 接受第4.9节：signal只在accepted seams生效，timeout由consumer+VirtualClock转abort；无hidden timer/auto advance |
| `BLOCK-04-010-30` | 并发、mutation queue、fault/restart race、subscriber close次序未冻结 | ITEM-04 Behavior / ACT-010 coordinator | 接受第4.5/6节barrier/FIFO/CAS规则；无last-write-wins、busy loop、drop-and-continue或重启后旧view写入 |
| `BLOCK-04-010-31` | ACT-011尚未说明如何复用相同fixture而不把Memory结果当Rust durability；ACT-014-A testing facade尚未冻结re-export | ACT-011/014-A consumer owner | ACT-011消费fixture/schema但提供native truth；ACT-014-A只从testing subpath re-export accepted factory/types，不暴露internal modules |
| `BLOCK-04-010-32` | 当前产品树只有accepted Session source；ACT-010 target imports、direct TS argv与source-conformance无法在真实树解析 | ACT-003～009 execution owners | 所有前置accepted并存在exact paths后重新审计import graph、回填SHA、解析第7.7节argv，才可设计评审 |

解锁顺序固定：`WO-003～009 accepted → ITEM-02 WO-009/010/012 accepted → CTR/BEH关闭09～30 → Plan关闭02/06～08 → ACT-011/014 consumer handoff关闭31 → 重pin全部source SHA → design review`。32项全部关闭才可把设计状态改为`ready`；execution还必须等README逐项把真实predecessors标为accepted/ready。

## 1. 功能与目标

### 1.1 最终用户结果

App/SDK开发者可从testing subpath创建一个确定性的Session/Operation/Event/Resource内存组合，在不启动Tauri、数据库或Provider的情况下运行完整contract、crash/CAS/event/resource/recovery测试。同seed、identity、VirtualClock、fault plan和commands必须得到byte-equivalent safe receipts/state digests；换成native adapter时仍运行同一fixture/oracle。

Memory组合必须诚实显示：它可以证明Domain/Application/Port行为对等、同进程重建与response-loss分类，但不能证明encryption、Keychain、真实磁盘durability、OS sandbox、跨进程fence或真实process crash。

### 1.2 本次唯一交付

- 一个testing-only factory和closed types；
- 四个source-internal Memory adapter/coordinator模块；
- 一个closed parity manifest/fixture；
- 一个独立Vitest oracle；
- 零production Contract/state owner变化。

### 1.3 明确非目标

- 不实现或修改Session、Operation/Attempt、Event、Resource、Retention或Recovery reducer/codec/preimage/state machine。
- 不实现Tauri/Rust/storage codec、Keychain、AEAD、filesystem、SQLite/WAL、process sandbox或真实crash harness；Rust归ACT-011。
- 不提供public production facade、root export、package map或API report；testing re-export归ACT-014-A。
- 不接收raw repository、SQL/path/native handle、caller manifest、arbitrary capability、generic fault callback、Provider/Tool/Model response。
- 不自动retry/replay/compensate未知副作用，不以in-memory map、exception文本或call count推断durable outcome。
- 不新增独立验收归档目录；验收只来自source、fixture、tests、Git diff与CI。

## 2. 必要背景与系统边界

### 2.1 requirement / architecture anchors

| Anchor | 对本任务的约束 |
|---|---|
| `G10`、`R-07`、`S13` | 新App需短testing链路；Mock与真实Host同Contract可替换 |
| `KIT-03`、`AC-6`、`AC-24` | deterministic id/clock/failure；Mock不得冒充桌面安全；Runtime/Mock parity是发布门 |
| architecture §4/§7 | Domain pure、Application编排、Port边界、Adapter执行；ACT-010只实现testing adapter/composition |
| architecture §12 | `packages/sdk/src/testing`只放same-contract mock/fixture；不能暗示未注入Host能力 |
| architecture §16 | 同一resource单写owner；并发用CAS/lease/queue；结果不确定进入reconciliation而非auto replay |
| `BEH-ITEM-04-012` | Memory repositories运行相同crash/CAS/event suite，state/error/sequence对等；真实Host才证明encryption/durability |

### 2.2 唯一 owner矩阵

| Fact / surface | 唯一 owner | ACT-010角色 |
|---|---|---|
| RuntimeIdentity、ClockPort、MemoryHost、FaultHost、VirtualClock | ITEM-02 | read-only import/consumer；不扩其Contract |
| Session state/codec/application/repository/effects | ACT-001/002 | instantiate accepted service；实现testing Port semantics |
| Operation/Attempt state/proposal/application/repository | ACT-003/004 | instantiate accepted service；Memory repository只commit accepted proposal |
| canonical event/sequence/cursor/page | ACT-005 | Memory physical/semantic adapter；不另算sequence/cursor |
| subscription queue/wake | ACT-006 | Memory wake implementation；wake无event truth |
| ResultResource staging/manifest/read | ACT-007 | bounded Memory store；不重写manifest/codec |
| retention/purge/GC/control revision | ACT-008 | bounded Memory Ports；不修改content truth |
| recovery classification/status/window | ACT-009 | consistent Memory source + honest capability verdict；classifier仍import accepted source |
| Memory composition、safe capability claim、semantic fault schedule、parity fixture | ACT-010 | 本任务唯一生产者 |
| native persistence/codecs | ACT-011 | downstream；不得引用Memory结果声称native durability |
| testing facade re-export | ACT-014-A | downstream；不deep-import内部Memory模块 |

### 2.3 producer / consumer

| Producer | 产物 | ACT-010如何消费 |
|---|---|---|
| accepted ACT-002 | `SessionApplicationService`、`SessionRepository`、`SessionEffectsPort`、59-row fixture corpus | exact interface implementation + same fixture |
| accepted ACT-003/004 | pure Operation/Attempt proposal、`OperationCommandPort`、`OperationQueryApi`、`OperationRepository`、295 rows | no reducer copy；repository commit proposal only |
| accepted ACT-005/006 | journal writer/page reader/subscriber/wake、208 rows | same codec/cursor/sequence + bounded wake |
| accepted ACT-007/008 | resource/retention APIs and Ports、264 rows | same staging/publish/control/GC behavior |
| accepted ACT-009 | classifier/status/source/capability APIs、224 rows | one Memory consistent generation + same classifier |
| accepted ITEM-02 testing sources | MemoryHost/FaultHost/VirtualClock | Host fault cases、deterministic clock与能力诚实对照 |
| ACT-010 | Memory factory/capability/fault/inspection + 96 cross-domain rows | ACT-011 native parity与ACT-014-A testing facade消费 |

### 2.4 唯一调用链

```text
test / App adapter
→ createSessionOperationResourceMemory(closed options)
→ exact RuntimeIdentity + ClockPort validation
→ one MemoryCoordinator (owner / generation / queue / fault)
→ accepted createSessionApplicationService / createOperationService /
   createCanonicalEventJournal / createCanonicalEventSubscriber /
   createResultResourceApi / createResultResourceRetentionApplication /
   createRecoveryStatusApi
→ accepted semantic Ports implemented by internal Memory adapters
→ accepted Domain proposal / codec / canonical preimage
→ coordinator CAS / lease / FIFO / commit generation
→ accepted application receipt / event / resource ref / safe status
→ independent parity test compares fixture literal
```

任何一段不得跨层shortcut：test不能直接改Map，Memory Port不能构造Domain postimage，Application不能importMemory class，public testing factory不能返回raw Port/store/lease/fault callback。

## 3. 架构位置与调用链

### 3.1 current source pins

| Source | SHA-256 | 审计结论 |
|---|---|---|
| root `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | testing/Host/owner/WO边界 |
| `requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | G10/R-07/KIT-03/AC-6/AC-24 |
| `architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | same-contract Mock、single owner、testing subpath |
| ITEM-04 Plan | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-010职责正确；dependency/file/fixture gap |
| ITEM-04 Contract | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | production CTR-001～007存在；testing Contract缺失 |
| ITEM-04 Behavior | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | BEH-012只有parity原则，无exact行为 |
| WO-003～009 | `cbb922ee...` / `43cbceca...` / `3b3ae8a0...` / `b8898d18...` / `4a6d4d5a...` / `93d68737...` / `c42b3b60...` | 全部target-only且incomplete/blocked |
| ITEM-02 WO-009/010/012 | `6716fd42...` / `31a1f1ec...` / `1d3eaf5a...` | design-ready、execution blocked |
| accepted `session-service.ts` | `fcdbdf5c26c98592192da452da1575a786a7bd4232267ed7d467103622957e34` | 当前唯一accepted application predecessor |
| accepted `session-repository.ts` | `76f872fbf427732fc73111444a0ab47d48f92e2124771e7fb52435c30a6db85b` | exact SessionRepository source |
| accepted `session-effects.ts` | `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | exact SessionEffectsPort source |
| accepted Session fixture/test | `76d85caddc...` / `640a330f5e...` | 59 executable fixture rows；source accepted |

省略号仅用于当前审计摘要，不得写入执行pin。解锁review必须对每个accepted source/fixture/test写完整SHA并检查漂移；任一漂移先重审owner/API/fixture counts，再决定是否ready。

### 3.2 target module职责

| 文件 | 唯一职责 | 禁止生产 |
|---|---|---|
| `src/testing/session-operation-resource.ts` | exact testing types、factory、accepted application composition、只读capability/control surface | reducer/codec/store Map/public production facade |
| `src/testing/item-04-memory/coordinator.ts` | owner-bound generation、global commit barrier、one-shot semantic fault、safe digest/inspection、view crash/reopen | Domain transition/public error policy/Host security claim |
| `src/testing/item-04-memory/session-operation.ts` | accepted Session/Operation repository/effects/lease testing Ports | Session/Operation state table、latest-ref resolver、raw store export |
| `src/testing/item-04-memory/event.ts` | accepted event store + cursor-aware wake testing Ports | event codec/sequence algorithm/consumer ack/Emitter truth |
| `src/testing/item-04-memory/resource.ts` | accepted Resource/Retention/GC/testing Ports and bounded byte storage | manifest/reducer/Attachment/Artifact/AppData owner |
| `test/fixtures/item-04/memory-parity-v1.json` | upstream suite pins + literal 96 cross-domain schedules/expected summaries | candidate defaults、code、secret/body/path |
| `test/item-04/memory-parity.test.ts` | closed loader、independent oracle、mutation kills、source-conformance | second application/repository/codec or false Host claim |

`coordinator.ts`只提供internal symbols；四个internal模块不应被package entrypoint或ACT-014 re-export。若accepted source表明还需额外模块，先回Plan改owner/allowlist；执行者不得临时新增文件。

## 4. 技术逻辑

### 4.1 factory控制顺序

1. 对options做own-data closed descriptor检查：exact keys、无symbol/inherited/accessor/class/array；getter/Proxy trap转`RUNTIME_OPTIONS_INVALID`且dependency call exact 0。
2. 验证`schemaVersion=1`、lowercase SHA-256 seed、accepted frozen `RuntimeIdentity`、accepted synchronous `ClockPort`、`faultPlan` exact union或literal `null`。
3. 从RuntimeIdentity唯一导出OwnerScope/namespace；caller没有独立owner/namespace/capabilities/limits输入。
4. 验证fault point/phase support和occurrence `1..32`；在任何repository/effects/service construction前失败。
5. 创建一个MemoryCoordinator，固定limits、factory digest、generation `1`、single owner、one-shot fault state和global observation generation。
6. 创建Memory semantic Ports；每个Port捕获coordinator的narrow internal capability，不获得其他owner Map或public controller。
7. 使用accepted factories创建application APIs；factory/dependency object extra/accessor/inherited/symbol按各accepted source原规则拒绝。
8. 组装deep-frozen kit；只公开application surfaces、capability receipt和narrow controller。raw Ports、records、Map、bytes、lease token、Host object均不返回。
9. factory成功本身不采样Clock、不创建Session/Operation/Event/Resource、不arm wake；初始state digest deterministic且所有counts为0。

### 4.2 adapter规则：只实现Port，不实现Domain

- Session：repository只执行accepted codec/CAS/claim/command fact操作；effects只产生opaque memory-test key facts并调用accepted Clock，不保留key bytes。
- Operation：repository只接收accepted aggregate proposal，重检preimage/lease/fence并一次commit；不能计算transition、Attempt ordinal、terminal或retry eligibility。
- Event：store调用accepted event encode/decode/cursor helpers；next sequence来自accepted semantic contract，不从array length、Date或consumer cursor推断。
- Subscription：wake只表示durable position可能advanced；spurious wake合法，queue/capacity/cursor仍由accepted application owner处理。
- Resource：store保存synthetic copied bytes供read测试，但manifest/chunk/index/preimage由accepted source生产；staging在publish前不可见。
- Retention：adapter实现accepted reference/control/purge/effects/lease Port；key-first后不可恢复，cleanup可继续；content manifest不被改写。
- Recovery：coordinator从一个generation读取Operation/Event/Resource safe projections；classifier/status仍使用accepted ACT-009 source，不在Memory中另写decision table。

### 4.3 fixed capacity

ACT-010 target固定以下测试容量，options不得覆盖：

```ts
export const ITEM04_MEMORY_MAX_SESSION_RECORDS = 128;
export const ITEM04_MEMORY_MAX_OPERATION_AGGREGATES = 256;
export const ITEM04_MEMORY_MAX_PHYSICAL_EVENTS = 8_192;
export const ITEM04_MEMORY_MAX_RESOURCE_RECORDS = 256;
export const ITEM04_MEMORY_MAX_RESOURCE_BYTES = 67_108_864;
export const ITEM04_MEMORY_MAX_ACTIVE_SUBSCRIPTIONS = 64;
```

容量在copy/codec后、commit前按accepted exact bytes/count计算。超限返回source允许的`STORAGE_UNAVAILABLE` safe error且零partial commit；不能evict、truncate、drop oldest、compress-to-fit或把staging算成published。单stream subscription limit仍用ACT-006 accepted `16`，不由本常量扩大。

### 4.4 identity与view lifecycle

- 初始factory的RuntimeIdentity被closed copy/deep-freeze；owner是`{appId, ownerSubjectId}`，namespaceDigest必须与identity一致。
- `same_runtime` reopen要求`app`、ownerSubjectId、runtimeInstanceId、namespaceDigest和Clock fingerprint均与原view相同；它只模拟application object重建。
- `new_runtime` reopen要求`app`、ownerSubjectId、namespaceDigest相同，runtimeInstanceId不同且Clock fingerprint不同；旧lease/fence/subscription/waiter均失效。
- app/version/compatibility/owner/namespace漂移=`RUNTIME_IDENTITY_REJECTED`，old view保持closed、state不变；不做migration或owner remap。
- reopen只保留logical Memory records、one-shot fault observation和commit generation；丢弃ephemeral iterator/wake waiter/captured application objects。
- `crashAndReopen`不能被描述为真实process restart；capability receipt始终`processRestart=false`。

### 4.5 CAS、FIFO、lease与concurrency

- 每个accepted application仍执行自己的command FIFO；MemoryCoordinator只为Port commit提供deterministic barrier，不重排application calls。
- 同resource expected revision最多一个commit；loser得到accepted revision/lease error，绝不last-write-wins。
- 不同resource可在barrier schedule中交错，但每个commit的preimage check+postimage write+generation increment不可分割。
- cross-store recovery window在一个generation snapshot上读；若mutation已commit，window全new；未commit则全old，禁止Operation new/Event old/Resource half-published拼接。
- lease expiry只读取一次injected Clock；exact expiry与takeover规则逐字复用accepted source，旧fence所有commit均拒绝。
- event sequence、subscriber queue、resource stage与retention control的局部并发规则仍由各accepted CTR拥有；coordinator不能用global serialization隐藏应测试的CAS/race，fixture用explicit barriers强制每个交错。
- 无sleep、timer、busy loop、microtask count或Promise settlement order作oracle；fixture schedule只使用named barrier和VirtualClock advance/restart。

### 4.6 canonical preimages与safe digests

ACT-010只拥有testing-level四个preimage；production preimage仍调用accepted helpers：

```text
factory = "prologue:item04-memory-factory:v1" NUL
          frame(seed) frame(runtimeIdentityDigest) frame(faultPlanDigest-or-null)

fault   = "prologue:item04-memory-fault:v1" NUL
          frame(faultId) frame(pointId) frame(phase) frame(decimalOccurrence)

state   = "prologue:item04-memory-state:v1" NUL
          frame(decimalGeneration)
          frame(sessionSafeDigest) frame(operationSafeDigest)
          frame(eventSafeDigest) frame(resourceSafeDigest)
          frame(retentionSafeDigest) frame(recoveryWindowDigest)

parity  = "prologue:item04-memory-parity:v1" NUL
          frame(sourceContractVersion) frame(sortedSuitePinsDigest)
          frame(sortedCaseResultDigests) frame(capabilityDigest)
```

`frame(x)=u32be(UTF8-byte-length(x)) || UTF8(x)`；所有numbers是canonical nonnegative decimal ASCII；digests为lowercase `sha256:` + 64 hex；arrays先验证已按UTF-16 code-unit升序且无重复，再按count+frame逐项编码。禁止`JSON.stringify`、localeCompare、object key order、raw memory address或system randomness。safe store digest来自accepted codec/inspection，不hash raw secret、resource body、absolute path或error text。

### 4.7 semantic fault与response loss

- 一个factory最多一个one-shot plan；不支持reset/rearm/multi-plan/callback。
- matching call只有在accepted point boundary成功达到时增加`reached`；delegate/domain/storage business error保持armed且`reached`不变。
- `before_call`在delegate call 0时发source-acceptedunavailable error，state转fired。
- `after_commit_before_receipt`先让accepted mutation完整commit一次，再丢receipt、转fired并发对应Port的accepted transport/unavailable error；绝不调用第二次。
- application随后只能通过accepted command/resource/event/purge inspection判old/new/unknown；Memory controller observation不返回outcome，不能成为recovery oracle。
- Host Atomic/Journal/Secure point继续使用accepted ITEM-02 FaultHost；semantic point只作用于ITEM-04 Ports，二者ID namespace不重叠。
- `event.wake.wait`与`recovery.source.read-window`只支持`before_call`，因为它们不commit durable fact；配置after phase必须factory fail。

### 4.8 stable error precedence

1. testing factory closed descriptor/schema/seed/fault组合：`RUNTIME_OPTIONS_INVALID`；
2. RuntimeIdentity relation：`RUNTIME_IDENTITY_REJECTED`；
3. pre-aborted accepted application call：原CTR cancellation code，Port/effect call 0；
4. capability缺失或Memory capacity：原CTR capability/`STORAGE_UNAVAILABLE`；
5. owner/ref/record/codec/preimage corruption：原CTR invalid/not-found/corrupt；
6. revision/CAS/lease/idempotency conflict：原CTR conflict/lease code；
7. invalid Domain transition：原CTR transition code；
8. matching `before_call` fault：对应Port accepted unavailable code；
9. delegate business/storage error：原样safe mapping，fault仍armed；
10. successful commit：accepted receipt/replay；
11. matching `after_commit_before_receipt`：对应application进入accepted inspect/reconciliation路径，不auto replay；
12. safe projection/inspection：只有前面成功后执行，失败不覆盖更高优先级error。

ACT-010不得声明新的production error code、读取message/stack或把所有error折叠为`RUNTIME_FAILED`。source Contract未接受某层exact code前，本页保持blocked。

### 4.9 cancel、timeout与shutdown

- factory同步，无signal/timeout；invalid输入零state。
- application method只在其accepted input已有signal时检查；Memory Port不私加可观察signal字段。
- pre-commit abort零commit；commit开始后的abort不伪造rollback，按accepted receipt/inspection判定。
- timeout由consumer使用VirtualClock推进并触发accepted abort/deadline；Memory代码不读real time、不setTimeout、不auto-advance Clock。
- `crashAndReopen`先原子close old public view并cancel所有ephemeral wake/iterators；old calls若尚未commit，必须在下一accepted fence停止；已commit则不能回滚。
- old view之后所有新call稳定`RUNTIME_NOT_READY`，但不会删除logical state。无显式clean shutdown API；真实Runtime shutdown归ITEM-02。

## 5. Contract target（source接受后才生效）

### 5.1 public testing declarations

以下declarations由ACT-010唯一拥有，必须byte-exact写入`packages/sdk/src/testing/session-operation-resource.ts`。引用的production types只从其accepted source type-import，不在testing source重声明。

```ts
import type { ClockPort } from "../host/contract.js";
import type { RuntimeIdentity } from "../kernel/identity.js";
import type { SessionApplicationService } from "../session/application/session-service.js";
import type {
  OperationCommandPort,
  OperationQueryApi,
} from "../session/application/operation-service.js";
import type {
  CanonicalEventJournal,
} from "../session/application/event-journal.js";
import type {
  CanonicalEventSubscriber,
} from "../session/application/event-subscription.js";
import type { ResultResourceApi } from "../session/application/resource-service.js";
import type {
  ResultResourceRetentionApplication,
} from "../session/application/resource-retention.js";
import type { RecoveryStatusApi } from "../session/application/recovery-status.js";

export type Item04MemoryMutationPointId =
  | "session.effects.provision"
  | "session.repository.commit"
  | "session.effects.destroy"
  | "operation.repository.commit"
  | "operation.lease.acquire"
  | "event.store.append"
  | "event.wake.wait"
  | "resource.store.begin-stage"
  | "resource.store.append-chunk"
  | "resource.store.finalize-stage"
  | "resource.store.publish"
  | "retention.store.commit"
  | "retention.effects.destroy-authority"
  | "retention.effects.cleanup"
  | "retention.gc-lease.acquire"
  | "recovery.source.read-window";

export type Item04MemoryFaultPhase =
  | "before_call"
  | "after_commit_before_receipt";

export interface Item04MemoryFaultPlanV1 {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: Item04MemoryMutationPointId;
  readonly phase: Item04MemoryFaultPhase;
  readonly occurrence: number;
}

export interface CreateSessionOperationResourceMemoryOptionsV1 {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly runtimeIdentity: RuntimeIdentity;
  readonly clock: ClockPort;
  readonly faultPlan: Item04MemoryFaultPlanV1 | null;
}

export interface SessionOperationResourceMemoryApisV1 {
  readonly sessions: SessionApplicationService;
  readonly operationCommands: OperationCommandPort;
  readonly operationQueries: OperationQueryApi;
  readonly eventJournal: CanonicalEventJournal;
  readonly eventSubscriptions: CanonicalEventSubscriber;
  readonly resultResources: ResultResourceApi;
  readonly resourceRetention: ResultResourceRetentionApplication;
  readonly recoveryStatus: RecoveryStatusApi;
}

export type Item04MemoryReopenMode =
  | "same_runtime"
  | "new_runtime";

export interface Item04MemoryReopenInputV1 {
  readonly schemaVersion: 1;
  readonly mode: Item04MemoryReopenMode;
  readonly runtimeIdentity: RuntimeIdentity;
  readonly clock: ClockPort;
}

export interface SessionOperationResourceMemoryV1 {
  readonly schemaVersion: 1;
  readonly kind: "memory";
  readonly capabilities: Item04MemoryCapabilitiesV1;
  readonly apis: SessionOperationResourceMemoryApisV1;
  readonly controller: Item04MemoryControllerV1;
}

export function createSessionOperationResourceMemory(
  options: CreateSessionOperationResourceMemoryOptionsV1,
): SessionOperationResourceMemoryV1;
```

如果accepted predecessor采用不同export名，先由其owner修订本页 declarations和imports；实现者不得通过local alias隐藏source drift。`CanonicalEventSubscriber`若accepted factory产物不是共享服务而是按subscribe创建的API，CTR须先把`eventSubscriptions`字段改成accepted exact surface，不能返回一个错误生命周期对象。

### 5.2 capability truth

```ts
export interface Item04MemoryCapabilitiesV1 {
  readonly schemaVersion: 1;
  readonly kind: "memory";
  readonly securityEvidence: "none";
  readonly durability: "process_memory_only";
  readonly processRestart: false;
  readonly crossProcessCoordination: false;
  readonly hostAttestation: false;
  readonly resourceContentProtection: "plaintext_process_memory";
  readonly sessionKeyProtection: "opaque_test_fact_only";
  readonly modules: Readonly<{
    sessions: true;
    operations: true;
    eventJournal: true;
    eventSubscription: true;
    resultResources: true;
    resourceRetentionGc: true;
    recoveryStatus: true;
  }>;
  readonly limits: Readonly<{
    sessionRecords: 128;
    operationAggregates: 256;
    physicalEvents: 8192;
    resourceRecords: 256;
    resourceBytes: 67108864;
    activeSubscriptions: 64;
  }>;
  readonly contractDigest: `sha256:${string}`;
}
```

capability object由source常量生成、deep-frozen且每个factory byte-equivalent；caller不能传入、删减或扩展。`resourceContentProtection`明确说明synthetic bytes会以plaintext存在本进程内存中；任何`encrypted`、`durable`、`tauri`、`keychain`、`sandboxed`或`processRestart=true`替代值都违反Contract。

### 5.3 exact semantic fault Contract

| pointId | `before_call` | `after_commit_before_receipt` | commit/inspection owner |
|---|---:|---:|---|
| `session.effects.provision` | yes | yes | accepted SessionEffects provision/claim inspection |
| `session.repository.commit` | yes | yes | accepted Session command/claim/session CAS |
| `session.effects.destroy` | yes | yes | accepted key-destroy proof/Session purge inspection |
| `operation.repository.commit` | yes | yes | accepted command stage/aggregate inspection |
| `operation.lease.acquire` | yes | yes | accepted lease holder/fence/Clock |
| `event.store.append` | yes | yes | accepted exact offset/bytes/sequence inspection |
| `event.wake.wait` | yes | no | ephemeral wake；无durable commit |
| `resource.store.begin-stage` | yes | yes | accepted stage inspection |
| `resource.store.append-chunk` | yes | yes | accepted chunk ordinal/digest inspection |
| `resource.store.finalize-stage` | yes | yes | accepted index/manifest inspection |
| `resource.store.publish` | yes | yes | accepted published manifest/head/command fact inspection |
| `retention.store.commit` | yes | yes | accepted control revision/purge ledger inspection |
| `retention.effects.destroy-authority` | yes | yes | accepted destruction proof inspection |
| `retention.effects.cleanup` | yes | yes | accepted cleanup proof inspection |
| `retention.gc-lease.acquire` | yes | yes | accepted GC fence inspection |
| `recovery.source.read-window` | yes | no | read-only source；无durable commit |

`faultId`是UTF-8 `1..128` bytes、grammar `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`；occurrence safe integer `1..32`。Point/phase pair必须先exact table validation。一个factory只接受一个plan或null；fault observation没有error/outcome/receipt。

### 5.4 controller、crash/reopen与inspection

```ts
export interface Item04MemoryFaultObservationV1 {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: Item04MemoryMutationPointId;
  readonly phase: Item04MemoryFaultPhase;
  readonly state: "armed" | "fired";
  readonly reached: number;
}

export interface Item04MemoryInspectionV1 {
  readonly schemaVersion: 1;
  readonly viewState: "open" | "closed";
  readonly generation: number;
  readonly sessionCount: number;
  readonly operationCount: number;
  readonly attemptCount: number;
  readonly physicalEventCount: number;
  readonly publishedResourceCount: number;
  readonly stagedResourceCount: number;
  readonly resourceByteCount: number;
  readonly activeSubscriptionCount: number;
  readonly cleanupPendingCount: number;
  readonly stateDigest: `sha256:${string}`;
  readonly fault: Item04MemoryFaultObservationV1 | null;
}

export interface Item04MemoryControllerV1 {
  inspect(): Item04MemoryInspectionV1;
  crashAndReopen(
    input: Item04MemoryReopenInputV1,
  ): Promise<SessionOperationResourceMemoryV1>;
}
```

`inspect`同步、call count 0到Clock/Domain/Application/effects，不改变fault reached/generation。输出fresh recursively frozen。`crashAndReopen`不是clean shutdown，不返回unfinishedraw refs；old view先close、ephemeral waiters稳定结束，再按第4.4节创建new view。调用两次old controller或从closed view reopen必须`RUNTIME_NOT_READY`，不得创建两个writers。

### 5.5 internal Port binding

ACT-010内部必须exact实现并type-check以下accepted interfaces，不以shape-compatible local copy替代：

| Internal module | exact imported interfaces/factories |
|---|---|
| `session-operation.ts` | `SessionRepository`、`SessionEffectsPort`、`OperationRepository`及accepted lease/effects seam |
| `event.ts` | `EventJournalStorePort`、`EventJournalWakePort` |
| `resource.ts` | `ResultResourceStorePort`、prerequisite Ports、`ResultResourceRetentionStorePort`、`ResultResourcePurgeEffectsPort`、`ResultResourceGcLeasePort`、Session purge capability |
| `coordinator.ts` | accepted `RecoveryStatusSourcePort`、testing-only capability truth producer、narrow internal mutation coordinator |
| composition | `createSessionApplicationService`与accepted ACT-004～009 factories |

factory/public kit不返回上述Ports。Memory classes不得export；internal modules只exportsource-internal factory symbols给main module。若accepted type method set变化，TypeScript必须fail；禁止`as unknown as`、`any`、generic invoke或`Record<string, unknown>`规避。

### 5.6 Contract六要素

| Surface | Input | Output | Stable errors | Mock / consumers | Versioning |
|---|---|---|---|---|---|
| testing factory | exact V1 options | frozen Memory kit | Runtime options/identity only | SDK tests、starter、ACT-014-A | option/export/capability schema breaking |
| Memory application APIs | accepted production inputs | accepted production outputs | exact CTR-001～007 | same fixture；App adapter tests | follows each production CTR |
| semantic fault | exact one-shot plan | only accepted Port failure + bounded observation | options invalid or source Port code | crash/response-loss tests | point/phase/occurrence change breaking |
| controller | no-input inspect or exact reopen | safe inspection/new view | runtime identity/not-ready | recovery/concurrency tests | inspection/reopen schema 1 |
| capability truth | no caller input | fixed honest claim | none after construction | preset/testkit/public testing facade | claim semantics tightening additive only after review |
| parity fixture | accepted suite pins + 96 literal rows | test-only expected summaries | test failure, no public error | ACT-010/011/014 | fixture schema/sourceContractVersion breaking |

## 6. 行为与边界

### 6.1 normal behavior

- same seed/options/fault plan/VirtualClock/command schedule生成相同safe IDs、receipts、sequences、state/parity digests；不同seed只改变testing IDs/digests，不改变state/error semantics。
- factory初始inspection exact zero counts；每个accepted command的result与source fixture literal一致。
- same key+same fingerprint replay返回accepted original fact；same key+different fingerprint stable conflict；不因runtime reopen改变idempotency lifetime。
- event append/page/subscribe顺序与cursor完全跟accepted source；wake可以spurious但不能漏掉durable advance。
- resource read返回copy；caller mutation不改stored bytes；staging、expired、purging、destroyed的可见性逐字跟accepted source。
- recovery status在same state/Clock返回byte-equivalent snapshot；Memory capability缺少真实Host证明时health/reason必须诚实degraded或accepted equivalent。

### 6.2 negative / security

- malformed descriptor、foreign owner/ref、bad revision/digest/cursor/range/fault、over-capacity、wrong reopen identity均在其owner规定的优先级fail closed且零越权泄露。
- Memory stores只接受synthetic test content；ResultResource bytes虽驻留plaintext process memory，但inspect/error/log/event/status绝不含body/chunk、secret、credential、absolute path、environment、raw wire或unboundedreasoning。
- Session fake key只保存opaque ref、owner/AAD/input digest/revision/destroy facts；无plaintext key/ciphertext/DEK/read API。
- fault observation只显示plan identity/state/reached；不显示delegate receipt、durable outcome、record/value/key/token或error text。
- cross-owner probe统一accepted not-found/identity error，不返回count/revision/existence差异。

### 6.3 idempotency / response loss / recovery

| Fence | before | after commit receipt loss | reopen/recovery oracle |
|---|---|---|---|
| Session claim/session/command | old | full accepted new tuple | accepted exact claim+command+session inspection；无partial synthetic claim |
| Operation aggregate | old | atomic Operation+Attempt+command fact new | accepted command inspection；never dispatch automatically |
| Event append | old sequence/offset | one complete encoded event | exact stream/generation/sequence/offset+bytes digest；no duplicate append |
| Resource staging/publish | old or fenced orphan | one complete stage/chunk/manifest/publish fact | accepted write inspection；staging not listed，unknown no source reread |
| Retention/purge | old | new control/purge/destroy/cleanup stage | accepted ledger/proof inspection；key-first irreversible |
| Recovery read | no durable mutation | N/A | retry read only ifcaller explicitly calls again；no hidden auto loop |

任何inspection facts missing/corrupt/conflicting都走accepted corrupt/uncertain/reconciliation结果；Memory harness不能根据fault phase直接宣告old/new。

### 6.4 cancellation / timeout / crash

- pre-abort：accepted cancellation，all Port calls 0。
- waiting atbarrier/wake时abort：remove waiter exactly once、capacity released、cursor/state不前进；late wake无delivery。
- after commit abort/response loss：不rollback、不auto repeat；通过source inspection/recovery。
- crashAndReopen与并发commit交错必须有两个literal schedules：crash-before-fence=old，commit-before-crash=new；不得half-state。
- same-runtime reopen保持eligible local work但不自动dispatch；new-runtime使old lease/fence/wake invalid并由recovery classifier判定。
- actual process exit会丢失所有Memory state；测试不得把当前method当process durability。

### 6.5 every-race assertions

1. same aggregate two CAS writers：exact one winner，loser conflict；
2. same command identical/different fingerprint：replay/conflict；
3. Operation commit vs event projection：window只能old/old或new/new-pending accepted state；
4. event append vs subscriber arm：durable re-read prevents lost wake；
5. subscriber overflow vs cancel：single terminal error，no buffered continuation；
6. resource publish vs list/read：staging invisible，published whole；
7. resource read vs key-first purge：old authorized read或new denied，不返回partial bytes；
8. reference-close vs purge：atomic accepted relation，不用read-count后delete；
9. two GC holders：only current fence deletes；late holder no-op/error；
10. recovery window vs any mutation：onegeneration，counts/items/digest consistent；
11. fault fire vs delegate error：business error preservesarmed/reached；
12. crash/reopen vs in-flight call：old view cannot commit with stale identity/fence after reopen。

## 7. 验收设计

### 7.1 `FX-ITEM-04-018` closed fixture

Plan接受producer后，唯一path：

```text
packages/sdk/test/fixtures/item-04/memory-parity-v1.json
```

root exact schema：

```ts
interface Item04MemoryParityFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "ACT-ITEM-04-010-target-1";
  readonly constants: Readonly<{
    fixtureId: "FX-ITEM-04-018";
    factoryDomain: "prologue:item04-memory-factory:v1";
    faultDomain: "prologue:item04-memory-fault:v1";
    stateDomain: "prologue:item04-memory-state:v1";
    parityDomain: "prologue:item04-memory-parity:v1";
    expectedPredecessorCaseCount: 1050;
    expectedLocalCaseCount: 96;
    expectedTotalCaseCount: 1146;
    mutationCount: 12;
  }>;
  readonly predecessorSuites: readonly PredecessorSuitePinV1[];
  readonly compositionCases: readonly MemoryParityCaseV1[];
  readonly faultRecoveryCases: readonly MemoryParityCaseV1[];
  readonly concurrencyCases: readonly MemoryParityCaseV1[];
  readonly capabilitySecurityCases: readonly MemoryParityCaseV1[];
  readonly descriptorMutationCases: readonly MemoryParityCaseV1[];
}

interface PredecessorSuitePinV1 {
  readonly suiteId:
    | "session-service"
    | "operation-domain"
    | "operation-service"
    | "event-journal"
    | "event-subscription"
    | "result-resource"
    | "resource-retention"
    | "recovery-classifier"
    | "recovery-status";
  readonly fixtureId: string;
  readonly fixtureSchemaVersion: 1;
  readonly caseCount: number;
  readonly sourceContractVersion: string;
  readonly sha256: `sha256:${string}`;
}

interface MemoryParityCaseV1 {
  readonly caseId: string;
  readonly category:
    | "composition"
    | "fault-recovery"
    | "concurrency"
    | "capability-security"
    | "descriptor-mutation";
  readonly seed: `sha256:${string}`;
  readonly identityCase:
    | "initial"
    | "same-runtime-reopen"
    | "new-runtime-reopen"
    | "foreign-owner"
    | "identity-drift";
  readonly sourceCaseRefs: readonly string[];
  readonly schedule: readonly MemoryParityScheduleStepV1[];
  readonly expected: MemoryParityExpectedV1;
}

interface MemoryParityScheduleStepV1 {
  readonly ordinal: number;
  readonly action:
    | "invoke-source-case"
    | "arrive-barrier"
    | "release-barrier"
    | "advance-clock"
    | "restart-clock"
    | "inspect"
    | "crash-and-reopen"
    | "next-subscription"
    | "abort";
  readonly sourceCaseRef: string | null;
  readonly barrierId: string | null;
  readonly deltaMs: number | null;
  readonly reopenMode: Item04MemoryReopenMode | null;
}

interface MemoryParityExpectedV1 {
  readonly result:
    | "success"
    | "stable-error"
    | "reconciliation-required";
  readonly errorCode: string | null;
  readonly stateDigest: `sha256:${string}`;
  readonly sessionCount: number;
  readonly operationCount: number;
  readonly attemptCount: number;
  readonly physicalEventCount: number;
  readonly publishedResourceCount: number;
  readonly stagedResourceCount: number;
  readonly activeSubscriptionCount: number;
  readonly cleanupPendingCount: number;
  readonly eventSequence: number | null;
  readonly recoveryStatus:
    | "idle"
    | "running"
    | "attention_required"
    | "degraded"
    | null;
  readonly autoReplayAllowed: false;
  readonly faultState: "absent" | "armed" | "fired";
  readonly clockCalls: number;
  readonly portCallsDigest: `sha256:${string}`;
}
```

Nested `sourceCaseRefs`必须resolve到九个accepted fixture的unique case ID；不能把production command payload复制成open object。`errorCode`必须属于accepted CTR stable set，loader做set membership；`null`只用于不适用字段，禁止missing/extra/explicit undefined。

### 7.2 predecessor suite registry与exact counts

| suiteId | fixture | exact rows |
|---|---|---:|
| `session-service` | `session-service-v1.json`的codec 9 + command 8 + schedules 24 + negative 18 | 59 |
| `operation-domain` | `operation-attempt-transitions-v1.json` | 191 |
| `operation-service` | `operation-service-v1.json` | 104 |
| `event-journal` | `event-journal-v1.jsonl` header外 | 100 |
| `event-subscription` | `backpressure-v1.json` | 108 |
| `result-resource` | `result-resource-v1.bundle.json` | 136 |
| `resource-retention` | `resource-retention-gc-v1.json` | 128 |
| `recovery-classifier` | `crash-fences-v1.json` | 128 |
| `recovery-status` | `recovery-status-v1.json` | 96 |
| total | nine accepted suites | **1050** |

Session owners/clockReadings是fixture constants，不重复计row。每个suite pin必须在predecessor accepted后写literal SHA-256；loader先验证九项exact order、IDs/counts/schema/source versions/digests，再执行任何candidate call。

### 7.3 local exact96 cases

- `compositionCases`: exact `24`。覆盖empty factory、完整Session→Operation→Event→Resource→terminal→status链、archive/purge、same/new runtime view、same seed parity、different seed semantic parity、cross-module refs。
- `faultRecoveryCases`: exact `24`。覆盖16 points；每个durable family至少一组before/after，两个read-only points只before；delegate-error-not-consumed、occurrence2、one-shot pass-through、ambiguous/corrupt inspection/no-auto-replay。
- `concurrencyCases`: exact `16`。逐一覆盖第6.5节12 races，加different-resource parallel、exact lease expiry、same-command replay、reopen old-view denial。
- `capabilitySecurityCases`: exact `16`。固定capability object、无encryption/durability/process/cross-process claim、plaintext resource bound、opaque Session key、foreign owner、redaction、capacity、no raw Port。
- `descriptorMutationCases`: exact `16`。missing/extra/symbol/inherited/accessor/class/array/throwing Proxy/getter0/explicit undefined/caller mutation/output freeze、bad seed/fault pair/occurrence、identity drift、source pin drift。
- total exact `96`；所有caseId全局unique、UTF-16 code-unit sorted。九suite的1050 rows加本fixture 96 rows，focused parity总执行exact `1146` rows，无skip/todo/only。

### 7.4 independent oracle与12 mutation kills

- fixture hand-authored；test loader不importcandidate constants/defaults/schema/digest helper生成expected。
- test用独立length-framed SHA-256实现计算factory/fault/state/parity digest；只importNode crypto和literal fixture，不调用candidate inspection以外的helper。
- 每个source case先跑accepted scripted/reference Port driver得到source result，再跑Memory kit；比较exact own keys、presence、stable code、refs/revisions/sequences、call counts和safe digests。
- Resource body expected由fixture bytePatterns literal生成；candidate output逐chunk复制比较，oracle不调用candidate encoder/manifest projector。
- 所有Clock值来自VirtualClock literal schedule；无Date/timer。
- exact 12 mutants必须逐一被至少一个命名case杀死：
  1. 在Memory repository复制Operation reducer/state table；
  2. CAS变last-write-wins；
  3. after-receipt-loss自动replay；
  4. event sequence取array length；
  5. subscriber overflow丢旧event后继续；
  6. Resource staging提前公开；
  7. capability伪报encrypted/durable/process restart；
  8. recovery sequential reads产生torn window；
  9. Clock改Date/timer；
  10. abort后仍commit/deliver；
  11. one-shot fault可reset/rearm；
  12. inspection/error泄露resource bytes、secret/path或raw record。
- mutation harness必须是test内closed constructors/alternate adapters，不修改production source、不写临时生成目录；exact12全部detected才通过。

### 7.5 positive / negative / recovery / concurrency matrix

| 类别 | 最低闭合 |
|---|---|
| positive | 九suite全量1050 + 24 composition；same seed byte parity；all application surfaces可调用 |
| negative | 18 Session negatives +各source descriptor corpus +16 local descriptor；owner/capacity/capability/fault fail closed |
| cancel/timeout | pre-abort、barrier abort、subscription abort、post-commit abort、VirtualClock deadline；real timer call 0 |
| response loss | every supported before/after point、delegate error、occurrence2、fired pass-through、inspection old/new/unknown |
| crash/reopen | same-runtime/new-runtime、Clock epoch change、old lease/wake/view invalid、logical state retained、process claim false |
| concurrency | 第6.5节12 races + exact barrier/call counts；no sleep/busy loop/LWW |
| security | no key bytes/body/path/raw record in inspection/error/log；resource plaintext claim explicit；foreign owner no existence probe |
| source conformance | production sources无testing import；testing internal modules无reducer/codec copy；package root无ACT-010 export |

### 7.6 unique write allowlist / denylist

Plan关闭`BLOCK-04-010-07/08`后，本任务唯一执行allowlist：

```text
packages/sdk/src/testing/session-operation-resource.ts
packages/sdk/src/testing/item-04-memory/coordinator.ts
packages/sdk/src/testing/item-04-memory/session-operation.ts
packages/sdk/src/testing/item-04-memory/event.ts
packages/sdk/src/testing/item-04-memory/resource.ts
packages/sdk/test/fixtures/item-04/memory-parity-v1.json
packages/sdk/test/item-04/memory-parity.test.ts
```

当前Plan只允许其中第一和第七项且漏fixture/internal modules，因此以上allowlist**尚不生效**。解锁前执行者零产品写入。

exact denylist：

```text
packages/sdk/src/session/**
packages/sdk/src/kernel/**
packages/sdk/src/host/**
packages/sdk/src/testing/memory-host.ts
packages/sdk/src/testing/fault-host.ts
packages/sdk/src/testing/virtual-clock.ts
packages/sdk/src/testing/item-02-contract-suite.ts
packages/sdk/src/index.ts
packages/sdk/src/session/public.ts
packages/sdk/src/testing/item-04.ts
packages/sdk/package.json
package.json
pnpm-lock.yaml
crates/**
docs/product/**
docs/items/**
vendor-unregistered/**
```

执行阶段不得改docs；本轮设计例外只有本WO与ITEM-04 README。禁止新增barrel/package export、migration、native test、第二fixture、snapshot/golden生成器或任何未列路径。

### 7.7 direct validation argv

以下均以repository root为`cwd`，设置`CI=1`、`NO_COLOR=1`，禁止watch/update snapshot。任何argv字段只能在source accepted后按真实path做机械修订并重新review。

#### 7.7.1 focused parity Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/memory-parity.test.ts"]
```

- timeout `600000 ms`；success exit `0`，exact1146 rows、12/12 mutations detected、no skip/todo/only。

#### 7.7.2 direct predecessor regressions

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts"]
```

- timeout `600000 ms`；exit `0`；全部accepted predecessor suite保持原counts且无candidate-specific分支。

#### 7.7.3 ITEM-02 testing regressions

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/memory-host.contract.test.ts","packages/sdk/test/item-02/runtime-host-parity.test.ts","packages/sdk/test/item-02/clock-port.contract.test.ts"]
```

- timeout `300000 ms`；exit `0`；MemoryHost/FaultHost/VirtualClock能力诚实与closed source未漂移。

#### 7.7.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/testing/session-operation-resource.ts","packages/sdk/src/testing/item-04-memory/coordinator.ts","packages/sdk/src/testing/item-04-memory/session-operation.ts","packages/sdk/src/testing/item-04-memory/event.ts","packages/sdk/src/testing/item-04-memory/resource.ts","packages/sdk/test/item-04/memory-parity.test.ts"]
```

- timeout `300000 ms`；exit `0`；no emit。Rust为真实N/A：本WO无Rust allowlist，native parity归ACT-011。

#### 7.7.5 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/memory-parity-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','predecessorSuites','compositionCases','faultRecoveryCases','concurrencyCases','capabilitySecurityCases','descriptorMutationCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root');if(x.schemaVersion!==1||x.sourceContractVersion!=='ACT-ITEM-04-010-target-1')throw new Error('version');const e={compositionCases:24,faultRecoveryCases:24,concurrencyCases:16,capabilitySecurityCases:16,descriptorMutationCases:16};for(const [k,n] of Object.entries(e))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const suites=['session-service','operation-domain','operation-service','event-journal','event-subscription','result-resource','resource-retention','recovery-classifier','recovery-status'];if(!Array.isArray(x.predecessorSuites)||x.predecessorSuites.length!==9||JSON.stringify(x.predecessorSuites.map(v=>v.suiteId))!==JSON.stringify(suites))throw new Error('suites');const counts=[59,191,104,100,108,136,128,128,96];if(x.predecessorSuites.some((v,i)=>v.caseCount!==counts[i]))throw new Error('suite counts');const ids=Object.keys(e).flatMap(k=>x[k].map(v=>v.caseId));if(ids.length!==96||new Set(ids).size!==96||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('ids');if(x.constants.expectedPredecessorCaseCount!==1050||x.constants.expectedLocalCaseCount!==96||x.constants.expectedTotalCaseCount!==1146||x.constants.mutationCount!==12)throw new Error('constants');"]
```

- timeout `30000 ms`；exit `0`。

#### 7.7.6 source ownership / forbidden substitute Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const ps=['packages/sdk/src/testing/session-operation-resource.ts','packages/sdk/src/testing/item-04-memory/coordinator.ts','packages/sdk/src/testing/item-04-memory/session-operation.ts','packages/sdk/src/testing/item-04-memory/event.ts','packages/sdk/src/testing/item-04-memory/resource.ts'];const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\n');for(const bad of ['Date.now','new Date(','Math.random','randomUUID','setTimeout(','setInterval(','Proxy(','Reflect.','localeCompare','Record<string, unknown>','as unknown as'])if(s.includes(bad))throw new Error(bad);for(const p of ['packages/sdk/src/session/domain/session.ts','packages/sdk/src/session/domain/operation.ts','packages/sdk/src/session/domain/attempt.ts','packages/sdk/src/session/domain/transitions.ts','packages/sdk/src/session/domain/event.ts','packages/sdk/src/session/domain/result-resource.ts'])if(fs.readFileSync(p,'utf8').includes('/testing/'))throw new Error('production testing import '+p);const main=fs.readFileSync(ps[0],'utf8');for(const x of ['createSessionOperationResourceMemory','kind: \"memory\"','securityEvidence: \"none\"','processRestart: false'])if(!main.includes(x))throw new Error(x);"]
```

- timeout `30000 ms`；exit `0`。Static gate只是补充；不能替代behavior tests或TypeScript。

#### 7.7.7 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/testing/session-operation-resource.ts","packages/sdk/src/testing/item-04-memory/coordinator.ts","packages/sdk/src/testing/item-04-memory/session-operation.ts","packages/sdk/src/testing/item-04-memory/event.ts","packages/sdk/src/testing/item-04-memory/resource.ts","packages/sdk/test/fixtures/item-04/memory-parity-v1.json","packages/sdk/test/item-04/memory-parity.test.ts"]
```

- timeout `30000 ms`；exit `0`。

## 8. 失败与恢复

### 8.1 stop conditions

出现以下任一情况立即停止产品写入并回到唯一source owner：

- predecessor未accepted、path/export/SHA与本页不同；
- 需要改变production public/Port Contract、state、error、preimage、transaction或file owner；
- semantic point无法定位一个accepted before/after boundary；
- Memory adapter必须读取raw repository/body/path/secret才能实现；
- consistent recovery window只能用sequential reads拼接；
- exact七文件不够或需要package/Rust/docs改动；
- test只能调用candidate helper生成expected或靠sleep/timer稳定。

不得用local type copy、second ledger、generic JSON store、cast、temporary export或降低fixture counts绕过。

### 8.2 design-unlock DoD

- [ ] `DOD-D01` 32个blockers全部由唯一owner关闭，WO-003～009及ITEM-02 WO-009/010/012 accepted。
- [ ] `DOD-D02` Contract接受第5节byte-exact API/capability/fault/controller/Port binding与第4.6/4.8preimage/error precedence。
- [ ] `DOD-D03` Behavior接受CAS/FIFO/cancel/timeout/crash/reopen/security与第6.5节12 races。
- [ ] `DOD-D04` Plan接受ACT-003及ITEM-02三前置、FX-ITEM-04-018 producer和exact七文件allowlist。
- [ ] `DOD-D05` 九个fixture/source accepted SHA与1050 counts回填；ACT-010 fixture schema/exact96/12mutants评审通过。
- [ ] `DOD-D06` direct argv在真实accepted tree逐项JSON parse；无phantom path/export。
- [ ] `DOD-D07` reviewer确认没有第二state/error/digest/cursor/recovery owner后，才可把设计状态改为`ready`。

### 8.3 execution DoD（仅全部解锁后适用）

- [ ] `DOD-E01` git diff exact七文件，无package/production/Host/Rust/docs/lock漂移。
- [ ] `DOD-E02` testing factory/options/output own keys byte-exact，fresh/deep-frozen/no alias，raw Ports/Map/bytes不可达。
- [ ] `DOD-E03` Memory adapterstype-check实现accepted interfaces；无reducer/codec/preimage/state table复制。
- [ ] `DOD-E04` capability永久honest；resource plaintext process-memory与Session opaque test fact边界明确，零false claim。
- [ ] `DOD-E05` one-shot semantic fault的phase/occurrence/delegate error/receipt loss/inspection全部符合第5.3节，zero auto replay。
- [ ] `DOD-E06` crashAndReopen只重建view；old view/waiter/fence失效，logical state old-or-new且processRestart=false。
- [ ] `DOD-E07` exact1050 predecessor rows + exact96 local rows =1146全部通过；12/12 mutations detected，无skip/todo/only。
- [ ] `DOD-E08` focused/predecessor/ITEM-02 Vitest、ES2024 strict TS、JSON/source/scoped gates全部exit0。

### 8.4 handoff

- 给ACT-011：只交付accepted fixture schema/pins、production Contract和safe parity semantics。ACT-011必须用native codec/storage自己的old/new/durability事实运行同suite，不能引用Memory capability或state digest声称Rust已证明。
- 给ACT-014-A：只交付`createSessionOperationResourceMemory`及第5节public testing types的accepted source。ACT-014-A可从`packages/sdk/src/testing/item-04.ts`机械re-export，不能export四个internal modules/raw Ports/controller internals，也不能改production facade。
- 给starter/consumer：只从明确testing subpath使用；production App必须换成真实Host composition。任何缺失能力从capability truth判断，不用object shape。

## 9. 开工顺序

1. 按第0.2节解锁顺序关闭source/Contract/Behavior/Plan/consumer gap。
2. 重新读取accepted predecessors，回填完整SHA、exact exports、fixture digests和真实paths。
3. reviewer逐项确认第4～7节，不存在第二owner或false Host claim后，才可设`设计状态=ready`。
4. README确认所有真实predecessors accepted并把执行状态设`ready`后，执行者才领取exact七文件。
5. 实现只跑第7.7节direct argv；失败时按第8.1节停止，不改Contract/fixture/allowlist制造通过。
6. review通过后才更新任务状态并handoff ACT-011/014-A；本WO不自行扩展下游。
