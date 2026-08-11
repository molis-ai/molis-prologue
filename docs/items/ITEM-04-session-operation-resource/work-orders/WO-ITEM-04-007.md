# WO-ITEM-04-007 ResultResource native lifecycle

> 本页已完成逐任务 source 审计，但直接前置 WO-ITEM-04-004 仍为 `incomplete / blocked`，accepted ITEM-02 Host 也没有 encrypted resource/chunk/range/staging capability。第 4～8 节给出唯一 source owner 必须接受的闭环目标；这些 gap 关闭前，本页不授权产品 source、fixture 或 test 写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / resource manifest target `1` / chunk-index target `1` / resource command target `1` / `FX-ITEM-04-006` target `1` |
| 直接前置 | WO-ITEM-04-004 当前 `incomplete / blocked`；accepted ITEM-02 Atomic/SecureContent 不是 resource substrate |
| 直接后继 | ACT-008/009/010/011/014/016；ITEM-03 Model input/output、ITEM-05 Function、ITEM-14 Tool、ITEM-23 Artifact、ITEM-27 AppData/export、ITEM-30 compat |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-007 的真实唯一 owner 是 `ResultResource` domain、application service 与 semantic store Port：create/get/list/range/regenerate、immutable published generation、lineage、integrity 与 invisible staging 都在这里。它不是 Operation terminal projector、Event writer、Usage ledger、Artifact attachment、App business index、retention/purge/GC use-case 或 Host file intake owner。

current Plan 把 `CTR-ITEM-02-003 AtomicStore` 与 `CTR-ITEM-02-005 SecureContent` 列为 substrate，但 accepted Atomic 一次只提交一个 logical record；accepted SecureContent 单次明文上限 65,536 bytes、没有 read/range API。它们无法证明 256 KiB encrypted chunks、chunk index、不可见 staging、manifest/head/command-fact 原子 publish 或 verified range read。直接编码只能把正文放进 Atomic/SecureContent、用多个顺序 commit 冒充 atomic publish，或在 JS 建第二 blob store，三者都违反 architecture。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-007-01` | direct predecessor WO-ITEM-04-004 尚有 Operation/Attempt aggregate、repository、command replay、dispatch fence 与 terminal transaction blockers，产品 source 不存在 | CTR-ITEM-04-002 / WO-004 owner | 先关闭 WO-003/004 全部 source gap并真实 accepted；ACT-007只消费 exact Session/Attempt resource fence，不复制 reducer/repository |
| `BLOCK-04-007-02` | Plan 未把 ACT-002 Session service列为前置；create/list需要 owner-bound exact Session，publish还必须与 Session purging race 闭合 | CTR-ITEM-04-001 / ACT-002 + ITEM-04 Plan owner | 增加 accepted Session resource-binding Port及 ACT-002 prerequisite；冻结 active/archived/purging 规则与 purge race，foreign/missing同形 |
| `BLOCK-04-007-03` | accepted SecureContent只允许 ≤65,536 bytes write且无read；不能作为256KiB chunk/range source | ITEM-02 Host/storage capability owner | 增加 Host-owned encrypted resource primitive，或另一个同等 narrow capability；必须支持staging/chunk index/verified range/atomic publish且JS无key/path |
| `BLOCK-04-007-04` | accepted AtomicStore只提交一个logical record；manifest、head、command fact、chunk/index visibility无法跨record原子提交 | ITEM-02 resource transaction owner + architecture | 接受第5.4节一个 authoritative `publish` transaction；禁止多个Atomic commit、补偿write或第二command ledger冒充atomic |
| `BLOCK-04-007-05` | `ResourceStorePort` production adapter、Host command/capability、composition wiring与ACT-011 Rust surface之间没有owner/path | ITEM-04 Plan ACT-011 + ITEM-02 Host manifest/composition owner | 冻结TS semantic Port→Host command→Rust adapter的唯一链路与capability truth；ACT-007只声明/消费Port，不直连IPC/SQL/filesystem |
| `BLOCK-04-007-06` | current create的`declaredBytes` optional、无`maxBytes`或expected digest；same key+changed chunks无法在response-loss replay前验证fingerprint | CTR-ITEM-04-005 idempotency/input owner | 接受第5.2节required declared/max/expected digest，或给出同等可证明的two-stage producer receipt；不能把AsyncIterable object identity当preimage |
| `BLOCK-04-007-07` | `AsyncIterable<Uint8Array>`没有iterator acquire/return、source chunk bound、re-chunk、empty chunk、throw/abort、concurrent mutation与buffer cap语义 | CTR-ITEM-04-005 streaming owner | 接受第4.6节single-consumer算法、1MiB source-yield cap、256KiB canonical chunk与exact cleanup；getter/alias/coercion均fail closed |
| `BLOCK-04-007-08` | create/regenerate/read没有AbortSignal；timeout、pre-call abort、in-flight abort与publish response-loss无法区分 | CTR-ITEM-04-005 behavior/error owner | 接受第4.9/4.10节signal与stable cancel/unknown mapping；timeout由consumer转AbortSignal，ACT-007无timer/自动重放 |
| `BLOCK-04-007-09` | resourceId、mediaType、SHA-256、idempotency key、lineage count、revision/head关系与ExactRef validator source未冻结 | CTR-ITEM-04-005 + shared identity owner | 接受第4.3/5.1节closed grammar和唯一validators；不得trim/coerce、latest lookup或复制ExactRef grammar |
| `BLOCK-04-007-10` | current `ResultResourceState`暴露`staging/purged`，Snapshot却只允许published；internal stage/manifest/head/public projection之间无record schema | CTR-ITEM-04-005/006 schema owner | 拆分internal stage/published manifest/retention-purge control record与published-only public snapshot；staging永不public/list |
| `BLOCK-04-007-11` | manifest 64KiB与256KiB chunks已给上限，但无chunk-index page/root格式、canonical bytes、digest domain separation或corruption proof | CTR-ITEM-04-005 wire owner + ITEM-02 resource codec | 接受第4.4/5.4节manifest/index/chunk schema1、literal SHA-256 preimages与range proof；禁止`JSON.stringify`或裸array of all chunks |
| `BLOCK-04-007-12` | content digest、chunk digest、index root、manifest digest与encrypted AAD的关系未定义；Store可返回bytes却无法独立证明属于exact manifest | CTR-ITEM-04-005 integrity owner + Host codec | 冻结第4.4/4.8节四层digest与verified chunk receipt；integrity drift fail closed，不能返回partial corrupt body |
| `BLOCK-04-007-13` | lineage是否same owner/Session/published、最大数量、order/dedupe与cycle规则仅对regenerate部分描述 | CTR-ITEM-04-005 lineage owner | 接受第4.5节same owner/Session exact refs、max64、first-occurrence dedupe与source-first；foreign/missing不泄漏existence |
| `BLOCK-04-007-14` | `producedByAttemptRef`只有ref，无immutable dispatch/resource fence；create可绑定foreign Session、prepared、unknown或伪造Attempt | CTR-ITEM-04-002 / ACT-004 operation owner | 产出第5.3节只读 `ResultResourceAttemptBindingPort` 与immutable fence receipt；ACT-007不读repository、不创建/settleAttempt |
| `BLOCK-04-007-15` | regenerate只说distinct new Attempt；`sourceRef.revision`与`expectedRevision`关系、next ref、head CAS、Attempt fence合法期未冻结 | CTR-ITEM-04-002/005 owner | 接受第4.7节source exact revision必须等于expected、new revision=source+1、immutable dispatch fence与single head CAS |
| `BLOCK-04-007-16` | create/read/regenerate 与 Operation terminal/resource binding没有durable handoff；BEH-001“原子可关联”在两个store间无真实transaction | CTR-ITEM-04-002/005 + BEH-001/005 owner | 接受resource先publish、terminal aggregate只绑定exact ref/digests的durable ordering，或先提供真实跨-store primitive；event/terminal lag不回滚resource |
| `BLOCK-04-007-17` | ITEM-03需要metadata-only `bindForUse`与dispatch fence recheck，ACT-008 purge又必须看in-use truth；current Resource API没有guard/use relation | CTR-ITEM-04-002/005/006 owner | 接受第5.5节Resource metadata guard + ACT-004 durable operation-use relation + ACT-008 read-only query；bind/read body calls=0且purge/fence不可both-success |
| `BLOCK-04-007-18` | create/list/read未定义 Session archive/purge、resource expiry、retention clock采样；ACT-007 Plan还漏 CTR-ITEM-02-009 Clock | CTR-ITEM-02-009 + CTR-ITEM-04-001/005/006 | 增加唯一Clock prerequisite与第4.2节sample点；不读Date/performance，expiry与purging priority固定 |
| `BLOCK-04-007-19` | list limit/cursor/sort/snapshot window、是否列历史generation、filters去重和expired/staging visibility未冻结 | CTR-ITEM-04-005 query owner | 接受第5.2/5.4节limit1..200、all exact published generations、stable order/window/cursor；若产品要current-only必须先source version裁决 |
| `BLOCK-04-007-20` | read的lazy lifecycle、full/range边界、zero-length resource、chunk yield、concurrent next/return、mid-stream integrity error未冻结 | CTR-ITEM-04-005 reader owner | 接受第4.8/5.2节exact AsyncIterator；range length1..4MiB，full read可empty，one pending next，return cleanup |
| `BLOCK-04-007-21` | error catalog缺resource cancelled/read-concurrent/store-unavailable等code，underlying Host error与public error precedence/context不闭合 | CTR-ITEM-04-005 central error owner | 接受第4.10节code additions、precedence、retry/recovery与field legality；unknown只映reconcile，不回显body/path/owner |
| `BLOCK-04-007-22` | crash在reserve/chunk/index/publish invocation/response各fence后的inspect/resume语义缺失；没有full-retained resource command fact | CTR-ITEM-04-005 + resource store owner | 接受第4.11/5.4节stage inspection、chunk replay与publish command fact；unknown不自动换key、重建Attempt或删除stage |
| `BLOCK-04-007-23` | ACT-008只列retention application/test，未说明它如何消费ACT-007 store/domain seam；retention mutation是否改immutable manifest亦不明确 | CTR-ITEM-04-006 / ACT-008 owner | 冻结immutable content manifest与separate retention/purge control revision；ACT-008 import窄Port，不重写resource/domain/store owner |
| `BLOCK-04-007-24` | ACT-010 Memory与ACT-011 Rust消费者没有同一Port/manifest/index/error suite；Mock可误称encryption/durability | ACT-010/011 Plan owner | 接受第7节同fixture/Contract harness；Memory只证明state/error，不证明Keychain/AEAD/crash durability |
| `BLOCK-04-007-25` | ACT-016 Host opaque intake必须共用同staging/manifest owner，但current ACT-007没有one-item/batch stage capability或manifest-set transaction seam | CTR-ITEM-04-014 / ACT-016 + resource store owner | ACT-016只取得opaque staging sink并调用同Port publication primitive；禁止第二native manifest、逐项提前publish或WebView bytes |
| `BLOCK-04-007-26` | `FX-ITEM-04-006`不存在，Plan把它列stable fixture但ACT-007 output/write scope漏掉；无closed schema/count/oracle | ITEM-04 Plan / ACT-007 fixture owner | 将第7.1节fixture加入ACT-007唯一output/allowlist并接受exact136 cases；或建立accepted无重叠producer |
| `BLOCK-04-007-27` | clean port layering需要Session/Attempt/resource-use guard declarations，Plan只有`ports/resource-store.ts`；把repository queries写进service会破坏边界 | ITEM-04 Plan/module owner | 加`packages/sdk/src/session/ports/resource-prerequisites.ts`，只放三个read-only narrow Ports；Application不importOperation/Session repository |
| `BLOCK-04-007-28` | ITEM-03 WO-009/010/011分别需要metadata bind、streaming output sink、bounded validation read；ITEM-14/23/30也以未冻结别名消费，可能各建第二reader/writer | 各consumer Contract owner + CTR-ITEM-04-005 source | 先由本source接受第5.5/8.3节窄capability，再逐consumer byte-equivalent import；consumer不得读Store、mint ref或写manifest |

解锁顺序固定：`WO-003/004 accepted → ITEM-02 encrypted resource primitive + Host capability accepted → CTR/BEH/Plan关闭02～22/27 → ACT-008/010/011/016 consumer seams关闭23～25 → Plan关闭26 → downstream consumers关闭28 → 重pin全部source SHA → design review`。28项全部关闭才可把设计状态改为`ready`；execution仍等待所有真实前置产品 source accepted。

## 1. 功能与目标

### 1.1 最终用户结果

- App、Model、Function、Agent 与 Tool把有界正文/二进制写成同一个 encrypted `ResultResource`，公开面只得到 exact immutable ref与安全metadata。
- `create`在全部chunks/index/digests durable后一次publish；partial stage对`get/list/read`永远不可见。
- `get`只按exact ref；`list`是owner+Session-bound stable page；`read`支持full/range streaming且逐chunk验证integrity。
- `regenerate`必须消费source exact generation、source CAS与distinct new Attempt dispatch fence，产出`revision+1`并令lineage第一项为source；旧generation永久不覆盖。
- same key + same closed preimage精确join/replay；same key + changed metadata/body digest冲突；publish response loss靠command inspection判断，不自动再生成。
- cancel/crash只停止未publish路径并留下fenced orphan；后续ACT-008清理。任何published resource不因terminal/event/usage后续失败回滚。
- Model input只取得metadata/use guard，structured validation只取得bounded read capability，producer只取得write capability；没有consumer获得Store、stage、key、path或second owner。

### 1.2 明确非目标

- 不拥有Operation/Attempt reducer、prepare/dispatch/terminal/retry/reconcile、Event append/subscribe、Usage/cost、Function/Tool/Agent语义。
- 不拥有retention mutation、purge、expiry sweep、orphan GC或key destroy执行；ACT-008消费本Action seam。
- 不拥有Host file chooser/opaque source、native batch intake或source replacement检测；ACT-016/ITEM-13拥有。
- 不把ResultResource当Artifact/AppData/Source/Product entity repository，不提供arbitrary query、patch body、latest-by-id或business index。
- 不在JS实现encryption/key management、SQL、filesystem、IPC、raw Host invoke、global cache、mutex或compensation delete。
- 不把chunk/body/base64/path/Host handle/secret/raw Provider/Tool frame放入event、error、log、snapshot、cursor或fixture expected。
- 不承诺consumer `next()` exactly-once；response在process边界丢失时允许按exact ref重新read，但不产生新resource事实。

## 2. 必要背景与系统边界

### 2.1 requirement与architecture anchor

| anchor | 本Action承担 | 本Action不承担 |
|---|---|---|
| `S-06` | chunk、lineage、expiry metadata、orphan、immutable generation | purge/GC execution在ACT-008 |
| `M-07` | JS already-memory bounded resource write与multipart ref truth | Host opaque large-file path在ACT-016 |
| `REL-03` | shared staging/manifest owner、unpublished不可见、orphan fence | lease/key-first cleanup在ACT-008/Host |
| `REL-06` |逐chunk/maxBytes/range/manifest/index limits | App自己的业务容量政策 |
| `MIG-05/06` | exact multimodal/original→preview lineage truth | Collision/Pocket Museum产品entities与UI |
| architecture §11 | encrypted chunk/range/lineage/retention record | raw SQL/path/blob/public storage API |

### 2.2 唯一owner矩阵

| fact / capability | 唯一write owner | ACT-007行为 |
|---|---|---|
| Resource id/head/generation/manifest/chunk index/command fact/stage | ITEM-04 Resource store | 唯一producer |
| Resource pure validation/projection/lineage proposal | ITEM-04 ResultResource Domain | 唯一producer，零I/O |
| create/get/list/read/regenerate orchestration | ITEM-04 Resource service | 唯一producer |
| Session state/resource binding | ACT-002 Session service | read-only receipt consumer |
| Attempt dispatch/resource fence与terminal binding | ACT-004 Operation service | read-only receipt consumer；不写Attempt |
| Resource in-use relation | ACT-004 Operation aggregate | metadata guard producer；relation writer为ACT-004 |
| retention/purge/orphan GC/key destroy | ACT-008 + Host | only handoff；calls0 in normal ACT-007 tests |
| encrypted bytes/index/atomic publish primitive | Host/storage adapter | 只经ResourceStorePort |
| event/usage/terminal | ACT-005 / ITEM-03 usage / ACT-004 | calls0；只交exact ref/digest |
| Artifact/AppData/Source/consumer projection | ITEM-23/27/32/App |只消费ref/snapshot/capability |

### 2.3 唯一调用链

```text
Runtime-derived owner + exact Session + caller policy max
→ public/internal consumer adapter（只构造closed command；不mint owner/ref）
→ ResultResourceService.create | regenerate
→ synchronous detached descriptor copy + shared ExactRef/SHA validation
→ Session resource binding + optional Attempt immutable dispatch fence
→ ResourceStorePort.inspectWrite(command identity)
→ begin invisible stage
→ single-consumer AsyncIterator → bounded copy/rechunk(256KiB)
→ appendChunk(index,digest,bytes) + chunk-index pages
→ validate byte count/content digest/lineage/CAS/fences
→ ResourceStorePort.publish（一个authoritative transaction）
→ immutable published record + head + retained command fact
→ published-only ResultResourceSnapshot
→ caller binds exact ref/digests into Operation terminal / Event / Usage outside ACT-007
```

Read链固定为：

```text
exact ref or owner-bound Session list query
→ ResultResourceService metadata/expiry/closed checks
→ ResourceStorePort exact manifest/index read
→ get/list safe frozen projection
or
→ lazy read iterator → verified chunk receipts → exact range slices
→ Uint8Array copies only；never path/key/stage/index handle
```

### 2.4 producer / consumer handoff

| producer | handoff给ACT-007 | ACT-007输出 | consumer |
|---|---|---|---|
| ACT-002 | `SessionResourceBinding` | same Session immutable snapshot relation | create/list/purge boundary |
| ACT-004 | `AttemptResourceFence` | snapshot的`producedByAttemptRef` + internal fence digest | terminal/resource association、regenerate |
| JS bounded producer | metadata + bounded chunks + declared/max/digest | exact published resource | Model/Function/Tool/App |
| Host ACT-016（后续） | opaque staging sink writes | same manifest/head transaction | Pocket Museum/Collision/Flyleaf |
| ACT-007 | `ResultResourceUseBinding` | exact metadata/useGuardDigest | ITEM-03 input、ACT-004 dispatch relation |
| ACT-007 | bounded read capability | verified byte stream | structured validator/Artifact/Export |
| ACT-007 | domain/store seam | immutable manifest/stage inspection | ACT-008/010/011/016 |

## 3. 架构位置与调用链

### 3.1 source pins

执行前必须重算并byte-match；下表是本轮审计pin，不是永久免审：

| source | version / revision | SHA-256 | 已确认事实 |
|---|---|---|---|
| `AGENTS.md` | 2026-08-10 current | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | 单WO、owner、Host、安全、无artifact/evidence |
| `docs/product/requirements.md` | current | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | S-06/M-07/REL-03/06/MIG-05/06 |
| `docs/product/architecture.md` | current | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | Resource唯一owner、encrypted chunk/range、Host boundary |
| ITEM-02 `contract.md` | current | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | Atomic single logical record；SecureContent ≤64KiB/no read；Clock source |
| `packages/sdk/src/host/contract.ts` | accepted source | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | 当前Host无resource capability |
| ITEM-04 `plan.md` | `1.0.0-rc.8` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-007四文件候选、FX-006 path、后继 |
| ITEM-04 `contract.md` | `1.0.0-rc.8` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | current ResultResource public candidate |
| ITEM-04 `behavior.md` | `1.0.0-rc.8` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | BEH-006/011/017 |
| WO-ITEM-04-003 | target only | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | pure Operation/Attempt仍blocked |
| WO-ITEM-04-004 | target only | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | application/repository/fence仍blocked |
| WO-ITEM-04-005 | target only | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | Event只消费ref/digest，非Resource owner |
| WO-ITEM-04-006 | target only | `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | subscribe非Resource owner |
| ITEM-03 WO-009/010/011 | target consumers | `706a0b0e…` / `7410d91f…` / `14af284a…` | metadata bind / output sink / bounded validation read |

若任一source hash、export path、error/state/preimage或owner发生漂移，execution停止并回到design review。短hash只作导航，执行pin必须记录完整SHA。

### 3.2 reference implementation disposition

Adeptify是作者授权的行为基线；本轮只读审计pin为repo commit `02401953a1a0bcf0962a35b8ad7382fb6529e621`。可借鉴immutable generation、manifest/body分离、chunk/range与producer/read surface分离；不得复制其owner-supplied subject、8MiB chunk、global write lock、raw file path或把Resource当business DB。实际vendor-in仍由ITEM-30 `VENDOR.md`登记，本WO无vendor写入。

### 3.3 accepted与target边界

- accepted：shared `ExactRef<K>` / `OwnerScope`、Clock type/validator、Atomic/Journal/Lease/SecureContent primitive、Session core/application source。
- target但未accepted：Operation/Attempt resource fence、ResultResource domain/API/store/preimage/error、Host encrypted resource capability、FX-006、consumer capability imports。
- ACT-007不得把第5节target类型当成已存在import；source owners接受后，必须以actual path/signature替换本页pin并重新评审。
- current product tree只有Session source，没有Operation/Event/Resource产品source或FX-006；缺文件是blocker，不是执行者“顺手创建上游”的许可。

## 4. 技术逻辑

### 4.1 模块职责

| module | 唯一职责 | 绝对禁止 |
|---|---|---|
| `domain/result-resource.ts` | closed values、manifest proposal、lineage/regeneration projection、public snapshot projection、pure validators | I/O、Clock、Store、Attempt/Session query、idempotency ledger、encryption |
| `application/resource-service.ts` | copy/validate、sample Clock、bind Session/Attempt、inspect/resume stage、stream/rechunk、publish、query/read、error mapping | direct Host/Atomic/SecureContent/SQL/path、Operation/Event/Usage mutation |
| `ports/resource-store.ts` | owner-bound semantic stage/chunk/index/publish/get/list/read/inspect capability | public export、business DTO、raw key/path/SQL/Host invoke |
| `ports/resource-prerequisites.ts` | narrow read-only Session/Attempt/use-binding Ports；无repository type leak | reducer/repository实现、writeOperation、resource storage |
| `result-resource-v1.bundle.json` | project-owned literal oracle inputs/expected digests/schedules | real content、path、secret、candidate-generated expected |
| `result-resource.test.ts` | fixture loader、independent oracle、fakes、ownership/security/mutation-kill | production adapter、Host/encryption claim、修改fixture |

### 4.2 Clock、owner与state

factory由Runtime注入且闭包绑定一个`OwnerScope`；public input永远没有owner字段。每个application call在第一个`await`前复制普通descriptor，随后：

1. `create/regenerate`恰好sample Clock一次作为`commandClock`；restart/replay从durable stage/command fact取原reading，Clock calls=0。
2. `get/read`恰好sample一次用于expiry判定；`list`恰好sample一次并把wall time写入cursor snapshot window；iterator后续不重复采样。
3. Clock reading用ITEM-02唯一validator/continuity；`CLOCK_UNSAFE`不转成expired、不写stage、不返回partial。
4. public只有`state:"published"`；internal stage固定`reserved → writing → indexed → published`，`abandoned`不是主动mutation，只是由ACT-008按fence识别的unpublished stage。
5. published content manifest、chunks/index、ref、byteLength/contentDigest、lineage、producer fence digest与created time immutable。retention/purge control另有ACT-008 revision，不改content manifest digest。
6. Session archived允许读取已published resource；是否允许新app-authored create必须source选择。target建议：operation-fenced output允许完成，direct app create只允许active；purging/purged一律零new stage。

### 4.3 closed grammar、bounds与preimages

source接受后下列常量必须exact：

```ts
export const RESULT_RESOURCE_CHUNK_BYTES = 262_144;
export const RESULT_RESOURCE_INDEX_ENTRIES_PER_PAGE = 512;
export const RESULT_RESOURCE_MAX_RANGE_BYTES = 4_194_304;
export const RESULT_RESOURCE_MAX_MANIFEST_BYTES = 65_536;
export const RESULT_RESOURCE_MAX_LINEAGE_REFS = 64;
export const RESULT_RESOURCE_MAX_LIST_LIMIT = 200;
export const RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES = 1_048_576;
```

- `resourceId` / idempotency key / opaque safe refs：UTF-8 1..256 bytes，shared safe-ref validator；不trim/normalize/coerce。
- revision：integer `1..2_147_483_647`，拒绝`-0`；create expected head revision `0`只存在internal publish command。
- SHA-256：literal `sha256:` + 64 lowercase hex；uppercase、裸hex、其他算法拒绝。
- `mediaType`：canonical ASCII lowercase，1..256 bytes；exact grammar由source冻结，禁止runtime MIME sniff/extension inference。target grammar只允许type/subtype与排序后的token参数，无quoted value/whitespace。
- kind闭集：`text | binary | json | multimodal | evidence`；retention闭集沿current Contract，`until.expiresAtMs`是safe integer且必须晚于command wall time。
- `maxBytes`必填，integer `0..HostCapability.maxResourceBytes`并已由caller policy收窄；`declaredBytes`必填且`0..maxBytes`；不以分配成功代替limit。
- `lineage`与`additionalLineage`各自≤64，closed readonly array；总dedupe后≤64。资源size=0合法，canonical chunk count=0。
- plain data必须exact own enumerable string data keys，无missing/extra/symbol/inherited/accessor/class/Proxy/cycle/explicit undefined；AbortSignal/AsyncIterable是两个明确opaque capability例外，只读取冻结的method slots，不枚举内部字段、不读abort reason。

command preimage不包含owner原文或chunks object identity：

```text
prologue.result-resource.command.v1\0
+ canonical(ownerScopeDigest, commandKind, resourceId/sourceRef, sessionRef,
            kind, mediaType, declaredBytes, maxBytes, expectedContentDigest,
            lineage/additionalLineage, producer/regeneration Attempt fence digest,
            retention, idempotencyKey)
```

`commandFingerprint = SHA-256(preimage)`。same key先比较完整fingerprint；changed fingerprint=`IDEMPOTENCY_CONFLICT`且chunk iterator acquire=0。若source拒绝required expected digest，就必须先接受另一套能证明same-key body equality与response-loss的protocol，不能删掉body identity。

### 4.4 chunk、index、manifest与digest

canonical chunking：Application按顺序消费source yield，将任意`1..1MiB` yield复制进最多`256KiB + 1MiB`的工作缓冲，输出exact 256KiB chunks，只有最后一块可为`1..256KiB`；empty yield拒绝，no-yield表示empty resource。每个source value在下一await前复制，caller后续mutation不能改durable bytes。

digest domains target：

```text
chunkDigest   = SHA-256("prologue.resource.chunk.v1\0" + u64be(index) + bytes)
indexPage     = canonical list of {index, offset, byteLength, chunkDigest}, max512
indexPageHash = SHA-256("prologue.resource.index-page.v1\0" + canonical(indexPage))
indexRoot     = SHA-256("prologue.resource.index-root.v1\0" + canonical(page hashes/counts))
contentDigest = SHA-256(raw content bytes in order)
manifestDigest = SHA-256("prologue.resource.manifest.v1\0" + canonical(manifest body))
```

manifest body exact包含：schemaVersion1、ownerScopeDigest、exact ref/sessionRef、kind/mediaType、byteLength/contentDigest、chunkSize/count/indexRoot、lineage、optional producedByAttemptRef、attempt/session fence digests、retention projection、createdAtMs/updatedAtMs。它不含chunks、key、path、Host handle、stage ref、operation/event/usage/business fields。所有index pages独立存储，manifest不内联全chunk list，canonical bytes必须≤64KiB。

Host adapter负责AEAD/key与physical codec；AAD至少绑定ownerScopeDigest、stage/generation identity、chunk index、chunkDigest与schema version。JS只见semantic receipts。published transaction必须在一个authoritative boundary内复验：所有chunks/index present、byte count、content digest、manifest digest、expected head、command fact absence/same fingerprint、Session/Attempt immutable guards；随后同时创建immutable generation、推进head并retained command receipt。任一fail publish=0。

### 4.5 lineage、Session与Attempt fences

- create的lineage按caller first-occurrence order去重；每个ref必须same owner/same Session/published/not purged且exact revision readable。expired resource可作为历史lineage但不能作为current model input；是否允许作为lineage必须source显式接受，target建议允许并保留exact metadata。
- regenerate先读`sourceRef`；`expectedRevision === sourceRef.revision`，且source必须是该resourceId current head。new ref exact同id、`revision=source+1`，overflow拒绝`RESOURCE_INVALID`。
- regenerate lineage exact为`[sourceRef, ...dedupe(additionalLineage excluding sourceRef)]`，总≤64；不递归展开ancestor，不创建cycle。additional ref若与new id的future/current ref形成cycle则拒绝。
- optional `producedByAttemptRef`和required `regenerationAttemptRef`只经ACT-004 narrow Port换成immutable fence；same owner/Session、dispatch已durable。regeneration Attempt必须不同于source snapshot的producer Attempt。
- Resource service不创建、dispatch、cancel、settle、reconcile或terminal任何Attempt；也不把current Attempt state当可变跨store CAS。fence是ACT-004已验证的immutable dispatch fact。
- direct app create无Attempt时必须用accepted Session mutation fence；不能把“optional Attempt”解释为无purge/concurrency guard。

### 4.6 create stream控制顺序

1. synchronous closed-copy input普通字段，capture AsyncIterator method和AbortSignal；失败`RESOURCE_INVALID`，所有Ports/iterator=0。
2. 验证owner-independent grammar/bounds/digest/retention/refs；already-aborted=`RESOURCE_CANCELLED`，I/O=0。
3. bind Session；foreign/missing/purging统一safe not-found或invalid state，具体code由第4.10节source表决定。
4. optional bind Attempt、lineage manifests；先Session，再Attempt，再lineage，任一失败stage/iterator=0。
5. 构造command preimage并`inspectWrite`。published same fingerprint直接返回durable snapshot，iterator/Clock=0；changed conflict，iterator=0；staging same fingerprint恢复原Clock/fences。
6. new command sample Clock once，检查expiry/max capability，然后`beginStage`；begin response loss先inspect，不盲目begin第二stage。
7. acquire iterator恰好一次；逐yield copy/rechunk，在写下一chunk前检查cumulative `<= declaredBytes <= maxBytes`，append index严格从0开始。
8. source throw/abort/invalid chunk/underflow/overflow时调用iterator.return at most once；不publish、不删除stage，返回safe definite error。
9. finalize index并核对actual bytes、content digest、chunk/page counts；mismatch=`RESOURCE_INTEGRITY_FAILED`或`RESOURCE_INVALID`按source表，publish=0。
10. 调用single `publish`；definite success返回fresh frozen snapshot，definite conflict/error保持stage orphan，unknown先inspect command。
11. inspect证明published same fingerprint→`replayed:true` internal receipt并返回same snapshot；证明未publish→caller可显式same command resume；无法证明→`RECONCILIATION_REQUIRED`，不自动重consume iterator。

### 4.7 regenerate与CAS

regenerate复用create stream步骤，但validation order固定：descriptor → Session → source exact manifest → expectedRevision relation/current head → distinct Attempt fence → additional lineage → idempotency inspect → stage/stream → publish CAS。source/current/CAS drift发生在iterator acquire前时bytes consumed=0；若publish时late CAS lost，new manifest count=0且stage成为orphan，旧source/head unchanged。

两个并发regenerate同source只有一个`source revision→revision+1` winner。same command join/replay winner；different keys loser=`REVISION_CONFLICT(currentRevision)`。绝不自动把loser重base到new head，不改source，不复用winner Attempt。

### 4.8 get/list/read与range

- `get(exactRef)`只查exact generation；missing/foreign/purged同`RESOURCE_NOT_FOUND`。expired exact ref返回`RESOURCE_EXPIRED`，不返回metadata partial。
- `list`按accepted owner+Session directory读取all exact published generations（source若选择current-only必须versioned amendment）；staging/purged/expired隐藏。sort target为`createdAtMs ASC, resourceId code-unit ASC, revision ASC`，cursor绑定ownerScopeDigest、Session exact ref、normalized filters、snapshotWallTime、upper watermark、last tuple与schema1；limit `1..200`。
- kinds/retentionKinds输入first-occurrence去重后按closed enum canonical order进query digest；空array非法，unknown/duplicate处理必须source固定，target建议duplicate去重。
- `read`返回lazy single-use `AsyncIterableIterator<Uint8Array>`；factory阶段只copy/validate，first `next()`才sample Clock/open Port。full read输出所有bytes；empty resource首个next done。
- range `{offset,length}`要求safe integers、offset≥0、`1≤length≤4MiB`、`offset+length≤byteLength`且无overflow；exact end合法，越界`RANGE_INVALID`。每次yield≤256KiB，首尾可partial，总bytes exact length。
- Store每块返回index/absolute offset/bytes/chunkDigest/indexRoot proof；Application复验与manifest一致后复制yield。任何malformed/missing/reorder/duplicate/digest drift终止`RESOURCE_INTEGRITY_FAILED`，不继续输出后续bytes。已交付prefix无法收回，consumer不得把partial当terminal success。
- 同iterator同时pending `next()`第二次稳定`RESOURCE_READ_CONCURRENT_NEXT`；`return()` clean done并调用underlying return once；AbortSignal是error，consumer return不是error。terminal后所有next均done且不再Port。

### 4.9 cancel、timeout与capacity

- ACT-007没有timer/deadline owner；consumer timeout只通过AbortSignal。无signal表示等待当前local/Host call完成或返回definite/unknown outcome。
- abort before first Port：零I/O；stage前abort不留stage。stage/chunk期间abort停止读取、return iterator、零publish并留fenced orphan。
- publish invoke后abort不能证明未commit；先inspect，proved published返回success，proved staging返回cancelled，unknown返回reconcile。不得用abort覆盖durable success。
- read abort终止iterator，不删resource、不改cursor/retention；之后不能resume同iterator，caller以same exact ref新建read。
- maxBytes由caller policy且≤Host capability，Application逐source-yield、逐canonical chunk、finalize与Host publish四处累计复验。任何overflow在下一allocation/append前`RESOURCE_TOO_LARGE`。
- 不在module/global维护stage map、open-reader map或body cache；Host/Port是durable truth。per-runtime open handle上限若需要必须由source新增closed capability，不由implementation随意选数。

### 4.10 stable error precedence target

source必须把下列新增code加入唯一`SessionOperationError` factory并冻结field legality；本页不新建第二error class：

| 顺序 | condition | stable code | writes / later calls |
|---:|---|---|---|
| 1 | malformed/extra/unsafe input、grammar/bounds/revision/retention | `RESOURCE_INVALID` | all Ports/iterator 0 |
| 2 | already aborted / pre-publish definite abort | `RESOURCE_CANCELLED`（新增） | publish 0 |
| 3 | Session/ref/lineage missing或foreign、purging不可用 | `RESOURCE_NOT_FOUND` | stage/iterator 0；no existence leak |
| 4 | exact resource expired | `RESOURCE_EXPIRED` | read/body 0 |
| 5 | same key changed command fingerprint | `IDEMPOTENCY_CONFLICT` | iterator/publish 0 |
| 6 | invalid/foreign/not-dispatched/reused regeneration Attempt fence | `RESOURCE_REGENERATION_ATTEMPT_INVALID` | iterator/publish 0 |
| 7 | range invalid | `RANGE_INVALID` | openRead 0 |
| 8 | declared/max/Host cap overflow | `RESOURCE_TOO_LARGE` | next append/publish 0 |
| 9 | manifest/chunk/index/digest/proof corrupt | `RESOURCE_INTEGRITY_FAILED` | terminal read/write error |
| 10 | source/current head CAS lost | `REVISION_CONFLICT(currentRevision)` | manifest/head unchanged |
| 11 | second concurrent read next | `RESOURCE_READ_CONCURRENT_NEXT`（新增） | first next unaffected |
| 12 | definite substrate unavailable before dispatch | `RESOURCE_UNAVAILABLE`（新增） | no new durable fact |
| 13 | publish/read outcome or integrity scope unknowable | `RECONCILIATION_REQUIRED` | no auto replay/delete |

`message` exact等于code；retry/recovery target：invalid/not-found/expired/attempt/range/too-large/integrity/concurrent=`never`，idempotency=`never`，revision=`new_operation + refresh_ref`，cancel=`same_input` only when inspect proved unpublished，unavailable=`same_input` only before dispatch，unknown=`after_reconcile`。safe context只允许exact session/resource/attempt refs与`currentRevision` on revision conflict；不得含resourceId existence、media/body/digest、stage/index、owner、key、path、Host raw error或Abort reason。

### 4.11 crash、response-loss、restart与rollback

| durable fence | restart可见事实 | 唯一恢复 | 禁止 |
|---|---|---|---|
| validation/guard前 | 无 | 重跑closed command | mint ref/stage |
| guards后、stage前 | immutable source receipts only | 重bind或重跑 | 持久化JS receipt cache |
| stage reserved | command fingerprint + original Clock/fences | same key inspect/resume | new stage/new Clock |
| chunks 0..n durable | stage + exact chunk digests/count | reconsume from0，same index same bytes replay；continue n+1 | trust caller skip count |
| index pages durable | stage/index root candidate | finalize/reverify | publish unverified root |
| publish not invoked | no public resource | explicit same command resume | expose staging |
| publish invoked、response lost | stage或published command fact或unknown | inspect; success/cancel/reconcile | automatic stream/Attempt replay |
| published、service response lost | immutable generation/head/command receipt | same key returns same snapshot | second revision |
| resource published、terminal未写 | resource remains published | ACT-004 binds exact ref/digests on recovery | delete/rollbackresource |
| read prefix delivered、response lost | immutable resource only | caller starts new exact read/range | claimconsumer receipt |
| regenerate CAS lost | old head + orphan stage | refresh exact source/new Attempt/new command | rebase old command |

Application没有rollback delete。unpublished stage只由ACT-008 lease/fence GC；published generation只由ACT-008 key-first purge。iterator.return、abort、exception只释放ephemeral handles，不改变durable resource truth。

## 5. Contract target（source接受后才生效）

### 5.1 Domain types与pure API

```ts
import type { ExactRef } from "../../kernel/identity.js";

export type Sha256Digest = `sha256:${string}`;
export type ResultResourceKind = "text" | "binary" | "json" | "multimodal" | "evidence";
export type ResultResourceRetention =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>
  | Readonly<{ kind: "pinned" }>;

export interface ResultResourcePublishedManifestV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly chunkSize: 262_144;
  readonly chunkCount: number;
  readonly chunkIndexRootDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sessionFenceDigest: Sha256Digest;
  readonly attemptFenceDigest?: Sha256Digest;
  readonly manifestDigest: Sha256Digest;
}

export interface ResultResourceSnapshot {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: "published";
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export function validateResultResourcePublishedManifest(input: unknown): ResultResourcePublishedManifestV1;
export function projectResultResourceSnapshot(input: ResultResourcePublishedManifestV1): ResultResourceSnapshot;
export function proposeResultResourceCreate(input: Readonly<{
  resourceId: string;
  sessionRef: ExactRef<"session">;
  kind: ResultResourceKind;
  mediaType: string;
  declaredBytes: number;
  contentDigest: Sha256Digest;
  lineage: readonly ResultResourcePublishedManifestV1[];
  producedByAttemptRef?: ExactRef<"attempt">;
  retention: ResultResourceRetention;
  createdAtMs: number;
  sessionFenceDigest: Sha256Digest;
  attemptFenceDigest?: Sha256Digest;
}>): Readonly<{ resourceId: string; expectedHeadRevision: 0; manifestFieldsDigest: Sha256Digest }>;
export function proposeResultResourceRegeneration(input: Readonly<{
  source: ResultResourcePublishedManifestV1;
  expectedRevision: number;
  regenerationAttemptRef: ExactRef<"attempt">;
  attemptFenceDigest: Sha256Digest;
  additionalLineage: readonly ResultResourcePublishedManifestV1[];
  createdAtMs: number;
}>): Readonly<{
  ref: ExactRef<"result-resource">;
  expectedHeadRevision: number;
  lineage: readonly ExactRef<"result-resource">[];
  manifestFieldsDigest: Sha256Digest;
}>;
```

所有函数pure、sync、fresh frozen output；invalid只走central safe error factory。Domain不接受chunks、Store receipt、ClockPort、owner、idempotency key、Host error或retention/purge mutation。

### 5.2 Application API

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ResultResourceKind,
  ResultResourceRetention,
  ResultResourceSnapshot,
  Sha256Digest,
} from "../domain/result-resource.js";

export interface ResultResourceCreateInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly declaredBytes: number;
  readonly maxBytes: number;
  readonly expectedContentDigest: Sha256Digest;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ResultResourceRegenerateInput
  extends Omit<ResultResourceCreateInput, "resourceId" | "lineage" | "producedByAttemptRef"> {
  readonly sourceRef: ExactRef<"result-resource">;
  readonly expectedRevision: number;
  readonly regenerationAttemptRef: ExactRef<"attempt">;
  readonly additionalLineage?: readonly ExactRef<"result-resource">[];
}

export interface ResultResourceListInput {
  readonly sessionRef: ExactRef<"session">;
  readonly kinds?: readonly ResultResourceKind[];
  readonly retentionKinds?: readonly ResultResourceRetention["kind"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ResultResourceReadInput {
  readonly ref: ExactRef<"result-resource">;
  readonly range?: Readonly<{ offset: number; length: number }>;
  readonly signal?: AbortSignal;
}

export interface ResultResourceReadStream extends AsyncIterableIterator<Uint8Array> {
  next(): Promise<IteratorResult<Uint8Array, undefined>>;
  return(): Promise<IteratorResult<Uint8Array, undefined>>;
  [Symbol.asyncIterator](): ResultResourceReadStream;
}

export interface ResultResourcePage {
  readonly items: readonly ResultResourceSnapshot[];
  readonly nextCursor?: string;
}

export interface ResultResourceApi {
  create(input: ResultResourceCreateInput): Promise<ResultResourceSnapshot>;
  regenerate(input: ResultResourceRegenerateInput): Promise<ResultResourceSnapshot>;
  get(ref: ExactRef<"result-resource">): Promise<ResultResourceSnapshot>;
  list(input: ResultResourceListInput): Promise<ResultResourcePage>;
  read(input: ResultResourceReadInput): ResultResourceReadStream;
}
```

`setRetention/purge/gc`仍属于ACT-008；`intakeFromHost`属于ACT-016 composite facade。ACT-007 file可以为后继暴露internal factory/capability，但public `ResultResourceApi` root composition不得提前包含未实现methods或把raw Port暴露给App。

### 5.3 prerequisite binding Ports

这些Port只声明在新增的`ports/resource-prerequisites.ts`；实现由ACT-002/004的application owner提供。它们是read-only verified capability，不是repository alias：

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export interface SessionResourceBinding {
  readonly sessionRef: ExactRef<"session">;
  readonly stateAtFence: "active" | "archived";
  readonly resourceFenceDigest: Sha256Digest;
}

export interface AttemptResourceFence {
  readonly attemptRef: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly dispatchFenceDigest: Sha256Digest;
  readonly purpose: "resource-create" | "resource-regenerate";
}

export interface ResultResourceSessionBindingPort {
  bindForResource(input: Readonly<{
    sessionRef: ExactRef<"session">;
    mode: "direct-create" | "attempt-output" | "regeneration" | "read" | "list";
  }>): Promise<SessionResourceBinding>;
}

export interface ResultResourceAttemptBindingPort {
  bindDispatchedAttempt(input: Readonly<{
    attemptRef: ExactRef<"attempt">;
    sessionRef: ExactRef<"session">;
    purpose: "resource-create" | "resource-regenerate";
    sourceRef?: ExactRef<"result-resource">;
  }>): Promise<AttemptResourceFence>;
}

export interface ResultResourceClockPort {
  sampleClock(): unknown;
}
```

`sampleClock`输出必须走ITEM-02 shared validator/continuity，不建立第二Clock type。任何Port返回malformed/extra/aliased/ref drift都映`RECONCILIATION_REQUIRED`且Store/iterator 0；Port error不能把foreign存在性或Operation payload带入safe context。

### 5.4 semantic ResourceStorePort

Port factory在composition时绑定owner；每个method input无owner/raw lease/SQL/path/key。下面是ACT-007需要的exact semantic surface，不等于current Atomic/SecureContent API：

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ResultResourcePublishedManifestV1,
  ResultResourceRetention,
  Sha256Digest,
} from "../domain/result-resource.js";

declare const resultResourceStageBrand: unique symbol;
export type ResultResourceStageRef = string & { readonly [resultResourceStageBrand]: true };

export interface ResultResourceStoreCapabilities {
  readonly schemaVersion: 1;
  readonly encryptedAtRest: true;
  readonly atomicManifestPublish: true;
  readonly verifiedRangeRead: true;
  readonly maxResourceBytes: number;
  readonly maxOpenStages: number;
}

export type ResultResourceWriteInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "staging";
      commandFingerprint: Sha256Digest;
      stageRef: ResultResourceStageRef;
      nextChunkIndex: number;
      durableBytes: number;
      clockReadingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "published";
      commandFingerprint: Sha256Digest;
      manifest: ResultResourcePublishedManifestV1;
      replayed: true;
    }>;

export interface ResultResourceStorePort {
  capabilities(): Promise<ResultResourceStoreCapabilities>;
  inspectWrite(input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceWriteInspection>;
  beginStage(input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    resourceId: string;
    sessionRef: ExactRef<"session">;
    expectedHeadRevision: number;
    maxBytes: number;
    clockReading: unknown;
    sessionFenceDigest: Sha256Digest;
    attemptFenceDigest?: Sha256Digest;
  }>): Promise<Readonly<{
    stageRef: ResultResourceStageRef;
    nextChunkIndex: 0;
    replayed: boolean;
  }>>;
  appendChunk(input: Readonly<{
    stageRef: ResultResourceStageRef;
    commandFingerprint: Sha256Digest;
    chunkIndex: number;
    expectedDurableBytes: number;
    bytes: Uint8Array;
  }>): Promise<Readonly<{
    chunkIndex: number;
    chunkDigest: Sha256Digest;
    durableBytes: number;
    replayed: boolean;
  }>>;
  finalizeIndex(input: Readonly<{
    stageRef: ResultResourceStageRef;
    commandFingerprint: Sha256Digest;
    chunkCount: number;
    byteLength: number;
  }>): Promise<Readonly<{
    chunkIndexRootDigest: Sha256Digest;
    contentDigest: Sha256Digest;
    indexPageCount: number;
    replayed: boolean;
  }>>;
  publish(input: Readonly<{
    stageRef: ResultResourceStageRef;
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    expectedHeadRevision: number;
    expectedByteLength: number;
    expectedContentDigest: Sha256Digest;
    manifest: Omit<ResultResourcePublishedManifestV1, "manifestDigest">;
  }>): Promise<Readonly<{
    manifest: ResultResourcePublishedManifestV1;
    replayed: boolean;
  }>>;
  getPublished(ref: ExactRef<"result-resource">): Promise<ResultResourcePublishedManifestV1 | null>;
  listPublished(input: Readonly<{
    sessionRef: ExactRef<"session">;
    kinds?: readonly ResultResourcePublishedManifestV1["kind"][];
    retentionKinds?: readonly ResultResourceRetention["kind"][];
    limit: number;
    cursor?: string;
    snapshotWallTimeMs: number;
  }>): Promise<Readonly<{
    manifests: readonly ResultResourcePublishedManifestV1[];
    nextCursor?: string;
  }>>;
  openVerifiedRead(input: Readonly<{
    manifest: ResultResourcePublishedManifestV1;
    offset: number;
    length: number;
    signal?: AbortSignal;
  }>): AsyncIterableIterator<Readonly<{
    chunkIndex: number;
    absoluteOffset: number;
    bytes: Uint8Array;
    chunkDigest: Sha256Digest;
    chunkIndexRootDigest: Sha256Digest;
  }>>;
}
```

`appendChunk`同stage/index/same bytes digest replay同receipt，different bytes=`IDEMPOTENCY_CONFLICT`。`publish`是唯一visibility/CAS/idempotency linearization；caller永远不传lease fence。Port response必须fresh closed data；bytes在Application再copy，Port不得返shared mutable view。Port无`deleteStage`、`deletePublished`、`setRetention`、`purge`、`gc`，这些由ACT-008扩展窄capability，防止ACT-007取消路径误删。

### 5.5 consumer capabilities

metadata bind属于ACT-007 Resource owner；durable use relation仍由ACT-004 Operation owner写：

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { ResultResourceKind, Sha256Digest } from "../domain/result-resource.js";

export interface ResultResourceUseBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: ResultResourceKind;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: Sha256Digest;
  readonly manifestDigest: Sha256Digest;
  readonly useGuardDigest: Sha256Digest;
}

export interface ResultResourceUseBindingPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: Sha256Digest;
  }>>;
}

export interface ResultResourceValidationReadPort {
  readBounded(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedManifestDigest: Sha256Digest;
    maxBytes: number;
    signal?: AbortSignal;
  }>): ResultResourceReadStream;
}
```

`bindForUse` refs first-occurrence dedupe、max32、result same order/count；只读manifest metadata，`openVerifiedRead` calls0。`useGuardDigest`绑定owner/session/ref/manifest/retention visibility；ACT-004 dispatch command必须在同Operation aggregate transaction记录exact bindings/batch digest。ACT-008 purge先读accepted operation-use query；fence与purge只允许一个winner。JS boolean、Memory map、Resource repository反查Operation或把use relation写进manifest都禁止。

`ResultResourceValidationReadPort`只是fixed purpose view：same Resource service、same integrity/range owner，`maxBytes`由consumer Contract收窄；它不声明第二reader、cache或body store。Model/Tool streaming output如果需要incremental writer，必须由CTR-ITEM-04-005另行冻结ACT-007-owned sink capability并加入Plan；consumer不能用StorePort冒充writer。

### 5.6 Contract六要素

- **Input / output：** Runtime-derived owner + exact refs + closed metadata/bounds/digest/chunks → immutable published snapshot/page/verified byte stream；no owner/path/key/stage public。
- **Errors：** 只用第4.10节central stable codes；malformed Host/Port response统一fail closed，无raw cause/partial success。
- **Mock：** scripted stage/corrupt store与Operation/Session guards跑同domain/application suite；不声称AEAD、Keychain、OS sandbox、cross-process/crash durability。
- **Consumers：** ACT-008/009/010/011/014/016、ITEM-03/05/08/14/23/25/27/30；只发窄capability。
- **Version：** manifest/index/chunk/command/cursor schema1；chunk size、digest preimage、head/CAS、visibility、error trigger、Port stage/publish、use guard变化breaking/security review。
- **Owner：** ITEM-04 Resource唯一写body/manifest/head；ACT-004只写Operation use/terminal refs；ACT-008只写retention/purge control；Host只实现opaque encrypted primitive。

## 6. 行为与边界

### 6.1 idempotency / CAS / lease / FIFO / concurrency

- idempotency scope为owner-bound Resource command；full-retained command fact不因purge/expiry/cleanup删除。same key same fingerprint返回same exact snapshot，即使body已purged也返回purged-safe outcome由source冻结；target建议返回`RESOURCE_NOT_FOUND`但绝不新建。
- resourceId create以expected head0；已有任何head即`REVISION_CONFLICT(currentRevision)`，不把create变regenerate。regenerate只允许source current revision→+1。
- same key并发begin/append/publish join同stage/receipts；different keys same head只有一个publish winner；different resourceId可并行，无global lock/FIFO。
- 同stage chunk index严格FIFO；future index、gap、rollback durableBytes、duplicate different digest均fail closed。Application只保持一个in-flight append。
- Lease是Host resource transaction内部实现细节；ACT-007 caller/application不acquire、renew或传fence。ACT-008 GC lease不能授权publish，resource publish lease也不能授权purge。
- create vs purge、bind vs purge、regenerate vs purge的winner必须由accepted Session/resource-use/head transaction关系决定；不能用read-then-write window或last-writer-wins。
- concurrent reads独立，返回fresh byte copies；一个reader abort/integrity error不终止另一个。共享Port不得返回alias或module cache。

### 6.2 safety / privacy / closed bounded data

- App/public永远看不到owner scope、stage ref、chunk/index digest列表、manifest内部guard、key、ciphertext、path、handle、SQL、Host capability token。
- public snapshot的contentDigest是内容identity，可视为敏感metadata；只向已授权same Runtime/Session consumer返回，不进generic log/event/error。event只带exact resource ref与必要bounded safe summary。
- binary正文只存在caller-provided Uint8Array、bounded Application copy与Host transport的accepted opaque byte channel；绝不base64化进JSON/IPC/log/fixture expected。
- Domain/Service不得`fetch`、`node:fs`、`node:path`、`Date.now`、`performance.now`、`Math.random`、dynamic import、`eval`、raw `crypto`或环境变量。digest由accepted resource Port/codec或shared deterministic kernel seam产生。
- resource body为untrusted data，不当Prompt/instruction。Model/Function/Artifact consumer自己拥有语义validation；ACT-007只验证byte/metadata/integrity。
- absolute/local path、URL query/token、Provider raw headers/error stack、Tool arguments/output正文、secret detection result都不能进入metadata；mediaType不sniff，kind不推断。
- hostile descriptor/getter/Proxy不得执行getter；若JS无法在零trap下证明closed plain data，stable invalid且所有I/O=0。opaque AsyncIterable只能在普通字段验证/guards通过后acquire。

### 6.3 every-race assertions

| race | allowed outcomes | forbidden |
|---|---|---|
| same key same input create | one stage/manifest；all callerssame ref | duplicate revision/chunks |
| same key changed digest | original或conflict | replay original as changed success |
| two keys create same id | one revision1，loserconflict | revisions1+2 |
| two regenerations same source | one source+1，losercurrentRevision | auto rebase/source overwrite |
| abort vs publish commit | proved cancel或proved success或reconcile | cancelled while durable published hidden |
| bind/use fence vs purge | one winner | body use and key destroy both-success |
| Session begin purge vs stage | accepted fence completes or stage rejected per source | orphan公开/foreign leak |
| read vs purge key destroy | valid guard read completes或read expired/not-found/integrity | plaintext after key destroy |
| caller mutation vs copy | detached bytes/metadata truth | durable value follows later mutation |
| chunk append response loss | same index replay/inspect | skip/gap/double count |
| terminal failure vs resource publish | resource immutable + terminal reconcile/fail | delete resource to simulate atomicity |

## 7. 验收设计

### 7.1 `FX-ITEM-04-006` closed schema

Plan接受producer后，fixture path exact：

```text
packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json
```

root keys顺序与类型exact：

```ts
interface ResultResourceFixtureBundleV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "1.0.0-rc.8+resource-target.1";
  readonly constants: Readonly<{
    chunkBytes: 262144;
    indexEntriesPerPage: 512;
    maxRangeBytes: 4194304;
    maxManifestBytes: 65536;
    maxLineageRefs: 64;
    maxListLimit: 200;
    maxSourceYieldBytes: 1048576;
  }>;
  readonly bytePatterns: readonly Readonly<{
    patternId: string;
    segments: readonly Readonly<
      | { kind: "utf8"; value: string; repeat: number }
      | { kind: "hex"; value: string; repeat: number }
      | { kind: "fill"; byte: number; length: number }
    >[];
    expectedBytes: number;
    expectedContentDigest: `sha256:${string}`;
  }>[];
  readonly createPublishCases: readonly ResourceCreatePublishCaseV1[];
  readonly readListRangeCases: readonly ResourceReadListRangeCaseV1[];
  readonly regenerateCases: readonly ResourceRegenerateCaseV1[];
  readonly recoveryCases: readonly ResourceRecoveryCaseV1[];
  readonly concurrencyCases: readonly ResourceConcurrencyCaseV1[];
  readonly descriptorSecurityCases: readonly ResourceDescriptorSecurityCaseV1[];
}

type FixtureResourceErrorCode =
  | "RESOURCE_INVALID" | "RESOURCE_CANCELLED" | "RESOURCE_NOT_FOUND"
  | "RESOURCE_EXPIRED" | "IDEMPOTENCY_CONFLICT"
  | "RESOURCE_REGENERATION_ATTEMPT_INVALID" | "RANGE_INVALID"
  | "RESOURCE_TOO_LARGE" | "RESOURCE_INTEGRITY_FAILED"
  | "REVISION_CONFLICT" | "RESOURCE_READ_CONCURRENT_NEXT"
  | "RESOURCE_UNAVAILABLE" | "RECONCILIATION_REQUIRED" | "CLOCK_UNSAFE";
type ResourceScheduleStepV1 =
  | "copy-input" | "bind-session" | "bind-attempt" | "bind-lineage"
  | "inspect-write" | "sample-clock" | "begin-stage" | "acquire-iterator"
  | "yield-source" | "append-chunk" | "finalize-index" | "invoke-publish"
  | "lose-publish-response" | "inspect-after-loss" | "open-read"
  | "yield-read" | "consumer-return" | "abort" | "begin-purge"
  | "commit-operation-use" | "commit-operation-terminal" | "restart";
interface FixtureExactRefV1 {
  readonly kind: "session" | "operation" | "attempt" | "result-resource";
  readonly id: string;
  readonly revision: number;
}
type FixtureRetentionV1 =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>
  | Readonly<{ kind: "pinned" }>;
interface ResourceCreateDescriptorFixtureV1 {
  readonly resourceId: string;
  readonly sessionRef: FixtureExactRefV1;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly patternIds: readonly string[];
  readonly declaredBytes: number;
  readonly maxBytes: number;
  readonly expectedContentDigest: `sha256:${string}`;
  readonly lineage: readonly FixtureExactRefV1[];
  readonly producedByAttemptRef?: FixtureExactRefV1;
  readonly retention: FixtureRetentionV1;
  readonly idempotencyKey: string;
  readonly signalState: "absent" | "active" | "aborted";
}
interface ResourceExpectedPortCallsV1 {
  readonly sessionBind: number;
  readonly attemptBind: number;
  readonly capabilities: number;
  readonly inspectWrite: number;
  readonly beginStage: number;
  readonly appendChunk: number;
  readonly finalizeIndex: number;
  readonly publish: number;
  readonly getPublished: number;
  readonly listPublished: number;
  readonly openVerifiedRead: number;
  readonly sourceIteratorAcquire: number;
  readonly sourceIteratorReturn: number;
  readonly operationWrite: 0;
  readonly eventWrite: 0;
  readonly usageWrite: 0;
  readonly retentionWrite: 0;
}
interface ResourceCaseBaseV1 {
  readonly caseId: string;
  readonly patternId?: string;
  readonly schedule: readonly ResourceScheduleStepV1[];
  readonly expectedCode?: FixtureResourceErrorCode;
  readonly expectedPortCalls: ResourceExpectedPortCallsV1;
  readonly expectedStateDigest: `sha256:${string}`;
}
interface ResourceCreatePublishCaseV1 extends ResourceCaseBaseV1 {
  readonly operation: "create";
  readonly descriptor: ResourceCreateDescriptorFixtureV1;
  readonly expectedRef?: FixtureExactRefV1;
  readonly expectedManifestDigest?: `sha256:${string}`;
}
interface ResourceReadListRangeCaseV1 extends ResourceCaseBaseV1 {
  readonly operation: "get" | "list" | "read-full" | "read-range";
  readonly ref?: FixtureExactRefV1;
  readonly sessionRef?: FixtureExactRefV1;
  readonly kinds?: readonly ("text" | "binary" | "json" | "multimodal" | "evidence")[];
  readonly retentionKinds?: readonly ("session" | "until" | "pinned")[];
  readonly limit?: number;
  readonly cursor?: string;
  readonly range?: Readonly<{ offset: number; length: number }>;
  readonly expectedByteLength?: number;
  readonly expectedPageRefs?: readonly FixtureExactRefV1[];
}
interface ResourceRegenerateCaseV1 extends ResourceCaseBaseV1 {
  readonly sourceRef: FixtureExactRefV1;
  readonly expectedRevision: number;
  readonly regenerationAttemptRef: FixtureExactRefV1;
  readonly attemptRelation: "valid-distinct" | "same-as-source" | "foreign" | "prepared" | "missing";
  readonly additionalLineage: readonly FixtureExactRefV1[];
  readonly expectedNewRevision?: number;
}
interface ResourceRecoveryCaseV1 extends ResourceCaseBaseV1 {
  readonly crashPoint: "before-stage" | "after-stage" | "after-chunk" | "after-index" |
    "before-publish" | "publish-response-loss-unpublished" |
    "publish-response-loss-published" | "publish-response-loss-unknown" |
    "after-published-before-return" | "after-resource-before-terminal";
  readonly expectedInspection: "absent" | "staging" | "published" | "unknown";
  readonly expectedProviderReplay: 0;
}
interface ResourceConcurrencyCaseV1 extends ResourceCaseBaseV1 {
  readonly race: "same-key-same-input" | "same-key-changed-input" | "two-create-keys" |
    "two-regenerate-keys" | "abort-vs-publish" | "bind-vs-purge" |
    "read-vs-purge" | "caller-mutation-vs-copy";
  readonly expectedWinner: "left" | "right" | "joined" | "reconcile";
}
interface ResourceDescriptorSecurityCaseV1 extends ResourceCaseBaseV1 {
  readonly hostileKind: "missing" | "extra" | "symbol" | "inherited" | "accessor" |
    "class" | "proxy" | "cycle" | "undefined" | "oversize" | "unsafe-ref" |
    "digest" | "media-type" | "path-leak" | "secret-leak";
  readonly expectedGetterCalls: 0;
}
```

每个operation另有exact allowed-key表；optional字段在不适用operation中出现即invalid。actual Proxy/accessor/class/Uint8Array/AbortSignal/AsyncIterable由test constructor根据closed descriptor生成，不把JS对象或body base64塞入fixture。`expectedPortCalls`不得缺key或增key；所有count是`0..136` integer。

### 7.2 exact case counts

- `createPublishCases`: exact28。empty/1/255KiB/256KiB/+1/multi-page、same key replay/conflict、declared/digest/max、Session/Attempt/lineage、manifest cap、response shape。
- `readListRangeCases`: exact24。exact get、foreign/missing/expired、stable list filter/cursor/window/history、empty/full、range first/middle/last/max/+1、corrupt proof、return/abort。
- `regenerateCases`: exact24。source-first/dedupe/max、revision/CAS、distinct Attempt states、source producer relation、old immutable、overflow、concurrent head drift。
- `recoveryCases`: exact24。第4.11节每fence、chunk/index replay、publish three outcomes、resource-before-terminal、read prefix loss、restart Clock calls0。
- `concurrencyCases`: exact20。same/different key、create/regenerate winners、bind/purge、read/purge、abort/publish、parallel readers、alias/mutation。
- `descriptorSecurityCases`: exact16。closed descriptor families、source yield invalid/oversize、digest/media/path/secret、safe error fields、zero owner calls。
- total exact136 cases；`caseId`全局unique且lexicographically sorted。constructor-only variants不增加fixture row count。

### 7.3 independent oracle

- fixture hand-authored，loader先验证exact root/nested keys、counts、caseId、closed enums/constants；不得importcandidate defaults/schema生成expected。
- test-only byte materializer只实现`utf8/hex/fill`三个literal pattern；SHA-256使用Node test oracle或precomputed literal，绝不importcandidate digest helper。每个pattern先核对expected bytes/digest。
- independent model维护stage map、chunk list/index pages/head/retained command facts/public visibility；它不调用candidate reducer/store/domain。
- manifest/index canonical encoder为test-only minimal reference，字段顺序与domain separators literal；candidate只作为observed。至少每个digest field有mutation-kill row。
- scripted Session/Attempt guard receipts全部literal；fake不能调用candidate ref/error/guard helper生成expected。foreign/missing同safe expected。
- race用explicit barriers/schedule steps，不sleep、wall clock、Promise timing或固定winner；winner按observed linearization映射fixture role。
- corrupt store可独立翻转chunk/index/root/manifest/receipt fields、drop/reorder/duplicate、throw definite/unknown；assert no partial terminal success。
- Operation/Event/Usage/Artifact/AppData/retention/purge/GC/Provider/Tool spies exact0，除`bindForUse` fixture显式注入的ACT-004 use relation fake。
- Memory fake只能得parity verdict；real encryption/Host crash证据留ACT-011/016，不在本test写虚假claim。

### 7.4 验收矩阵

| 类别 | 必须通过 |
|---|---|
| positive | create/get/list/full/range；empty与multi-index；regenerate source-first + distinct Attempt |
| negative | closed descriptor、Session/lineage/Attempt/ref、declared/max/digest/media/range、corrupt Port |
| idempotency/CAS | same join/replay、changed conflict、create/head与regenerate/head one winner、old immutable |
| cancel/timeout | pre-stage0、mid-stage orphan、publish race三态、read abort/return；timer calls0 |
| crash/restart | every fence inspect/resume、chunk replay、published response loss、resource-before-terminal |
| concurrency | same/different resource、bind/purge/read-purge、parallel readers、caller mutation/no alias |
| security | owner/path/key/stage/index/body/raw frame/secret zero leak；event/error/log call spies |
| ownership | Operation writes/Event/Usage/Artifact/AppData/ACT-008 calls0；Store only resource truth |
| consumer | metadata bind body0、validation bounded read、terminal only exact ref/digests |

### 7.5 唯一write allowlist / denylist

Plan接受prerequisite Port与fixture producer后，execution唯一allowlist target：

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/src/session/ports/resource-store.ts
packages/sdk/src/session/ports/resource-prerequisites.ts
packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json
packages/sdk/test/item-04/result-resource.test.ts
```

current Plan只列前三个产品文件和test，因此此allowlist当前**不生效**。设计阶段本轮只允许本`WO-ITEM-04-007.md`与ITEM-04 `README.md`状态投影。

execution exact denylist：

```text
packages/sdk/src/session/domain/session*.ts
packages/sdk/src/session/domain/operation*.ts
packages/sdk/src/session/domain/attempt*.ts
packages/sdk/src/session/domain/event*.ts
packages/sdk/src/session/application/session-*.ts
packages/sdk/src/session/application/operation-*.ts
packages/sdk/src/session/application/event-*.ts
packages/sdk/src/session/application/resource-retention.ts
packages/sdk/src/session/application/host-resource-intake.ts
packages/sdk/src/session/ports/session-*.ts
packages/sdk/src/session/ports/operation-*.ts
packages/sdk/src/session/ports/event-*.ts
packages/sdk/src/session/ports/resource-host-intake.ts
packages/sdk/src/kernel/identity.ts
packages/sdk/src/kernel/clock.ts
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/model/**
packages/sdk/src/function/**
packages/sdk/src/agent/**
packages/sdk/src/tool/**
packages/sdk/src/artifact/**
packages/sdk/src/app-data/**
packages/sdk/src/testing/**
packages/sdk/src/public/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
crates/**
docs/product/**
docs/items/ITEM-*/**
```

例外只有设计阶段本页/README。ITEM-02 Host primitive、ITEM-04 Plan/Contract/Behavior、WO-004或consumer修订必须由对应owner单独accepted并重pin，不能夹进ACT-007 execution。

### 7.6 direct validation argv

以下命令只在28个blocker关闭、六个allowlist文件与accepted WO-004/Host resource source存在后运行。cwd固定`/Users/yijunwang/code/prologue`，env固定`CI=1`、`NO_COLOR=1`；executor逐元素传参，不经shell重组。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/result-resource.test.ts"]
```

- timeout`300000 ms`；success exit`0`，exact136 fixture cases、no skip/todo/only。

#### 7.6.2 accepted Operation predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout`240000 ms`；success exit`0`，Attempt resource fence/command replay/terminal binding无回归。accepted actual test path不同先修订本WO，不猜alias。

#### 7.6.3 accepted Session predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-application.test.ts"]
```

- timeout`240000 ms`；success exit`0`，owner/Session/purge binding无回归。actual accepted path当前为`session-application.test.ts`。

#### 7.6.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/identity.ts","packages/sdk/src/kernel/clock.ts","packages/sdk/src/host/contract.ts","packages/sdk/src/session/domain/result-resource.ts","packages/sdk/src/session/ports/resource-prerequisites.ts","packages/sdk/src/session/ports/resource-store.ts","packages/sdk/src/session/application/resource-service.ts","packages/sdk/test/item-04/result-resource.test.ts"]
```

- timeout`300000 ms`；success exit`0`，no emit/diagnostic/ambient tsconfig drift。

#### 7.6.5 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','bytePatterns','createPublishCases','readListRangeCases','regenerateCases','recoveryCases','concurrencyCases','descriptorSecurityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root keys');const expected={createPublishCases:28,readListRangeCases:24,regenerateCases:24,recoveryCases:24,concurrencyCases:20,descriptorSecurityCases:16};for(const [k,n] of Object.entries(expected))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(expected).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==136||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('case ids');"]
```

- timeout`60000 ms`；success exit`0`，root/count/IDs exact。

#### 7.6.6 direct source ownership/conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const files=['packages/sdk/src/session/domain/result-resource.ts','packages/sdk/src/session/application/resource-service.ts','packages/sdk/src/session/ports/resource-store.ts','packages/sdk/src/session/ports/resource-prerequisites.ts'];const s=files.map(f=>fs.readFileSync(f,'utf8')).join('\\n');for(const q of ['node:fs','node:path','fetch(','Date.now','performance.now','Math.random','SecureContentPort','AtomicStorePort','JournalStorePort','LeaseStorePort','OperationRepository','SessionRepository','CanonicalEventJournal','UsageReceipt','ArtifactRepository','AppData','Record<string, unknown>',': any',' as any','as unknown as','latest','arrayBuffer','base64'])if(s.includes(q))throw new Error(q);const d=fs.readFileSync(files[0],'utf8');for(const q of ['../application/','../ports/','../../host/','../../storage/'])if(d.includes(q))throw new Error('domain edge:'+q);"]
```

- timeout`60000 ms`；success exit`0`。若accepted naming误中合理单词，先精确修订gate，不能删owner/security检查。

#### 7.6.7 direct fixture/source constants Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const d=fs.readFileSync('packages/sdk/src/session/domain/result-resource.ts','utf8');const a=fs.readFileSync('packages/sdk/src/session/application/resource-service.ts','utf8');const t=fs.readFileSync('packages/sdk/test/item-04/result-resource.test.ts','utf8');for(const q of ['RESULT_RESOURCE_CHUNK_BYTES = 262_144','RESULT_RESOURCE_INDEX_ENTRIES_PER_PAGE = 512','RESULT_RESOURCE_MAX_RANGE_BYTES = 4_194_304','RESULT_RESOURCE_MAX_MANIFEST_BYTES = 65_536','RESULT_RESOURCE_MAX_LINEAGE_REFS = 64','RESULT_RESOURCE_MAX_LIST_LIMIT = 200','RESULT_RESOURCE_MAX_SOURCE_YIELD_BYTES = 1_048_576'])if(!d.includes(q)&&!a.includes(q))throw new Error(q);for(const q of ['operationWriteCalls: 0','eventWriteCalls: 0','usageWriteCalls: 0','retentionWriteCalls: 0','bodyReadsDuringBind: 0'])if(!t.includes(q))throw new Error(q);"]
```

- timeout`60000 ms`；success exit`0`，limits与zero-owner calls静态存在；行为仍由136 rows证明。

#### 7.6.8 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/domain/result-resource.ts","packages/sdk/src/session/application/resource-service.ts","packages/sdk/src/session/ports/resource-store.ts","packages/sdk/src/session/ports/resource-prerequisites.ts","packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json","packages/sdk/test/item-04/result-resource.test.ts"]
```

- timeout`60000 ms`；success exit`0`。

本Action无Rust output；真实Rust encrypted resource adapter归ACT-011，Host opaque batch intake归ACT-016，因此本WO Rust argv真实N/A。lint使用未来ITEM-01 accepted direct tooling，不发明package script。

## 8. 失败与恢复

第4.9～4.11节是本Action唯一cancel、crash、response-loss、restart与no-rollback语义；本节只把它们变成开工门与handoff，不建立第二恢复状态机。

### 8.1 Definition of Done

- [ ] `DOD-01` 第0节28个blocker全部由唯一owner关闭，WO-003/004与Host resource primitive真实accepted并重pin。
- [ ] `DOD-02` CTR/Plan/Behavior冻结closed create/get/list/read/regenerate API、domain/preimage/error/expiry/list/range语义，无第二owner。
- [ ] `DOD-03` manifest/index/chunk/command schema1与一个authoritative publish transaction进入source；SecureContent/多个Atomic write不再冒充resource。
- [ ] `DOD-04` Session/Attempt immutable resource fence与Operation durable use relationaccepted；foreign/purge/terminal race每格唯一winner。
- [ ] `DOD-05` required size/digest/idempotency identity、source iterator lifecycle、cancel/unknown/inspect/restart逐step闭合。
- [ ] `DOD-06` create/regenerate CAS、source-first lineage、distinct Attempt、old immutable与revision overflow完整通过。
- [ ] `DOD-07` list cursor/window、full/range read、integrity proof、one-next/return/abort无alias且exact bounded。
- [ ] `DOD-08` ACT-008/010/011/016都只消费本Action seam；Memory不冒充Host，native intake不建第二manifest owner。
- [ ] `DOD-09` ITEM-03/05/14/23/27/30消费窄bind/read/write capability，Store/stage/manifest writer不公开。
- [ ] `DOD-10` exact136 fixture rows与independent digest/state/race oracle通过，mutation-kill覆盖每个digest/CAS/fence。
- [ ] `DOD-11` focused/predecessor Vitest、ES2024 strict TS、JSON counts、两项Node gate与whitespace全部exit0。
- [ ] `DOD-12` execution diff exact六文件，无denylist、upstream、consumer、artifact/evidence越界；errors/logs无正文/secret/path/owner/raw cause。

### 8.2 handoff

完成后只交六个allowlist文件、direct argv结果与未决问题：

- ACT-008取得immutable manifest/head/stage inspection与read-only Operation-use query，自己拥有retention/purge/GC/key-first cleanup。
- ACT-009 recovery classifier只读stage/manifest/command/Attempt fence safe facts，不执行resume/delete/retry。
- ACT-010 Memory实现同ResourceStorePort与136-case suite，声明non-secure/non-durable。
- ACT-011 Rust实现Host encrypted chunk/index/atomic publish/range proof，并跑同codec/fixture oracle。
- ACT-014 public facade只组合`ResultResourceApi`，不export Store/stage/prerequisite Port。
- ACT-016复用同stage/manifest transaction完成native batch atomic publish，不让bytes/path进入JS。
- ITEM-03获得metadata bind、producer/validation窄capability；ACT-004拥有terminal/use relation；Event只复制ref/digests。
- ITEM-23/27/30只保存exact refs/lineage或迁移mapping，产品entity/index仍由各自owner。

### 8.3 direct consumer acceptance

| consumer | exact capability | must prove zero |
|---|---|---|
| ITEM-03 multipart input | `ResultResourceUseBindingPort.bindForUse` max32 | body/path/stage/Store read |
| ITEM-03 Model output | accepted ACT-007 producer capability or bounded create | second manifest/ref mint/Attempt settle |
| ITEM-03 structured validation | `ResultResourceValidationReadPort.readBounded` | repository/path/latest/raw Host |
| ITEM-05 Function / ITEM-14 Tool | published exact ref + terminal binding | event/usage/resource second writer |
| ITEM-23 Artifact | verified bounded read + exact provenance | Artifact data in Resource metadata |
| ITEM-27 export/AppData | exact ref + authorized read | business CRUD/query in Resource store |
| ITEM-30 compat | canonical facade only | legacy raw ResultResource repository/path |

## 9. 开工顺序

1. 保持本WO`incomplete / blocked`，按第0节先关闭WO-003/004、Host encrypted resource primitive、CTR/Plan/Behavior与consumer source；不写产品/fixture/test。
2. source accepted后完整重读pins、actual Operation/Session fences、Host commands与Rust/composition owner；任一漂移重审第4～7节。
3. reviewer确认API/Port/preimages、manifest/index transaction、136-case oracle、六文件allowlist与错误/恢复矩阵后，才可把设计状态改为`ready`。
4. 只有页首`ready / ready`且真实前置accepted时，执行者按allowlist实现并运行第7.6节全部direct argv。
5. handoff后才进入WO-ITEM-04-008；不得在本WO实现retention/purge/GC、Operation terminal、Event/Usage、Memory/Rust adapter、Host intake或public facade。
