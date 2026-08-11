# WO-ITEM-04-016 技术任务书

> 本页已完成 Host opaque file batch intake 的逐任务 source 审计。ACT-007/008/011、ITEM-13 ACT-009 与真实 native workspace 均未形成 accepted fixed point；current source 也没有 batch command、one-time staging sink、unknown stream inspection 或 atomic manifest-set transaction。第4～8节给出供各唯一 owner 上收的最小 target；44个blocker全部关闭前不授权产品、fixture或测试写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-016` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Requirement / Contract / Behavior | `M-07`、`REL-03`、`REL-06`、`MIG-06` / `CTR-ITEM-04-014`、`CTR-ITEM-13-013` / `BEH-ITEM-04-021`、`BEH-ITEM-13-011` |
| 当前唯一 owner | ITEM-04 batch command、resource staging-set与atomic manifest-set publication；ITEM-13仍独占opaque file source identity/inspect/stream |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / intake protocol target `1` / command target `1` / `FX-ITEM-04-013` target `1` |

## 0. 当前裁决、source pins 与 exact blockers

### 0.1 canonical 裁决

1. ITEM-13唯一拥有 `OpaqueFileRef` issuance、native source identity/grant/Policy复验、file open/read与source stream receipt；它不能publish ResultResource、创建manifest/head、裁决batch commit或取得Resource repository。
2. ITEM-04 ACT-016唯一拥有 batch intake Application、durable batch command、source→staging orchestration、manifest-set validation与all-or-zero publication；它不读取path/handle/file bytes，也不复制ACT-007的ResultResource manifest owner或ACT-008的orphan GC owner。
3. ITEM-04给ITEM-13的只是owner/runtime/batch/item/fingerprint绑定的一次性opaque staging sink ref。Application可转交opaque ref，但JS heap/IPC永远不出现file bytes、absolute path、native handle、key、chunk或ciphertext。
4. batch内部按input ordinal顺序逐项inspect/stream，避免并行stream造成未界定的total-cap、cancel与Host handle预算；不同batch可由durable unique claims和native transaction安全并发。
5. public visibility唯一linearization是ACT-011/storage owner提供的一个manifest-set transaction：全部stage complete、identity/digest/size/MIME/Session/lineage/retention/head preimage都在同transaction重验，随后一次发布全部immutable manifests、heads、item commands与batch receipt；不存在逐项提前publish或补偿delete。
6. source stream或manifest-set dispatch outcome unknown只调用exact inspect；不得自动reopen source、重新stream、重新publish、换key、refresh head或把public snapshot count报成部分成功。
7. 任一validation/source/replacement/revoke/MIME/size/cancel/conflict/unknown发生时public snapshots count固定0。完整或partial stage只成为active-fenced或terminal orphan candidate，由ACT-008在producer fence关闭后有界清理。
8. `intakeFromHost`属于P0 public composite surface，但public declaration/facade仍归ACT-014-A；本WO只生产source Application/Port。ACT-014-A必须在ACT-016 accepted后绑定，不能反向成为ACT-016 implementation前置。
9. Pocket Museum original→preview lineage由ACT-007/consumer后续generation链证明；ACT-016只创建original published resources，不创建Exhibit/Source/workspace/preview或其他产品对象。

### 0.2 current source pins

下表均已完整审计；executor开工前必须重算SHA-256。任一export/schema/status/digest/path变化即停止并重审：

| source | SHA-256 | current conclusion |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | 单WO、owner/Host/public边界、无额外结果目录 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | M-07、REL-03/06、MIG-06 exact P0 scope |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | App→facade→Application→Port→Host→receipt；Host/file最终边界 |
| ITEM-02 `contract.md` / `behavior.md` | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` / `05ae1a6fff8201ad03e949addf7bf13106bf21941f353e9a692d05518c821e71` | current Host/Atomic/SecureContent无batch resource sink/transaction |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-016列Application/Port/TS test/Rust test，stable table另列FX-013 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | broad public input/result与limits；无command/Port/preimage/recovery declarations |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | all-or-zero、native stream、cancel/crash/orphan target |
| `WO-ITEM-04-003.md`～`006.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` / `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | Operation/Event source均incomplete |
| `WO-ITEM-04-007.md` | `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | ResultResource target-only；single-resource stage/publish，无batch seam |
| `WO-ITEM-04-008.md` | `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` | retention/orphan/GC target-only；active intake producer fence未定义 |
| `WO-ITEM-04-009.md`～`010.md` | `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` / `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` | recovery/Memory consumers incomplete |
| `WO-ITEM-04-011.md` | `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | native resource target-only；仓库无Rust workspace/manifest-set API |
| `WO-ITEM-04-012-A/B.md` | `1936b7141a6b536f022a40464d7e8b1170d223355f67680eef3846f9c66a3fa8` / `d381de900597635f1ca28b7c51312e559ed2fb7d871c10afb107e7ce563d998a` | directory/metadata consumers incomplete |
| `WO-ITEM-04-013.md` | `ad81df97221e222dc312d3f563f8f178311e0f36d8cddee570a2d7e8285c3fe3` | replay consumer incomplete |
| `WO-ITEM-04-014-A/B.md` | `1a90700b86a96a60acc60c97253994b6f3bb23bdaffddae1942c2cb560f0e42f` / `66d92bcfe33db50ddd888a42e7df7205612f8019f9bc7a547bb72f7ff4fd2fc3` | public facade consumers incomplete；A反向依赖ACT-016 |
| `WO-ITEM-04-015.md` | `b8a235c5199763a03c119905cf8a11ed44497a1bac851853b25ed44c83e96d50` | P2 sync import sibling；不拥有Host file intake |
| ITEM-13 `plan.md` / `contract.md` / `behavior.md` | `2ef32fb1876176c02311082c27fe2425f6ce2d9b1b3e32c637791d5913917873` / `9409404faab71ee4a14669827dea04167d6efcd0a48359cc014bd73a3e9a7c05` / `534c2c57de22e6400ab2732d83b45857a509003a7a9d767f680c1ef4af09f97d` | source owner明确；nested ref/receipt/unknown inspection未闭合 |
| `WO-ITEM-13-009.md` | `6a5e0c599f1cfa599d427520ad34ae6f1eefe6d2d5f573aa3f17164c27943229` | 60行placeholder，design incomplete / execution blocked |
| ITEM-30 `plan.md` / `contract.md` / `behavior.md` | `3a9e598b136914c0c037ee0c772afe151c4f7fc0c0a3b144ddb178e28f998964` / `992927a963e297bdd3898d02aaeb585165259f8564fe68674318f91677bd40a9` / `315287357c040d0a768b883b388fa629a784c102111aeaafedde62a290334606` | MIG-06是后置consumer conformance，不是source owner |
| `WO-ITEM-30-011.md` | `c62ec8d0679597e12ff87f8ca5ffeee0157c22227d4c962b6d86e69bbea805ec` | Pocket Museum conformance placeholder |

current product source只有accepted Session core/service/repository/effects与operation-ref；ResultResource、retention、native storage、opaque-file source、Host intake、Cargo workspace、FX-013和两份intake test全部不存在。

### 0.3 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-016-01` | ACT-007仍incomplete，ResultResource manifest/stage/head/Application/Port source不存在 | ACT-007 / CTR-005 | accepted WO-007六文件、136-case fixture、single-resource state/preimages/errors |
| `BLOCK-04-016-02` | ACT-007没有host-intake用Session/lineage/retention/head consistent binding capability | ACT-007 prerequisite owner | 接受第5.7节one-method batch binding或byte-equivalent narrow source |
| `BLOCK-04-016-03` | ACT-007 Store target只有single-resource `publish`，没有all-or-zero manifest-set transaction | ACT-007 resource owner + ACT-011 adapter | 接受第5.8节batch Store Port；同transaction重验并publish全部 |
| `BLOCK-04-016-04` | ACT-008仍incomplete，orphan/expiry/GC source不存在 | ACT-008 / CTR-006 | accepted retention/orphan producer-fence/lease/key-first cleanup source |
| `BLOCK-04-016-05` | active batch stage与terminal orphan eligibility/TTL/GC互斥未冻结 | ACT-008 + ACT-016 | command active时GC不可claim；terminal/abandoned后以batch/item/fence digest进入bounded eligibility |
| `BLOCK-04-016-06` | ACT-011 incomplete且仓库无Rust workspace、storage/Host crate或lock | ACT-011 + ITEM-02 WO-008 | accepted真实workspace、resource codec/transaction/key authority与locked graph |
| `BLOCK-04-016-07` | ACT-011 native surface只描述single-resource publish，无batch heads/manifests/commands atomic commit | ACT-011 transaction owner | 增加closed `publish_resource_manifest_set` / inspect postimage，禁止顺序single publish |
| `BLOCK-04-016-08` | prologue-host-tauri source→prologue-storage stage sink的cross-crate typed bridge/ACL/capability不存在 | ITEM-02 Host protocol + ACT-011 + ITEM-13 | accepted closed command/DTO/ACL；无generic invoke、callback、path或JS bytes |
| `BLOCK-04-016-09` | ITEM-13 ACT-009仍60行placeholder | ITEM-13 WO-009 | accepted exact TS/Rust source、FX-13-006与real native tests |
| `BLOCK-04-016-10` | ITEM-13 ACT-001/002与Host guard/identity/root source亦未accepted | ITEM-13 canonical predecessors | 按ITEM-13顺序accepted issuance/guard/capability truth；ACT-016不做第二picker/guard |
| `BLOCK-04-016-11` | `OpaqueFileRef` nested exact grammar、fingerprint format、grant expiry/version与owner binding未冻结 | CTR-ITEM-13-013 | 接受closed ref schema1；fingerprint/digests为exact SHA-256，caller不可构造 |
| `BLOCK-04-016-12` | source `inspect`缺grant revision/validity/type/identity/capability receipt digest exact schema | CTR-ITEM-13-013 | 接受第5.6节observation target并保持bounded safe metadata |
| `BLOCK-04-016-13` | `streamToResourceStaging` receipt的`hostReceiptRef:string`、digest/state/error presence未冻结 | CTR-ITEM-13-013 | 接受exact ref、receipt/fingerprint/counters/postimage schema与closed states |
| `BLOCK-04-016-14` | source outcome unknown无exact inspect method，无法在不重开file时恢复 | ITEM-13 recovery owner | 接受`inspectStagingStream`；absent/complete/cancelled/rejected/unknown closed verdict |
| `BLOCK-04-016-15` | `stagingRef`是否one-time capability、绑定owner/runtime/batch/item/fingerprint、可否复用未定义 | ACT-007/011 sink owner + ITEM-13 consumer | 接受closed opaque ref + Host-private authority binding；仅ref走internal typed IPC，public/App拿不到，cross-item/owner拒绝 |
| `BLOCK-04-016-16` | source pre/post inspect、每chunk复验、MIME/size/identity drift的authoritative receipt关系不闭合 | ITEM-13 | 接受第4.2/5.6节exact order；ACT-016只cross-check safe receipts |
| `BLOCK-04-016-17` | Host capability/Policy与caller per-item/total caps求交、max open stages/handles未冻结 | ITEM-13 + ACT-011 capability owners | accepted exact capability receipt；stream前与逐chunkfail closed，allocation/publish前重验 |
| `BLOCK-04-016-18` | native zero-JS/IPC-bytes/path只能由真实Tauri frame与memory/canary scan证明，current无source | ITEM-13/ACT-011 real adapter owners | accepted真实native gates；TS fake只能logic，不关闭security evidence |
| `BLOCK-04-016-19` | current input无exact own-key/ref/key/AbortSignal/array/bounds validation | CTR-ITEM-04-014 | 接受第5.1/6.2节closed descriptors和UTF-8/safe integer limits |
| `BLOCK-04-016-20` | per-item `sessionRef`允许multi-session但lock/snapshot/transaction语义未冻结 | CTR-ITEM-04-014 + ACT-011 | 接受same-owner multi-session与canonical resource lock order，或source明确收窄single Session |
| `BLOCK-04-016-21` | duplicate resourceId/item key、same source ref、input order/output order规则未冻结 | CTR-ITEM-04-014 | resourceId/item key unique；source ref可重复但每ordinal独立stream；result保持input order |
| `BLOCK-04-016-22` | mediaType canonical grammar、Host observed MIME与optional declaredBytes exact关系未冻结 | CTR-ITEM-04-005/014 + ITEM-13 | accepted lowercase canonical MIME；declared若present必须等于both inspections/final bytes |
| `BLOCK-04-016-23` | Session/lineage/retention/head preimage及publish-time revalidation缺失 | ACT-007/008 + CTR-014 | accepted第5.2/5.7/5.8节binding；purging/expired/foreign/in-use drift整批publish0 |
| `BLOCK-04-016-24` | createdAt/retention time与Clock采样/continuity无source | ITEM-02 Clock + CTR-014 | accepted Clock一次；replay/inspect/reconcile Clock0；long stream publish重验Clock continuity规则 |
| `BLOCK-04-016-25` | durable batch/item stages、fact presence、revision与terminal semantics不存在 | CTR-014 / ACT-016 | 接受第4.4/5.3节monotonic command schema1 |
| `BLOCK-04-016-26` | batch/item/source/stream/publish/receipt preimages与deterministic refs不存在 | CTR-014 / ACT-016 | 接受第4.7节domain-separated canonical framing |
| `BLOCK-04-016-27` | exact Application intake/inspect/reconcile API不存在 | CTR-014 / ACT-016 | 接受第5.5节；public只投影intake，inspect/reconcile保持internal |
| `BLOCK-04-016-28` | prerequisite/command-stage/publish/Clock Port method与closed DTO不存在 | CTR-014 / semantic Port owners | 接受第5.7～5.9节method counts和no raw repository/transaction/path |
| `BLOCK-04-016-29` | batch key、item keys、resource heads与logical batch claims不能一次reserve | ACT-011 transaction + ACT-016 command owner | accepted atomic multi-unique reserve；不能顺序claim后补偿 |
| `BLOCK-04-016-30` | atomic publish receipt与snapshots/manifest/head/item-command关系无schema | ACT-007/011 + CTR-014 | 接受第5.4/5.8节one transaction postimage、ordered snapshots与receipt digest |
| `BLOCK-04-016-31` | current seven intake errors不含invalid/not-found/idempotency/revision/integrity/unavailable/storage corrupt | central SessionOperationError owner + CTR-014 | 接受第5.10节combined closed set与safe field legality |
| `BLOCK-04-016-32` | capability/input/existing/source/binding/cap/stream/publish error precedence未冻结 | CTR-014 Behavior | 接受第6.1节；命中后exact call suffix0、foreign/missing同形 |
| `BLOCK-04-016-33` | cancel before/within/between streams及publish fence后的含义未冻结 | CTR-014 Behavior + ITEM-13 | 接受第6.3节；terminal cancel publish0，publish-dispatched先inspect |
| `BLOCK-04-016-34` | timeout/deadline/Host timeout owner缺失 | CTR-014 Behavior | V1无deadline/timer；Host source own bounded call，Application不synthetic timeout |
| `BLOCK-04-016-35` | source stream每个dispatch/response-loss/restart fence无恢复顺序 | ITEM-13 + CTR-014 | 接受第4.5/6.5/8节；unknown只inspect，proved absent才explicit same-command resume |
| `BLOCK-04-016-36` | manifest-set publish response loss无exact inspect/old-new proof | ACT-011 + CTR-014 | accepted deterministic publish ref/fingerprint与absent/committed/unknown inspect |
| `BLOCK-04-016-37` | same/different batch、head race、Session purge、lineage purge、GC、shutdown并发无linearization | CTR-014 + source owners | 接受第6.4节dual claims + sorted transaction locks + producer fences |
| `BLOCK-04-016-38` | error/event/log/fixture中path/body/bytes/owner/grant/native receipt泄漏gate缺失 | architecture + ACT-016 security owner | 接受第6.6/7.4 static/runtime/native canary gates |
| `BLOCK-04-016-39` | Memory/fake capability honesty与production Tauri availability/stale Runtime gate未绑定 | ACT-010/014 + ITEM-02/13 composition | fake标simulated/none；real capability missing fail closed；P0其他methods不受影响 |
| `BLOCK-04-016-40` | `FX-ITEM-04-013`只有stable table行，无producer/schema/count/source pins/oracle | ITEM-04 Plan / ACT-016 | 接受240 local cases、20 mutants与第7.1～7.4节 |
| `BLOCK-04-016-41` | Plan output漏pure Domain与stable fixture，无法容纳closed state/preimages | ITEM-04 Plan | 接受第7.5节exact six-file allowlist |
| `BLOCK-04-016-42` | VAL-010只有单Rust test且cwd下缺`--manifest-path`；无Vitest/TS/source/fixture/security/argv gates | ITEM-04 Plan validation owner | 接受第7.8节16个direct descriptors |
| `BLOCK-04-016-43` | ACT-014-A声明ACT-016是source predecessor，但README execution order把014-A放在016前 | ITEM-04 Plan/README ordering owner | implementation先ACT-016 source、后014-A binding；以dependency而非编号解决，不制造stub/circular gate |
| `BLOCK-04-016-44` | ITEM-30 ACT-011 Pocket Museum conformance仍placeholder，不能反向定义source或宣称MIG-06完成 | ITEM-30 consumer owner | ACT-016 accepted后消费canonical API/receipts并独立生成FX-30-017；无compat intake owner |

解锁顺序：先关闭 `01～08` local resource/native sources与 `09～18` ITEM-13 Host source；再由ITEM-04接受 `19～39` exact Contract/Behavior；Plan/testing关闭 `40～43`；最后consumer关闭 `44`。44项全部accepted前设计状态不能改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

- App可把 `1..32` 个trusted native picker签发的opaque file refs一次交给ResultResource intake，不先在WebView读取或base64编码；
- 每个source由Host直接以256KiB chunks写入不可见encrypted staging；JS/IPC file bytes与path计数恒为0；
- 8～30件Pocket Museum输入、128MiB成功场景只在全部source/manifest验证通过后一次出现完整ordered ResultResource snapshots；
- per-item 512MiB、batch 2GiB及更窄Host/Policy cap在下一allocation/read/publish前fail closed；
- replacement、grant revoke、device/sensitive source、MIME/size drift、invalid lineage、Session purge、cancel或任何item失败时public snapshots count=0；
- same batch key/same input在response loss/restart后返回原receipt；changed input稳定conflict，不重读source或生成第二resource generation；
- source stream/publish outcome unknown只inspect exact durable postimage；未证明old/new时进入reconciliation，不自动reopen/replay；
- complete/partial stages不可公开，只以active producer fence或terminal orphan候选交给ACT-008清理；
- no Host intake capability时仅 `intakeFromHost` structured unavailable，既有P0 ResultResource create/read/list等能力不被拖垮。

覆盖 `M-07`、`REL-03`、`REL-06`、`MIG-06`、`CTR-ITEM-04-005`、`CTR-ITEM-04-006`、`CTR-ITEM-04-014`、`CTR-ITEM-13-013`、`BEH-ITEM-04-006`、`BEH-ITEM-04-011`、`BEH-ITEM-04-021`、`BEH-ITEM-13-011`。本Action不单独关闭Pocket Museum迁移、public package cut或Host native source producer。

### 1.2 本任务唯一交付

owner接受第5节后，本Action恰好交付：

1. pure batch descriptors、command state/reducer与canonical preimages；
2. internal Host resource intake Application service；
3. narrow batch prerequisite/store/Clock semantic Ports；
4. `FX-ITEM-04-013` closed synthetic fixture与independent oracle；
5. focused TypeScript contract/behavior test；
6. real `prologue-host-tauri` cross-owner integration test，只消费accepted ITEM-13/ACT-011 source。

### 1.3 明确非目标

- 不签发/解析file path、不实现picker/root grant/source guard、MIME detector或ITEM-13 source Port；
- 不读取、复制、缓存、log或返回file bytes/path/native handle/ciphertext/key/chunks；
- 不实现ACT-007 single-resource create/read/list/regenerate或复制manifest/ref/head/store owner；
- 不实现ACT-008 retention/purge/GC/key destroy，不在cancel/error path同步delete stage；
- 不实现ACT-011/ITEM-13 production Rust source、crate/workspace/ACL/manifest；本Action只写自己的cross-owner Rust test；
- 不逐项publish后补偿，不用多个single `publish`、JS Promise queue、Memory map或second batch ledger冒充atomic set；
- 不自动重开unknown source、不silent refresh source identity/head/Session/lineage、不last-writer-wins；
- 不创建Operation/Attempt/Event/Usage/Artifact/AppData/Product Source/Exhibit/workspace/preview DTO；
- 不修改ACT-014-A public files、package/API Report/Runtime composition；public binding是accepted source后的独立consumer动作；
- 不把Adeptify/Nexus/CodePilot作为runtime dependency，也不创建compat ResultResource repository。

## 2. 必要背景与系统边界

### 2.1 为什么必须native direct-to-staging

若WebView先执行 `arrayBuffer()` 再调用普通 `ResultResource.create`，128～512MiB文件会同时占用browser buffer、IPC copy、Application working set与Host staging，path/bytes还可能进入错误、event或debug serialization。这既无法证明M-07，也使REL-06的下一allocation前拒绝失效。

正确边界是：public只携opaque source ref与bounded metadata；Host持有file authority，直接把chunks送进storage-owned encrypted staging sink。Application只见ref、count、digest与receipt，不见正文。source identity在inspect、open、每chunk和complete receipt前都由ITEM-13重验。

### 2.2 为什么必须manifest-set transaction

batch的用户语义是all-or-zero visibility，不是“最终大概都成功”。若逐个调用ACT-007 `publish`：

- 第N项失败时前N-1项已经public；
- crash后无法区分补齐还是重复generation；
- compensation purge会破坏immutable/public receipt与可能已建立的consumer ref；
- Session/head/lineage在每项之间可漂移；
- item keys与batch key会成为多个不一致truth。

因此所有stages可分步durable，但全部heads/manifests/item commands/batch receipt必须在一个native owner transaction old-or-new commit。这个transaction仍执行ACT-007 manifest semantics；ACT-016只拥有batch orchestration与command，不建立第二manifest格式。

### 2.3 唯一 owner 矩阵

| fact / capability | 唯一 owner | ACT-016权限 |
|---|---|---|
| Runtime owner/lifecycle/Host capability | ITEM-02 | consume verified identity/capability；不复制Host |
| OpaqueFileRef issuance/grant/source identity/open/read/source receipt | ITEM-13 ACT-009 | exact type import + source methods；不解析path/ref internals |
| Session identity/state/resource binding | ACT-002/007 prerequisite owner | batch bind/validate only；不写Session |
| ResultResource manifest/ref/head/chunk/index/stage meaning | ACT-007 | consume exact manifest proposal/stage sink；不改schema |
| retention/producer fence/orphan eligibility/GC | ACT-008 | mark active/terminal throughaccepted store fact；不purge |
| native encryption/manifest-set transaction/postimage inspect | ACT-011 + ITEM-02 substrate | semantic Store Port consumer；无SQL/path/key/raw transaction |
| batch command/item progress/idempotency/publish set receipt | ACT-016 | 本WO唯一write owner |
| public `intakeFromHost` declaration/facade | ACT-014-A | accepted service identity direct projection |
| Pocket Museum migration recipe/verdict | ITEM-30 ACT-011/018 | downstream receipt consumer only |
| Product Source/Exhibit/preview/workspace | App/Pocket Museum | exact resource/lineage consumer only |

### 2.4 producers / consumers

Producers：

- ITEM-13 ACT-009生产opaque ref、source observation、direct stream与inspect receipt；
- ACT-007生产ResultResource closed metadata、manifest proposal、Session/lineage/head binding；
- ACT-008生产active producer fence/orphan cleanup contract；
- ACT-011/storage生产stages、encrypted sink、atomic manifest-set transaction与postimage；
- ITEM-02生产Runtime identity、Clock、Host capability truth与native workspace。

Consumers：

- ACT-014-A把accepted `intakeFromHost`作为P0 `runtime.resultResources` exact method投影，不wrap service；
- Model/Function/Tool只消费published exact refs，不看到opaque source/stage；
- Pocket Museum/Collision/Flyleaf App adapter把结果映射为产品对象；
- ITEM-30只运行consumer conformance/migration recipe，不改source语义；
- ACT-009 recovery status只读bounded command/stage/receipt状态，不执行stream/publish。

### 2.5 accepted source precondition

ACT-007/008/011与ITEM-13 ACT-009任一仍为target-only、fixture缺失、Rust workspace/adapter/ACL不真实或source pin漂移时，本文第4～8节只是最小source amendment target。executor不得通过本WOlocal interface、fake、ambient declaration、test-only Rust helper或deep import把缺口伪造成accepted source。

## 3. 架构位置与调用链

### 3.1 normal intake

```text
App adapter
→ ACT-014-A ResultResourceP0ApiV1.intakeFromHost
→ HostResourceIntakeService.intakeFromHost
→ lifecycle/capability + closed input + existing command gate
→ HostResourceIntakePrerequisitePort.bindBatch
→ ITEM-13 OpaqueFileSourcePort.inspect (each input ordinal)
→ one accepted Clock sample + total/cap/digest/preimage derivation
→ HostResourceIntakeStorePort.reserveBatch
   (batch key + all item keys + resource heads + all opaque stage targets atomically)
→ for each ordinal:
   command CAS persists stream fence
   → ITEM-13 streamToResourceStaging(sourceRef, opaque stage target)
      → native file read → native encrypted stage sink (256 KiB chunks)
      → JS/IPC bytes/path = 0
   → ITEM-13 post-inspect + store.inspectStage
   → command CAS records exact complete postimages
→ command CAS ready-to-publish + deterministic publish-set fingerprint
→ command CAS publish-dispatched
→ store.publishManifestSet
   (revalidate all source/stage/session/lineage/head/retention facts)
   (one native transaction publishes all manifests/heads/item commands/batch receipt)
→ ordered frozen snapshots + safe receipt ref
```

No canonical Event由本Action自动追加。consumer若需要Operation/Event引用，必须在后续owning command中绑定已published refs；intake receipt本身不是第二event journal。

### 3.2 source stream response loss / recovery

```text
durable item stream-dispatched fence
→ source call response missing or state=unknown
→ no reopen / no next item / publish calls0
→ reconcile same batch key
→ ITEM-13 inspectStagingStream(original stream identity)
→ store.inspectStage(original stage/fingerprint)
   complete + matching postimages → record stream-complete
   authoritative absent → record same-fence resume authorization
   cancelled/rejected → terminal batch, snapshots0
   unknown/mismatch → reconciliation-required
→ only explicit intakeFromHost(same exact command) may resume a proved-absent stream
```

### 3.3 publish response loss / recovery

```text
durable publish-dispatched + publishRef + setFingerprint
→ publish response missing
→ no second publish until inspect
→ store.inspectManifestSet(original publishRef/fingerprint)
   committed → return stored batch receipt
   authoritative absent → inspection=resumable(next=publish-set)
   unknown/malformed → reconciliation-required
→ explicit same command may invoke exact publish only after absent proof
```

### 3.4 cancel / unavailable

```text
capability absent/stale → RESOURCE_UNAVAILABLE; source/store mutation0
new input + signal already aborted → RESOURCE_INTAKE_CANCELLED; Host stream/store write0
abort before publish fence → terminal cancelled; public snapshots0; stages orphan candidates
abort after publish fence → inspect old/new; durable commit wins over abort
```

### 3.5 module responsibilities

| target module | 生产 | 消费 | exact deny |
|---|---|---|---|
| `domain/host-resource-intake.ts` | closed descriptors、command reducer、preimages、IDs、manifest-set proposal | ACT-007 types、shared refs/digest | I/O、Port、Clock、AbortSignal read、source bytes/path |
| `application/host-resource-intake.ts` | intake/inspect/reconcile orchestration、error precedence、fences | pure Domain + narrow Ports + foreign ITEM-13 source type | Store/SQL/Host command/public facade/network/fs |
| `ports/resource-host-intake.ts` | prerequisite/store/Clock semantic boundaries | accepted ACT-007/011/ITEM-02 adapters | repository alias、raw transaction/owner/path/key/bytes/generic invoke |
| `host-resource-intake-v1.json` | 240 synthetic literals/schedules/source pins | independent TS/Rust oracles | real paths/bytes/base64/candidate expected |
| `host-resource-intake.test.ts` | Domain/Application/Port/crash/concurrency/security oracle | deterministic safe fakes | native security/durability claim、source self-approval |
| `item_04_resource_intake.rs` | real cross-crate/IPC/native atomicity/zero-byte conformance | accepted production source only | production implementation、test-only bypass/failpoint in source |

## 4. 技术逻辑

### 4.1 factory / capability preflight

factory构造期校验exact own keys `identity,source,prerequisites,store,clock`；逐个Port验证第5节exact own data-function descriptors，拒绝accessor/inherited/symbol/extra/generic invoke/Proxy getter异常。factory capture+bind一次并freeze descriptor snapshot，后续不重读caller mutable object。

production capability必须同时证明：source protocol1、native direct staging、256KiB chunks、zero JS/IPC bytes、atomic manifest set、postimage inspection、encrypted staging、max item/batch/open stages。任一缺失整体intake unavailable；不能fallback到JS `arrayBuffer()`、ordinary create、Memory stage或逐项publish。

### 4.2 new batch exact control order

1. lifecycle/capability gate，不读取input getter；
2. closed batch/item descriptors、AbortSignal brand、refs/keys/arrays/kind/retention/MIME/safe integer/bounds；copy+freeze metadata；
3. deriveowner-bound batch-key digest并`store.getCommand`；existing走4.3，changed=`IDEMPOTENCY_CONFLICT`且其余Port0；
4. new command若signal已aborted，返回`RESOURCE_INTAKE_CANCELLED`，prerequisite/source/Clock/store write0；
5. `prerequisites.bindBatch`一次，验证result order/count/session/head/lineage/retention/fence/digests；
6. 按input ordinal调用source `inspect`各一次；任一invalid/denied/replaced/capability/malformed立即停止，后续source calls0、local write0；
7. exact比较source identity/ref grant、observed MIME、optional declaredBytes、per-item max与Host/Policy effective cap；累计observed bytes且检查batch cap；
8. Clock sample一次；验证continuity、retention until与capability validity，derive all canonical descriptors/preimages/refs；
9. `store.reserveBatch`一个transaction原子claim batch key、全部item keys、resource heads与all stage targets；same command读取winner，任一conflict stage/stream0；
10. 对每个ordinal在进入stream前重查signal；abort则CAS terminal cancelled，remaining source streams0；
11. CAS item `reserved→stream-dispatched`，先持久化streamRef/fingerprint/stage target；
12. 再调用ITEM-13 `streamToResourceStaging`一次，`maxBytes=min(itemMax,effectiveHostCap,remainingBatchCap)`；Application不消费chunk；
13. response complete后依次调用source `inspect` post-check与store `inspectStage`，验证identity/MIME/bytes/chunks/content/stage/receipt digests exact；
14. CAS记录item `stream-complete`；cancelled/rejected则batch terminal且publish0；unknown/malformed进入reconciliation且下一item0；
15. 全部item complete后pure构造ordered manifest proposals/set fingerprint，CAS `streaming→ready-to-publish`；
16. 再检查signal；aborted则CAS terminal cancelled，publish0；
17. CAS `ready-to-publish→publish-dispatched`，先持久化publishRef/fingerprint与expected complete set；
18. `store.publishManifestSet` exact一次；adapter在one transaction内重验command revision、all stages、heads、Session/lineage/retention与source-safe postimages，写全部manifests/heads/item commands/committed batch receipt；
19. response loss只inspect；valid committed receipt后返回按input ordinal排列、fresh recursively frozen的result。

源在步骤6后至12前被replace/revoke仍由ITEM-13 open/read/per-chunk/complete复验捕获。步骤13 post-inspect是额外cross-check，不替代Host逐I/O guard。

### 4.3 existing command / replay

- `committed`：source/prerequisite/Clock/stage/publish calls0；验证command/result digest，返回原snapshots/receipt且`replayed=true`；
- `cancelled`：所有effect0，稳定replay `RESOURCE_INTAKE_CANCELLED`；retry必须new logical batch，经orphan owner规则处理；
- `rejected`：所有effect0，replay原safe error code/item index；不重新inspect以“看看现在是否好了”；
- `prepared`：验证stored facts；signal允许时从第一个reserved item继续；
- `streaming`：找到最小non-complete ordinal；若有stream-dispatched fence，必须先inspect；proved absent才标resume-authorized，unknown不得stream；
- `ready-to-publish`：source calls0；explicit intake可持久化publish fence并调用exact set；
- `publish-dispatched`：先inspect；committed→return，absent→resumable，unknown→reconcile；
- codec/digest/revision/stage/presence/order/cross-row mismatch：`STORAGE_CORRUPT`，下一Port/effect0。

raw signal与Abort reason不进入command fingerprint。same key在cancelled/rejected/committed后不随新signal改变terminal事实。

### 4.4 command state / exact fact presence

```text
prepared
  → streaming (per-item reserved → stream-dispatched → stream-complete)
  → ready-to-publish
  → publish-dispatched
  → committed

prepared | streaming | ready-to-publish
  → cancelled

streaming
  → rejected
```

`stream-dispatched`在unknown时不转terminal；inspection projection为`reconciliation-required`。authoritative absent只追加`resumeAuthorizationDigest`，仍使用same streamRef/fingerprint/stage，不创建新attempt identity。

| batch stage | required facts |
|---|---|
| `prepared` | identity/input/bindings/observations/Clock/batch+item+head claims/all stage targets |
| `streaming` | prepared facts + each item monotonic status/fence/source+stage postimages/resume proof |
| `ready-to-publish` | all items complete + ordered manifest proposals/set digest |
| `publish-dispatched` | deterministic publishRef/fingerprint + original ready set |
| `committed` | atomic receipt + ordered immutable snapshots/result digest |
| `cancelled` | cancel boundary/item ordinal + terminal digest；无publish receipt |
| `rejected` | safe source/error code/item ordinal + terminal digest；无publish receipt |

revision integer `1..2147483647`，每个CAS fact append恰好+1。existing facts必须canonical byte-equivalent；不存在terminal reopen、item ordinal回退、source identity refresh、stage replacement、manifest rewrite或committed rollback。

### 4.5 crash / response-loss fences

| fence | restart fact | only legal recovery | forbidden |
|---|---|---|---|
| before reserve | no local command/stage | full preflight | infersource still same |
| reserve response lost | batch command absent或prepared | get by key/fingerprint | second reserve with changed input |
| after reserve before first stream | prepared + all opaque stages | same command continue/cancel | publish empty/partial |
| before each source call | streamRef/fingerprint durable | inspect first on restart | call then write fence |
| source call before response | stage may be absent/partial/complete | source+stage exact inspect | auto reopen/new stream ID |
| source complete before command CAS | complete stage postimage | inspect then record same receipt | trust Host exception/result alone |
| between items | previous complete、remaining reserved | continue next ordinal | parallel skip/reorder |
| ready set before publish fence | no publish invoked | explicit same command fence | refresh heads/session/lineage |
| publish fence before call | exact set/publish identity durable | inspect first after restart | new publish identity |
| manifest-set commit before response | all public old或all new | inspect exact postimage | sequential fill missing manifests |
| committed command before response | durable result | same-key replay | second generation |

stage cleanup failure不改变cancel/reject/commit result；ACT-008后置处理。任何无法证明absent/committed的inspection都保持reconciliation，不用exception或public list count猜old/new。

### 4.6 idempotency / CAS / concurrency core

- batch unique claim：owner + raw batch key digest；same key changedordered descriptor conflict；
- item unique claims：owner + item idempotency digest + resourceId/head preimage；all claims与all stage targets在一个transaction；
- logical batch digest绑定ordereditems、source refs/fingerprints、Session/lineage/retention、caps；different key same logical batch不能第二publish；
- item/source input order是Contract，snapshots保持same order；resourceId与item key各自batch内unique；同sourceRef可在不同ordinal出现，但每项独立inspect/stream/stage/receipt；
- within-batch stream固定serial；different batch并发由owner-bound reserve、stage capacity与publish transaction裁决；
- publish locks按canonical `(sessionRef.id, resourceId)` byte order取得，杜绝multi-session deadlock；actual source若选择single Session必须先改CTR并version review；
- Session/archive/purge、lineage purge、head revision与retention drift在publish transaction重验，任一变化all publish0；
- active producer fence阻止GC；terminal command后只有ACT-008 lease/eligibility可以claim orphan；
- no process mutex、JS queue、unbounded scan、`Promise.all` streams、last-write-wins或compensation delete。

### 4.7 canonical framing / preimages

所有digest为SHA-256，输出`sha256:<64 lowercase hex>`。`FRAME(x)` exact为4-byte unsigned big-endian UTF-8 byte length + bytes；单frame≤65535 bytes。canonical JSON使用fixed key order、无whitespace；optional absent省略，禁止`undefined`。refs使用source canonical encoding，不从object enumeration生成。

batch idempotency digest：

```text
sha256(UTF8("prologue.host-resource-intake.batch-key.v1\0")
  || FRAME(ownerNamespaceDigest) || FRAME(raw batchIdempotencyKey))
```

item idempotency digest：

```text
sha256(UTF8("prologue.host-resource-intake.item-key.v1\0")
  || FRAME(ownerNamespaceDigest) || FRAME(raw item idempotencyKey))
```

item descriptor canonical key order：

```text
ordinal,resourceId,sessionRef,sourceRef,sourceIdentityFingerprint,
kind,mediaType,declaredBytes,maxBytes,lineage,retention,
itemIdempotencyKeyDigest,sessionFenceDigest,lineageSetDigest,
expectedHeadRevision
```

item digest domain `prologue.host-resource-intake.item.v1\0`。batch command fingerprint canonical key order：

```text
schemaVersion,ownerNamespaceDigest,batchIdempotencyKeyDigest,
maxTotalBytes,atomicPublish,itemDigests,acceptedClockDigest,
capabilityReceiptDigest
```

domain `prologue.host-resource-intake.command.v1\0`。batchRef、receiptRef、publishRef分别用domains `prologue.host-resource-intake.ref.v1\0`、`prologue.host-resource-intake.receipt-ref.v1\0`、`prologue.host-resource-intake.publish-ref.v1\0` over command fingerprint；stage/stream identities绑定command fingerprint + ordinal + item digest。

stream fingerprint canonical keys：

```text
streamRef,batchRef,ordinal,sourceRef,sourceIdentityFingerprint,
stagingRef,stagingCapabilityDigest,chunkBytes,effectiveMaxBytes
```

manifest-set digest canonical keys：

```text
publishRef,commandFingerprint,orderedManifestDigests,
orderedStageReceiptDigests,orderedSourceReceiptDigests,
orderedExpectedHeadRevisions,acceptedClockDigest
```

durable result digest绑定schemaVersion、batchRef、receiptRef、ordered snapshot refs+manifest digests、totalBytes、publishedAtMs；`replayed`固定false且不进入digest，API replay只改变returned copy。

## 5. Contract

> 下列是解除blocker所需的最小 source amendment target，不是current accepted export。unique owner可接受byte-equivalent且更安全的shape；接受前必须同步Plan/Contract/Behavior、本页与fixtures，executor不得用local alias、ambient declaration或test fake补猜。

### 5.1 public-consumed input / result / internal inspection

```ts
export type HostResourceIntakeSha256 = `sha256:${string}`;

export interface HostResultResourceSourceInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly sourceRef: OpaqueFileRef;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly declaredBytes?: number;
  readonly maxBytes: number;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
}

export interface HostResultResourceBatchInput {
  readonly items: readonly HostResultResourceSourceInput[];
  readonly maxTotalBytes: number;
  readonly atomicPublish: true;
  readonly signal?: AbortSignal;
  readonly batchIdempotencyKey: string;
}

export interface HostResourceIntakeResultV1 {
  readonly snapshots: readonly ResultResourceSnapshot[];
  readonly receiptRef: ExactRef<"resource-intake-receipt">;
  readonly totalBytes: number;
  readonly replayed: boolean;
}

export type HostResourceIntakeInspectionV1 =
  | Readonly<{ readonly status: "not-found" }>
  | Readonly<{
      readonly status: "in-progress";
      readonly batchRef: ExactRef<"resource-intake">;
      readonly stage: "prepared" | "streaming" | "ready-to-publish";
      readonly nextItemIndex: number | null;
    }>
  | Readonly<{
      readonly status: "resumable";
      readonly batchRef: ExactRef<"resource-intake">;
      readonly next:
        | Readonly<{ readonly kind: "source-stream"; readonly itemIndex: number }>
        | Readonly<{ readonly kind: "publish-set" }>;
    }>
  | Readonly<{
      readonly status: "committed";
      readonly result: HostResourceIntakeResultV1;
    }>
  | Readonly<{
      readonly status: "cancelled";
      readonly batchRef: ExactRef<"resource-intake">;
      readonly itemIndex: number | null;
    }>
  | Readonly<{
      readonly status: "rejected";
      readonly batchRef: ExactRef<"resource-intake">;
      readonly itemIndex: number;
      readonly code:
        | "RESOURCE_SOURCE_INVALID"
        | "RESOURCE_SOURCE_REPLACED"
        | "RESOURCE_SOURCE_DENIED"
        | "RESOURCE_TOO_LARGE"
        | "RESOURCE_BATCH_TOO_LARGE"
        | "RESOURCE_INTEGRITY_FAILED";
    }>
  | Readonly<{
      readonly status: "reconciliation-required";
      readonly batchRef: ExactRef<"resource-intake">;
      readonly uncertain:
        | Readonly<{ readonly kind: "source-stream"; readonly itemIndex: number }>
        | Readonly<{ readonly kind: "publish-set" }>;
    }>;
```

Input own keys exact。items `1..32`，array copied/frozen且ordinal是Contract。`resourceId`、item/batch idempotency key UTF-8 `1..256` bytes、safe ASCII grammar由accepted shared validator冻结；resourceId与item key各自batch内unique。`maxBytes` integer `1048576..536870912`，`maxTotalBytes` integer `1048576..2147483648`；observed file可为0 bytes。`declaredBytes`若present为integer `0..maxBytes`并须等于pre/post source observation与complete stage bytes。signal只接受real `AbortSignal`，不进入preimage。

result snapshots exact input order、count exact input count、all state published。`totalBytes`是safe integer exact sum；`replayed`只改returned copy。public ACT-014-A只投影`intakeFromHost`；inspection/reconcile不export V1 public。

### 5.2 prerequisite / source / stage observations

```ts
export interface HostResourceIntakeBindingV1 {
  readonly schemaVersion: 1;
  readonly itemIndex: number;
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly sessionFenceDigest: HostResourceIntakeSha256;
  readonly expectedHeadRevision: number;
  readonly lineageManifests:
    readonly ResultResourcePublishedManifestV1[];
  readonly lineageSetDigest: HostResourceIntakeSha256;
  readonly retentionDigest: HostResourceIntakeSha256;
  readonly bindingDigest: HostResourceIntakeSha256;
}

export interface HostResourceIntakeStageTargetV1 {
  readonly schemaVersion: 1;
  readonly itemIndex: number;
  readonly stageRef: ExactRef<"resource-staging">;
  readonly stagingCapabilityDigest: HostResourceIntakeSha256;
  readonly producerFenceDigest: HostResourceIntakeSha256;
  readonly authorityDigest: HostResourceIntakeSha256;
  readonly targetDigest: HostResourceIntakeSha256;
}

export type HostResourceIntakeStageObservationV1 =
  | Readonly<{ readonly state: "absent" }>
  | Readonly<{
      readonly state: "receiving";
      readonly stageRef: ExactRef<"resource-staging">;
      readonly streamFingerprint: HostResourceIntakeSha256;
      readonly durableBytes: number;
      readonly nextChunkIndex: number;
      readonly observationDigest: HostResourceIntakeSha256;
    }>
  | Readonly<{
      readonly state: "complete";
      readonly stageRef: ExactRef<"resource-staging">;
      readonly streamFingerprint: HostResourceIntakeSha256;
      readonly byteLength: number;
      readonly chunkCount: number;
      readonly contentDigest: HostResourceIntakeSha256;
      readonly chunkIndexRootDigest: HostResourceIntakeSha256;
      readonly stageReceiptDigest: HostResourceIntakeSha256;
    }>
  | Readonly<{ readonly state: "unknown" }>;
```

bindings result count/order exact；each session/lineage/ref same owner且published/visible，head revision integer `0..2147483647`。lineage first-occurrence order由ACT-007规则决定，Application不自行sort或query repository。stage target只可交给matching ITEM-13 source call；不可serialize到public/event/error/log/fixture literal。

### 5.3 durable batch command

```ts
export type HostResourceIntakeItemStatusV1 =
  | "reserved"
  | "stream-dispatched"
  | "stream-complete"
  | "stream-cancelled"
  | "stream-rejected";

export type HostResourceIntakeBatchStageV1 =
  | "prepared"
  | "streaming"
  | "ready-to-publish"
  | "publish-dispatched"
  | "committed"
  | "cancelled"
  | "rejected";

export interface HostResourceIntakeItemRecordV1 {
  readonly itemIndex: number;
  readonly itemFingerprint: HostResourceIntakeSha256;
  readonly itemIdempotencyKeyDigest: HostResourceIntakeSha256;
  readonly input: Omit<HostResultResourceSourceInput, "idempotencyKey">;
  readonly binding: HostResourceIntakeBindingV1;
  readonly sourceObservation: OpaqueFileSourceObservationV1;
  readonly stageTarget: HostResourceIntakeStageTargetV1;
  readonly status: HostResourceIntakeItemStatusV1;
  readonly streamRef: ExactRef<"opaque-file-stream"> | null;
  readonly streamFingerprint: HostResourceIntakeSha256 | null;
  readonly resumeAuthorizationDigest: HostResourceIntakeSha256 | null;
  readonly sourceReceipt: OpaqueFileStagingStreamReceiptV1 | null;
  readonly postSourceObservation: OpaqueFileSourceObservationV1 | null;
  readonly stageObservation: HostResourceIntakeStageObservationV1 | null;
  readonly terminalErrorCode:
    | "RESOURCE_SOURCE_INVALID"
    | "RESOURCE_SOURCE_REPLACED"
    | "RESOURCE_SOURCE_DENIED"
    | "RESOURCE_TOO_LARGE"
    | "RESOURCE_BATCH_TOO_LARGE"
    | "RESOURCE_INTEGRITY_FAILED"
    | null;
}

export interface HostResourceIntakeCommandRecordV1 {
  readonly schemaVersion: 1;
  readonly batchRef: ExactRef<"resource-intake">;
  readonly receiptRef: ExactRef<"resource-intake-receipt">;
  readonly ownerNamespaceDigest: HostResourceIntakeSha256;
  readonly batchIdempotencyKeyDigest: HostResourceIntakeSha256;
  readonly commandFingerprint: HostResourceIntakeSha256;
  readonly logicalBatchDigest: HostResourceIntakeSha256;
  readonly acceptedClock: ClockReading;
  readonly capabilityReceiptDigest: HostResourceIntakeSha256;
  readonly maxTotalBytes: number;
  readonly stage: HostResourceIntakeBatchStageV1;
  readonly items: readonly HostResourceIntakeItemRecordV1[];
  readonly publishRef: ExactRef<"resource-manifest-set-publish"> | null;
  readonly publishFingerprint: HostResourceIntakeSha256 | null;
  readonly publishSet: HostResourceIntakePublishSetV1 | null;
  readonly committedReceipt: HostResourceIntakeCommittedReceiptV1 | null;
  readonly terminalItemIndex: number | null;
  readonly terminalDigest: HostResourceIntakeSha256 | null;
}

export interface HostResourceIntakeCommandEnvelopeV1 {
  readonly revision: number;
  readonly valueDigest: HostResourceIntakeSha256;
  readonly record: HostResourceIntakeCommandRecordV1;
}
```

raw item/batch keys、AbortSignal、path/bytes/handle不持久化。prepared：all items reserved且stream/publish/terminal fields null；streaming：至少一个dispatch或complete，item facts monotonic；ready：all complete + publish set present、publish identity null；publish-dispatched：publish identity present；committed：committed receipt present、terminal null；cancelled/rejected：terminal index/digest present、publish receipt null。stream-dispatched无receipt时可能投影in-progress/resumable/reconcile，由exact inspection proof裁决。

### 5.4 publish set / committed receipt

```ts
export interface HostResourceIntakeManifestProposalV1 {
  readonly itemIndex: number;
  readonly stageRef: ExactRef<"resource-staging">;
  readonly sourceReceiptDigest: HostResourceIntakeSha256;
  readonly stageReceiptDigest: HostResourceIntakeSha256;
  readonly expectedHeadRevision: number;
  readonly manifest:
    Omit<ResultResourcePublishedManifestV1, "manifestDigest">;
  readonly manifestDigest: HostResourceIntakeSha256;
  readonly proposalDigest: HostResourceIntakeSha256;
}

export interface HostResourceIntakePublishSetV1 {
  readonly schemaVersion: 1;
  readonly publishRef: ExactRef<"resource-manifest-set-publish">;
  readonly batchRef: ExactRef<"resource-intake">;
  readonly commandFingerprint: HostResourceIntakeSha256;
  readonly proposals: readonly HostResourceIntakeManifestProposalV1[];
  readonly totalBytes: number;
  readonly setDigest: HostResourceIntakeSha256;
}

export interface HostResourceIntakeCommittedReceiptV1 {
  readonly schemaVersion: 1;
  readonly batchRef: ExactRef<"resource-intake">;
  readonly receiptRef: ExactRef<"resource-intake-receipt">;
  readonly publishRef: ExactRef<"resource-manifest-set-publish">;
  readonly commandFingerprint: HostResourceIntakeSha256;
  readonly setDigest: HostResourceIntakeSha256;
  readonly snapshots: readonly ResultResourceSnapshot[];
  readonly totalBytes: number;
  readonly publishedAtMs: number;
  readonly receiptDigest: HostResourceIntakeSha256;
}
```

proposals/snapshots count/order exact items。manifest semantics、ref/revision/digest/lineage/retention/created time只复用accepted ACT-007；本Actionwrapper不能新增product fields。`publishManifestSet` transaction同时写all manifests/heads、per-item resource command facts、batch committed command/receipt；任一constraint/head/fence/digest失败transaction rollback，public count0。

### 5.5 pure Domain API

```ts
export type HostResourceIntakeDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{
      readonly status: "error";
      readonly code:
        | "RESOURCE_INVALID"
        | "RESOURCE_TOO_LARGE"
        | "RESOURCE_BATCH_TOO_LARGE"
        | "RESOURCE_INTEGRITY_FAILED";
      readonly itemIndex?: number;
    }>;

export function validateHostResourceIntakeInput(
  input: unknown,
): HostResourceIntakeDomainResult<HostResultResourceBatchInput>;

export function deriveHostResourceIntakeReservation(input: Readonly<{
  identity: RuntimeIdentity;
  command: HostResultResourceBatchInput;
  bindings: readonly HostResourceIntakeBindingV1[];
  observations: readonly OpaqueFileSourceObservationV1[];
  acceptedClock: ClockReading;
  capabilityReceiptDigest: HostResourceIntakeSha256;
}>): HostResourceIntakeDomainResult<HostResourceIntakeReserveProposalV1>;

export function proposeHostResourceIntakeAdvance(input: Readonly<{
  current: HostResourceIntakeCommandEnvelopeV1;
  targetStage?: HostResourceIntakeBatchStageV1;
  itemIndex?: number;
  targetItemStatus?: HostResourceIntakeItemStatusV1;
  sourceReceipt?: OpaqueFileStagingStreamReceiptV1;
  postSourceObservation?: OpaqueFileSourceObservationV1;
  stageObservation?: HostResourceIntakeStageObservationV1;
  resumeAuthorizationDigest?: HostResourceIntakeSha256;
  terminalErrorCode?: HostResourceIntakeErrorCodeV1;
}>): HostResourceIntakeDomainResult<HostResourceIntakeCommandRecordV1>;

export function deriveHostResourceIntakePublishSet(
  command: HostResourceIntakeCommandEnvelopeV1,
): HostResourceIntakeDomainResult<HostResourceIntakePublishSetV1>;

export function projectHostResourceIntakeResult(
  command: HostResourceIntakeCommandEnvelopeV1,
  replayed: boolean,
): HostResourceIntakeDomainResult<HostResourceIntakeResultV1>;
```

functions pure/sync/non-throwing、fresh recursively frozen；不读signal状态、不做I/O/Clock/Port/Host/Store。validator拒绝accessor/symbol/inherited/extra keys；Domain只消费source/resource owners已验证的safe facts，不解析opaque ref internals或manifest business meaning。

### 5.6 ITEM-13 source Contract 最小 amendment target

```ts
export interface OpaqueFileSourceCapabilitiesV1 {
  readonly schemaVersion: 1;
  readonly protocolVersion: 1;
  readonly directToResourceStaging: true;
  readonly chunkBytes: 262144;
  readonly zeroJsIpcFileBytes: true;
  readonly zeroJsIpcAbsolutePath: true;
  readonly maxSourceBytes: number;
  readonly maxOpenStreams: number;
  readonly capabilityReceiptDigest: HostResourceIntakeSha256;
}

export interface OpaqueFileSourceObservationV1 {
  readonly schemaVersion: 1;
  readonly sourceRef: OpaqueFileRef;
  readonly sourceRefDigest: HostResourceIntakeSha256;
  readonly grantRevision: number;
  readonly sourceIdentityFingerprint: HostResourceIntakeSha256;
  readonly byteLength: number;
  readonly mediaType: string;
  readonly capabilityReceiptRef: ExactRef<"capability-receipt">;
  readonly capabilityReceiptDigest: HostResourceIntakeSha256;
  readonly observationDigest: HostResourceIntakeSha256;
}

export interface OpaqueFileStagingStreamReceiptV1 {
  readonly schemaVersion: 1;
  readonly streamRef: ExactRef<"opaque-file-stream">;
  readonly streamFingerprint: HostResourceIntakeSha256;
  readonly sourceRefDigest: HostResourceIntakeSha256;
  readonly sourceIdentityFingerprint: HostResourceIntakeSha256;
  readonly stagingRef: ExactRef<"resource-staging">;
  readonly byteLength: number;
  readonly chunkCount: number;
  readonly contentDigest: HostResourceIntakeSha256;
  readonly state: "complete" | "cancelled" | "rejected";
  readonly rejectionCode:
    | "FILE_SOURCE_INVALID"
    | "FILE_SOURCE_REPLACED"
    | "FILE_SOURCE_DENIED"
    | "FILE_SOURCE_TOO_LARGE"
    | null;
  readonly hostReceiptRef: ExactRef<"opaque-file-stream-receipt">;
  readonly receiptDigest: HostResourceIntakeSha256;
}

export type OpaqueFileStagingStreamInspectionV1 =
  | Readonly<{ readonly status: "absent"; readonly inspectionDigest: HostResourceIntakeSha256 }>
  | Readonly<{ readonly status: "complete" | "cancelled" | "rejected"; readonly receipt: OpaqueFileStagingStreamReceiptV1 }>
  | Readonly<{ readonly status: "unknown"; readonly inspectionDigest: HostResourceIntakeSha256 }>;

export interface OpaqueFileSourcePort {
  capabilities(): Promise<OpaqueFileSourceCapabilitiesV1>;
  inspect(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
  }>): Promise<OpaqueFileSourceObservationV1>;
  streamToResourceStaging(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
    expectedSourceIdentityFingerprint: HostResourceIntakeSha256;
    stageTarget: HostResourceIntakeStageTargetV1;
    streamRef: ExactRef<"opaque-file-stream">;
    streamFingerprint: HostResourceIntakeSha256;
    chunkBytes: 262144;
    maxBytes: number;
    signal?: AbortSignal;
  }>): Promise<
    | OpaqueFileStagingStreamReceiptV1
    | Readonly<{ readonly state: "unknown"; readonly streamRef: ExactRef<"opaque-file-stream"> }>
  >;
  inspectStagingStream(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
    stageTarget: HostResourceIntakeStageTargetV1;
    streamRef: ExactRef<"opaque-file-stream">;
    streamFingerprint: HostResourceIntakeSha256;
  }>): Promise<OpaqueFileStagingStreamInspectionV1>;
}
```

此block只能由ITEM-13 source接受/export；ACT-016不得写同名file或re-export。method count exact4。inspectStream只读Host journal/stage-safe postimage，不open/read source。Host在open/每chunk/complete前复验owner/grant/identity/type；receipt/error无path/bytes/handle/owner/raw Host cause。

### 5.7 batch prerequisite Port

```ts
export interface HostResourceIntakePrerequisitePort {
  bindBatch(input: Readonly<{
    items: readonly Readonly<{
      itemIndex: number;
      resourceId: string;
      sessionRef: ExactRef<"session">;
      kind: ResultResourceKind;
      mediaType: string;
      lineage: readonly ExactRef<"result-resource">[];
      retention: ResultResourceRetention;
    }>[];
  }>): Promise<Readonly<{
    bindings: readonly HostResourceIntakeBindingV1[];
    batchBindingDigest: HostResourceIntakeSha256;
  }>>;
}
```

method count exact1。factory owner-bound；input/output无owner/repository/query/callback。adapter从accepted Session/Resource owners取得同一consistent binding window；foreign/missing/purging/expired同形。它不reserve head、不创建stage、不写use relation。

### 5.8 authoritative intake Store Port

```ts
export interface HostResourceIntakeStoreCapabilitiesV1 {
  readonly schemaVersion: 1;
  readonly encryptedAtRest: true;
  readonly atomicManifestSetPublish: true;
  readonly manifestSetInspection: true;
  readonly maxBatchItems: number;
  readonly maxItemBytes: number;
  readonly maxBatchBytes: number;
  readonly maxOpenStages: number;
  readonly capabilityReceiptDigest: HostResourceIntakeSha256;
}

export type HostResourceIntakeReserveResultV1 =
  | Readonly<{ readonly kind: "reserved" | "same-command"; readonly command: HostResourceIntakeCommandEnvelopeV1 }>
  | Readonly<{ readonly kind: "conflict"; readonly code: "IDEMPOTENCY_CONFLICT" | "REVISION_CONFLICT" }>;

export type HostResourceManifestSetInspectionV1 =
  | Readonly<{ readonly status: "absent"; readonly inspectionDigest: HostResourceIntakeSha256 }>
  | Readonly<{ readonly status: "committed"; readonly command: HostResourceIntakeCommandEnvelopeV1; readonly receipt: HostResourceIntakeCommittedReceiptV1 }>
  | Readonly<{ readonly status: "unknown"; readonly inspectionDigest: HostResourceIntakeSha256 }>;

export interface HostResourceIntakeStorePort {
  capabilities(): Promise<HostResourceIntakeStoreCapabilitiesV1>;
  getCommand(input: Readonly<{
    batchIdempotencyKeyDigest: HostResourceIntakeSha256;
  }>): Promise<HostResourceIntakeCommandEnvelopeV1 | null>;
  reserveBatch(input: Readonly<{
    proposal: HostResourceIntakeReserveProposalV1;
  }>): Promise<HostResourceIntakeReserveResultV1>;
  advance(input: Readonly<{
    current: HostResourceIntakeCommandEnvelopeV1;
    next: HostResourceIntakeCommandRecordV1;
  }>): Promise<HostResourceIntakeCommandEnvelopeV1>;
  inspectStage(input: Readonly<{
    stageTarget: HostResourceIntakeStageTargetV1;
    streamFingerprint: HostResourceIntakeSha256;
  }>): Promise<HostResourceIntakeStageObservationV1>;
  publishManifestSet(input: Readonly<{
    current: HostResourceIntakeCommandEnvelopeV1;
    publishSet: HostResourceIntakePublishSetV1;
  }>): Promise<Readonly<{
    command: HostResourceIntakeCommandEnvelopeV1;
    receipt: HostResourceIntakeCommittedReceiptV1;
  }>>;
  inspectManifestSet(input: Readonly<{
    publishRef: ExactRef<"resource-manifest-set-publish">;
    publishFingerprint: HostResourceIntakeSha256;
  }>): Promise<HostResourceManifestSetInspectionV1>;
}
```

method count exact7。`reserveBatch`一个transaction enforce batch key、logical digest、all item keys、resourceId/head claims并创建all stage authorities；output须由Domain完整验证。`publishManifestSet`一个transaction重验all preimages并同时commit all public facts。Port无raw owner/SQL/table/path/key/bytes/chunk/transaction/lease/callback/generic map；adapter不能用looped single publish实现。

### 5.9 Application service / Clock

```ts
export interface HostResourceIntakeClockPort {
  sampleClock(): Promise<ClockReading>;
}

export interface HostResourceIntakeService {
  intakeFromHost(
    input: HostResultResourceBatchInput,
  ): Promise<HostResourceIntakeResultV1>;
  inspect(input: Readonly<{
    batchIdempotencyKey: string;
  }>): Promise<HostResourceIntakeInspectionV1>;
  reconcile(input: Readonly<{
    batchIdempotencyKey: string;
  }>): Promise<HostResourceIntakeInspectionV1>;
}

export function createHostResourceIntakeService(input: Readonly<{
  identity: RuntimeIdentity;
  source: OpaqueFileSourcePort;
  prerequisites: HostResourceIntakePrerequisitePort;
  store: HostResourceIntakeStorePort;
  clock: HostResourceIntakeClockPort;
}>): HostResourceIntakeService;
```

`inspect`只调用store get；source/prerequisite/stage/Clock0。`reconcile`只对已有stream/publish fence调用exact inspect并可CAS记录definitive postimage/resume proof；不得stream/publish/open source。`intakeFromHost`是唯一effect dispatch path。Clock首次new command采一次；existing/inspect/reconcile Clock0。

### 5.10 stable errors

```ts
export type HostResourceIntakeErrorCodeV1 =
  | "RESOURCE_INVALID"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_SOURCE_INVALID"
  | "RESOURCE_SOURCE_REPLACED"
  | "RESOURCE_SOURCE_DENIED"
  | "RESOURCE_TOO_LARGE"
  | "RESOURCE_BATCH_TOO_LARGE"
  | "RESOURCE_INTAKE_CANCELLED"
  | "IDEMPOTENCY_CONFLICT"
  | "REVISION_CONFLICT"
  | "RESOURCE_INTEGRITY_FAILED"
  | "RESOURCE_UNAVAILABLE"
  | "RESOURCE_INTAKE_RECONCILIATION_REQUIRED"
  | "STORAGE_CORRUPT";

export interface HostResourceIntakeErrorV1 extends Error {
  readonly code: HostResourceIntakeErrorCodeV1;
  readonly operation: "intake" | "inspect" | "reconcile";
  readonly retry:
    | "never"
    | "same_command"
    | "new_command"
    | "after_reconcile"
    | "after_source_recovery";
  readonly recovery:
    | "fix_input"
    | "reauthorize_source"
    | "replace_source_ref"
    | "reduce_batch"
    | "refresh_resource_refs"
    | "inspect_receipt"
    | "restore_capability"
    | "repair_storage";
  readonly batchRef?: ExactRef<"resource-intake">;
  readonly receiptRef?: ExactRef<"resource-intake-receipt">;
  readonly itemIndex?: number;
  readonly currentRevision?: number;
  readonly causeRef?: string;
}
```

error由central `SessionOperationError` owner创建；Application不建第二class/open wrapper。`message` exact code。safe optional fields只如上；无resourceId/source ref/existence、Session/lineage/owner/grant/fingerprint/MIME/path/body/bytes/handle/stage/native receipt/raw cause/Abort reason/stack/SQL。

### 5.11 Contract 六要素

| surface | input | output | stable errors | Mock / consumer | version |
|---|---|---|---|---|---|
| public-consumed intake | ordered opaque refs + resource metadata/caps/keys/signal | ordered all-or-zero snapshots + receipt | closed resource/intake set | ACT-014-A、Pocket Museum/Collision/Flyleaf | intake protocol1 |
| inspect/reconcile | batch key | bounded stage/result/uncertainty | corrupt/reconcile | recovery/status/operator | inspection1 |
| source Port | owner + opaque source + opaque stage target | bounded observations/receipts/status | FILE_SOURCE closed set mapped once | ITEM-13 real/fake | ITEM-13 protocol1 |
| prerequisite Port | ordered resource metadata | consistent bindings/digest | not-found/integrity | ACT-007 adapter | binding1 |
| Store Port | closed proposals/CAS/set | command/stage/atomic receipt/status | idem/revision/storage/reconcile | ACT-011 real + ACT-010 fake | command/store1 |
| Clock | none | accepted Clock reading | Clock safe error | ITEM-02 fake/real | shared Clock1 |

Breaking：input own keys/order/bounds、item/batch state/presence、preimages、Port methods、source/stage/publish receipt、manifest-set atomicity、error/cancel/unknown/orphan semantics变化。新增optional source metadata也须closed schema minor review；不能silent accept unknown fields。

## 6. 行为与边界

### 6.1 error precedence / exact call suffix

同一次调用只返回最先命中的错误；命中后右侧及后续effect calls exact0。source的`FILE_SOURCE_*`只在Application边界映射一次，open exception/message不能覆盖closed verdict：

| 顺序 | condition | exact outcome / later calls |
|---:|---|---|
| 1 | Runtime/source/store capability absent、stale、malformed或不支持native atomic set | `RESOURCE_UNAVAILABLE`；input getter、prerequisite/source/store mutation=0 |
| 2 | batch/item descriptor、ref/key/MIME/retention/array/cap/signal非法 | `RESOURCE_INVALID`；command get/source/write=0 |
| 3 | existing command codec/digest/stage/presence corrupt | `STORAGE_CORRUPT`；source/stage/publish=0 |
| 4 | existing same / changed command | exact replay-resume / `IDEMPOTENCY_CONFLICT`；new prerequisite/source/Clock=0 |
| 5 | new command signal already aborted | `RESOURCE_INTAKE_CANCELLED`；prerequisite/source/Clock/write=0 |
| 6 | Session/head/lineage/retention binding missing/foreign/purging/corrupt | not-found同形或`RESOURCE_INTEGRITY_FAILED`；source/reserve=0 |
| 7 | source inspect invalid/replaced/denied/malformed | corresponding `RESOURCE_SOURCE_*`；later ordinals、Clock/reserve=0 |
| 8 | observed/declared/MIME/per-item cap mismatch | source drift code或`RESOURCE_TOO_LARGE`；Clock/reserve=0 |
| 9 | observed total/Host effective total cap overflow | `RESOURCE_BATCH_TOO_LARGE`；reserve/stream=0 |
| 10 | Clock unsafe/retention invalid | accepted safe Clock/resource error；reserve/stream=0 |
| 11 | batch/item/logical/head reserve conflict | `IDEMPOTENCY_CONFLICT`或`REVISION_CONFLICT`；stream=0 |
| 12 | before/between-stream abort | terminal `RESOURCE_INTAKE_CANCELLED`；remaining streams/publish=0 |
| 13 | source dispatch invalid/replaced/denied/too-large/cancelled | terminal mapped error/cancel；next stream/publish=0 |
| 14 | source dispatch/inspect outcome unknown | `RESOURCE_INTAKE_RECONCILIATION_REQUIRED`；next stream/publish=0 |
| 15 | post-source/stage identity/MIME/bytes/digest mismatch | terminal `RESOURCE_INTEGRITY_FAILED`；next stream/publish=0 |
| 16 | publish-time head/Session/lineage/retention conflict | `REVISION_CONFLICT`或`RESOURCE_NOT_FOUND`；transaction all rollback |
| 17 | publish outcome unknown | `RESOURCE_INTAKE_RECONCILIATION_REQUIRED`；second publish=0 |
| 18 | all postimages valid | committed ordered result |

foreign/missing Session/lineage/source不得通过message、context、call suffix或raw Host code泄漏额外existence；source ref是caller已有的opaque authority，但Host仍不得返回path/device/private policy reason。

### 6.2 descriptors / exact bounds

- every input/output/record/receipt校验exact own enumerable string keys；拒绝symbol、accessor、inherited/class extra、prototype pollution、explicit undefined和alias mutation；
- items length `1..32`；resourceId、item key、batch key UTF-8 `1..256`；lineage每item `0..32`且按ACT-007first-occurrence rule；
- maxBytes `1MiB..512MiB`，maxTotal `1MiB..2GiB`，observed/actual bytes可为0；all arithmetic safe integer、先检查addition overflow；
- source/store capability与Policy的effective cap取最窄值；stream按remaining total cap传入Host，不能先读后拒绝；
- canonical chunk exact262144，complete chunkCount为0 iff byteLength=0，否则`ceil(byteLength/262144)`；
- MIME canonical lowercase ASCII `type/subtype` + sorted token params、UTF-8 `1..256`；不sniff extension、不trim/coerce；pre/post/final exact equal；
- refs只用source validator；fingerprints/digests exactSHA-256；grant/head/revision integer范围closed；
- snapshots/resources count/order/refs/manifests/byte sum必须与proposals exact；partial/duplicate/extra即integrity/corrupt而非过滤后成功；
- Clock仅new command采一次；long-running Host每chunk自行验证authority，Application不用wall timer替代。

### 6.3 cancel / timeout / response semantics

V1只有batch `AbortSignal`，没有deadline/timeout fields；Application不创建timer。Abort reason从不进入error/log/preimage。

| boundary | behavior |
|---|---|
| existing committed/rejected/cancelled | durable terminal replay优先；signal不改写事实 |
| new input before prerequisite/source/reserve | cancel result，Host stream/local write0 |
| source inspect中abort | stop aftercurrent safe call，local write0，remaining inspect0 |
| reserve后、stream前 | CAS terminal cancelled；all stagesunpublished orphan candidates |
| stream in flight | Host每chunk观察signal；complete/cancelled/unknown按receipt，Application不猜 |
| between items | terminal cancelled；remaining stream0；complete stages不publish |
| ready、publish fence前 | terminal cancelled；publish0 |
| publish fence后 | abort不是no-commit proof；只inspect，committed wins，unknown reconcile |

Host source内部timeout/OS cancellation若有，只能形成ITEM-13 closed cancelled/unknown receipt；Application不能把timeout exception直接当cancelled或absent。source stream沒有subscriber/backpressure surface：Host sink pull/write受256KiB fixed chunk与native capability budget限制。

### 6.4 concurrency / linearization matrix

| race | exact invariant |
|---|---|
| same batch key + same input | one reserved command/stage set；join/replay；each stream/publish identity fixed |
| same batch key + changed input/order/cap | conflict；source calls0 |
| different batch key + same logical item/resource | atomic all-claims one winner；loser stages/streams0 |
| duplicate resourceId/item key within input | invalid before command get/source |
| same sourceRef in two ordinals | allowed；serial independent stream refs/stages/receipts；no implicit dedupe |
| two batches disjoint resources | may stream concurrently within capability；publish transaction independent |
| two heads in same/different Sessions | sorted native lock order；one full set winner或all rollback；no deadlock partial |
| Session archive/purge vs publish | publish transaction revalidates exact fence；purging/foreign all rollback |
| lineage retention/purge vs publish | exact lineage visibility/reference gate revalidated；all rollback on drift |
| GC vs active/terminal stage | active producer fence skips；terminal eligibility + lease only one cleanup owner |
| cancel vs source complete | durable source/stage postimage recorded then terminal cancel，publish0 |
| cancel vs publish commit | publish postimage decides；all committed或all unpublished |
| Runtime shutdown vs new/in-flight | new source calls0 aftergate loss；in-flight followsdurable fences，不synthetic rollback |

within-batch streams不使用`Promise.all`。FIFO只指command CAS item ordinal与source stream order；不建立global Runtime queue。

### 6.5 crash / restart / reconcile behavior

1. fresh process先get/validatecommand，绝不依赖closure、open-handle map或public list；
2. each stream-dispatched item先source inspectStream，再stage inspect；两边complete facts须exact匹配；
3. source complete但stage unknown、或stage complete但source unknown仍reconciliation，不单边猜success；
4. authoritative absent只写same-fence resume authorization；`reconcile`不stream，explicit same input才可调用source；
5. per-item complete fact一经record不可refresh identity/MIME/digest；subsequent source changes不改stored content postimage；
6. publish-dispatched只inspectset postimage；committed必须包含all manifests/heads/item commands/batch receipt exact relation；
7. transaction absent才允许explicit same publish identity；unknown永不loop retry；
8. cancelled/rejected stages只由ACT-008 producer-fence/eligibility/lease清理；Application不delete；
9. committed resources immutable，不能因receipt delivery、staging cleanup或consumer migration失败rollback；
10. corrupt command/source/stage/native receipt fail closed并停止effect，不重签digest。

### 6.6 security / privacy / logging

- public/Application/Domain/Port DTO只含opaque refs、safe metadata、counts、digests、closed codes；file bytes/path/handle/key/ciphertext/chunk values count0；
- source→stage data flow必须native-to-native，不得base64、ArrayBuffer、Uint8Array、ReadableStream或JSON field穿过JS/IPC；
- source/store Ports不接受repository、SQL、raw transaction、callback/function sink、owner override、path、file descriptor、key或generic command；
- stage target绑定owner/runtime/batch/item/stream且one-time；cross-owner/item/replay/mutated target Host write0；
- public/error/log/event无sourceRef、resourceId existence、grant、fingerprint、MIME、stage、Host receipt、absolute/basename path、policy reason、Abort reason或raw cause；
- native tests用canary扫描IPC frames、JS heap-visible DTO、logs/errors/events/receipts，path/bytes canary match0；
- fake fixture无real path/bytes/base64；test pattern由native temp source按size/digest generator产生，fixture只存safe pattern ID；
- no env/fs/path/network/random/timer/global registry/dynamic import/deep consumer import/Adeptify/Nexus/product DTO。

### 6.7 unavailable / Mock honesty / priority

- Memory/test source必须标`kind="memory-test"`、`securityEvidence="none"`、`durabilityEvidence="simulated"`、`zeroJsIpcEvidence="simulated"`；shape不能升级为real；
- production缺ITEM-13 source、native encrypted stage、atomic set transaction、postimage inspect或Host capability任一项，`intakeFromHost` unavailable且无JS fallback；
- ACT-014-A composite projection只让intake method unavailable/fail closed；create/get/list/read/regenerate/retention/purge按各source capability独立工作；
- no startup/background scan、auto resume、file reopen或GC dispatch；App/operator显式调用same command/reconcile；
- Pocket Museum/ITEM-30 conformance必须跑真实Tauri source+storage tests；TS fake不能关闭M-07/REL-03/06/MIG-06 native gate。

## 7. 验收

### 7.1 `FX-ITEM-04-013` closed header

```ts
export interface HostResourceIntakeFixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-013";
  readonly caseCounts: Readonly<{
    readonly descriptorPreimage: 32;
    readonly sourceInspection: 32;
    readonly streamStaging: 48;
    readonly batchPublish: 48;
    readonly cancelRecovery: 32;
    readonly concurrencyAtomicity: 32;
    readonly securityConsumer: 16;
  }>;
  readonly localCaseTotal: 240;
  readonly mutationCount: 20;
  readonly protocolVersion: 1;
  readonly chunkBytes: 262144;
  readonly maxBatchItems: 32;
}
```

### 7.2 fixture root / case schema

```ts
export type HostResourceIntakeFixtureCategoryV1 =
  | "descriptorPreimage"
  | "sourceInspection"
  | "streamStaging"
  | "batchPublish"
  | "cancelRecovery"
  | "concurrencyAtomicity"
  | "securityConsumer";

export interface HostResourceIntakeFixtureCaseV1 {
  readonly recordType: "case";
  readonly schemaVersion: 1;
  readonly caseId: string;
  readonly category: HostResourceIntakeFixtureCategoryV1;
  readonly inputRef: string;
  readonly bindingRef: string;
  readonly sourceScheduleRef: string;
  readonly storeScheduleRef: string;
  readonly cancelScheduleRef: string;
  readonly expected:
    | Readonly<{
        readonly kind: "result";
        readonly snapshotCount: number;
        readonly totalBytes: number;
        readonly resultRef: string;
      }>
    | Readonly<{
        readonly kind: "inspection";
        readonly status:
          | "not-found"
          | "in-progress"
          | "resumable"
          | "cancelled"
          | "rejected"
          | "reconciliation-required";
      }>
    | Readonly<{
        readonly kind: "error";
        readonly code: HostResourceIntakeErrorCodeV1;
        readonly itemIndex: number | null;
      }>
    | Readonly<{
        readonly kind: "preimage";
        readonly canonicalHex: string;
        readonly expectedDigest: HostResourceIntakeSha256;
      }>;
  readonly expectedCalls: Readonly<{
    readonly sourceCapabilities: number;
    readonly sourceInspect: number;
    readonly sourceStream: number;
    readonly sourceInspectStream: number;
    readonly prerequisiteBind: number;
    readonly storeCapabilities: number;
    readonly commandGet: number;
    readonly reserveBatch: number;
    readonly commandAdvance: number;
    readonly inspectStage: number;
    readonly publishManifestSet: number;
    readonly inspectManifestSet: number;
    readonly clock: number;
    readonly publicSnapshotCount: number;
    readonly jsFileBytes: 0;
    readonly ipcFileBytes: 0;
    readonly leakedPathCount: 0;
  }>;
}

export interface HostResourceIntakeFixtureV1 {
  readonly header: HostResourceIntakeFixtureHeaderV1;
  readonly sourcePinSets: readonly Readonly<{
    readonly pinSetId: string;
    readonly entries: readonly Readonly<{
      readonly path: string;
      readonly sha256: `sha256:${string}`;
      readonly accepted: true;
    }>[];
  }>[];
  readonly literals: Readonly<{
    readonly owners: readonly string[];
    readonly refs: readonly string[];
    readonly safePatterns: readonly string[];
    readonly clockReadings: readonly string[];
  }>;
  readonly cases: readonly HostResourceIntakeFixtureCaseV1[];
}
```

root own keys exact `header,sourcePinSets,literals,cases`。fixture不存file bytes/base64/path/native handle/real sourceRef或candidate-generated expected；`safePatterns`只允许`empty|fill-00|fill-a5|counter-256|sparse-boundary`等hand-authored IDs。case ID ASCII ascending/unique；all refs指向test-owned literal tables。canonicalHex为even lowercase hex。source pins repo-relative、无absolute/`..`，digest exact64 lowercase hex且`accepted:true`。

### 7.3 exact case matrix

| category | count | 必须覆盖 |
|---|---:|---|
| `descriptorPreimage` | 32 | factory/Port descriptors、batch/item keys/order/duplicates/signal、MIME/ref/retention/caps、all canonical domains/literal SHA-256 |
| `sourceInspection` | 32 | valid 1/8/30/32、empty/128MiB/512MiB、invalid/denied/replaced/revoke/device/sensitive、MIME/size/pre-post drift、later-call0 |
| `streamStaging` | 48 | serial ordinals、256KiB boundaries、zero/±1/multi-index、remaining total cap、source/stage receipts、identity/integrity/malformed/alias |
| `batchPublish` | 48 | reserve dual/multi claims、all stage complete、manifest set、input-order snapshots、head/Session/lineage/retention drift、all-or-zero/receipt replay |
| `cancelRecovery` | 32 | every pre/within/between/publish cancel、source absent/complete/cancelled/rejected/unknown、publish absent/commit/unknown、restart/cleanup failure |
| `concurrencyAtomicity` | 32 | same/different key/logical/resource、multi-session lock order、head/purge/lineage/GC/shutdown races、one full-set winner |
| `securityConsumer` | 16 | JS/IPC bytes/path/handle zero、safe errors/logs、stage/source/Port unreachable、fake honesty、P0 capability isolation、MIG-06 receipt-only |

local exact240，不用parameter loop、predecessor case、duplicate alias或large-file byte array虚增。每case必须assert完整call counter、public count与postimage；所有failure/cancel/unknown casespublic snapshot count0。128/512MiB由deterministic streaming/temp-native pattern生成，不在JSON或JS heap展开正文。

### 7.4 independent oracle / mutation score

test不得import candidate preimage helper、state table、error list、fixture expected builder、manifest-set digest或ID derivation来生成expected。oracle必须同时使用：

1. hand-authored canonical encoder + Node/Rust crypto从literal hex独立复算preimages；
2. independent exact descriptor/ref/MIME/safe-integer/cap/order validator；
3. command fake真实实现batch+logical+all item keys+heads atomic reserve和revision CAS，不以Application输出自证；
4. source fake与store fake分离：source complete但stage unknown、stage complete但source unknown均可独立调度；
5. publish fake以one transaction old/new postimage实现，禁止looped single-resource candidate path；
6. fresh service + same durable fake state执行restart，closure/cache全丢；
7. ACT-007/008/011与ITEM-13 accepted suites原样运行，ACT-016不能替source自验；
8. real Rust test观察all manifests/heads/command old-or-new、IPC frame canary与JS-visible DTO scan；
9. TypeScript AST/import/static scan验证six-file scope、no body/path/bytes/public/barrel/second owner；
10. caller/Port result alias mutation、freeze、安全error context、foreign/missing同形和exact call suffix检查。

20 mutants逐个kill：

1. WebView `arrayBuffer()` / base64 / `Uint8Array` file path；
2. source path/handle/grant/fingerprint泄漏；
3. bypasssource owner/identity/revoke guard；
4. skip post-source inspect；
5. accept MIME或declared/actual size drift；
6. per-item cap晚于read/allocation检查；
7. batch total cap只在全部stream后检查；
8. within-batch parallel/reordered streams；
9. stream前未持久化fence；
10. unknown stream自动reopen或mint new stream ID；
11. complete只信source receipt、不inspectstage；
12. stage只信complete、不cross-checksource receipt；
13. batch/item/logical claims顺序多transaction；
14. duplicate resourceId/item key被silent dedupe；
15. refreshhead/Session/lineage/retention后继续old command；
16. looped single-resource publish / partial snapshots；
17. publish前未持久化set fence；
18. unknown publishblind retry或按list count猜commit；
19. cancel/GC删除active stage或abort覆盖committed result；
20. public/deep/compat/TestKit暴露Port/stage/source或fake冒充real native evidence。

score exact `20/20`；snapshot update、candidate-generated expected、unused mutant、string-only success、`expect.anything()`或TS fake代替native evidence不算kill。

### 7.5 unique write allowlist / denylist

Plan接受 `BLOCK-04-016-40/41` 后，execution唯一allowlist恰好六个文件：

1. `packages/sdk/src/session/domain/host-resource-intake.ts`
2. `packages/sdk/src/session/application/host-resource-intake.ts`
3. `packages/sdk/src/session/ports/resource-host-intake.ts`
4. `packages/sdk/test/fixtures/item-04/host-resource-intake-v1.json`
5. `packages/sdk/test/item-04/host-resource-intake.test.ts`
6. `crates/prologue-host-tauri/tests/item_04_resource_intake.rs`

current Plan仅列2/3/5/6，stable fixture table另列4但未绑定Action，且漏1；因此目前产品、fixture、TS/Rust test write allowlist全部为空。

exact deny：

- ACT-007/008/011 Domain/Application/Port/store/native/fixture/test source；
- ITEM-13 opaque source Port/Tauri/Rust/fixture/tests与all Host guard/picker source；
- ACT-014-A/B public/testing、Runtime/composition/lifecycle、package/root/session/testing entrypoint/API Report；
- ResultResource core/retention/recovery/Memory source与Session/Operation/Event repositories；
- `crates/prologue-host-tauri/src/**`、`crates/prologue-storage/**`、Cargo manifests/lock/rust-toolchain/ACL/permission files；
- ITEM-30 compat/migration source、Pocket Museum/App/product UI/DTO；
- other Item/WO/Plan/Contract/Behavior（本轮只允许本WO与README必要投影）；
- extra result/dump/archive directories。

source/static deny：`export *`、default/namespace/dynamic import、deep consumer import、module augmentation/prototype/global registry、repository/SQL/raw transaction/Host generic invoke/owner override/path/file handle/key/chunk/body/bytes/ciphertext/raw receipt、`Record<string, unknown>`、`any`/double cast、env/fs/path/network/random/timer、Adeptify/Nexus/CodePilot/product alias。

### 7.6 acceptance matrix

| class | exact acceptance |
|---|---|
| positive | 1/8/30/32 sources；empty/128MiB；ordered all snapshots；same-key replay；original ref usable forlater preview lineage |
| negative | invalid/denied/replaced/revoke/device/MIME/size/caps/Session/lineage/head/integrity/idempotency errors；public0 |
| boundary | items1/32/33；per-item1MiB/512MiB/+1；batch1MiB/2GiB/+1；chunk0/1/256KiB/+1；key/MIME/ref/revision |
| state | seven batch stages、five item states、fact presence/revision/terminal no-reopen |
| concurrency | multi-claim、same logical/head、multi-session lock、purge/lineage/GC/cancel/shutdown races |
| cancel/timeout | every boundary；no Application timer/deadline；Host closed cancelled/unknown |
| recovery | source/stage split postimages、proved absent resume、publish old/new/unknown、restart、orphan cleanup failure |
| atomicity | all manifests/heads/item commands/batch receipt one transaction；partial public state impossible |
| security | real native JS/IPC bytes/path0；stage/Port/public leak0；safe error/log context；fake honest |
| consumer | ACT-014 direct service binding；ITEM-30 receipt-only；no Product Source/Exhibit/preview owner |
| mutation | 20 named mutants全部kill |

### 7.7 Definition of Done

- [ ] 44 blockers全部由唯一owner accepted，全部source pins重算无漂移；
- [ ] ACT-007/008/011、ITEM-13 ACT-009与native workspace/ACL/transactions真实accepted；
- [ ] exact OpaqueFileRef/observation/stream/inspect与one-time staging target sourceaccepted；
- [ ] batch binding、atomic all-claims reserve、producer fence、manifest-set publish/inspect accepted；
- [ ] ITEM-04 Plan/Contract/Behavior上收第4～6节API/state/preimages/errors/cancel/recovery/security与six-file scope；
- [ ] only six allowlist files changed；upstream/public/package/Cargo manifest/production Rust/ITEM-30 zero diff；
- [ ] within-batch serial streams、effective cap/remaining total、pre/post identity/MIME/bytes exact；
- [ ] source/stage split postimages、unknown inspect-only、proved absent explicit resume完整验证；
- [ ] all item keys/heads/batch/logical claims one reserve transaction；
- [ ] all manifests/heads/item commands/batch receipt one publish transaction，public count only0或N；
- [ ] cancel/reject/unknown stagesactive fenced/terminal orphan，ACT-008 only cleanup owner；
- [ ] real native test证明128MiB、512MiB boundary、cancel/crash、zeroJS/IPC bytes/path；
- [ ] fixture240 cases、20/20 mutants、independent TS/Rust oracle；
- [ ] 第7.8节16个direct argv全部exit0，无skip/todo/only/snapshot update；
- [ ] ACT-014-A dependency order修正并只direct-bind accepted service；
- [ ] ITEM-30后置conformance不创建compat/source/resource owner；
- [ ] unresolved exact为空后才可handoff。

### 7.8 direct zero-drift validation argv

以下只在44个blocker关闭、six-file allowlist生效、真实source predecessors accepted后执行。cwd固定repository root `.`；argv逐元素直传，无shell/glob/package-script alias；timeout必须终止process tree，expected exit为0。

Focused TypeScript intake：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/host-resource-intake.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
```

Accepted ResultResource / retention predecessors：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
```

Accepted ITEM-13 opaque source TypeScript：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-13/opaque-file-source.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
```

ES2024 / NodeNext strict TypeScript：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/host-resource-intake.ts","packages/sdk/src/session/application/host-resource-intake.ts","packages/sdk/src/session/ports/resource-host-intake.ts","packages/sdk/test/item-04/host-resource-intake.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
```

ITEM-13 real native source：

```json
{"cwd":".","argv":["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-host-tauri","--test","item_13_opaque_file_source","--","--test-threads=1"],"timeoutMs":1200000,"expectedExitCode":0}
```

ITEM-04 real native cross-owner intake：

```json
{"cwd":".","argv":["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-host-tauri","--test","item_04_resource_intake","--","--test-threads=1"],"timeoutMs":1200000,"expectedExitCode":0}
```

Rust all-target check：

```json
{"cwd":".","argv":["cargo","check","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-host-tauri","--all-targets"],"timeoutMs":600000,"expectedExitCode":0}
```

Rust formatting：

```json
{"cwd":".","argv":["cargo","fmt","--manifest-path","crates/Cargo.toml","--all","--","--check"],"timeoutMs":120000,"expectedExitCode":0}
```

Fixture schema/count/order/digest：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import crypto from'node:crypto';const p='packages/sdk/test/fixtures/item-04/host-resource-intake-v1.json',x=JSON.parse(fs.readFileSync(p,'utf8'));if(JSON.stringify(Object.keys(x))!==JSON.stringify(['header','sourcePinSets','literals','cases']))throw new Error('ROOT_KEYS');const h=x.header,c={descriptorPreimage:32,sourceInspection:32,streamStaging:48,batchPublish:48,cancelRecovery:32,concurrencyAtomicity:32,securityConsumer:16};if(h.recordType!=='header'||h.schemaVersion!==1||h.fixtureId!=='FX-ITEM-04-013'||JSON.stringify(h.caseCounts)!==JSON.stringify(c)||h.localCaseTotal!==240||h.mutationCount!==20||h.protocolVersion!==1||h.chunkBytes!==262144||h.maxBatchItems!==32)throw new Error('HEADER');if(!Array.isArray(x.cases)||x.cases.length!==240)throw new Error('COUNT');const ids=x.cases.map(v=>v.caseId);if(new Set(ids).size!==240||ids.some((v,i)=>i>0&&v<=ids[i-1]))throw new Error('ORDER');for(const[k,n]of Object.entries(c))if(x.cases.filter(v=>v.category===k).length!==n)throw new Error('CATEGORY_'+k);for(const v of x.cases.filter(v=>v.expected?.kind==='preimage')){if(!/^([0-9a-f]{2})+$/.test(v.expected.canonicalHex))throw new Error('HEX:'+v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.expected.canonicalHex,'hex')).digest('hex');if(d!==v.expected.expectedDigest)throw new Error('DIGEST:'+v.caseId)}if(!Array.isArray(x.sourcePinSets)||x.sourcePinSets.some(s=>!Array.isArray(s.entries)||s.entries.some(e=>e.accepted!==true||typeof e.path!=='string'||e.path.startsWith('/')||e.path.includes('..')||!/^sha256:[0-9a-f]{64}$/.test(e.sha256))))throw new Error('PINS');const raw=JSON.stringify(x);for(const q of ['fileBytes','base64','absolutePath','nativeHandle'])if(raw.includes(q))throw new Error('SENSITIVE:'+q);"],"timeoutMs":30000,"expectedExitCode":0}
```

Source/public/security static gate：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const ps=['packages/sdk/src/session/domain/host-resource-intake.ts','packages/sdk/src/session/application/host-resource-intake.ts','packages/sdk/src/session/ports/resource-host-intake.ts'],ss=ps.map(p=>fs.readFileSync(p,'utf8')).join('\n');for(const q of ['export *','export default','declare module','globalThis','Repository','SELECT ','node:fs','node:path','process.env','fetch(','WebSocket','setTimeout','Math.random','ArrayBuffer','Uint8Array','base64','absolutePath','nativeHandle','@adeptify/','Nexus'])if(ss.includes(q))throw new Error('DENY:'+q);for(const p of ['packages/sdk/src/index.ts','packages/sdk/src/session/public.ts','packages/sdk/src/session/public-p1.ts'])if(fs.existsSync(p)&&fs.readFileSync(p,'utf8').includes('createHostResourceIntakeService'))throw new Error('FACTORY_PUBLIC:'+p);"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact six-file allowlist：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/session/domain/host-resource-intake.ts','packages/sdk/src/session/application/host-resource-intake.ts','packages/sdk/src/session/ports/resource-host-intake.ts','packages/sdk/test/fixtures/item-04/host-resource-intake-v1.json','packages/sdk/test/item-04/host-resource-intake.test.ts','crates/prologue-host-tauri/tests/item_04_resource_intake.rs'].sort();const r=spawnSync('git',['diff','--name-only','--','packages/sdk','crates/prologue-host-tauri/tests'],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(/\\r?\\n/u).filter(Boolean).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

Architecture single-owner gate：

```json
{"cwd":".","argv":["node","scripts/check-architecture.mjs","--fixture","FX-ITEM-04-008"],"timeoutMs":120000,"expectedExitCode":0}
```

本文TypeScript snippets：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-016.md',ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'ts'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null||bs.length!==12)throw new Error('TS_BLOCKS:'+bs.length);for(const[i,s]of bs.entries()){const o=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true}),ds=(o.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(ds.length)throw new Error('TS_'+i+':'+ds.map(d=>d.code).join(','));}"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact argv JSON：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-016.md',ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'json'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null)throw new Error('UNCLOSED');const xs=bs.map(JSON.parse);if(xs.length!==16)throw new Error('ARGV_COUNT:'+xs.length);for(const[i,x]of xs.entries())if(x.cwd!=='.'||!Array.isArray(x.argv)||x.argv.length<2||!Number.isInteger(x.timeoutMs)||x.timeoutMs<=0||x.expectedExitCode!==0)throw new Error('ARGV_SCHEMA:'+i);"],"timeoutMs":30000,"expectedExitCode":0}
```

Documentation structure：

```json
{"cwd":".","argv":["node","scripts/check-docs.mjs"],"timeoutMs":30000,"expectedExitCode":0}
```

Scoped whitespace：

```json
{"cwd":".","argv":["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-016.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/domain/host-resource-intake.ts","packages/sdk/src/session/application/host-resource-intake.ts","packages/sdk/src/session/ports/resource-host-intake.ts","packages/sdk/test/fixtures/item-04/host-resource-intake-v1.json","packages/sdk/test/item-04/host-resource-intake.test.ts","crates/prologue-host-tauri/tests/item_04_resource_intake.rs"],"timeoutMs":30000,"expectedExitCode":0}
```

## 8. 失败与恢复

### 8.1 failure matrix

| failure / window | exact outcome | recovery owner |
|---|---|---|
| source pin/export/schema drift | precondition failure；ACT-016 product write0 | corresponding source owner re-accept |
| native source/stage/atomic set capability absent | `RESOURCE_UNAVAILABLE`；no JS fallback | ITEM-02/13/ACT-011 composition |
| invalid batch/item/duplicate/cap/signal | `RESOURCE_INVALID`/size code；Port0 | caller fixes input |
| Session/lineage/head/retention invalid | not-found/integrity/revision；source0 | ACT-007/008 owner + caller refresh |
| source pre-inspect invalid/denied/replaced/revoked | mapped source error；local write0 | ITEM-13 reauthorization/new ref |
| reserve response loss | inspect batch key；one prepared或absent | ACT-011 store |
| reserve multi-claim conflict | idem/revision；stages/streams0 | caller new valid command afterrefresh |
| cancel before reserve | cancelled；local write0 | caller optional new command |
| cancel after reserve/between streams | terminal cancelled；public0 | ACT-008 later orphan cleanup |
| stream response loss/unknown | reconcile required；next stream/publish0 | ITEM-13 + store exact inspect |
| source complete/stage mismatch | integrity/reconcile；public0 | respective source repair；no reopen |
| replacement/revoke/MIME/size drift mid-stream | terminal source error；public0 | ITEM-13 new opaque ref/new command |
| head/Session/lineage/retention drift beforepublish | transaction rollback；public0 | caller refresh/new command |
| manifest-set response loss | inspect original publish identity | ACT-011 store |
| committed set、response lost | same-key replay original result | ACT-016 command |
| publish unknown | reconcile；second publish0 | ACT-011 repair/inspect |
| staging cleanup failure | terminal/commit result unchanged | ACT-008 bounded cleanup |
| command/stage/manifest/receipt corrupt | `STORAGE_CORRUPT`/integrity；next effect0 | unique storage/source owner repair |
| ACT-014/public binding unavailable | intake public capability absent；source truth unchanged | ACT-014-A/ITEM-01 composition |
| Pocket Museum conformance failure | MIG-06 remains failed；canonical resource truth unchanged | ITEM-30/App owner |

### 8.2 rollback boundary

pre-reserve validation/source failure无local durable write，因此无compensation。reserve后所有stages不可见，cancel/reject/crash只关闭producer command并由ACT-008清理；Application不能delete、purge或reuse stage authority。

`publishManifestSet`只有one native transaction：失败/constraint/rollback时all public old；commit时all manifests/heads/item commands/batch receipt new。已committed ResultResource immutable且可能立即被consumer引用，因此任何response delivery、App mapping、migration或cleanup失败都不能回滚/compensation purge。

ITEM-13 source grant/reopen与ITEM-04 resource publish不是distributed transaction。source complete receipt只证明bytes进入matching stage；只有manifest-set receipt证明public commit。remote/product consumer失败不反向重读source或改batch command。

### 8.3 restart invariants

1. same owner/key/fingerprint定位唯一batch command与all stage/publish identities；
2. raw keys、signal、path、bytes/handle不需要也不能从durable state恢复；
3. stream-dispatched必须双inspect source+stage，单边proof不够；
4. proved absent只授权same stream identity explicit resume；unknown不dispatch；
5. complete item facts不refresh/reorder；remaining item按最小ordinal继续；
6. ready set固定all head/Session/lineage/retention preimages，drift只冲突不rebase；
7. publish-dispatched只inspect exact set，public count永远0或N；
8. cancelled/rejected/committed terminal不可reopen；
9. Runtime restart重新composition，stale source/store/facade不能delegate；
10. repair不得重签candidate digest、用public list推断或建立second ledger。

### 8.4 handoff

accepted handoff只包含：

- 44个blocker关闭表与重算source pins；
- ACT-007/008/011、ITEM-13 ACT-009与Host/workspace/ACL acceptance refs；
- exact six-file diff；
- 240-case fixture、20 mutation与call-counter summary；
- 16个direct command结果；
- native 8～30/128–512MiB/cancel/crash/atomic-set/zero-JS-IPC-bytes-path verdict；
- ACT-014-A direct service binding dependency与ITEM-30 consumer handoff；
- unresolved exact `[]`。

不创建额外结果目录。任何 unresolved、source drift、partial publish、second owner、JS bytes/path、auto reopen/blind publish、production fake、Cargo/source scope change或public circular stub都拒绝handoff。

## 9. 开工顺序

### 9.1 exact unlock sequence

1. accepted ACT-007 ResultResource Domain/Application/prerequisite/store/fixture/tests；
2. accepted ACT-008 producer fence/orphan eligibility/GC/key-first cleanup；
3. accepted ITEM-02 workspace/Host transaction/key authority/typed protocol，随后accepted ACT-011 native resource storage；
4. 按ITEM-13 canonical顺序accepted identity/root/guard，最后accepted ACT-009 OpaqueFileRef/source stream/inspect/FX-13-006/real native tests；
5. ACT-007/011 source owners接受batch binding、all-claims reserve、one-time stage target、manifest-set publish/inspect；
6. ITEM-04/13共同冻结pre/post identity/MIME/size/receipt、capability intersection与unknown reconciliation；
7. ITEM-04接受第5节Domain/Application/Port/command/preimages/errors与第6节Behavior；
8. Plan登记pure Domain + FX-013 producer、six-file allowlist、240 cases/20 mutants与16个direct descriptors；
9. 修正source dependency order：先ACT-016 implementation/source acceptance，再由ACT-014-A绑定public facade；不按旧表先做stub；
10. 重算全部pins，逐项关闭44 blockers；review后才可 `design=ready`；
11. all real predecessors accepted且six-file scope生效后才可 `execution=ready`；
12. executor顺序：fixture literals → pure Domain → semantic Ports → Application → TS test → cross-owner Rust test；
13. 16个direct gates全部exit0、20/20 mutants、upstream/public/package/production Rust zero diff；
14. ACT-014-A后置direct-bind service并由ITEM-01做public/package gate；
15. ITEM-30 ACT-011/018后置运行Pocket Museum conformance与MIG-06，不回写source；
16. reviewer复核owner、zero-byte boundary、preimages、atomicity、cancel/recovery/orphan/security后关闭Action。

### 9.2 current handoff

- `design=incomplete`；
- `execution=blocked`；
- product/fixture/TS/Rust-test write allowlist当前为空；
- exact blockers=`44`；
- 当前唯一推进链：ACT-007/008/011 native resource source + ITEM-13 ACT-009 source → ITEM-04 exact intake Contract/Behavior/Plan → ACT-016 implementation → ACT-014-A public binding → ITEM-30 consumer conformance；
- executor不得用JS file read、base64/ArrayBuffer、Memory stage、looped single publish、compensation purge、local source interface、raw staging callback、public stub或test-only Rust helper伪造ready。
