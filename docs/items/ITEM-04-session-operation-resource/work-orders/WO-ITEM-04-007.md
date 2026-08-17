# WO-ITEM-04-007 ResultResource native lifecycle

> 本页已按 current accepted source 完成 readiness 纠偏。WO-ITEM-04-004 已 `done/accepted`；ACT-007 交付 ResultResource semantic core 与窄 Store/prerequisite Ports，真实 encrypted native adapter 后置 ACT-011。Memory/corruptible fake 只证明语义、错误与恢复，不宣称 encryption 或 process-crash durability。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.13` / resource manifest `1` / chunk-index `1` / resource command `1` / `FX-ITEM-04-006` `1` |
| 直接前置 | WO-ITEM-04-004 `done/accepted`；accepted ExactRef/OwnerScope/Clock；Session/Operation/Attempt source |
| 直接后继 | ACT-008/009/010/011/014/016；ITEM-03 Model input/output、ITEM-05 Function、ITEM-14 Tool、ITEM-23 Artifact、ITEM-27 AppData/export、ITEM-30 compat |
| Historical checkpoint correction | `ready / done / accepted`；只删除`resource-service.ts`的Application→Host type edge，原ResultResource行为验收保持accepted |

## 0. readiness 裁决与 closed owner 边界

**设计ready，执行done/accepted。** ACT-007 唯一拥有 `ResultResource` Domain、Application service、semantic Store Port、read-only prerequisite Ports与closed fixture/test：create/get/list/read/regenerate、immutable published generation、lineage、integrity、invisible staging与retained command truth都在本WO。它不拥有Operation terminal、Event、Usage、Artifact/AppData、retention/purge/GC、native adapter或Host file intake。独立切片 [`WO-ITEM-04-007-D`](./WO-ITEM-04-007-D.md) 已验收 `ResultResourceKind` 五字面。独立切片 [`WO-ITEM-04-007-E`](./WO-ITEM-04-007-E.md) 已验收 `ResultResourceUsePurpose` 五字面。独立切片 [`WO-ITEM-04-007-F`](./WO-ITEM-04-007-F.md) 收口 `preparation_input` write-intent 字面。独立切片 [`WO-ITEM-04-007-G`](./WO-ITEM-04-007-G.md) 收口 persist 记录 size/digest，不改本页 Store write。独立切片 [`WO-ITEM-04-007-H`](./WO-ITEM-04-007-H.md) 经本页已有 Store publish 写 `preparation_input`。独立切片 [`WO-ITEM-04-007-I`](./WO-ITEM-04-007-I.md) recover 该 receipt。独立切片 [`WO-ITEM-04-007-J`](./WO-ITEM-04-007-J.md) 读回 bytes。独立切片 [`WO-ITEM-04-007-K`](./WO-ITEM-04-007-K.md) 写/recover/read `product_function_prompt_intent`。本页状态不变。不得把 011 整页标 ready。

旧28项blocker已按current source重审：

| 类别 | 当前裁决 | owner-safe处理 |
|---|---|---|
| WO-003/004 source | 已 `done/accepted`，旧BLOCK-01关闭 | ACT-007只消费窄Session/Attempt fence，不import reducer/repository |
| Session/Attempt/use binding | 本WO可定义consumer-side readonly Port，非外部source blocker | `resource-prerequisites.ts`只声明verified capability；production wiring后置composition |
| chunk/index/publish/range semantic transaction | 本WO Store Port自身Contract，非ITEM-02 Atomic扩展 | 一个authoritative `publish` method；禁止Application顺序多commit或直接用Atomic/SecureContent |
| encrypted physical codec/Host command/Rust adapter | ACT-011后继实现，不反向阻塞semantic core | ACT-007 fake只证明semantic state/error/recovery；未注入native adapter时capability unavailable |
| input/stream/cancel/identity/schema/digest/lineage/list/read/error/recovery | 全部由本WO第4～6节冻结 | implementation不得自行改常量、顺序、preimage、error或恢复语义 |
| ACT-008/010/011/016与ITEM-03/05/14/23/27/30 | downstream consumer handoff，不是ACT-007前置 | 只消费第5.4/5.5窄seam；各自负责adapter、retention、native intake或产品集成 |
| fixture/allowlist/gates | 本WO已有唯一producer | exact六文件、136 rows与八条direct gates生效 |

关键边界：accepted Atomic/SecureContent不能被组合成Resource substrate；ACT-007也不要求它们具备该能力。`ResourceStorePort.publish`是semantic linearization contract，真实SQLite/AEAD/chunk storage与Host capability truth由ACT-011实现并复用同fixture/codec关系。这样既不建立JS第二blob store，也不以Memory fake冒充production encryption。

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

### 3.1 source authority snapshot

执行前按下表路径直接读取current source，核对稳定版本、accepted状态、export path、owner与本WO消费的语义。不计算、记录或比对mutable source hash；验收事实来自current source、scoped diff与第7.6节直接测试。

| source | 稳定版本 / 状态 | 已确认事实 |
|---|---|---|
| `AGENTS.md` | 2026-08-12 current rules | 单WO、owner、Host、安全；不用source checksum / mutable source hash作协调或开工机制 |
| `docs/product/requirements.md` | current requirement owner | S-06/M-07/REL-03/06/MIG-05/06 |
| `docs/product/architecture.md` | current architecture owner | Resource唯一owner、encrypted chunk/range、Host boundary |
| ITEM-02 `contract.md` | current Contract owner | Atomic single logical record；SecureContent ≤64KiB/no read；Clock source；ACT-007不拼装为resource substrate |
| `packages/sdk/src/host/contract.ts` | accepted source path | 当前Host无resource capability；真实adapter后置ACT-011 |
| ITEM-04 `plan.md` | `1.0.0-rc.13` | ACT-007 exact六文件、FX-006 producer、后继 |
| ITEM-04 `contract.md` | `1.0.0-rc.13` | frozen ResultResource semantic API/Port/error + closed fixture given topology |
| ITEM-04 `behavior.md` | `1.0.0-rc.13` | BEH-006/011/017 |
| WO-ITEM-04-003 | `done/accepted` | pure Operation/Attempt accepted |
| WO-ITEM-04-004 | `done/accepted` | durable application/repository accepted；ACT-007不deep import |
| WO-ITEM-04-005 | `done/accepted` | Event只消费ref/digest，非Resource owner |
| WO-ITEM-04-006 | `done/accepted` | subscribe非Resource owner |
| ITEM-03 WO-009/010/011 | target consumers | metadata bind / output sink / bounded validation read |

若current source显示稳定版本、accepted前置、export path、error/state/preimage或owner的**语义**与本WO不一致，execution停止并回到design review；仅文件bytes或mutable hash改变不构成执行门。这不影响content/manifest/chunk/index/fence/idempotency digest等产品Contract校验。

### 3.2 reference implementation disposition

Adeptify是作者授权的行为基线；本轮只读审计pin为repo commit `02401953a1a0bcf0962a35b8ad7382fb6529e621`。可借鉴immutable generation、manifest/body分离、chunk/range与producer/read surface分离；不得复制其owner-supplied subject、8MiB chunk、global write lock、raw file path或把Resource当business DB。实际vendor-in仍由ITEM-30 `VENDOR.md`登记，本WO无vendor写入。

### 3.3 accepted与target边界

- accepted：shared `ExactRef<K>` / `OwnerScope`、Clock type/validator、Atomic/Journal/Lease/SecureContent primitive、Session core/application、Operation/Attempt Domain与durable application/repository、Event writer/reader/subscriber source。
- 本WO唯一新source：ResultResource domain/API/store/preimage/error、prerequisite capability declarations、FX-006与focused test。
- ACT-007不得把native Host adapter或consumer integration当成已存在import；factory只接受第5节窄Ports。真实adapter未注入时composition必须报告capability unavailable。
- exact六个allowlist路径是本WO的create-only output；当前已有由本WO writer生成的未跟踪候选，且无same-path owner collision。候选须继续通过第7.6节验收，不因文件已存在变成上游source或第二owner。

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

下列常量在本WO中冻结并必须exact：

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
10. 调用single `publish`；definite success返回fresh frozen snapshot，definite conflict/error保持stage orphan；publish response丢失或raw reject时先inspect command。
11. inspect证明published same fingerprint→`replayed:true` internal receipt并返回same snapshot；signal已abort且证明同fingerprint仍为staging→`RESOURCE_CANCELLED`；signal未abort且证明同fingerprint仍为staging→`RESOURCE_UNAVAILABLE`，固定`retry="same_input"`、`recovery="repair_storage"`，由caller使用同一idempotency key与完全相同command显式resume；返回`absent`、关系不匹配、malformed或仍无法证明→`RECONCILIATION_REQUIRED`，不自动重consume iterator。

### 4.7 regenerate与CAS

regenerate复用create stream步骤，但validation order固定：descriptor → Session → source exact manifest → expectedRevision relation/current head → additional lineage的source-relative去重/总量预检 → additional exact manifest → distinct Attempt fence → idempotency inspect → stage/stream → publish CAS。总量预检只读source，不为已知超限的additional发起读取；missing/foreign additional在Attempt bind前fail closed。source/current/CAS drift发生在iterator acquire前时bytes consumed=0；若publish时late CAS lost，new manifest count=0且stage成为orphan，旧source/head unchanged。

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

`resource-service.ts`是下列resource code的唯一source-local error implementation owner；它必须结构符合统一`SessionOperationError` surface并冻结field legality，不建立central factory或第二resource error owner：

| 顺序 | condition | stable code | writes / later calls |
|---:|---|---|---|
| 1 | malformed/extra/unsafe input、owner-independent grammar/bounds/revision/retention | `RESOURCE_INVALID` | all Ports/iterator 0；source-relative lineage总量只允许既定Session/source读取 |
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
| 12 | substrate在publish dispatch前definite unavailable；或publish response丢失/raw reject后，signal未abort且inspect证明同fingerprint仍为staging | `RESOURCE_UNAVAILABLE`（新增） | `retry="same_input"`、`recovery="repair_storage"`；保留不可见stage，只允许caller显式same-command resume |
| 13 | publish/read outcome不可判定，或publish后inspect返回`absent`/矛盾关系/malformed | `RECONCILIATION_REQUIRED` | `retry="after_reconcile"`、`recovery="reconcile"`；no auto replay/delete |

`message` exact等于code；retry/recovery target：invalid/not-found/expired/attempt/range/too-large/integrity/concurrent=`never`，idempotency=`never`，revision=`new_operation + refresh_ref`。cancel只表示signal已abort且authoritative inspection证明未publish；non-abort unavailable固定`same_input + repair_storage`，其中publish已dispatch时还必须证明同fingerprint stage仍存在且未published；unknown固定`after_reconcile + reconcile`。safe context只允许exact session/resource/attempt refs与`currentRevision` on revision conflict；不得含resourceId existence、media/body/digest、stage/index、owner、key、path、Host raw error或Abort reason。

### 4.11 crash、response-loss、restart与rollback

| durable fence | restart可见事实 | 唯一恢复 | 禁止 |
|---|---|---|---|
| validation/guard前 | 无 | 重跑closed command | mint ref/stage |
| guards后、stage前 | immutable source receipts only | 重bind或重跑 | 持久化JS receipt cache |
| stage reserved | command fingerprint + original Clock/fences | same key inspect/resume | new stage/new Clock |
| chunks 0..n durable | stage + exact chunk digests/count | reconsume from0，same index same bytes replay；continue n+1 | trust caller skip count |
| index pages durable | stage/index root candidate | finalize/reverify | publish unverified root |
| publish not invoked | no public resource | explicit same command resume | expose staging |
| publish invoked、response lost/raw reject | exact same-fingerprint staging、published command fact，或absent/矛盾/unknown | inspect；published返回原snapshot；staging + aborted返回cancel；staging + non-aborted返回unavailable；其余reconcile | automatic stream/Attempt replay；把non-abort staging伪装成cancel |
| published、service response lost | immutable generation/head/command receipt | same key returns same snapshot | second revision |
| resource published、terminal未写 | resource remains published | ACT-004 binds exact ref/digests on recovery | delete/rollbackresource |
| read prefix delivered、response lost | immutable resource only | caller starts new exact read/range | claimconsumer receipt |
| regenerate CAS lost | old head + orphan stage | refresh exact source/new Attempt/new command | rebase old command |

Application没有rollback delete。unpublished stage只由ACT-008 lease/fence GC；published generation只由ACT-008 key-first purge。iterator.return、abort、exception只释放ephemeral handles，不改变durable resource truth。

## 5. Contract

以下是 CTR-ITEM-04-005 的 exact execution Contract。

### CTR-ITEM-04-007

**Surface：** ITEM-04 internal `ResultResourceApi`、pure manifest/domain functions、`ResourceStorePort`、readonly Session/Attempt/use prerequisite Ports与consumer metadata/validation-read capabilities；retention/purge/GC、native adapter、Host intake与public facade均不在surface。

**输入 / 输出：** Runtime-bound owner下的exact Session/resource/Attempt refs、closed metadata、required declared/max/content digest、single-consumer bounded byte source、lineage/retention/key/signal → immutable published snapshot、stable owner+Session page、verified full/range iterator；regenerate以source exact revision、distinct dispatched Attempt fence与single head CAS产出revision+1。

**稳定错误：** 只允许第4.10节resource code/policy/context；`resource-service.ts`是该family唯一source-local implementation，malformed dependency/Proxy/raw Host error统一fresh frozen safe映射，无body/path/key/stage/owner/raw cause泄漏。

**Mock / 消费方：** hand-authored `FX-ITEM-04-006` exact136 + independent digest/state/race oracle与corruptible semantic Store；ITEM-03/05/14/23/27/30及ACT-008/010/011/016只消费窄capability。fake不证明encryption/native durability，ACT-011实现同Port并提供真实证据。

**版本：** resource manifest/index/chunk/command/cursor schema `1`；chunk size、digest preimage、visibility、head/CAS、stage/publish、iterator/error trigger变化均为breaking/security review。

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

所有函数pure、sync、fresh frozen output；invalid只走本Domain的closed non-throwing verdict或由Application重建source-local safe error，具体以第5.1签名为准。Domain不接受chunks、Store receipt、ClockPort、owner、idempotency key、Host error或retention/purge mutation。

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
      acceptedClock: import("../../host/contract.js").ClockReading;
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
    acceptedClock: import("../../host/contract.js").ClockReading;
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

`beginStage`必须把经accepted `validateClockReading`复制的完整`acceptedClock`与command fact同一durable边界保存并回显；`inspectWrite(kind="staging")`返回该reading的fresh validated copy。restart从它恢复`createdAtMs/updatedAtMs`与clock fingerprint，Clock calls=0。只返回不可逆clock digest、只存wall time或restart重新sample都违反immutable replay。

`capabilities()`只返回semantic bounds，不返回`encryptedAtRest`之类物理安全声明；atomic publish与verified read是method本身的behavioral Contract。corruptible fake可证明调用关系与fail-closed，但不能宣称AEAD/native durability。ACT-011/composition必须在安装production capability前独立证明同Port的encrypted physical implementation；缺adapter时对外能力保持unavailable。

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
- **Errors：** 只用第4.10节stable codes；resource-service是该code family唯一source-local implementation，malformed Host/Port response统一fail closed，无raw cause/partial success。
- **Mock：** scripted stage/corrupt store与Operation/Session guards跑同domain/application suite；不声称AEAD、Keychain、OS sandbox、cross-process/crash durability。
- **Consumers：** ACT-008/009/010/011/014/016、ITEM-03/05/08/14/23/25/27/30；只发窄capability。
- **Version：** manifest/index/chunk/command/cursor schema1；chunk size、digest preimage、head/CAS、visibility、error trigger、Port stage/publish、use guard变化breaking/security review。
- **Owner：** ITEM-04 Resource唯一写body/manifest/head；ACT-004只写Operation use/terminal refs；ACT-008只写retention/purge control；Host只实现opaque encrypted primitive。

## 6. 行为与边界

### 6.1 idempotency / CAS / lease / FIFO / concurrency

- idempotency scope为owner-bound Resource command；full-retained command fact不因purge/expiry/cleanup删除。same key same fingerprint返回same exact published snapshot；若body已purged则返回`RESOURCE_NOT_FOUND`且绝不新建。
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

fixture path exact：

```text
packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json
```

root keys顺序与类型exact：

```ts
interface ResultResourceFixtureBundleV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "1.0.0-rc.13+resource.1";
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
interface ResourceRegenerateDescriptorFixtureV1 {
  readonly sessionRef: FixtureExactRefV1;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly patternIds: readonly string[];
  readonly declaredBytes: number;
  readonly maxBytes: number;
  readonly expectedContentDigest: `sha256:${string}`;
  readonly retention: FixtureRetentionV1;
  readonly idempotencyKey: string;
  readonly signalState: "absent" | "active" | "aborted";
}
type ResourceExecutableCommandFixtureV1 =
  | Readonly<{ operation: "create"; descriptor: ResourceCreateDescriptorFixtureV1 }>
  | Readonly<{
      operation: "regenerate";
      descriptor: ResourceRegenerateDescriptorFixtureV1;
      sourceRef: FixtureExactRefV1;
      expectedRevision: number;
      regenerationAttemptRef: FixtureExactRefV1;
      additionalLineage: readonly FixtureExactRefV1[];
    }>
  | Readonly<{ operation: "get"; ref: FixtureExactRefV1 }>
  | Readonly<{
      operation: "read-full" | "read-range";
      ref: FixtureExactRefV1;
      range?: Readonly<{ offset: number; length: number }>;
      signalState: "absent" | "active" | "aborted";
    }>;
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
interface ResourceManifestFixtureV1 {
  readonly ref: FixtureExactRefV1;
  readonly sessionRef: FixtureExactRefV1;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly patternIds: readonly string[];
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly chunkIndexRootDigest: `sha256:${string}`;
  readonly lineage: readonly FixtureExactRefV1[];
  readonly producedByAttemptRef?: FixtureExactRefV1;
  readonly retention: FixtureRetentionV1;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly sessionFenceDigest: `sha256:${string}`;
  readonly attemptFenceDigest?: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
}
type ResourceWriteInspectionFixtureV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "staging";
      patternIds: readonly string[];
      nextChunkIndex: number;
      durableBytes: number;
    }>
  | Readonly<{ kind: "published"; manifestRef: FixtureExactRefV1 }>
  | Readonly<{ kind: "unknown" }>;
interface ResourceGivenV1 {
  readonly acceptedClock: Readonly<{
    readonly wallTimeMs: number;
    readonly monotonicMs: number;
    readonly clockFingerprint: string;
  }>;
  readonly sessionBinding: "active" | "archived" | "missing" | "foreign" | "purging";
  readonly attemptBinding: "none" | "valid-create" | "valid-regenerate" | "same-as-source" | "foreign" | "prepared" | "missing";
  readonly sourcePlan: "descriptor-patterns" | "throw" | "empty-yield" | "oversize-yield" | "mutate-after-yield";
  readonly initialManifests: readonly ResourceManifestFixtureV1[];
  readonly initialDirectory: readonly ResourceManifestFixtureV1[];
  readonly writeInspections: readonly ResourceWriteInspectionFixtureV1[];
  readonly storeFault: "none" | "manifest-too-large" | "publish-corrupt" | "publish-response-loss" |
    "publish-revision-conflict" | "publish-source-missing" | "finalize-corrupt" |
    "read-proof-corrupt" | "definite-unavailable";
  readonly readPlan: readonly Readonly<{
    readonly ref: FixtureExactRefV1;
    readonly patternIds: readonly string[];
    readonly chunkByteLengths: readonly number[];
    readonly corruptField?: "chunkDigest" | "indexRoot" | "offset" | "order";
  }>[];
  readonly racePlan: "none" | "join-left" | "join-right" | "left-wins" | "right-wins" | "publish-unknown";
}
interface ResourceCaseBaseV1 {
  readonly caseId: string;
  readonly given: ResourceGivenV1;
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
  readonly descriptor: ResourceRegenerateDescriptorFixtureV1;
  readonly sourceRef: FixtureExactRefV1;
  readonly expectedRevision: number;
  readonly regenerationAttemptRef: FixtureExactRefV1;
  readonly attemptRelation: "valid-distinct" | "same-as-source" | "foreign" | "prepared" | "missing";
  readonly additionalLineage: readonly FixtureExactRefV1[];
  readonly expectedNewRevision?: number;
}
interface ResourceRecoveryCaseV1 extends ResourceCaseBaseV1 {
  readonly command: ResourceExecutableCommandFixtureV1;
  readonly crashPoint: "before-stage" | "after-stage" | "after-chunk" | "after-index" |
    "before-publish" | "publish-response-loss-unpublished" |
    "publish-response-loss-published" | "publish-response-loss-unknown" |
    "after-published-before-return" | "after-resource-before-terminal";
  readonly expectedInspection: "absent" | "staging" | "published" | "unknown";
  readonly expectedProviderReplay: 0;
}
interface ResourceConcurrencyCaseV1 extends ResourceCaseBaseV1 {
  readonly commands: readonly [ResourceExecutableCommandFixtureV1, ResourceExecutableCommandFixtureV1?];
  readonly race: "same-key-same-input" | "same-key-changed-input" | "two-create-keys" |
    "two-regenerate-keys" | "abort-vs-publish" | "bind-vs-purge" |
    "read-vs-purge" | "caller-mutation-vs-copy";
  readonly expectedWinner: "left" | "right" | "joined" | "reconcile";
}
interface ResourceDescriptorSecurityCaseV1 extends ResourceCaseBaseV1 {
  readonly descriptor: ResourceCreateDescriptorFixtureV1;
  readonly hostileKind: "missing" | "extra" | "symbol" | "inherited" | "accessor" |
    "class" | "proxy" | "cycle" | "undefined" | "oversize" | "unsafe-ref" |
    "digest" | "media-type" | "path-leak" | "secret-leak";
  readonly expectedGetterCalls: 0;
}
```

每个operation另有exact allowed-key表；optional字段在不适用operation中出现即invalid。actual Proxy/accessor/class/Uint8Array/AbortSignal/AsyncIterable由test constructor根据closed descriptor生成，不把JS对象或body base64塞入fixture。`expectedPortCalls`不得缺key或增key；所有count是`0..136` integer。

`given`是每row唯一fake输入事实，不是expected的镜像：loader逐字段closed验证，runner只能从`given`构造Clock、Session/Attempt receipts、initial store/directory、inspect序列、fault、read receipts与race barriers。create/read的顶层input、regenerate的`descriptor`、recovery的`command`、concurrency的`commands`与security的hostile descriptor都是closed action literals；不得用category默认补齐。`caseId`只能作为test label；不得用caseId/resourceId/expectedCode/expected calls/state digest选择fake行为。缺少`given`或command、extra key、impossible manifest/read relation或schedule与given矛盾均在candidate import前拒绝。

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
- 每row的`given`必须驱动真实fake prestate/outcomes，schedule逐step驱动candidate；expected只比较结果/calls/durable state，禁止从expected反向配置fake、从observed回填literal或按caseId/category走隐藏happy path。
- test-only byte materializer只实现`utf8/hex/fill`三个literal pattern；SHA-256使用Node test oracle或precomputed literal，绝不importcandidate digest helper。每个pattern先核对expected bytes/digest。
- independent model维护stage map、chunk list/index pages/head/retained command facts/public visibility；它不调用candidate reducer/store/domain。
- publish-response-loss的scripted inspection必须来自该model的真实durable state：staging分支不得先commit manifest/head再把inspection覆写成staging；一旦publish已durable，唯一合法inspection是同fingerprint `published`。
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

execution唯一allowlist：

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/src/session/ports/resource-store.ts
packages/sdk/src/session/ports/resource-prerequisites.ts
packages/sdk/test/fixtures/item-04/result-resource-v1.bundle.json
packages/sdk/test/item-04/result-resource.test.ts
```

ITEM-04 Plan已登记同一exact六文件；本allowlist立即生效。初始implementation preflight时六个path必须全部absent并由本WOcreate-only；当前六文件已是本WO候选output。若出现非本WO writer、第二source或owner漂移则停止。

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

ITEM-02 Host、ACT-011 Rust/native adapter、ACT-008 retention、ACT-016 intake、public facade与consumer修订不在execution allowlist，不能夹进ACT-007 implementation。

### 7.6 direct validation argv

以下命令在六个allowlist文件实现后直接运行。cwd固定`/Users/yijunwang/code/prologue`，env固定`CI=1`、`NO_COLOR=1`；executor逐元素传参，不经shell重组。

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
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-service.test.ts"]
```

- timeout`240000 ms`；success exit`0`，owner/Session/purge binding无回归。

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

- [x] `DOD-01` 第0节readiness裁决保持成立，WO-003/004/005/006真实accepted且六个allowlist path无owner collision。
- [x] `DOD-02` CTR/Plan/Behavior冻结closed create/get/list/read/regenerate API、domain/preimage/error/expiry/list/range语义，无第二owner。
- [x] `DOD-03` manifest/index/chunk/command schema1与一个authoritative publish transaction进入source；SecureContent/多个Atomic write不再冒充resource。
- [x] `DOD-04` Session/Attempt immutable resource fence与Operation durable use relationaccepted；foreign/purge/terminal race每格唯一winner。
- [x] `DOD-05` required size/digest/idempotency identity、source iterator lifecycle、cancel/unknown/inspect/restart逐step闭合。
- [x] `DOD-06` create/regenerate CAS、source-first lineage、distinct Attempt、old immutable与revision overflow完整通过。
- [x] `DOD-07` list cursor/window、full/range read、integrity proof、one-next/return/abort无alias且exact bounded。
- [x] `DOD-08` ACT-008/010/011/016 handoff只消费本Action seam；本WO测试不冒充Host，native intake不建第二manifest owner。
- [x] `DOD-09` ITEM-03/05/14/23/27/30消费窄bind/read/write capability，Store/stage/manifest writer不公开。
- [x] `DOD-10` exact136 fixture rows与independent digest/state/race oracle通过，mutation-kill覆盖每个digest/CAS/fence。
- [x] `DOD-11` focused/predecessor Vitest、ES2024 strict TS、JSON counts、两项Node gate与whitespace全部exit0。
- [x] `DOD-12` execution diff exact六文件，无denylist、upstream、consumer、artifact/evidence越界；errors/logs无正文/secret/path/owner/raw cause。

最终独立验收：`ACCEPT`，Blocker/P1/P2=`0/0/0`。Focused 为`142/142`（exact136 literal rows、3项loader/mutation与3项定点seam），Operation predecessor `32/32`、Session predecessor `18/18`；strict TypeScript、fixture cardinality、source ownership、constants与scoped diff-check全部exit0。六组durable state均由candidate state、独立model与literal digest三方核对；publish-response-loss staged/published/unknown、owner-bound fingerprint、regenerate current-head precheck与concurrent-next均有直接反例。fake只证明semantic/recovery行为，不声明native encryption或process-crash durability。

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

1. preflight按第3.1节直接核对current source的稳定版本、accepted前置、export path、owner和语义，确认页首`ready / ready`、WO-004 accepted、exact六文件无same-path owner冲突。
2. 先在唯一test/fixture内建立hand-authored exact136 closed oracle与candidate-missing红灯；expected不得从candidate生成。
3. 按Domain → prerequisite/store Ports → Application最小vertical slice实现create/get/read，再闭合list/regenerate、stream/integrity/recovery/concurrency。
4. 完整运行第7.6节八条direct argv；Memory/corruptible fake只证明semantic Contract，报告中不得宣称encryption/native durability。
5. 独立review accepted后才进入WO-ITEM-04-008；不得在本WO实现retention/purge/GC、Operation terminal、Event/Usage、Memory/Rust adapter、Host intake或public facade。

## 10. Historical integration checkpoint P1 correction（2026-08-14）

### 10.1 Root cause 与不变 Contract

原ACT-007行为、Port与六文件验收保持`done/accepted`，但integration architecture scan在`packages/sdk/src/session/application/resource-service.ts`发现唯一`APPLICATION_DEPENDENCY_DIRECTION` finding：文件同时import accepted kernel `validateClockReading`，却另从`../../host/contract.js` type-import `ClockReading`。Architecture对type/value edge一视同仁；第4.1节“direct Host”禁令没有type-only例外。

最小完整修正固定为：删除该Host import，在文件内声明且不得export `type AcceptedClockReading = ReturnType<typeof validateClockReading>;`，并只把原本的source-private `ClockReading` annotations改为`AcceptedClockReading`。不得移动、复制、re-export或shadow ITEM-02 `ClockReading`；不得修改`kernel/clock.ts`、`resource-store.ts`、`resource-prerequisites.ts`、public/API report、fixture或test。Store Port仍以ITEM-02 `ClockReading`表达durable `acceptedClock/clockReading`，validator返回值结构与它可赋值；create/get/list/read/regenerate、expiry、restart replay、error、state、calls与bytes全部不变。

### 10.2 Exact correction allowlist

唯一产品write path：

```text
packages/sdk/src/session/application/resource-service.ts
```

全部test/fixture、其余`packages/sdk/src/**`、`crates/**`、package/API report与其他Item产品source均deny。Docs由Designer在本节及ITEM-04 README/plan/contract/behavior记录；实现者不得借correction增加scanner exemption、Port re-export、第二Clock type或新依赖。

### 10.3 Direct correction gates

全部`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、expected exit`0`：

1. Architecture：`node scripts/check-architecture.mjs --verify-only`；必须输出`ARCHITECTURE_VALID`，不得改scanner、fixture或allowlist。
2. Focused：`node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource.test.ts`；现有`142/142`与exact136 literal rows不回退。
3. Strict：沿用§7.6.4 exact ES2024 NodeNext argv；diagnostic 0，`resource-store.ts`的合法Port→Host type edge继续编译。
4. Scoped：`git diff --check -- packages/sdk/src/session/application/resource-service.ts`，且scoped diff只能包含删除Host import、加入一个non-exported validator `ReturnType` alias与替换对应private annotations。

### 10.4 Correction DoD / handoff

- [x] production architecture finding总数为0，`resource-service.ts`无任何`host/**` / adapter / storage import。
- [x] `AcceptedClockReading`只在本文件source-private存在，derive自accepted validator且不从任何barrel/public path导出。
- [x] focused与strict gates通过；Port/public/wire/fixture/runtime output byte/behavior无变化。
- [x] fresh scoped review Blocker/P1/P2=`0/0/0`；本checkpoint correction已accepted，可创建historical product integration checkpoint。

验收结果（2026-08-14）：production architecture=`ARCHITECTURE_VALID`；focused=`142/142`；§7.6.4 strict TypeScript exit `0`；source/whitespace/scoped checks exit `0`。Fresh reviewer确认只删除一条Host type import、增加一个non-exported validator `ReturnType` alias并替换六处private annotation，runtime/public/Port/wire/fixture行为不变。
