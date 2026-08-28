# WO-ITEM-27-013 M2 AppData single-record production source

> M2 AppData module-local source：组合 accepted collection/record与已accepted的Host SecureContent/Atomic能力，闭合 single-record metadata + secure create/replace、canonical delete、get/query、recovery inspection、owner-proof terminalize与terminal prune；batch、migration、portability、physical purge、package public与global composition继续 unavailable。revision 15实现与correction均已通过fresh scoped A级review，Admin硬前置checkpoint `054da0ec`已满足，现`ready/done/accepted`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-013` / `CTR-ITEM-27-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 设计修订 | `15`（2026-08-28：Admin core export accepted checkpoint硬前置） |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `内部完整、module source` |
| 已完成前置 | `WO-ITEM-27-012` done/accepted；R-F Gate commit `c6c677ed` accepted；Host前置accepted；`WO-ITEM-06-017-A`已`done/accepted`并形成独立checkpoint `054da0ec` |
| 当前设计门 | revision 15 Contract review=`ACCEPT 0/0/0`；fresh scoped A级implementation correction review=`ACCEPT 0/0/0`，Blocker/P1/P2=`0/0/0` |
| 已关闭foreign blocker | `WO-ITEM-02-015-B` production implementation已`done / accepted`，fresh A级implementation review Blocker/P1/P2=`0/0/0`，writer已退出；revision 5产品Contract review同样已`ACCEPT 0/0/0`。Host topology blocker保持关闭；Policy/Approval applicability已由一骏确认并写回ITEM-12/02，现不再是foreign decision blocker |
| 后继 | `WO-ITEM-01-026`；本页accepted后才可集成 |
| 迁移分类 | `适配复用 + 全新生产组装`；vendor copy=`0` |

## 1. 功能与目标

给 M2 Runtime 提供 App-owned typed collection 的唯一 module-local source：attach exact collection definition；metadata create/replace、secure create/replace；get；canonical record delete；有界稳定 query；以及 Atomic header和SecureContent stage/publish的recovery inspection、owner-proof terminalize与terminal prune。所有row都绑定current owner、collection ExactRef与accepted `definitionFingerprint`，不得引入第二个`schemaDigest` identity。

完成后，ITEM-01-026可以只消费`M2AppDataSourceV1`完成global composition，不deep import repository/Host。secure body只以validated input进入Host SecretIngress，成功header/output只含`ExactRef<"secure-content">`；进程内response-loss与重启后的ITEM-27-owned durable tracker lookup都只inspect，不自动产生第二次stage/header/publish。publish已committed但`after_publish` ACK丢失时，source可用fresh owner facts把`publish_call`安全CAS为可prune的`published`，product mutation replay仍为0。

非目标：不实现atomic batch、schema migration、export/import、physical purge、sync、产品UI、任意SQL、public package/global Runtime activation；不修改Host、Function、Session或Operation owner。`delete`只写accepted canonical record tombstone，不把`AppDataSecurePurgeInputV1`伪装成delete，不销毁SecureContent key。

## 2. 必要背景与系统边界

ITEM-27已有accepted `AppDataCollectionRegistryServiceV1`、`AppDataRecordServiceV1`、`AppDataSecureRecordCommitServiceV1`、record codec与Memory/TestKit。WO-ITEM-27-012已把它们收入module-local core/adapters，`CTR-ITEM-27-018`永久属于该accepted topology revision 1；本M2 source使用新`CTR-ITEM-27-019`。accepted secure service当前是唯一 `beginStage → header commit → publish` 编排者，但只返回终态并丢弃三个owner receipts；因此本修订在该factory/dependencies上追加一个缺省关闭的窄observer，而不是让source复制控制流。

`CTR-ITEM-02-030`与`WO-ITEM-02-015-B`的Host Contract及production implementation现均已`done / accepted`；真实Tauri `beginStage/inspectStage/publish/listUnpublished`、独立optional `secure-content-stage@1`、owner recovery types/fingerprints与restart inspection已经fresh A级实现终审`ACCEPT 0/0/0`。foreign Host implementation、Function direct strict与Policy/Approval blocker均已关闭；revision 10只纠正ITEM-27自己的public/composition owner与metadata recovery seam，fresh Contract review已清零Blocker/P1并恢复实现；Memory仍不得冒充production。

### 2.1 已接受并完成实现验收的Host依赖

`CTR-ITEM-02-030`与`WO-ITEM-02-015-B`已由ITEM-02 owner冻结，并通过fresh Host Contract及production implementation review；下列是015-B已经交付、ITEM-27只能逐字消费的accepted设计：

1. 新增**独立optional** `secure-content-stage@1`并绑定四个真实Tauri command；accepted `secure-content@1`旧四command与default16不变。command literal、total/capability-bound计数、Rust protocol fixture、Tauri bridge/ACL均由ITEM-02唯一冻结，ITEM-27不得命名或复制。
2. Tauri四方法输入输出与existing `SecureContentHostPort.beginStage | inspectStage | publish | listUnpublished`逐字段同形；invalid/transport/malformed保持现有Host稳定错误，owner mismatch不泄露存在性；SecretIngress transport copy在边界后zeroize。
3. `packages/sdk/src/host/recovery-inspection.ts`是recovery类型唯一owner，并source-internal export exact `SecureContentStageRecoveryInputV1 | SecureContentStageRecoveryInspectionV1 | SecureContentPublishRecoveryInputV1 | SecureContentPublishRecoveryInspectionV1`。ITEM-27只允许：

```ts
import type {
  MutationRecoveryInspectionPort,
  SecureContentPublishRecoveryInputV1,
  SecureContentPublishRecoveryInspectionV1,
  SecureContentStageRecoveryInputV1,
  SecureContentStageRecoveryInspectionV1,
} from "../../host/recovery-inspection.js";
import {
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../../host/recovery-inspection.js";
```

4. exact shape、canonical tag/preimage、owner-safe outcome与wire own-key只由`CTR-ITEM-02-030`冻结：stage safe input为`schemaVersion,owner,aadDigest,contentDigest,idempotencyKey,inputFingerprint`；publish safe input为`schemaVersion,owner,ref,expectedRevision,idempotencyKey,inputFingerprint`；两个inspection同为`absent|committed|conflict|unknown`，stage committed另含`unpublished|active|destroyed`。ITEM-27必须调用owner两helper生成fingerprint，不得复制byte算法，也不得重定义`not_staged|staged|not_published|published`第二union。
5. 两个inspection必须read-only；MemoryHost、FaultHost、Tauri、restart和response-loss conformance共用同一closed union，Tauri positive必须真实IPC与existing DB reopen，不以Memory或stub通过。

Host Contract与implementation当前均已满足。ITEM-27只核对上述five exact exported type names（`MutationRecoveryInspectionPort` + four recovery DTO）与两个helper的shape和`CTR-ITEM-02-030`逐字一致；revision 5产品Contract review与015-B implementation acceptance已经关闭Host blocker，05-022也已accepted并把direct strict降为0。Policy/Approval decision及revision 9 owner amendment继续有效；candidate实现暴露的两个ITEM-27 owner缺口已由revision 10最小纠偏，fresh A级Contract review=`ACCEPT 0/0/2`且两个P2已关闭。不得把Host type抄回本页或`CTR-ITEM-27-019`。

## 3. 架构位置与调用链

```text
M2 AppData module-local source
→ M2AppDataSourceV1 closed DTO dispatch
→ collection registry / metadata record service / secure record commit service
→ AppData Domain validation + definitionFingerprint binding
→ SecureContent stage（secure create/replace only）
→ AtomicStore record-header CAS
→ SecureContent publish
→ AppData receipt / stable one-window query page

recovery lookup
→ ITEM-27 Atomic recovery tracker load
→ Atomic inspectAtomicCommit
→ ITEM-02 inspectSecureStage / inspectSecurePublish
→ committed | not_committed | APP_DATA_RECONCILIATION_REQUIRED

owner-proof terminalization
→ load current publish_call + current collection definition
→ fresh accepted stage / Atomic / publish owner inspections
→ verify exact owner/ref/revision/fingerprint/header relation
→ one tracker CAS to published + terminalProofFingerprint
→ explicit terminal prune；product mutation replay=0
```

AppData仍是collection/record唯一write owner。Host是Atomic、SecureContent、Clock与secret最终owner。source只组合accepted use case/Port，不创建第二repository、Operation或event，不把Memory adapter装进production source。single-record CAS无需Lease，`Lease=N/A`。Policy/Approval applicability逐字服从ITEM-12/02的2026-08-28 amendment：对internal Atomic/SecureContent persistence而言，额外Effect、Policy evaluation、ApprovalRequest与PolicyReceipt均为N/A/0；若调用来自需要授权的Agent、Tool或其他领域命令，唯一授权链必须由外层owner在进入AppData前完成并覆盖整个命令，ITEM-27不能补签、绕过或伪造authority。直接App-owned且产品Contract不要求审批的CRUD不会仅因storage primitive新增审批。上述解释不弱化owner identity、Host capability/ACL、closed input、CAS/idempotency、secret与recovery检查。

## 4. 技术逻辑

### 4.1 Exact source DTO与dispatch

类型逐字以`CTR-ITEM-27-019`为准：

- source factory消费closed `M2AppDataSecureAvailabilityV1`。`state="ready"`允许secure use case；`state="known_not_dispatched"`只能携带`RUNTIME_NOT_READY|HOST_COMMAND_MISSING|HOST_CAPABILITY_MISSING|SECURE_CONTENT_UNAVAILABLE|CLOCK_UNSAFE`，由validated lifecycle/Host manifest truth派生。该union刻意不含`HOST_TRANSPORT_UNAVAILABLE`，也不能从raw exception反推。
- `M2AppDataSecureRecoveryInspectionPortV1=Readonly<Pick<MutationRecoveryInspectionPort,"inspectSecureStage"|"inspectSecurePublish">>`，逐字继承ITEM-02 method签名，不复制四个Host type、union或fingerprint算法。`createM2AppDataSourceV1(input: M2AppDataSourceDepsV1)` required own-key恰好`owner,runtimeInstanceId,store,clock,attachments,secureContent,secureRecoveryInspection,secureAvailability`，optional own-key恰好`fence`。factory第一步closed validate/capture dependencies：root extra/symbol/inherited/accessor/missing/explicit-undefined/malformed，或projection不是frozen exact two-key own data-function object，均同步抛safe`RUNTIME_OPTIONS_INVALID`；collection/service/tracker construction、tracker load/CAS、secure/Atomic recovery inspection及stage/header/publish mutation全0。valid projection的own strings恰好`inspectSecureStage,inspectSecurePublish`、own symbols=0、`Object.isFrozen=true`，两个descriptor均enumerable/non-writable/non-configurable；factory读取一次、bind到该projection并fresh-freeze captured copy，后续不重读caller object。factory再用相同owner/store依次构造accepted collection registry、record service、ITEM-27 tracker与注入tracker observer的secure service；metadata observer不是factory dependency，而由source为每次create/update/delete调用建立独立capture cell并作为optional第二参数传给record service。不接受full six-method companion、预建service/tracker、repository或persistence callback。
- `attachCollection(AppDataCollectionRegisterInputV1)`只调registry `register`，输出`AppDataCollectionApplicationSnapshotV1`。definition由registry closed decode并重算`definitionFingerprint`；source不接受`schemaDigest`。
- `create(M2AppDataCreateInputV1)`按`mode`分发：metadata arm只调`AppDataRecordServiceV1.create(command, callScopedObserver)`；secure arm只调`AppDataSecureRecordCommitServiceV1.create`。mode与current collection dataClass不匹配在首个effect前`APP_DATA_RECORD_INVALID`。
- `replace(M2AppDataReplaceInputV1)`：metadata arm只调`AppDataRecordServiceV1.update(command, callScopedObserver)`；secure arm只调`AppDataSecureRecordCommitServiceV1.replace`。
- `get(ExactRef<"app-data-record">)`复用accepted record get；quarantined不返回typed value。
- `delete(M2AppDataDeleteInputV1)`只在metadata collection复用`AppDataRecordServiceV1.delete(command, callScopedObserver)`的canonical tombstone；secure/mixed collection在effect前`APP_DATA_RECORD_INVALID`。secure destroy/physical purge out of scope；source不得串联`secureRecords.purge`后再delete。
- `query(M2AppDataQueryInputV1)`复用`AppDataRecordListInputV1` / `AppDataRecordFilterV1`与accepted单raw-page cursor。输出只含live/tombstone envelope；quarantined row丢弃；不跨页填满、不解析任意predicate、不取secure plaintext。
- mutation在首个effect前冻结recovery preimage。metadata/delete由record service唯一reducer/commit owner从随后实际提交的同一prepared pair构造`expectedEnvelope + commandFingerprint + AtomicCommitRecoveryInput`，call-scoped observer ACK后才允许一次`store.commit`；source不得读取Store、重跑reducer或重算preimage。unknown outcome返回`M2AppDataRecoveryRequestV1{source:"inline"}`；success与明确not-committed conflict丢弃capture并返回`recovery.absent`。secure mutation的phase只能由secure service observer推进：`before_stage`冻结`phase="stage" + SecureContentStageRecoveryInputV1`，`after_stage_before_header`升级为`phase="header_or_publish" + expectedEnvelope + commandFingerprint + AtomicCommitRecoveryInput + SecureContentPublishRecoveryInputV1`，`after_header_before_publish`保持同一header recovery input，`after_publish`把它标为terminal published且不提前删除。secure reconciliation只返回`{source:"tracker",key}`，不得把caller DTO当持久化权威。success返回`M2AppDataMutationResultV1.status="ok"`；ordinary error必须`recovery.absent`；只有`APP_DATA_RECONCILIATION_REQUIRED`必须`recovery.present`且不含plaintext。
- `inspectRecovery(M2AppDataRecoveryRequestV1)`先closed decode。`source="inline"`只接受metadata/delete recovery并核对`definitionFingerprint`、expected envelope与`atomic.owner/kind/id/idempotencyKey/valueDigest/inputFingerprint` binding；`source="tracker"`只接受`M2AppDataRecoveryKeyV1`并由ITEM-27 tracker load owner checkpoint，caller不能输入secure recovery body。然后按phase调用同一store的`ATOMIC_COMMIT_RECOVERY_INSPECTION`；secure arm只调用factory captured `secureRecoveryInspection.inspectSecureStage|inspectSecurePublish`。ordinary `SecureContentHostPort.inspectStage`不得替代/fallback，因为它不验证mutation idempotency/input fingerprint。Atomic `committed`只有在ref/valueDigest/inputFingerprint逐字段匹配冻结preimage时才可用expected envelope + command fingerprint重建原receipt。任一`conflict|unknown`统一`APP_DATA_RECONCILIATION_REQUIRED`，不得自动stage/commit/publish。
- `terminalizeRecovery(M2AppDataRecoveryTerminalizeInputV1)`只接受closed`{schemaVersion:1,key}`。source重新load current tracker与current collection definition，以captured `inspectSecureStage`、同一store Atomic recovery inspection、captured `inspectSecurePublish`执行fresh owner inspections；`secureContent.inspectStage`调用数必须为0，caller已有inspection、receipt、tracker ref或citation也不能作为authority。只有loaded state=`publish_call`且全部owner proof binding合法时，source才向private tracker提交loaded ref + internally constructed proof并CAS到`published`；secure/header mutation replay=`0`。already-published同proof幂等返回terminal receipt；conflict/unknown/incomplete proof、stale CAS或不同proof保持reconciliation。
- `pruneRecovery(M2AppDataRecoveryPruneInputV1)`只转调同一tracker；source必须重新load matching expected ref，并验证state=`published`、stored`terminalProofFingerprint`与terminal recovery fingerprint。caller已durably接纳mutation success或terminalize receipt只是调用时机；`inspectRecovery.state="committed"`、inspection/ref/citation本身不能授权prune，`publish_call`必须先terminalize。其他source method不得隐式prune。

### 4.2 Metadata record commit lifecycle observer seam

accepted `packages/sdk/src/app-data/adapters/app-data-service.ts`新增source-internal canonical type，并从tracker-port删除旧声明，不保留结构副本或alias shim：

```ts
type M2AppDataInlineRecoveryV1 = Readonly<{
  schemaVersion: 1;
  operation: "metadata_create" | "metadata_replace" | "delete";
  definitionFingerprint: AppDataDigest;
  expectedEnvelope: AppDataRecordEnvelopeV1;
  commandFingerprint: AppDataDigest;
  atomic: AtomicCommitRecoveryInput;
}>;

interface AppDataRecordCommitLifecycleObserverV1 {
  observe(event: M2AppDataInlineRecoveryV1): Promise<void>;
}
```

`AppDataRecordServiceV1.create/update/delete`各增加optional第二参数`observer?: AppDataRecordCommitLifecycleObserverV1`；既有单参数caller、结果和错误保持逐字兼容。每次调用的唯一控制顺序固定为：完整closed decode、current collection/fence/schema/load与唯一Domain reducer成功；一次创建frozen `{commit,recovery}`；构造exact六键frozen event；串行`await observer?.observe(event)`；observer ACK后仅调用一次`store.commit(prepared.commit)`。`event.atomic`必须是同一prepared pair的recovery，`event.expectedEnvelope===commit.value`，owner/kind/id/expectedRevision/idempotencyKey/inputFingerprint/codecId/codecVersion/valueDigest逐字段一致。

M2 source每次metadata create/replace/delete建立独立lexical capture cell和capture-only observer，不维护global Map、idempotency ledger或持久化记录。同key并发也不得覆盖或串错capture；Atomic Store仍唯一裁决CAS/idempotency。success或明确not-committed的`REVISION_CONFLICT|IDEMPOTENCY_CONFLICT`清空cell并返回`recovery.absent`；commit前observer reject/throw必须`store.commit=0`，production observer先capture、无I/O，source返回reconciliation + captured inline request；store commit的transport/timeout/raw/response-loss等unknown使用当前调用capture返回reconciliation，自动重放0。observer absent时callback=0且accepted service行为不变。

### 4.3 Secure service lifecycle observer seam

`packages/sdk/src/app-data/adapters/secure-record-commit-service.ts`必须source-internal导出`AppDataSecureCommitRecoveryInputV1`、`AppDataSecureCommitLifecycleEventV1`与：

```ts
interface AppDataSecureCommitLifecycleObserverV1 {
  observe(event: AppDataSecureCommitLifecycleEventV1): Promise<void>;
}

interface AppDataSecureRecordCommitDepsV1 {
  // accepted fields unchanged
  readonly recoveryObserver?: AppDataSecureCommitLifecycleObserverV1;
}
```

event是closed、fresh-frozen、body-free union，四臂及调用点恰好为：

1. `boundary="before_stage"`：完整validation、collection/dataClass/body/fence通过且owner helper已生成`secureStage` safe input后，必须await observer成功，再调用`beginStage`；event只含`schemaVersion, boundary, recovery(phase="stage")`。
2. `boundary="after_stage_before_header"`：ITEM-02已closed-validate stage receipt，service已用该exact ref完成reducer，并从同一个prepared `StoreCommit`生成`AtomicCommitRecoveryInput`、从同一ref生成publish input后，必须await observer成功，再调用`store.commit`；event另含`stageReceipt: Awaited<ReturnType<SecureContentHostPort["beginStage"]>>`。
3. `boundary="after_header_before_publish"`：service已closed-check `StoreCommitReceipt`与prepared Atomic input的ref/revision/valueDigest/inputFingerprint relation后，必须await observer成功，再调用`publish`；event另含同一`stageReceipt`和`atomicReceipt: StoreCommitReceipt`。
4. `boundary="after_publish"`：ITEM-02已closed-validate publish receipt并核对其ref/revision与publish input后调用；event另含`publishReceipt: Awaited<ReturnType<SecureContentHostPort["publish"]>>`。observer成功ACK代表ITEM-27 tracker已durably推进为terminal published并保留同一header recovery input，随后service才返回accepted success receipt；不得在response交付前删除checkpoint。

M2 source使用同一个ITEM-27 production tracker instance作为observer注入上述factory；source随后仍只调用service的`create/replace`，不得直接调用`beginStage | store.commit | publish`，不得复制其if/try/catch顺序。`purge`不触发observer。非M2现有factory caller省略`recoveryObserver`时，callback count=`0`，既有create/replace/purge顺序、return/error shape与call count逐字不变。

observer严格串行await，不能parallel/fire-and-forget；callback的raw exception/cause不得进入safe output。service必须保留并验证stage/Atomic/publish owner receipt供event与恢复关系使用，但public `AppDataSecureRecordCommitServiceV1.create/replace/purge`签名及success receipt不变。

### 4.4 ITEM-27-owned durable recovery tracker

tracker是ITEM-27 adapter-local coordination Port，不进入module core或package public，避免core反向依赖Host types。exact files为：

```text
packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts
packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts
```

Port签名逐字以`CTR-ITEM-27-019`为准：`observe(event)`实现service observer；`load(key)`在restart按operation+idempotency key取snapshot；private `terminalize({schemaVersion,key,expectedRef,ownerProof})`只接受source根据fresh owner facts构造的proof并做`publish_call→published` CAS；`prune(input)`只在source已验证terminal record后以expected tracker ref做CAS tombstone。production factory `createAtomicM2AppDataRecoveryTrackerV1({owner,store})`只接受current AppData owner与同一`RecoveryInspectableAtomicStore`，由已先验证/capture secure recovery projection的`createM2AppDataSourceV1`构造一次，并同时用于observer injection、`inspectRecovery` load、`terminalizeRecovery`与`pruneRecovery`；不允许01-026传入自建tracker/repository。01-026只从accepted ITEM-02 Host companion bind并freeze exact two-key projection注入source，不成为recovery method/type/union producer或owner。

唯一Atomic topology：

- kind=`app-data-secure-commit-recovery`，codecId=`prologue.app-data.secure-commit-recovery.v1`，codecVersion=`1`；Store owner固定为source factory注入的AppData `OwnerScope`。owner只以ITEM-02 safe recovery input内closed field参与持久化/binding，不另设record owner field，也不进source output/error/log。
- `M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1={maxDepth:96,maxNodes:200000,maxObjectProperties:20000,maxArrayItems:20000,maxStringUtf8Bytes:262144,maxCanonicalBytes:1048576}`；`RECOVERY_CANONICAL_BYTES(value)=encodeCanonicalJsonValueV1({schemaVersion:1,value,limits:M2_APP_DATA_RECOVERY_ENCODING_LIMITS_V1}).bytes`。该上限容纳accepted 512KiB envelope与recovery binding开销；encoding invalid在首个effect前=`APP_DATA_RECORD_INVALID`，读取已存record时=`APP_DATA_RECONCILIATION_REQUIRED`。
- key own-key=`schemaVersion,operation,idempotencyKey`。`recordId=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-id-v1\0") || RECOVERY_CANONICAL_BYTES(key)).slice("sha256:".length)`，因此是lowercase 64 hex；ref固定`ExactRef<"app-data-secure-commit-recovery">`。
- nonterminal record own-key=`schemaVersion,key,state,bindingFingerprint,recovery,recoveryFingerprint`；terminal published record own-key=`schemaVersion,key,state,bindingFingerprint,recovery,terminalProofFingerprint,recoveryFingerprint`；state闭集=`stage_call|header_call|publish_call|published`。`stage_call`只配`recovery.phase="stage"`，后三态只配`phase="header_or_publish"`。`bindingFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-binding-v1\0") || RECOVERY_CANONICAL_BYTES({key,definitionFingerprint,recoveryOwner,recoveryStageInputFingerprint}))`，其中owner来自factory current owner，stage fingerprint始终取同一operation最早`secureStage.inputFingerprint`。nonterminal `recoveryFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-record-v1\0") || RECOVERY_CANONICAL_BYTES({schemaVersion:1,key,state,bindingFingerprint,recovery}))`；terminal preimage在recovery后追加terminalProofFingerprint。`terminalProofFingerprint=sha256Digest(UTF8("prologue-app-data-secure-commit-terminal-proof-v1\0") || RECOVERY_CANONICAL_BYTES(ownerProof))`；ownerProof exact own-key/order以CTR type block为准，不能由caller提供。不得重算ITEM-02 stage/publish fingerprint。
- `before_stage | after_stage_before_header | after_header_before_publish | after_publish`分别单调推进`stage_call | header_call | publish_call | published`。absent→stage使用expectedRevision=0；之后用current tracker ref revision CAS。transition idempotency key=`sha256Digest(UTF8("prologue-app-data-secure-commit-recovery-transition-v1\0") || RECOVERY_CANONICAL_BYTES({recordId,expectedRevision,targetState,recoveryFingerprint}))`，再由Kernel `computeAtomicCommitFingerprint`唯一生成Store inputFingerprint。
- 同state+同recoveryFingerprint为idempotent ACK；current state高于target且bindingFingerprint相同为晚到低态no-op ACK。前进只能相邻`stage_call→header_call→publish_call→published`，且operation/definitionFingerprint/secureStage input逐字段相同，然后CAS一次。CAS conflict后只re-read一次：current同binding且state≥target、terminal proof（若适用）相同才adopt；same key但bindingFingerprint不同=`IDEMPOTENCY_CONFLICT`；published proof不同、malformed、回退、跳phase或仍无法分类=`APP_DATA_RECONCILIATION_REQUIRED`。checkpoint commit transport/timeout/raw response-loss必须用同一个frozen`AtomicCommitRecoveryInput`调用`store[ATOMIC_COMMIT_RECOVERY_INSPECTION]`：exact committed receipt且current terminal proof匹配才adopt并resolve；absent/conflict/inspection unknown返回typed reconciliation与该key，commit retry=0。已有较早ACK时load保持最近checkpoint；`before_stage`尚无ACK时load absent也保持reconciliation，不能ordinary unavailable。不同key可并行，同key由tracker queue串行。
- `load`只读get；absent=`presence:"absent"`，present返回fresh frozen snapshot+exact tracker ref。codec/own-key/bindingFingerprint/recoveryFingerprint/phase relation/terminalProofFingerprint不合法=`APP_DATA_RECONCILIATION_REQUIRED`，不猜测或修复。secure lookup只在durable ACK后签发，因此`inspectRecovery` load absent表示stale/pruned/corrupt lookup，只能reconciliation，不得误报`not_committed`。
- `terminalizeRecovery` input own-key=`schemaVersion,key`；source不接收inspection/ref/citation/proof。source load必须为`publish_call`，再fresh读取current definition并严格按captured `inspectSecureStage`→same-store Atomic recovery inspection→captured `inspectSecurePublish`读取owner facts；`secureContent.inspectStage`调用数=0。三者必须committed，且owner/operation/idempotency、loaded tracker ref/binding/recovery fingerprint、definition/current definition/expected envelope、stage/publish各自input fingerprint、stage state=`active`、exact secure ref/revision、publish expectedRevision、Atomic ref/previousRevision/revision/valueDigest/inputFingerprint与command fingerprint全部匹配。source据此内部构造`M2AppDataOwnerCommittedProofV1`；`trackerRef`仅作CAS fence binding。tracker `terminalize`只可CAS一次到带`terminalProofFingerprint`的published；same proof response-loss/restart通过同一frozen tracker Atomic recovery inspection或一次re-read adopt，product mutation replay=0。owner absent/conflict/unknown、incomplete/mismatched proof、stale ref或different proof都reconciliation且不CAS。并发同proof一个winner，其余adopt；already-published same proof幂等返回同terminal receipt。
- `prune`只接受source已fresh load并验证state=`published`、matching expected ref/key、stored terminalProofFingerprint/recoveryFingerprint后提交的独立prune idempotency key，commit(null) CAS；`publish_call`或仅有committed inspection/ref/citation不能prune。首次调用冻结由key/expectedRef/idempotencyKey/kind/tombstone唯一生成的Atomic input；response-loss以同一input inspection确认committed/absent/conflict。restart/replay若load已absent，只能从相同closed prune input重建并read-only inspect：exact committed返回原safe receipt，absent/conflict/inspection failure为reconciliation，commit replay=0。same prune replay返回原safe receipt；closed-valid published的stale ref=`APP_DATA_REVISION_CONFLICT`；nonterminal/proof invalid=`APP_DATA_RECONCILIATION_REQUIRED`。terminal checkpoint在caller显式prune前跨restart保留。

该kind只拥有recovery coordination record，不写`app-data-record` header、不存SecureContent body、不成为第二AppData record owner或Host ledger。01-026只调用ITEM-27完成的source factory并绑定global facade，不拥有tracker Port、schema、codec、kind、CAS或persistence。

### 4.5 Phase-aware error mapping

只有factory的closed `secureAvailability.state="known_not_dispatched"`且service、observer/tracker write、stage/header/publish均0时，其`RUNTIME_NOT_READY | HOST_COMMAND_MISSING | HOST_CAPABILITY_MISSING | SECURE_CONTENT_UNAVAILABLE | CLOCK_UNSAFE`才映`APP_DATA_SECURE_CONTENT_UNAVAILABLE + recovery.absent`。proof来自已validated lifecycle/Host manifest truth，不发起Host/effect调用；`HOST_TRANSPORT_UNAVAILABLE`不在该union中，不能只凭异常字面ordinary mapping。

任一observer ACK后，durable tracker state即证明进入对应effect call window：`stage_call`→beginStage，`header_call`→Atomic header，`publish_call`→publish，`published`→terminal response window。此后同一调用的`HOST_TRANSPORT_UNAVAILABLE`、timeout/abort-with-unknown-disposition、raw throw、malformed/`HOST_RESPONSE_INVALID`或任何无法证明not-dispatched的错误，一律映现有`APP_DATA_RECONCILIATION_REQUIRED`，携带最近ACK的recovery lookup；自动retry/stage/commit/publish=`0`。即便底层错误字面是command/capability/unavailable，只要发生在durable call window也按configuration drift/unknown处理为reconciliation，不得降级ordinary unavailable。

deterministic known failure保持owner语义：Atomic `REVISION_CONFLICT`且receipt明确not committed仍=`APP_DATA_REVISION_CONFLICT`；tracker `IDEMPOTENCY_CONFLICT`在stage effect前原样返回。若错误不能证明该deterministic outcome，则仍reconciliation。`CLOCK_UNSAFE`在stage前preflight可ordinary unavailable；stage已ACK或stage effect后才出现则reconciliation。

FaultHost必须分别证明stage/header/publish三组`before_commit_transport`与`after_commit_response_loss`：两者初始结果都为reconciliation，区别只由restart owner inspection得到absent或committed；另有`known_not_dispatched`证明preflight error、tracker/stage/header/publish mutation均0。raw unknown与timeout逐个覆盖，不根据exception class猜测未派发。

### 4.6 Recovery adoption与different-tag digest

ITEM-02的stage与publish canonical fingerprint tag/preimage不同，因此两个receipt digest可以且通常应不同。stage receipt digest只由ITEM-02对stage input fingerprint验证，publish receipt digest只由ITEM-02对publish input fingerprint验证；ITEM-27信任这两个closed-validated owner receipt，**禁止**比较两digest相等或用一个tag重算另一个。

header-or-publish adoption只比较共同绑定字段：stage inspection receipt、`securePublish.ref`、publish inspection receipt与`expectedEnvelope.secureBody.ref`的exact `kind/id/revision`，且`securePublish.expectedRevision===securePublish.ref.revision`；`recovery.definitionFingerprint===expectedEnvelope.definitionFingerprint===current collection definitionFingerprint`；`atomic.kind===APP_DATA_RECORD_KIND`、`atomic.id===expectedEnvelope.ref.id`、`atomic.expectedRevision+1===expectedEnvelope.ref.revision`；Atomic receipt的ref/previousRevision/revision/valueDigest/inputFingerprint分别匹配expected envelope与frozen Atomic input。owner、operation与idempotency key也必须同一binding。无需、也不得新增Host relation proof/command。fixture必须包含stage/publish digest刻意不同但上述relation完全一致并成功adopt的正例。

### 4.7 Error precedence

1. source factory root或`secureRecoveryInspection` missing/extra/inherited/accessor/explicit-undefined/malformed/non-frozen/proxy-throw → 同步safe `RUNTIME_OPTIONS_INVALID`，不映射AppData result；tracker/inspection/CAS/product mutation=0。
2. factory成功后的operation root/arm extra、symbol、inherited、accessor、wrong schemaVersion/mode → `APP_DATA_RECORD_INVALID`，effect=0。
3. collection definition invalid、missing、attachment missing、incompatible依次保持owner service的`APP_DATA_COLLECTION_INVALID | APP_DATA_COLLECTION_NOT_FOUND | APP_DATA_ATTACHMENT_MISSING | APP_DATA_COLLECTION_INCOMPATIBLE`。
4. record invalid/missing/quarantined/stale/schema-behind保持`APP_DATA_RECORD_INVALID | APP_DATA_RECORD_NOT_FOUND | APP_DATA_RECORD_QUARANTINED | APP_DATA_REVISION_CONFLICT | APP_DATA_MIGRATION_REQUIRED`。
5. idempotency/cursor分别`IDEMPOTENCY_CONFLICT | APP_DATA_CURSOR_INVALID`。
6. closed availability proof的`known_not_dispatched` `RUNTIME_NOT_READY | HOST_COMMAND_MISSING | HOST_CAPABILITY_MISSING | SECURE_CONTENT_UNAVAILABLE | CLOCK_UNSAFE`才映`APP_DATA_SECURE_CONTENT_UNAVAILABLE`；service/observer/tracker/stage/header/publish调用均0。`HOST_TRANSPORT_UNAVAILABLE`不在proof union中。
7. durable `stage_call|header_call|publish_call|published` window后的transport/timeout/raw unknown/`HOST_RESPONSE_INVALID`，以及`RUNTIME_IDENTITY_REJECTED | AAD_MISMATCH | KEY_NOT_FOUND | STORAGE_CORRUPT`、secure publish revision mismatch或recovery `conflict | unknown`只映射`APP_DATA_RECONCILIATION_REQUIRED`并返回recovery lookup；Atomic header `REVISION_CONFLICT`只有明确not committed才保持`APP_DATA_REVISION_CONFLICT`。Host effect返回的`RUNTIME_OPTIONS_INVALID`不能冒充factory dependency validation，仍按phase facts处理。
8. error只保留`AppDataApplicationError`既有safe context；raw Host code/cause、body、schema value、owner、key、SQL、path禁止出现。

### 4.8 Public/composition owner boundary

013只交付source-internal `createM2AppDataSourceV1/M2AppDataSourceV1`，不交付module-local或package public facade。candidate `packages/sdk/src/app-data/public/m2-app-data-runtime.ts`必须删除；不得改成type-only/dynamic import、core re-export adapter shim、scanner exemption、改目录名或让public factory继续接收`M2AppDataSourceDepsV1`、Store、Host companion、owner或tracker。

`WO-ITEM-01-026`继续是唯一production composition、public facade factory、Runtime property与package activation owner：它只在`src/composition/`用trusted dependencies构造accepted source，再投影已组装九方法。01-026冻结public类型时必须原子迁移canonical DTO/interface declaration或直接消费同一canonical owner，不复制九方法DTO，不把tracker/Host companion变成public input。013阶段`app-data/public`目录保持不存在，clean installed package继续stable unavailable。

### 4.9 Revision 13 complete fixture truth、terminalize oracle与typed fault seam

Revision 13完整保留revision 12已accepted且实跑green的12-row、closed decoder、terminalize与REC-07规则，不改变production Port、DTO、tracker state machine或owner control flow，只把`FX-ITEM-27-M2-RECOVERY-V1`与真实runner校准到以下唯一规则：

1. `restart=false`时`inspection="not_run"`，runner不得为匹配fixture偷跑`inspectRecovery`；测试仅为读取最终tracker state的probe load不计入`trackerLoadCalls`。
2. `trackerCasCalls`统计全部tracker commit attempts，包括失败attempt、terminalize CAS与prune CAS；`atomicRecoveryInspectionCalls`同时统计checkpoint unknown-outcome inspection与AppData header owner inspection。
3. `OBS-05～08`必须通过真实`source.create`，不得direct service后在catch中人工归一化；observer boundaries由测试Store wrapper按tracker transition target state trace并exact比较，禁止prefix或empty静默通过。
4. JSON先以`unknown`读取，必须由同文件唯一runtime decoder closed validate后才生成typed fixture：root/case/scenario/expected own enumerable data-key闭集、dense arrays、exact 39 caseId set与unique、全部enum/boolean、boundary order/成员、non-negative safe-integer counters均逐项验证；拒绝extra/missing/symbol/accessor/inherited/sparse/unknown enum。禁止`JSON.parse(...) as Fixture`或unknown double-cast自证。`recoveryPhase/trackerState`对39个fixture rows逐案无条件比较。literal fixture仍恰好39 cases；Vitest该文件恰好41 tests来自1个root closed-shape test + 39 rows + 1个ITEM-02 fingerprint tag test，不得把41误写为fixture case数或新增测试凑门。
5. revision 12的12个纠偏row exact保持：OBS-05=`absent/absent, TL/TC/SI/AI=1/1/0/1, inspection=not_run`；OBS-06=`stage/stage_call,2/2/0/1,not_run`；OBS-07=`header_or_publish/header_call,3/3/0/1,not_run`；OBS-08=`header_or_publish/publish_call,4/4/0/1,not_run`；CRASH-01=`stage/stage_call,2/1/1/0,not_committed`；CRASH-02=`header_or_publish/header_call,3/2/1/1,not_committed`；CRASH-03=`header_or_publish/publish_call,4/3/2/1,reconciliation_required`；CRASH-04=`header_or_publish/publish_call,4/3/2/1,committed`；CRASH-05=`published/published,5/4/2/1,committed`；REC-05=`published/pruned,9/6/4/3,committed`；REC-06=`header_or_publish/publish_call,5/3/4/2,reconciliation_required`；REC-07保持同REC-06 counters/outcome。各row的boundaries只能到真实已ACK/attempted边界：CRASH-01=`[before_stage]`，CRASH-02=`[before_stage,after_stage_before_header]`，CRASH-03/04与REC-06/07=`[before_stage,after_stage_before_header,after_header_before_publish]`；CRASH-05/REC-05保留四边界。其他call fields逐字保持fixture现值。
6. revision 13另授权且只授权14项：OBS-10的`recoveryPhase`从`absent`纠正为durable preseed对应的`stage`，`trackerState=stage_call`不变；REC-01与MAP-01/02/07 boundaries精确为`[before_stage]`；REC-02与MAP-03/04/08精确为`[before_stage,after_stage_before_header]`；REC-03/04与MAP-05/06/09精确为`[before_stage,after_stage_before_header,after_header_before_publish]`。这些fault发生后后继observer永不执行；其余expected字段逐字保持revision 12 fixture现值。
7. `terminalizeCalls`统计invocation，不统计success：调用前递增；REC-05/06/07分别固定为`1/1/1`。runner另记录`terminalizeResultCode`，无调用=`not_run`，REC-05=`OK`，REC-06/07=`APP_DATA_RECONCILIATION_REQUIRED`；直接断言该结果，不能把任意失败都折叠为调用数0。此result oracle由scenario字段`terminalize/prune/faultAt/faultWindow`闭合，不按`caseId`分派，也不向production DTO加字段。
8. REC-07不新增或弱化production type。test companion先调用真实Memory recovery owner取得合法frozen`kind="committed"` publish inspection，再返回仍符合`SecureContentPublishRecoveryInspectionV1`的fresh-frozen receipt，只把`receipt.ref`替换为另一合法`ExactRef<"secure-content">`。选择条件只用现有scenario组合`terminalize=true && prune=false && faultAt="publish" && faultWindow="after_commit_response_loss"`，不得按`caseId`分派；该合法relation drift必须在`sameRef(receipt.ref,recovery.securePublish.ref)`门进入reconciliation，terminalize CAS=0。

### 4.10 Revision 14 implementation-review correction

Revision 14完整保留revision 10～13的产品、owner、tracker状态机、39-row fixture truth及现有allowlist，只关闭fresh implementation review `REJECT 0/4/0`：

1. **secure service唯一实例与direct tracker injection。** factory按既有顺序构造registry、record service、唯一tracker后，必须恰调用一次`createAppDataSecureRecordCommitService`并把该tracker本身作为`recoveryObserver`直接注入；`secureMutation`只复用这一实例调用`create/replace`。禁止service factory closure、per-mutation service重建、tee/wrapper observer或第二attempted/acknowledged状态机。source可从已closed-valid secure command的`operation + idempotencyKey`确定同一`M2AppDataRecoveryKeyV1`用于observer throw后的safe tracker lookup，但该key不替代durable tracker/owner inspection且不得携带body。topology test必须按source/AST证明secure service construction count恰一、`recoveryObserver`逐字为tracker且mutation path无第二构造。
2. **明确未提交的Atomic header conflict。** secure service已经把header Store确定性`REVISION_CONFLICT`映射为`APP_DATA_REVISION_CONFLICT`；source收到该typed result时，即使tracker已有`header_call` attempted/ACK fact，也必须返回ordinary `APP_DATA_REVISION_CONFLICT + recovery.absent`，不得升级为reconciliation。只有transport/timeout/raw/malformed或不能证明not-committed的conflict继续按phase进入`APP_DATA_RECONCILIATION_REQUIRED + tracker request`。focused test必须真实经过stage与header_call tracker ACK，再让Atomic header明确not committed revision conflict，断言publish=0、result code保持、recovery absent且不自动inspect/replay。
3. **prune expectedRef identity binding。** `prune`在present path继续要求stored snapshot ref逐字段等于caller `expectedRef`；在tracker row已pruned/absent的restart replay path，必须在构造Atomic inspection input前要求`expectedRef.id===recordId(key)`，revision才可进入same command inspection。另一个结构合法、revision/idempotency相同但id不同的ref是relation drift，稳定返回`APP_DATA_RECONCILIATION_REQUIRED`且Atomic recovery inspection/commit=0；不得用key生成的id静默覆盖caller id后adopt旧receipt。focused test必须覆盖successful prune→fresh tracker instance→forged other valid id，证明无法采用旧receipt。
4. **Admin core topology。** 本WO内四个candidate test——`app-data-record-commit-recovery-observer.test.ts`、`secure-record-commit-recovery-observer.test.ts`、`m2-app-data-source.test.ts`、`m2-app-data-transport-window.test.ts`——只能从`../../src/admin/core/index.js`导入`createExecutableAttachmentRegistry`，不得deep import `admin/core/application/attachment-registry.js`。该出口由独立候选`WO-ITEM-06-017-A`提供；013实现可与其并行，但013 accepted/checkpoint前必须先确认该WO已经`done/accepted`并拥有独立accepted checkpoint。

Revision 14不修改fixture expected、Host/ITEM-02、Admin production实现、global composition/public/API或WO-ITEM-27-013-A四份旧SecureContent capability correction；实现只在既有allowlist内改source、tracker与必要focused/topology tests。

### 4.11 Revision 15 Contract-review correction

Revision 15完整保留revision 14的四项实现纠偏，只关闭fresh Contract review `REJECT 0/1/0`：`WO-ITEM-06-017-A done/accepted`及其独立accepted checkpoint是013进入accepted/checkpoint的硬前置。两份实现可并行，不能把“同一集成顺序中看见出口已落地”当成替代条件；前置未accepted时013必须继续未accepted且不得checkpoint。fresh scoped A级Contract review已`ACCEPT 0/0/0`。

### 4.12 Allowlist

允许修改：

```text
packages/sdk/src/app-data/adapters/m2-app-data-source.ts
packages/sdk/src/app-data/adapters/app-data-service.ts
packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts
packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts
packages/sdk/src/app-data/adapters/secure-record-commit-service.ts
packages/sdk/src/app-data/public/m2-app-data-runtime.ts  # delete only
packages/sdk/test/item-27/m2-app-data-source.test.ts
packages/sdk/test/item-27/m2-app-data-recovery.test.ts
packages/sdk/test/item-27/m2-app-data-recovery-dependency.test.ts
packages/sdk/test/item-27/m2-app-data-recovery-tracker.test.ts
packages/sdk/test/item-27/m2-app-data-terminalization.test.ts
packages/sdk/test/item-27/m2-app-data-transport-window.test.ts
packages/sdk/test/item-27/secure-record-commit-recovery-observer.test.ts
packages/sdk/test/item-27/app-data-record-commit-recovery-observer.test.ts
packages/sdk/test/item-27/app-data-module-core.test.ts
packages/sdk/test/item-27/fixtures/m2-app-data-recovery-v1.json
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/plan.md
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-013.md
```

禁止batch/migration/portability files、除§4.9合计26行之外的fixture expected、global composition/package/API、Function/Session/Operation owner、Host Rust/command/manifest/ACL、ITEM-02文档。若实现需要上述文件，停止并回到design；不得扩大本页allowlist。

## 5. Contract

公共行为由`BEH-ITEM-27-014`冻结；accepted module-core topology仍由`CTR-ITEM-27-018`唯一拥有。

### CTR-ITEM-27-019

**Surface：** 013只拥有source-internal `packages/sdk/src/app-data/adapters/m2-app-data-source.ts#createM2AppDataSourceV1` / `M2AppDataSourceV1`。方法闭集恰好`attachCollection|create|get|replace|delete|query|inspectRecovery|terminalizeRecovery|pruneRecovery`；batch/migrate/export/import/purge exact absent。`packages/sdk/src/app-data/public/m2-app-data-runtime.ts`在本revision删除；module/package public facade、factory、Runtime property与production composition唯一属于`WO-ITEM-01-026`。accepted record service的`create/update/delete`各追加optional call-scoped `AppDataRecordCommitLifecycleObserverV1`第二参数；accepted secure service factory只追加optional `recoveryObserver?`。M2 source factory required `secureRecoveryInspection`逐字为ITEM-02 `MutationRecoveryInspectionPort` exact two-method frozen bound projection，并消费closed `M2AppDataSecureAvailabilityV1`，再从current owner与同一`RecoveryInspectableAtomicStore`内部构造唯一ITEM-27 tracker后注入。factory必须在任何tracker/inspection/CAS/product mutation前closed validate/capture/bind该projection；不能接受full companion、预建service/tracker/repository、metadata observer或persistence callback。terminalize只消费key并由source取得fresh owner facts，caller inspection/ref/citation不是authority。

**输入 / 输出：** `attachCollection`精确复用`AppDataCollectionRegisterInputV1 → AppDataApplicationResult<AppDataCollectionApplicationSnapshotV1>`；`create`消费closed`M2AppDataCreateInputV1`的metadata=`AppDataRecordCreateInputV1`或secure=`AppDataSecureCreateInputV1` arm；`replace`消费closed`M2AppDataReplaceInputV1`的metadata=`AppDataRecordUpdateInputV1`或secure=`AppDataSecureReplaceInputV1` arm；`delete`消费`M2AppDataDeleteInputV1{schemaVersion:1,command:AppDataRecordDeleteInputV1}`；`get`消费`ExactRef<"app-data-record">`；`query`消费`M2AppDataQueryInputV1{schemaVersion:1,command:AppDataRecordListInputV1}`。record lifecycle event exact六键为`schemaVersion,operation,definitionFingerprint,expectedEnvelope,commandFingerprint,atomic`；它由service唯一prepared commit产生并在commit前串行await call-scoped observer，canonical declaration从tracker-port移动到`app-data-service.ts`。mutation返回`M2AppDataMutationResultV1`：success内嵌accepted`AppDataRecordMutationReceiptV1`，ordinary error=`recovery.absent`，只有`APP_DATA_RECONCILIATION_REQUIRED`=`recovery.present`；metadata/delete携带当前调用的`source="inline"` frozen event，secure只携带`source="tracker"` key。get/query返回`AppDataRecordEnvelopeV1` / `StablePage<AppDataRecordEnvelopeV1>`。`inspectRecovery`消费`M2AppDataRecoveryRequestV1`，secure lookup必须先从tracker load owner checkpoint；输出`M2AppDataRecoveryInspectionV1`闭集`not_committed|committed|reconciliation_required`与tracker ref presence。`terminalizeRecovery`精确消费`{schemaVersion:1,key}`，仅在fresh owner proof闭合后输出`{schemaVersion:1,state:"published",ref,terminalProofFingerprint}`；它不接收expectedRef/proof。`pruneRecovery`消费matching terminal tracker ref并返回safe prune receipt；只有closed-valid published terminal record可进入prune。secure observer event闭集恰好四boundary，Promise resolve才是durable ACK；after_publish ACK写terminal published checkpoint并保留header recovery，不在response前删除。所有值fresh copied/frozen；无`schemaDigest`、SecretIngress或plaintext recovery/output。

**稳定错误：** source factory root/`secureRecoveryInspection` dependency missing/extra/inherited/accessor/explicit-undefined/malformed/non-frozen/proxy-throw同步抛safe `RUNTIME_OPTIONS_INVALID`，且tracker load/CAS、secure/Atomic recovery inspection与product mutation=0。只有closed operation input/mode/data-class invalid=`APP_DATA_RECORD_INVALID`；Host/effect-window返回同名`RUNTIME_OPTIONS_INVALID`必须按current inline/tracker phase facts处理，不能凭code降级或丢失prepared recovery。collection=`APP_DATA_COLLECTION_INVALID|APP_DATA_COLLECTION_NOT_FOUND|APP_DATA_ATTACHMENT_MISSING|APP_DATA_COLLECTION_INCOMPATIBLE`；record=`APP_DATA_RECORD_NOT_FOUND|APP_DATA_RECORD_QUARANTINED|APP_DATA_REVISION_CONFLICT|APP_DATA_MIGRATION_REQUIRED`；idempotency=`IDEMPOTENCY_CONFLICT`；cursor=`APP_DATA_CURSOR_INVALID`。只有closed availability proof且service/tracker/effect均0的`known_not_dispatched` `RUNTIME_NOT_READY|HOST_COMMAND_MISSING|HOST_CAPABILITY_MISSING|SECURE_CONTENT_UNAVAILABLE|CLOCK_UNSAFE`才=`APP_DATA_SECURE_CONTENT_UNAVAILABLE`；proof union不含`HOST_TRANSPORT_UNAVAILABLE`。metadata observer已capture或secure tracker已ACK任一call window后，`RUNTIME_OPTIONS_INVALID`、transport/unavailable、timeout/raw unknown、malformed/`HOST_RESPONSE_INVALID`与不能证明not-dispatched的Atomic conflict均=`APP_DATA_RECONCILIATION_REQUIRED`并返回current inline request或最近ACK lookup；自动重放0。`RUNTIME_IDENTITY_REJECTED|AAD_MISMATCH|KEY_NOT_FOUND|STORAGE_CORRUPT`、secure publish revision mismatch与recovery conflict/unknown同样reconciliation。Atomic header `REVISION_CONFLICT`只有明确not committed才=`APP_DATA_REVISION_CONFLICT`。沿用既有retry/recovery，raw Host/body/schema/owner/key/SQL/path/cause不进入safe context。

**Mock / 消费方：** Memory/TestKit/FaultHost与production source共用attach/CRUD/query、record call-scoped observer、companion dependency rejection、tracker CAS/idempotency/terminalize/prune、before/after-commit、restart/concurrency conformance，但Memory不证明SecureContent、Rust atomicity或跨进程durability。observer absent保持accepted service behavior；三种metadata operation必须覆盖observer ACK前commit=0、reject commit=0、before-commit transport→inline→not_committed、after-commit response-loss→inline→committed、明确conflict recovery absent与same-key并发capture隔离。Host子Contract与015-B production implementation均已accepted且fresh A级终审`ACCEPT 0/0/0`，foreign implementation blocker已关闭。唯一直接production consumer为`WO-ITEM-01-026`，它只在composition root构造source并投影已组装九方法；不能把raw deps、tracker或Host companion暴露给public，且01-026未accepted时clean-installed package继续unavailable。

**版本：** source schema version`1`、tracker codec/version=`1`、design revision=`15`。revision 10删除013 public facade并新增record service optional per-call observer；revision 11/12闭合12-row、REC-07、terminalize与fixture decoder；revision 13只纠正另14项exact boundary/phase oracle；revision 14关闭secure service单实例/direct tracker topology、明确未提交header conflict、prune caller ref binding与四个test Admin core import；revision 15把`WO-ITEM-06-017-A done/accepted`冻结为013 accepted/checkpoint硬前置。九方法DTO、production Port、tracker状态机与行为不变。方法闭集、factory dependency own-key/secure companion projection、record lifecycle六键/await顺序、DTO own-key/discriminant、`definitionFingerprint`binding、tracker kind/key/record/fingerprint/CAS/terminalize/prune、cursor grammar、secure四observer boundary/own-key、stage→header→publish顺序、recovery state闭集或phase-aware错误逐码映射变化均为breaking；advanced capability、physical purge与package/public activation不属于本版本且唯一留给01-026。

## 6. 行为与边界

适用`BEH-ITEM-27-014`及accepted collection/record/secure commit行为。所有输入在同一trust boundary只closed decode一次；source只消费validated type。metadata/secure arm在effect前核对current collection dataClass与definition fingerprint。same-key/same-input采用原receipt；same-key/different-input稳定冲突。concurrent same record/expectedRevision最多一个CAS winner。

secure create/replace固定`validate → beginStage → header CAS → publish`；任一unknown只inspect/reconcile。delete固定canonical tombstone，不destroy key。query固定单window、bounded limit/cursor。取消在首个effect前零mutation；effect已发出则按recovery DTO检查，不猜测成功。

安全：Host/Memory raw object、SecretIngress、plaintext、owner、path、SQL与cause不可进入output/error/log。Mock capability missing必须truthful unavailable。source不声称Host encryption或跨进程durability。

## 7. 验收

revision 5产品Contract与015-B production implementation均已accepted；`WO-ITEM-05-022` accepted使direct strict baseline从29项降为0，ITEM-12/02 Policy/Approval amendment继续有效。revision 15 Contract与implementation correction均已通过fresh scoped A级review；Admin checkpoint `054da0ec`已满足§4.11硬前置，页首现`ready / done`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/m2-app-data-source.test.ts packages/sdk/test/item-27/m2-app-data-recovery.test.ts packages/sdk/test/item-27/m2-app-data-recovery-dependency.test.ts packages/sdk/test/item-27/app-data-record-commit-recovery-observer.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/secure-record-commit-recovery-observer.test.ts packages/sdk/test/item-27/m2-app-data-recovery-tracker.test.ts packages/sdk/test/item-27/m2-app-data-terminalization.test.ts packages/sdk/test/item-27/m2-app-data-transport-window.test.ts packages/sdk/test/item-27/app-data-module-core.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc \
  --noEmit --pretty false --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --noEmitOnError \
  --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/app-data/adapters/m2-app-data-source.ts \
  packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts \
  packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts \
  packages/sdk/src/app-data/adapters/app-data-service.ts \
  packages/sdk/src/app-data/adapters/secure-record-commit-service.ts \
  packages/sdk/test/item-27/m2-app-data-source.test.ts \
  packages/sdk/test/item-27/m2-app-data-recovery.test.ts \
  packages/sdk/test/item-27/m2-app-data-recovery-dependency.test.ts \
  packages/sdk/test/item-27/app-data-record-commit-recovery-observer.test.ts \
  packages/sdk/test/item-27/m2-app-data-recovery-tracker.test.ts \
  packages/sdk/test/item-27/m2-app-data-terminalization.test.ts \
  packages/sdk/test/item-27/m2-app-data-transport-window.test.ts \
  packages/sdk/test/item-27/secure-record-commit-recovery-observer.test.ts \
  packages/sdk/test/item-27/app-data-module-core.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/secure-unpublished-stage-tauri.contract.test.ts packages/sdk/test/item-02/mutation-recovery-inspection.contract.test.ts --maxWorkers=1 --fileParallelism=false
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_secure_stage -- --test-threads=1
PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_macos_keychain secure_stage_publish_real_keychain -- --ignored --exact --test-threads=1
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/api-report.test.ts packages/sdk/test/governance/entrypoint-generation.test.ts packages/sdk/test/governance/clean-consumer.test.ts --maxWorkers=1 --fileParallelism=false
git diff --check -- packages/sdk/src/app-data/adapters/m2-app-data-source.ts packages/sdk/src/app-data/adapters/m2-app-data-recovery-tracker-port.ts packages/sdk/src/app-data/adapters/atomic-m2-app-data-recovery-tracker.ts packages/sdk/src/app-data/adapters/app-data-service.ts packages/sdk/src/app-data/adapters/secure-record-commit-service.ts packages/sdk/src/app-data/public/m2-app-data-runtime.ts packages/sdk/test/item-27/m2-app-data-source.test.ts packages/sdk/test/item-27/m2-app-data-recovery.test.ts packages/sdk/test/item-27/m2-app-data-recovery-dependency.test.ts packages/sdk/test/item-27/app-data-record-commit-recovery-observer.test.ts packages/sdk/test/item-27/m2-app-data-recovery-tracker.test.ts packages/sdk/test/item-27/m2-app-data-terminalization.test.ts packages/sdk/test/item-27/m2-app-data-transport-window.test.ts packages/sdk/test/item-27/secure-record-commit-recovery-observer.test.ts packages/sdk/test/item-27/app-data-module-core.test.ts packages/sdk/test/item-27/fixtures/m2-app-data-recovery-v1.json docs/items/ITEM-27-app-data-store/README.md docs/items/ITEM-27-app-data-store/plan.md docs/items/ITEM-27-app-data-store/contract.md docs/items/ITEM-27-app-data-store/behavior.md docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-013.md
```

RC/clean-installed unavailable truth使用同一literal build id：

```bash
(
  set -eu
  PROLOGUE_WO27_013_TMP_BASE="$(cd "${TMPDIR:-/tmp}" && pwd -P)"
  PROLOGUE_WO27_013_RC_ROOT="$(mktemp -d "$PROLOGUE_WO27_013_TMP_BASE/prologue-wo27-013.XXXXXX")"
  prologue_wo27_013_cleanup() {
    PROLOGUE_WO27_013_RC_STATUS="$?"
    trap - EXIT HUP INT TERM
    if ! node -e 'const fs=require("node:fs");const p=process.argv[1];fs.rmSync(p,{recursive:true,force:true});try{fs.lstatSync(p);process.exit(1)}catch(e){if(e?.code!=="ENOENT")throw e}' "$PROLOGUE_WO27_013_RC_ROOT"; then
      PROLOGUE_WO27_013_RC_STATUS=1
    fi
    exit "$PROLOGUE_WO27_013_RC_STATUS"
  }
  trap prologue_wo27_013_cleanup EXIT
  trap 'exit 129' HUP
  trap 'exit 130' INT
  trap 'exit 143' TERM
  PROLOGUE_WO27_013_RC_JSON="$(node scripts/build-sdk-rc.mjs --scratch "$PROLOGUE_WO27_013_RC_ROOT" --build-id item-27-013-m2-source)"
  PROLOGUE_WO27_013_RC_LOCATOR="$(node -e 'const v=JSON.parse(process.argv[1]); if(typeof v.rcCandidateLocatorRef!=="string") process.exit(1); process.stdout.write(v.rcCandidateLocatorRef)' "$PROLOGUE_WO27_013_RC_JSON")"
  node scripts/test-clean-consumer.mjs --candidate-root "$PROLOGUE_WO27_013_RC_ROOT" --candidate-build-id item-27-013-m2-source --candidate-locator-ref "$PROLOGUE_WO27_013_RC_LOCATOR"
)
```

上面三条ITEM-02 JS/Rust/真实Keychain命令证明本source逐字消费的Tauri recovery companion、真实SQLite transport与同一accepted Host stage/publish primitive。它们不声称已经完成01-026的global JS→Tauri composition；本WO的AppData source→companion receiver/call relation由本节前两组ITEM-27 focused tests证明，01-026仍负责最终trusted composition。

`m2-app-data-recovery-v1.json` root own-key恰好`schemaVersion,fixtureId,cases`，`schemaVersion=1`、`fixtureId="FX-ITEM-27-M2-RECOVERY-V1"`；case own-key恰好`caseId,scenario,expected`。`scenario` own-key恰好`operation,observerMode,observerFaultAt,pauseAt,crashAt,faultAt,faultWindow,restart,forceDifferentReceiptDigests,terminalize,prune,dependencyFault`；`operation=secure_create|secure_replace|purge`，`observerMode=absent|record|reject|response_loss|idempotency_conflict`，`observerFaultAt`与`pauseAt`均使用`none|before_stage|after_stage_before_header|after_header_before_publish|after_publish`，`crashAt=none|after_before_stage_ack|after_stage_checkpoint|after_header_checkpoint|after_publish_before_ack|after_publish_ack_before_response`，`faultAt=none|preflight|tracker|stage|header|publish`，`faultWindow=none|known_not_dispatched|before_commit_transport|after_commit_response_loss|timeout_unknown|raw_unknown`，`restart,forceDifferentReceiptDigests,terminalize,prune`均为boolean；`dependencyFault=none|secure_recovery_inspection_missing|secure_recovery_inspection_extra|secure_recovery_inspection_inherited|secure_recovery_inspection_accessor|secure_recovery_inspection_explicit_undefined|secure_recovery_inspection_malformed_method`。`expected` own-key恰好`resultCode,recoveryPhase,trackerState,observerBoundaries,stageCalls,headerCalls,publishCalls,terminalizeCalls,pruneCalls,restartMutationCalls,trackerLoadCalls,trackerCasCalls,secureRecoveryInspectionCalls,atomicRecoveryInspectionCalls,inspection,digestRelation`；`resultCode`闭集=`OK|CRASHED|RUNTIME_OPTIONS_INVALID|IDEMPOTENCY_CONFLICT|APP_DATA_SECURE_CONTENT_UNAVAILABLE|APP_DATA_RECONCILIATION_REQUIRED`，`recoveryPhase=absent|stage|header_or_publish|published`，`trackerState=absent|stage_call|header_call|publish_call|published|pruned`，其中`published`仍保留`phase="header_or_publish"` recovery input和terminal proof fingerprint；`inspection=not_run|not_committed|committed|reconciliation_required`，`digestRelation=not_applicable|different`，calls均为non-negative integer。literal caseId闭集恰好为`DEP-01-secure-recovery-inspection-missing|DEP-02-secure-recovery-inspection-extra|DEP-03-secure-recovery-inspection-inherited|DEP-04-secure-recovery-inspection-accessor|DEP-05-secure-recovery-inspection-explicit-undefined|DEP-06-secure-recovery-inspection-malformed-method|OBS-00-default-absent|OBS-01-before-stage|OBS-02-after-stage-before-header|OBS-03-after-header-before-publish|OBS-04-after-publish|OBS-05-before-stage-callback-failure|OBS-06-after-stage-callback-response-loss|OBS-07-after-header-callback-failure|OBS-08-after-publish-callback-response-loss|OBS-09-purge-no-callback|OBS-10-before-stage-idempotency-conflict|CRASH-01-after-before-stage-ack|CRASH-02-after-stage-checkpoint|CRASH-03-after-header-checkpoint|CRASH-04-after-publish-before-ack|CRASH-05-after-publish-ack-before-response|REC-01-stage-response-loss-restart|REC-02-header-response-loss-restart|REC-03-publish-response-loss-restart|REC-04-different-tag-digest-adopt|REC-05-publish-call-committed-terminalize-prune|REC-06-terminalize-conflict|REC-07-terminalize-incomplete-proof|MAP-00-known-not-dispatched|MAP-01-stage-before-commit-transport|MAP-02-stage-after-commit-response-loss|MAP-03-header-before-commit-transport|MAP-04-header-after-commit-response-loss|MAP-05-publish-before-commit-transport|MAP-06-publish-after-commit-response-loss|MAP-07-stage-timeout-unknown|MAP-08-header-raw-unknown|MAP-09-publish-timeout-unknown`；runner必须按`scenario/dependencyFault/fault schedule`驱动真实service/FaultHost/tracker，不得按`caseId`返回expected。

| caseId | exact outcome / call oracle |
|---|---|
| `DEP-01-secure-recovery-inspection-missing` | required dependency key absent；factory同步`RUNTIME_OPTIONS_INVALID`；tracker load/CAS、secure/Atomic recovery inspection、stage/header/publish/terminalize/prune全部0 |
| `DEP-02-secure-recovery-inspection-extra` | frozen projection多任一string/symbol key；同上全部0 |
| `DEP-03-secure-recovery-inspection-inherited` | 任一method只在prototype；同上全部0 |
| `DEP-04-secure-recovery-inspection-accessor` | 任一method是getter/setter且不得触发；同上全部0 |
| `DEP-05-secure-recovery-inspection-explicit-undefined` | required key own value=`undefined`；同上全部0 |
| `DEP-06-secure-recovery-inspection-malformed-method` | non-frozen、non-function、wrong descriptor或Proxy descriptor trap任一variant；同上全部0 |
| `OBS-00-default-absent` | observer absent；secure create success；boundaries=`[]`；stage/header/publish=`1/1/1` |
| `OBS-01-before-stage` | first event own-key=`schemaVersion,boundary,recovery`；在callback时stage/header/publish=`0/0/0`；resume后success |
| `OBS-02-after-stage-before-header` | second event另含stageReceipt；在callback时=`1/0/0`；recoveryPhase=`header_or_publish` |
| `OBS-03-after-header-before-publish` | third event另含stageReceipt+atomicReceipt；在callback时=`1/1/0` |
| `OBS-04-after-publish` | fourth event另含stageReceipt+atomicReceipt+publishReceipt；最终exact boundary order=`before_stage,after_stage_before_header,after_header_before_publish,after_publish`，success且tracker state=`published`、header recovery仍可inspect |
| `OBS-05-before-stage-callback-failure` | tracker write经Atomic inspection为absent/conflict/unknown；stage/header/publish=`0/0/0`；`APP_DATA_RECONCILIATION_REQUIRED`但无durable tracker key，`recoveryPhase/trackerState=absent/absent`且restart=false不运行inspection；不得降级ordinary unavailable |
| `OBS-06-after-stage-callback-response-loss` | stage=`1`、header/publish=`0/0`；reconciliation；最近ACK phase=`stage` |
| `OBS-07-after-header-callback-failure` | `1/1/0`；reconciliation；最近ACK phase=`header_or_publish` |
| `OBS-08-after-publish-callback-response-loss` | `1/1/1`且每个mutation最多一次；reconciliation；最近ACK phase=`header_or_publish` |
| `OBS-09-purge-no-callback` | observer存在但purge callback=`0`；accepted purge行为不变 |
| `OBS-10-before-stage-idempotency-conflict` | tracker same-key/different-input；`IDEMPOTENCY_CONFLICT`、recovery absent；`0/0/0` |
| `CRASH-01-after-before-stage-ack` | checkpoint=`stage`后、beginStage前crash；restart mutation=`0`；stage absent投影`not_committed` |
| `CRASH-02-after-stage-checkpoint` | checkpoint=`header_or_publish`后、header前crash；stage committed/unpublished + Atomic absent投影`not_committed`；restart mutation=`0` |
| `CRASH-03-after-header-checkpoint` | header committed后、publish前crash；publish absent，投影`reconciliation_required`；restart mutation=`0` |
| `CRASH-04-after-publish-before-ack` | publish committed后、after_publish ACK前crash；共同relation一致时投影`committed`；restart mutation=`0` |
| `CRASH-05-after-publish-ack-before-response` | terminal published checkpoint已ACK、success response前crash；restart以保留的header recovery投影`committed`；mutation=`0` |
| `REC-01-stage-response-loss-restart` | initial stage attempt=`1`、header/publish=`0/0`；restart mutation=`0`；只inspect stage checkpoint |
| `REC-02-header-response-loss-restart` | initial=`1/1/0`；restart mutation=`0`；只按header recovery调用stage+Atomic inspections |
| `REC-03-publish-response-loss-restart` | initial=`1/1/1`；restart mutation=`0`；stage+Atomic+publish inspections relation一致时committed |
| `REC-04-different-tag-digest-adopt` | stageDigest !== publishDigest fixture；exact ref/revision/definition/header relations一致；inspection=`committed`、mutation=`0` |
| `REC-05-publish-call-committed-terminalize-prune` | after_publish ACK丢失，tracker=`publish_call`；只读inspection=`committed`；`terminalizeRecovery(key)`重读owner facts并CAS为带proof的`published`；matching terminal ref再prune为`pruned`；terminalize/prune=`1/1`，stage/header/publish replay与restartMutation均`0` |
| `REC-06-terminalize-conflict` | tracker=`publish_call`但任一owner inspection=`conflict|unknown`或different proof；reconciliation；terminalize CAS/prune/product mutation=`0/0/0` |
| `REC-07-terminalize-incomplete-proof` | test companion从真实typed committed inspection只替换为另一个合法secure-content exact ref，制造owner receipt/ref relation drift；restart inspection与terminalize fresh proof均reconciliation；不得用malformed cast、digest错配或caseId分派；terminalize CAS/prune/product mutation=`0/0/0` |
| `MAP-00-known-not-dispatched` | closed availability proof返回`HOST_CAPABILITY_MISSING`；service/tracker/stage/header/publish=`0/0/0/0/0`；ordinary unavailable、recovery absent；不得用`HOST_TRANSPORT_UNAVAILABLE`命中本case |
| `MAP-01-stage-before-commit-transport` | `stage_call`已ACK，beginStage在owner commit前transport loss；初始reconciliation；restart stage absent→`not_committed`，mutation=`0` |
| `MAP-02-stage-after-commit-response-loss` | `stage_call`已ACK，beginStage owner commit后丢响应；初始reconciliation；restart exact committed/unpublished→`not_committed`，mutation=`0` |
| `MAP-03-header-before-commit-transport` | `header_call`已ACK，Atomic header commit前transport loss；初始reconciliation；restart Atomic absent + stage committed/unpublished→`not_committed`，mutation=`0` |
| `MAP-04-header-after-commit-response-loss` | `header_call`已ACK，Atomic committed后丢响应；初始reconciliation；restart Atomic exact committed + publish absent→`reconciliation_required`，mutation=`0` |
| `MAP-05-publish-before-commit-transport` | `publish_call`已ACK，publish owner commit前transport loss；初始reconciliation；restart Atomic exact committed + publish absent→`reconciliation_required`，mutation=`0` |
| `MAP-06-publish-after-commit-response-loss` | `publish_call`已ACK，publish committed后丢响应；初始reconciliation；restart全部relation exact→`committed`，mutation=`0` |
| `MAP-07-stage-timeout-unknown` | `stage_call`已ACK且stage timeout disposition unknown；初始与restart owner unknown均`reconciliation_required`，mutation=`0` |
| `MAP-08-header-raw-unknown` | `header_call`已ACK且Atomic raw throw，recovery inspection conflict；初始与restart均`reconciliation_required`，mutation=`0` |
| `MAP-09-publish-timeout-unknown` | `publish_call`已ACK且publish timeout，owner inspection unknown；初始与restart均`reconciliation_required`，mutation=`0` |

总验收矩阵还至少包含：factory required secure companion projection exact key/descriptor/freeze/capture-bind与missing/malformed side-effect=0；attach；metadata/secure create与replace；canonical delete；get；one-window query；invalid schema/mode/data-class；owner mismatch；stale revision；same-key replay/different-input；default observer absent + purge callback=0；observer exact order/await/callback failure；tracker create/get/CAS/re-read/idempotency/conflict/monotonic phase/load/owner-proof terminalize/prune/terminal retention；publish_call committed但after_publish ACK丢失后的response-loss/restart/idempotent/concurrent terminalization；captured companion method identity/receiver、`secureContent.inspectStage=0`与same-store Atomic inspection；inspection/ref/citation不可授权；stage/header/publish before-commit transport与after-commit response-loss；known-not-dispatched、timeout/raw unknown；durable checkpoint restart inspection；stage/publish different-tag digest；corruption/quarantine；concurrent replace；limit/cursor边界；Tauri capability missing fail-closed；015-B实现accepted后的真实Tauri positive。fresh A reviewer只读本WO、CTR-019/BEH-014、scoped diff和结果，Blocker/P1必须为0。

## 8. 失败与恢复

stage/header/publish outcome unknown只返回`APP_DATA_RECONCILIATION_REQUIRED`与`recovery.present` tracker lookup；不得自动重放mutation。secure recovery owner facts只来自factory construction时closed validated、captured/bound的ITEM-02 companion窄投影；ordinary `secureContent.inspectStage`永不参与recovery，Atomic facts只来自同一tracker/header store。stage phase消费owner union：`absent`或`committed/state="unpublished"`只返回AppData `not_committed`供调用方显式重试；`committed/state="active|destroyed" | conflict | unknown`保持reconciliation。header-or-publish phase只有Atomic committed receipt与冻结ref/revision/valueDigest/inputFingerprint relation一致、publish owner inspection=`committed`，且stage/publish/header共同的exact ref、publish expectedRevision与definitionFingerprint/header relation一致时，才adopt expected envelope + command fingerprint为原receipt；两个owner digest各自只验证各自canonical input fingerprint，禁止跨tag相等比较。Atomic absent仅在stage inspection仍为exact committed/unpublished时=`not_committed`，stage absent/active/destroyed或其余组合均reconciliation。restart harness必须由新source从同一ITEM-27 Atomic tracker按key加载最近ACK的frozen recovery DTO，并证明不产生第二body/header；caller不得恢复或伪造checkpoint body。

`inspectRecovery.state="committed"`仍是只读结论，不会把`publish_call`变成terminal。after_publish ACK丢失时，caller必须另行调用`terminalizeRecovery({schemaVersion:1,key})`；source重做fresh accepted owner inspections并验证所有proof bindings后，才用current tracker ref作一次CAS fence。response-loss/restart重复相同key时，只能inspect tracker CAS并adopt相同terminal proof；不得重放stage/header/publish。conflict、unknown、owner evidence absent/incomplete、definition/ref/revision/fingerprint mismatch或different proof全部保持reconciliation。只有closed-valid `published + terminalProofFingerprint`可prune；committed inspection/ref/citation不能越过terminalize或充当authority。

若实现需要改变accepted 015-B shape、新增AppData-specific Host command、创建第二`app-data-record` owner、把tracker persistence交给01-026，或修改public/Operation owner，停止并回到design。observer只是在accepted service唯一编排边界把body-free recovery checkpoint交给ITEM-27-owned tracker，不转移header/body write owner。

## 9. 开工顺序

1. `CTR-ITEM-02-030`与`WO-ITEM-02-015-B` Host Contract及production implementation均已accepted；ITEM-27核对`MutationRecoveryInspectionPort`、四个recovery DTO与两个helper逐字相符，不重开Host Contract或复制owner实现。
2. revision 5产品Contract review与015-B production implementation均已accepted；revision 8修正Host Port exact import、accepted状态、docs argv与05-022文案；revision 9按一骏确认写回ITEM-12/02 internal persistence的CTR-ITEM-12-005适用性，ITEM-27逐字消费而不自行扩写。
3. 05-022 implementation与Admin `06-017-A` checkpoint `054da0ec`均已accepted；revision 15 Contract与implementation correction fresh review均为`ACCEPT 0/0/0`，现`ready / done / accepted`。record service observer seam、metadata per-call capture、factory dependency gate、tracker Port/Atomic adapter、fixture、source DTO dispatch、secure observer injection、query/inspect/terminalize/prune均已验收；source未复制record reducer/commit或secure service编排。
4. 删除candidate `app-data/public/m2-app-data-runtime.ts`并恢复013阶段public目录不存在的topology truth；01-026未来只在composition root从accepted Host companion捕获/绑定/冻结exact两方法投影并构造source，不拥有tracker或raw public dependencies。
5. 逐字运行§7命令和真实Tauri conformance，fresh A implementation review后accepted。
6. accepted后交`WO-ITEM-01-026`只做global composition/public projection；本页不修改global public capability truth。

## 10. 验收结果

2026-08-28 revision 15 已 `ready/done/accepted`。fresh implementation review首轮只发现secure publish revision conflict被误降级为ordinary；correction删除raw conflict普通化分支并增加publish-call ACK后的动态反证，fresh correction review最终=`ACCEPT 0/0/0`。最终ITEM-27 full=`40 files / 458 tests`，focused、strict TypeScript、architecture、write-owner、API/docs/diff、ITEM-02 JS `13/13`、Rust `9/9`、真实macOS Keychain `1/1`、governance `18/18`与clean RC均通过。fixture expected、`WO-ITEM-27-013-A`四测试、package/public、global composition与Host owner均未改变；`@prologue/sdk/app-data`继续truthful unavailable，唯一后继为`WO-ITEM-01-026`。
