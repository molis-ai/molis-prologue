# ITEM-04-session-operation-resource

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-04-003-A](./work-orders/WO-ITEM-04-003-A.md) | `ready` | `done` |
| 2 | [WO-ITEM-04-001](./work-orders/WO-ITEM-04-001.md) | `ready` | `done` |
| 3 | [WO-ITEM-04-001-A](./work-orders/WO-ITEM-04-001-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-04-002-A](./work-orders/WO-ITEM-04-002-A.md) | `ready` | `done` |
| 5 | [WO-ITEM-04-002](./work-orders/WO-ITEM-04-002.md) | `ready` | `done` |
| 6 | [WO-ITEM-04-003](./work-orders/WO-ITEM-04-003.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-04-004](./work-orders/WO-ITEM-04-004.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-04-005](./work-orders/WO-ITEM-04-005.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-04-006](./work-orders/WO-ITEM-04-006.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-04-007](./work-orders/WO-ITEM-04-007.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-04-008](./work-orders/WO-ITEM-04-008.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-04-009](./work-orders/WO-ITEM-04-009.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-04-010](./work-orders/WO-ITEM-04-010.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-04-011](./work-orders/WO-ITEM-04-011.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-04-012-A](./work-orders/WO-ITEM-04-012-A.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-04-012-B](./work-orders/WO-ITEM-04-012-B.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-04-013](./work-orders/WO-ITEM-04-013.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-04-014-A](./work-orders/WO-ITEM-04-014-A.md) | `incomplete` | `blocked` |
| 19 | [WO-ITEM-04-014-B](./work-orders/WO-ITEM-04-014-B.md) | `incomplete` | `blocked` |
| 20 | [WO-ITEM-04-015](./work-orders/WO-ITEM-04-015.md) | `incomplete` | `blocked` |
| 21 | [WO-ITEM-04-016](./work-orders/WO-ITEM-04-016.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-04-002 revision 5 已 `done/accepted`：shared ref/owner、稳定 runtime error、Session effects边界、durable claim 0→1→2、exact-ref get、command fact、24×18/9/8 literal oracle与source-conformance均已闭合。下一条实现链由已accepted Session service供给；WO-003～006继续按各页记录的Domain/aggregate/event前置完成设计修订，不得绕过这些 blocker直接编码。

`WO-ITEM-04-003` 已完成逐任务 source 审计，但仍保持 `incomplete / blocked`：accepted operation-ref前置已闭合，真正缺口是 Operation/Attempt pure Domain API、Attempt ref唯一validator、跨实体 exact-ref revision联动、terminal/reconcile durable fields/error precedence，以及不存在且无producer的 `FX-ITEM-04-002`。这些事实必须先由ITEM-04 Contract/Behavior/Plan与architecture唯一owner接受；不得在ACT-003复制operation-ref grammar、猜第二owner或提前写产品/fixture。

`WO-ITEM-04-004` 也已完成逐任务 source 审计并保持 `incomplete / blocked`：accepted ITEM-02 Atomic/Lease primitive只能原子提交一个logical record，不能自行闭合Operation+Attempt。ACT-004开工前必须先接受WO-003 pure proposal，再由ITEM-04唯一owner冻结single Operation aggregate、command-stage semantic replay、application/repository API、Attempt→Operation定位、lease key/holder/TTL、Clock/error/timeout/retry边界，并把不存在且无producer的 `FX-ITEM-04-003` 改为唯一output。Journal在此Action调用数为0；不得用两个顺序commit、第二command ledger/index或caller raw fence伪装闭环。

`WO-ITEM-04-005` 已完成 canonical event journal 的逐任务 source 审计，仍保持 `incomplete / blocked`：accepted ITEM-02 Journal/Lease没有full-lifetime event idempotency，Atomic与Journal也没有跨-store transaction；current CTR尚未冻结producer business fact+intent→eventual projection边界、stream/generation/sequence-offset、payload registry/wire digest/cursor、error/recovery或ACT-005 writer/page-reader与ACT-006 subscribe拆分。Plan还漏掉不存在的 `FX-ITEM-04-004` producer。关闭这些唯一owner gap且WO-003/004 accepted前，不得用两个顺序write、Memory map/unbounded scan、第二event ledger或consumer-owned sequence伪装闭环。

`WO-ITEM-04-006` 已完成 live canonical event subscription 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-006只拥有durable page reader之上的live delivery、subscriber-local bounded queue、reconnect与cancel，ACT-005仍独占event writer/page reader/cursor/sequence truth。开工前必须先accepted WO-005，并由ITEM-04唯一owner冻结独立subscribe input、lazy iterator/error/capacity语义、payload-byte oracle与cursor-aware wake Port；Memory/production wake adapter也要分别落到ACT-010与ACT-011/composition owner。ITEM-08的1000-event input、ITEM-17/24错误依赖与cursor projection漂移关闭前，不得用timer/busy loop、writer-owned EventEmitter、第二offset ledger或consumer ack反向定义canonical stream。

`WO-ITEM-04-007` 已完成 ResultResource native lifecycle 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-007是真正的Resource domain/application/semantic-store唯一owner，只交付create/get/list/range/regenerate与immutable staging→manifest truth，不拥有Operation terminal、Event、Usage、Artifact/AppData attachment或retention/purge/GC。accepted ITEM-02 SecureContent仅支持≤64KiB write且无read，AtomicStore也不能原子发布chunks/index/manifest/head/command fact；开工前必须先accepted WO-004、Host encrypted resource primitive、Session/Attempt immutable resource fences、durable use relation与closed fixture/Port/API。关闭这些gap前，不得用多个顺序commit、JS blob store、第二manifest owner或consumer repository伪装resource闭环。

`WO-ITEM-04-008` 已完成 retention / key-first purge / orphan-expiry GC 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-008只拥有独立retention control revision、purge ledger、bounded GC与供Session purge组合的窄capability，不修改immutable content manifest，也不复制Operation/Event/Usage/Artifact/AppData/Attachment/Session owner。开工前必须先accepted WO-007，并由唯一source接受separate control revision、atomic reference-close+purging transaction、Host resource authority destroy/inspect/cleanup、internal semantic lease、closed cursor/orphan eligibility/error与`FX-ITEM-04-017`五文件output。关闭这些gap前，不得把content revision当retention CAS、公开raw lease fence、用read-count后顺序delete或复用SecureContent伪装resource purge。

`WO-ITEM-04-009` 已完成 recovery classifier / safe status projection 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-009只拥有pure recovery classification与read-only bounded Runtime/Session status projection，不读raw repositories、不执行resume/retry/reconcile/cleanup，也不复制Operation/Event/ResultResource/Usage/Attachment/GC或App status owner。开工前必须先accepted WO-003～008，并由唯一source接受跨Operation/Event/Resource的consistent read-only observation window、narrow verified Host capability verdict、closed decision/health/reason/status/error/preimage以及`FX-ITEM-04-007/011`唯一producer与224-case independent oracle。关闭这些gap前，不得用sequential store reads、caller manifest digest、subscriber wake、第recovery ledger或startup auto-dispatch伪装安全恢复。

`WO-ITEM-04-010` 已完成 deterministic Memory composition / parity harness 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-010只拥有testing-only factory、能力诚实的Memory semantic adapters、one-shot semantic fault schedule与parity fixture，不复制Session/Operation/Event/Resource/Retention/Recovery state、codec、cursor或error owner。开工前必须先accepted WO-003～009及ITEM-02 MemoryHost/FaultHost/VirtualClock，由ITEM-04接受exact testing API、consistent generation、crash-and-reopen非process边界、`FX-ITEM-04-018`的1050 predecessor + 96 local rows、12-mutation independent oracle，以及七文件唯一allowlist。关闭这些gap前，不得把四类Port塞进单文件、扩写FaultHost、用Map结果声称encryption/durability/process restart，或让Memory成为第二状态机。

`WO-ITEM-04-011` 已完成 native Rust storage codec / transaction adapter 的逐任务 source 审计，仍保持 `incomplete / blocked`：ACT-011只拥有accepted `prologue-storage`内的owner-bound codec、SQLite transaction mapping、encrypted ResultResource、event wake hook、key-first purge与consistent recovery read window，不复制Session/Operation/Event/Resource/Retention/Recovery领域owner或ITEM-02 Host/Keychain/IPC owner。当前仓库尚无Rust workspace，WO-003～009未accepted，ITEM-02也未冻结跨表transaction handle、resource key authority、typed Host commands/bridge与cross-process wake；Plan还漏ACT-003/004/006/009、`lib.rs`/`schema.rs`/retention/recovery modules、`FX-ITEM-04-019`及正确Cargo argv。38项source gap、exact10-file allowlist和859 predecessor + 240 local rows/16-mutation oracle全部关闭前，不得创建crate、改Cargo/lock、顺序双写或以local trait/generic invoke猜第二owner。

`WO-ITEM-04-012-A` 已完成 P0 safe Session directory / archive restore / purge preview与outer purge边界的逐任务 source 审计，仍保持 `incomplete / blocked`：canonical split固定保留A/B且不存在phantom `WO-ITEM-04-012`。accepted Session service只供exact get、archive CAS和Session自身begin/finish purge；directory consistent read/cursor、lastActivity/operationCounts、complete impact、preview expiry回传、dependent purge、outer command/manifest/reconcile与central errors均无accepted source。开工前必须先accepted WO-003～009及native read/ledger capability，再由ITEM-04裁决A是preview-only还是完整outer purge、接受32项gap、第5节exact API/Port/preimage/stage与7-file allowlist，并把`FX-ITEM-04-009`冻结为A的P0-only 192 rows、给B分配不同fixture。关闭前不得deep-import Store/repository、复制Session/Resource ledger、忽略P1 filter、用顺序跨store读取或在unknown effect上自动重放。

`WO-ITEM-04-012-B` 已完成 P1 Session title/tags/favorite mutation与metadata-bound directory filter的逐任务 source 审计，仍保持 `incomplete / blocked`：B不修改A/P0 files且不创建phantom `012`。current Session core/repository/projector无metadata truth，Plan的单Application文件也无法闭合pure normalization、与唯一Session revision共享CAS的core+protected version/head/index+command原子transaction、P1 get/filter cursor、purge cleanup和shared Session idempotency namespace。开工前必须先accepted 012-A与production Host/native metadata capability，再由ITEM-04接受36项gap、第5节exact Domain/Application/Port/preimage/error、6-file allowlist和独立`FX-ITEM-04-020`的200 local + 251 predecessor rows/16-mutation oracle，并把ACT-014-B public test移出B gate。关闭前不得改A/FX-009、建第二Session core/cursor/ledger、存title/tags plaintext、用JS全量filter或Memory-only结果声称production capability。

`WO-ITEM-04-014-A` 已完成 P0 public facade / capability-honest TestKit 的逐任务 source 审计，仍保持 `incomplete / blocked`：A只拥有P0 declaration/facade shape与testing fragment，禁止修改`014-B`或把P1 metadata/replay混入P0。current Runtime没有`runtime.sessions/operations/resultResources` publication/acquisition或stale-facade gate，ACT-003～012-A/016及ITEM-13 opaque source尚未accepted，且现有Session/Operation/ResultResource/error候选存在mixed-priority、generic replay、raw GC lease与Host-intake owner缺口。开工前须关闭39项source gap，接受exact three-property facade、22 method paths、P0 export/error/TestKit/baseline preimage、独立`FX-ITEM-04-021`的144 cases/18-mutation oracle及四文件allowlist；之后再由ITEM-01独立source-binding/API/tarball cut激活public subpath。关闭前不得写barrel/stub/global registry、复制service/state/error owner、导出repository/Port/owner/path/body/lease，或用Memory/TestKit声称真实Host安全与durability。

`WO-ITEM-04-014-B` 已完成 P1 metadata + readonly replay public/TestKit 的逐任务 source 审计，仍保持 `incomplete / blocked`：B只拥有独立P1 declaration/facade与testing fragment，A四文件、P0 object/export/error/testing与literal baseline必须byte-identical。012-B/013/014-A均未accepted，Runtime也没有same ITEM-04 module上的独立P1 projection acquisition、generation/stale gate或partial-source fail-closed truth；Plan尚漏B fixture且VAL-007/008存在source/public circular gate。开工前须关闭32项gap，接受exact `sessionMetadata/sessionReadonlyReplay` two-property direct-service facade、16个type/0个value exports、additive error/preimage/TestKit Contract、独立`FX-ITEM-04-022`的120 local + 536 predecessor cases/18-mutation oracle及四文件allowlist，再由ITEM-01后置做API Report/tarball/clean consumer。关闭前不得修改014-A/012-B/013或package/Rust、建第二Session/journal/runtime、用barrel/wrapper/global registry伪造能力、让P1 unavailable拖垮P0，或把尚无source的`S-10` privacy混入metadata surface。

`WO-ITEM-04-015` 已完成 P2 verified Sync staging → local canonical import 的逐任务 source 审计，仍保持 `incomplete / blocked`：ITEM-26继续独占remote Sync/device/attestation/cursor/conflict/staging，ITEM-04只拥有verified local import use case，landing固定为Host-direct materialize一个content-addressed ResultResource，再conditional append一个deterministic `sync_projection_imported@1` local event；remote sequence/eventId绝不复制。ACT-005/007/008/011与ITEM-26 ACT-001/009尚未accepted，staging closed envelope、local base conditional append/inspect、materializer/inspect、dual-unique durable command与error/recovery均无source。开工前须关闭38项gap，接受exact five-file allowlist、`FX-ITEM-04-012`的192 cases/18-mutation independent oracle及12个direct gates。关闭前产品/fixture/test write allowlist为空；不得联网/repull、读JS正文、blind retry、latest rebase、建第二journal/repository、导出V1 public、修改Rust或让P2阻塞P0/P1。

`WO-ITEM-04-016` 已完成 P0 Host opaque file → ResultResource native batch intake 的逐任务 source 审计，仍保持 `incomplete / blocked`：ITEM-13继续独占OpaqueFileRef issuance、source identity/grant/inspect/native stream，ITEM-04只拥有durable batch command、one-time staging-set orchestration与all-or-zero manifest-set publication；file bytes/path/handle不得进入JS/IPC。ACT-007/008/011、ITEM-13 ACT-009与Rust workspace均未accepted，current source也没有unknown stream inspect、active producer fence、atomic all-claims reserve或manifest-set transaction。开工前须关闭44项gap，接受exact six-file allowlist、`FX-ITEM-04-013`的240 cases/20-mutation independent TS/Rust oracle及16个direct gates，并把execution dependency修正为ACT-016 source先于014-A public binding。关闭前产品/fixture/TS/Rust-test write allowlist为空；不得WebView read/base64、parallel batch stream、逐项publish/补偿purge、unknown自动reopen/blind publish、建第二Resource owner或用fake代替真实Tauri zero-byte/atomicity证明。
