# WO-ITEM-04-008 ResultResource retention / purge / orphan GC

> 本页已完成逐任务 source 审计，但直接前置 WO-ITEM-04-007 仍为 `incomplete / blocked`，current ITEM-04 Contract 也没有 separate retention control、resource-key destroy primitive 或跨引用的 purge transaction。第 4～8 节给出唯一 source owner 必须接受的闭环目标；这些 gap 关闭前，本页不授权产品 source、fixture 或 test 写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-008` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / retention-control target `1` / purge-ledger target `1` / GC-cursor target `1` / `FX-ITEM-04-017` target `1` |
| 直接前置 | WO-ITEM-04-007 当前 `incomplete / blocked`；accepted ITEM-02 Lease可作为内部fence，但SecureContent不是ResultResource substrate |
| 直接后继 | ACT-009/010/011/012-A/014/016；ITEM-03 resource-use、ITEM-05/14 reader、ITEM-23 attachment、ITEM-27 AppData/export、ITEM-30 migration |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-008 的真实唯一 owner 是 `ResultResource` 的独立 retention control、显式 key-first purge、expired-resource GC、unpublished-stage orphan GC，以及供 Session purge owner消费的只读影响集/批处理 capability。它不拥有 immutable content manifest、create/read/regenerate、Operation/Attempt、canonical Event、Usage、Artifact/AppData attachment、Session lifecycle、Host加密实现或Recovery执行。

current Contract 把 `setRetention.expectedRevision` 绑定到 content ref revision并返回 `ResultResourceSnapshot`，同时要求 published generation immutable；两者不能同时成立。current `gc` 还让caller传 raw `leaseFence`，没有owner/scope/cursor/restart语义。accepted ITEM-02 `SecureContentHostPort`只给Session purpose的≤64KiB record/key-scope，不能证明ResultResource chunk/index/stage authority销毁。直接编码只能修改immutable manifest、把raw lease/key暴露给JS，或用read-count后顺序delete制造purge race，均违反architecture。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-008-01` | 直接前置 WO-ITEM-04-007 尚有28项source blocker，产品Resource domain/store/API不存在 | CTR-ITEM-04-005 / WO-007 owner | 先关闭 WO-007 并accepted immutable manifest、invisible stage、verified read、use binding与semantic resource store；ACT-008只消费其窄capability |
| `BLOCK-04-008-02` | published manifest含mutable `retention`，但同一source又要求manifest/ref revision永久immutable；ACT-007也没有可在publish transaction初始化的control schema | CTR-ITEM-04-005/006 schema owner | 把manifest字段冻结为publish-time `initialRetention`，并由ACT-007 source声明/初始化第5.1节separate control revision1；ACT-008只写后续state，任何mutation不得改manifest/ref/content digest |
| `BLOCK-04-008-03` | current snapshot没有`retentionRevision`，`expectedRevision`究竟是content还是control CAS不明确 | CTR-ITEM-04-005/006 public API owner | 接受第5.2节`expectedRetentionRevision`与独立monotonic control revision；content ref revision只表示immutable generation |
| `BLOCK-04-008-04` | `setRetention`返回full content snapshot，ACT-008会成为第二Resource query/projector owner | CTR-ITEM-04-006 owner | 改为narrow `ResultResourceRetentionMutationReceipt`；ACT-007 snapshot由唯一composition读取control后投影current retention/revision |
| `BLOCK-04-008-05` | Host没有ResultResource/stage content-authority destroy、inspect或cipher cleanup capability | ITEM-02 Host resource capability + ACT-011 adapter owner | 接受第5.4节opaque `ResultResourcePurgeEffectsPort`或同等Host primitive；key/path/handle/cipher bytes永不进入JS |
| `BLOCK-04-008-06` | accepted SecureContent purpose/size/ref registry不覆盖chunk/index/stage；复用它会把Resource降级成Session/secret record | ITEM-02 SecureContent与resource capability owner | 明确SecureContent调用数恒0；为Resource提供唯一Host-native authority，不扩写Session key-scope语义 |
| `BLOCK-04-008-07` | “不删除引用中resource”没有authoritative reference truth；Operation use、open read、Artifact/Export attachment分散在不同consumer | CTR-ITEM-04-002/005/006 + reference-relation architecture owner | 接受第5.3节一个owner-bound `preparePurge` transaction，原子关闭new reference并验证active reference count=0；不得让ACT-008反查consumer repository |
| `BLOCK-04-008-08` | read/bind与purge竞态只有JS boolean；read stream是否占用reference未定义 | ACT-007 read/use binding + ACT-004 durable use relation owner | 冻结第6.1节线性化：use/read fence先赢则purge=`RESOURCE_IN_USE`，purge prepare先赢则new bind/read失败；两者不可都成功 |
| `BLOCK-04-008-09` | lineage descendant是否算引用、purged metadata/tombstone/lineage可见性未定义 | CTR-ITEM-04-005/006 lineage owner | 接受第4.5节：lineage metadata可保留，正文authority可销毁；direct active use/attachment阻止purge，纯lineage是否阻止须source冻结，不由executor猜 |
| `BLOCK-04-008-10` | `session/until/pinned` transition、expired后能否rescue、same-target no-op与explicit purge规则未冻结 | CTR-ITEM-04-006 domain owner | 接受第4.3/5.1节closed transition；expired不可改成pinned，pinned只阻止automatic GC、不阻止显式purge |
| `BLOCK-04-008-11` | pinned在Session purge时保留还是删除未裁决；Session key scope与per-resource authority关系也未闭合 | CTR-ITEM-04-001/006 + ACT-012-A Session purge owner | source接受“pinned不阻止用户确认的Session purge”或另给单一语义，并冻结resource impact digest/batch order |
| `BLOCK-04-008-12` | orphan只有“partial staging”描述，没有durable released/terminal/unknown fence、eligible time或grace | CTR-ITEM-04-005/006/014 staging owner | 接受第4.8节orphan candidate schema、24h grace与releasable proof；dispatch/intake unknown在reconcile前绝不GC |
| `BLOCK-04-008-13` | current GC input公开raw `leaseFence: bigint`，caller可伪造authority，owner/scope也不闭合 | CTR-ITEM-04-006 API owner | raw fence从API删除；Application用第5.5节owner-bound semantic lease内部acquire/renew/release |
| `BLOCK-04-008-14` | GC cutoff由caller给`expiresBeforeMs`，可传未来时间删除未过期resource；无accepted Clock前置 | CTR-ITEM-02-009 Clock + CTR-ITEM-04-006 owner | GC只接受scope/limit/cursor/signal；Application一次sample Clock并以validated wall time判断eligible，禁止Date/performance |
| `BLOCK-04-008-15` | GC没有stable candidate order、snapshot generation、opaque cursor preimage、page bound或capacity | CTR-ITEM-04-006 query owner | 接受第4.9/5.2节limit1..100、cleanup→expired→orphan priority与owner/scope/window-bound cursor |
| `BLOCK-04-008-16` | set/purge/GC command没有exact idempotency fingerprint、retained fact或response-loss inspect | CTR-ITEM-04-006 store owner | 接受第4.4节preimages、第5.3节command inspection与original receipt replay；same key changed fingerprint conflict |
| `BLOCK-04-008-17` | purge effect dispatch后unknown没有可证明active/destroyed/unknown的read-only Host inspection | ITEM-02 Host resource capability owner | 增加第5.4节`inspectDestruction`；unknown保持purging并返回`PURGE_UNCERTAIN`，不自动destroy、rollback或重建key |
| `BLOCK-04-008-18` | cleanup pending/complete、retry、error与keyDestroyed proof关系未冻结 | CTR-ITEM-04-006 purge-ledger owner | 接受第4.7节key-first ledger；keyDestroyed成功即public永久不可读，cipher cleanup失败返回success+pending并由后续GC幂等继续 |
| `BLOCK-04-008-19` | retention store与reference registry之间无原子primitive；accepted AtomicStore只能提交一个logical record | ITEM-02 resource transaction + architecture owner | 提供一个semantic `preparePurge` transaction，或等价单owner relation/control store；两个顺序commit/补偿unlock不合格 |
| `BLOCK-04-008-20` | public/internal error catalog缺retention invalid、purge/GC cancelled、resource authority unavailable，且现有precedence不完整 | CTR-ITEM-04-006 central error owner | 接受第4.10节新增code、safe fields、retry/recovery与priority；raw Host/Store/cause不得逃逸 |
| `BLOCK-04-008-21` | cancel/timeout在prepare、destroy invocation/response、cleanup与candidate-between fences的语义未冻结 | CTR-ITEM-04-006 Behavior owner | 接受第4.6/4.7/4.9节AbortSignal算法；ACT-008无timer，timeout由caller转abort，durable key destroy不回滚 |
| `BLOCK-04-008-22` | Plan只列application/test，缺pure retention transition domain、semantic Port与fixture output；ACT-007当前也未声明publish-time control seed/schema | ITEM-04 Plan / ACT-007 schema + ACT-008 behavior owner | ACT-007先按02接受control schema/revision1初始化；再把第7.5节exact五文件加入ACT-008，后者新增dedicated transition domain/port且execution不改ACT-007 source |
| `BLOCK-04-008-23` | stable `FX-ITEM-04-006`属于ACT-007且不闭合retention/GC；没有ACT-008 closed fixture producer | ITEM-04 Plan / fixture owner | 增加`FX-ITEM-04-017`及第7.1节exact128 rows，ACT-008唯一生产、ACT-010/011消费 |
| `BLOCK-04-008-24` | ACT-009 Recovery classifier没有accepted safe purge/orphan states，可能执行cleanup或猜key state | CTR-ITEM-04-007 / ACT-009 owner | 只读消费`available/purging/purged/cleanup_pending/orphan_unknown` safe projection；执行仍只归ACT-008 |
| `BLOCK-04-008-25` | ACT-010 Memory与ACT-011 Rust没有同一retention/purge/GC Port、cursor/preimage/fixture suite | ACT-010/011 Plan owner | 两者实现第5节同一Port与FX-017；Memory只证明state/error，不声称Keychain/AEAD/durable crash |
| `BLOCK-04-008-26` | ACT-012-A Session purge preview没有Resource impact page/digest或stale check consumer seam | CTR-ITEM-04-010 / ACT-012-A owner | 接受第5.6节read-only impact + bounded purge-batch capability；ACT-012-A仍唯一拥有Session preview/confirmation/state transition |
| `BLOCK-04-008-27` | ACT-016 Host intake的unknown/released staging没有向同一orphan ledger交接 | CTR-ITEM-04-014 / ACT-016 owner | intake只写ACT-007 stage owner并在reconcile后标记releasable；ACT-008不得读OpaqueFileRef或建立第二stage registry |
| `BLOCK-04-008-28` | ACT-014 public facade尚未裁决GC是否public；current root API暴露maintenance lease semantics | CTR-ITEM-04-006 / ACT-014 owner | target只公开`setRetention/purge`；`runGc`与Session purge capability保持composition-internal，除非source另行接受bounded maintenance API |
| `BLOCK-04-008-29` | GC lease key/holder/TTL/renew threshold、每次并发candidate数与lease-loss partial work未冻结 | CTR-ITEM-02-004 / CTR-ITEM-04-006 owner | 接受第4.9节30s TTL、10s renew threshold、one candidate in flight与owner/scope-derived key；old fence不可继续下一candidate |
| `BLOCK-04-008-30` | current产品树没有本Action五个source/fixture/test，且upstream SHA仍可能被并发设计修订 | ITEM-04 maintainer | 关闭01～29后重新pin accepted source SHA并通过设计评审；缺文件不是executor自行补Contract的许可 |

解锁顺序固定：`WO-007 accepted → Host resource authority + reference transaction accepted → CTR/BEH/Plan关闭02～23/29 → ACT-009/010/011/012-A/014/016 consumer seams关闭24～28 → 重pin全部source SHA → design review`。30项全部关闭才可把设计状态改为`ready`；execution仍等待所有真实前置产品 source accepted。

## 1. 功能与目标

### 1.1 最终用户结果

- App可改变published ResultResource的保留策略，而不改变content ref、manifest、正文digest或lineage。
- App显式purge后，resource正文立即不可再bind/read；只有Host证明content authority已销毁才返回成功，密文清理可安全异步继续。
- Runtime可在owner/scope lease下有界清理过期resource、cleanup-pending record与已证明releasable的unpublished orphan；重启、response loss与并发运行不会误删引用中resource或重复生成key。
- Session purge owner可先取得有界、可复验的Resource影响集，再调用同一purge engine；ACT-008不接管Session状态机。

### 1.2 明确非目标

- 不实现create/get/list/read/range/regenerate、chunk/index/manifest、Host file intake、ResultResource public root facade或Rust/Memory adapter。
- 不创建第二Operation/Event/Usage/Artifact/AppData/Attachment repository，不反查consumer业务表，不把lineage当正文复制。
- 不读取或输出plaintext、chunk、ciphertext、key、key label、绝对路径、OpaqueFileRef、native handle、raw owner、SQL row、raw lease fence或Host cause。
- 不用background timer、startup auto-purge、busy polling、sleep、wall-clock Date、last-writer-wins、process-local mutex/Map或finalizer充当durable correctness。
- 不把purge/GC状态写进immutable content manifest，不删除published ref identity，不回滚已销毁key，不根据残留ciphertext推断key仍存在。

## 2. 必要背景与系统边界

### 2.1 requirement与architecture anchor

| Anchor | 本WO必须证明的事实 |
|---|---|
| `S-06` | ResultResource具备过期、purge与orphan lifecycle，正文仍由ACT-007唯一owner |
| `REL-03` | unpublished不可读；orphan/expiry有lease、restart与key-first cleanup；GC不删除referenced resource |
| architecture §11 | Host只提供窄encrypted resource与lease；purge先毁key再删cipher；Keychain unavailable不等于key absent |
| `CTR-ITEM-04-006` | separate retention CAS、key-first purge receipt、bounded internal GC与stable errors |
| `BEH-ITEM-04-006/010/017` | staging crash→fenced orphan；destroy不可逆；unknown reconcile；cleanup幂等；old published generation immutable |
| `MIG-06` consumer | migration/Session purge只能复用同一key-first owner，不建兼容purge ledger |

### 2.2 唯一owner矩阵

| 事实 / capability | 唯一写 owner | ACT-008关系 |
|---|---|---|
| content manifest/chunks/index/head/stage creation | ACT-007 Resource store | read manifest/control binding；只通过narrow purge transaction处理authority |
| retention control、purge command/ledger、GC cursor/candidate command | ACT-008 | 本WO唯一写owner |
| Operation/Attempt use relation与dispatch fence | ACT-004 | purge transaction只消费atomic reference truth，不写Operation |
| open verified read reference | ACT-007 | purge transaction消费guard，不关闭reader implementation |
| Artifact/AppData/Export attachment | respective consumer + accepted central relation seam | ACT-008只看zero/nonzero authoritative verdict |
| Session lifecycle/preview/confirmation | ACT-002/012-A | ACT-008提供Resource impact/query/batch capability |
| encrypted content authority与cipher cleanup | Host resource capability / ACT-011 adapter | ACT-008调用opaque effect Port，不接触key/path |
| lease fence history | ITEM-02 LeaseStore | ACT-008通过semantic GC lease使用；public/API无fence |
| recovery classification | ACT-009 | 只读ACT-008 safe state；零effect |

### 2.3 唯一调用链

```text
App adapter
→ ACT-014 public ResultResource facade
→ ResultResourceRetentionApplication.setRetention | purge
→ pure result-resource-retention proposal
→ owner-bound ResultResourceRetentionStorePort
→ for purge: atomic reference-close + purging control commit
→ ResultResourcePurgeEffectsPort.destroyContentAuthority
→ exact destruction proof validation
→ retention store recordKeyDestroyed
→ cleanupCiphertext (best effort, idempotent)
→ narrow immutable receipt
```

```text
Runtime maintenance / Session-purge composition
→ runGc | inspectSessionPurgeImpact | purgeSessionBatch
→ one validated Clock sample
→ semantic GC lease acquire
→ bounded stable candidate page
→ one candidate at a time: reference-close/eligibility CAS → key-first effect → ledger → cleanup
→ renew/assert lease before next candidate
→ release best effort
→ bounded receipt/page; no raw fence/key/path
```

禁止链路：`App → Store/Lease/Host`、`ACT-008 → Operation/Artifact repository`、`GC → delete ciphertext before destroy proof`、`Session service → second resource ledger`、`consumer → raw fence`。

### 2.4 producer / consumer handoff

| Producer | ACT-008消费 | ACT-008产出 | Consumer |
|---|---|---|---|
| ACT-007 | immutable manifest digest、stage candidate、verified read/use guard | current retention projection、purge visibility tombstone | ACT-007 get/list/bind/read |
| ACT-004 + relation owner | atomic reference-close verdict | purged fence，future bind/read deny | ITEM-03/05/14/23/27 |
| ITEM-02/ACT-011 | semantic lease与opaque authority effect | narrow destroyed/cleanup proof | ACT-009/010/011 |
| ACT-016 | reconciled releasable orphan descriptor | orphan cleanup result | Host intake/recovery |
| ACT-012-A | Session preview/batch request | bounded impact digest/batch receipt | Session purge |

## 3. 架构位置与调用链

### 3.1 current source pins

这些SHA只证明本轮设计输入；任何owner source接受修订后必须全部重pin：

| Source | SHA-256 | disposition |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | 开发与文档边界 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | `S-06`、`REL-03` |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | storage/resource/key-first owner |
| ITEM-02 `contract.md` | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | Lease/SecureContent accepted boundary |
| ITEM-02 WO-004 | `362020668944c7235c6e8565dd4bad1b81d67efb852213d4aaf94b846c3b7a04` | Lease fence/Clock semantics |
| ITEM-02 WO-005 / 005-A | `e08bcf808c9eec730a0714a5c2aab3293f7ddcf4c05f4f7933d3b8deccac5da2` / `e5c6d14138462f95ee025c4dec9995f19c8ed591c1370ea9f67f4336a64c5502` | key-first behavior；resource substrate明确不满足 |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-008 scope/output缺口 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | CTR-006 current ambiguity |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | BEH-006/010/017 |
| WO-ITEM-04-003～006 | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` / `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | Operation/Event source targets |
| WO-ITEM-04-007 | `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | direct predecessor conditional Resource Contract |

### 3.2 Adeptify reference disposition

| Reference | SHA-256 | 可取 / 禁止照搬 |
|---|---|---|
| `ai/model-runtime/result-resource.ts` | `019c83fad17da5b0516c23ea7b51c7515b4886e33265d0a3f8ae6cab8fa7ffe3` | 可取separate retention/purge record与cleanup state；禁止Date、global writer lock、raw subject/path、多SecureContent refs顺序purge |
| `ai/execution-store/result-resource-retention-owner.ts` | `e30ca6d2a98394d411b407752c42c4f3371f502d2e5fbffc10f5e34a95ac1927` | 可取retentionVersion、fingerprint、immutable receipt；禁止把旧文件store/mutation queue当Prologue transaction proof |
| `ai/execution-store/result-resource-retention-state.ts` | `ce2ed94ddc16a694ed5b0f2c376caea878242dc3c71239556e84a011750f9ecf` | 只作行为输入；不复制代码或旧schema |

参考结论只有一个：retention control revision必须与immutable content generation分离。Adeptify中的路径、subject id、wall clock、进程锁、顺序cleanup与旧error均不进入Prologue Contract。

## 4. 技术逻辑

### 4.1 模块职责

| Module | 只负责 | 禁止 |
|---|---|---|
| `domain/result-resource-retention.ts` | pure transition proposal、preimage fields、proof narrowing；复用ACT-007唯一retention value/control schema validator | I/O、Clock、key/path、idempotency ledger、第二retention/control grammar、consumer query |
| `application/resource-retention.ts` | input copy/validation、control order、one Clock、Port orchestration、error mapping、receipt projection | manifest/chunk实现、raw Host/Lease、timer、second ledger |
| `ports/resource-retention.ts` | owner-bound semantic retention store、purge effects、GC lease与Session consumer capability | generic repository/invoke、raw owner/fence/key/path/bytes |
| `resource-gc-purge.test.ts` | closed fixture loader、independent oracle、barrier races、Port fakes、source/security conformance | fake encryption claim、wall time/sleep、candidate-generated expected |

### 4.2 immutable content与separate control

1. ACT-007 published manifest的`ref.revision`、manifest digest、content digest、lineage与publish-time retention永不改。
2. ACT-007 source必须先声明closed control record schema并在同一Resource publish transaction创建revision `1`；其initial/current retention等于manifest的`initialRetention`。这只是initialization，不授权ACT-007后续set/purge/GC写入。
3. ACT-007 public snapshot读取manifest与exact-matching control；control absent、manifest digest drift、revision/state malformed均fail closed，不从manifest猜current retention。
4. retention mutation只提交control `N→N+1`；content ref仍是原exact ref。
5. purge prepare也提交control `N→N+1`并把reference gate关闭；public get/list/bind/read从该线性化点起都按不可用处理。
6. purged control/tombstone与command receipt必须保留到migration policy允许的durable compaction；cipher cleanup不能删除idempotency truth。

### 4.3 retention validation与transition

- `kind` exact `session|until|pinned`；object必须plain、own enumerable exact keys、无symbol/accessor/prototype trick；拒绝extra、explicit undefined、NaN、Infinity、negative zero与coercion。
- `until.expiresAtMs`是safe integer `0..8_640_000_000_000_000`；set时必须严格大于本次唯一validated Clock wall time。
- control `available`且current `until.expiresAtMs <= now`即expired；不能再set为session/pinned/until，返回`RESOURCE_EXPIRED`，交由显式purge或GC。
- `pinned`只排除automatic expired GC；explicit resource purge和source接受后的confirmed Session purge仍可删除。
- same idempotency key + same fingerprint返回original receipt；changed fingerprint=`IDEMPOTENCY_CONFLICT`。
- new key + target structural-equal current返回`applied=false`、revision不变，但retained command fact必须保存；不更新`updatedAtMs`。
- new key + changed target返回`applied=true`、retention revision exact `N+1`、`updatedAtMs=sampled wall time`。max revision不能wrap，映storage corruption，不重置。

### 4.4 exact canonical preimages

`FRAME(bytes)` exact为`u32be(byteLength) || bytes`；string先UTF-8，integer先canonical unsigned decimal ASCII；digest均小写`sha256:<64 hex>`。不得用`JSON.stringify`、locale、object key order或raw owner id。

```text
retention-value-digest-v1 = SHA256(
  FRAME(UTF8("prologue-result-resource-retention-value-v1")) ||
  FRAME(UTF8(kind)) ||
  FRAME(UTF8(kind == "until" ? decimal(expiresAtMs) : "-"))
)

set-retention-fingerprint-v1 = SHA256(
  FRAME(UTF8("prologue-result-resource-set-retention-input-v1")) ||
  FRAME(UTF8(exactResourceRef)) ||
  FRAME(UTF8(decimal(expectedRetentionRevision))) ||
  FRAME(UTF8(retentionValueDigest))
)

purge-fingerprint-v1 = SHA256(
  FRAME(UTF8("prologue-result-resource-purge-input-v1")) ||
  FRAME(UTF8(exactResourceRef)) ||
  FRAME(UTF8(decimal(expectedRetentionRevision))) ||
  FRAME(UTF8(reason)) ||
  FRAME(UTF8(reasonBindingDigest))
)

gc-candidate-key-v1 = base32lower(SHA256(
  FRAME(UTF8("prologue-result-resource-gc-candidate-key-v1")) ||
  FRAME(UTF8(scopeDigest)) || FRAME(UTF8(candidateKind)) ||
  FRAME(UTF8(candidateIdentity)) || FRAME(UTF8(eligibilityDigest))
))
```

`reason` closed `explicit|expired-gc|session-purge|orphan-gc`。explicit的`reasonBindingDigest`固定为domain-separated empty digest；expired绑定retention revision/expiry/scan window，Session purge绑定preview impact digest，orphan绑定stage command/fence/releasable/grace digest。GC per-candidate key由Application确定性派生，caller不能提供或观察。

### 4.5 reference / lineage / purge transaction

- authoritative `preparePurge`在一个durable transaction内完成：idempotency/CAS检查 → manifest/control exact relation → eligibility → reference gate `open→closing` → active direct reference count exact0 → control `available→purging` → retained command fact。
- transaction成功后所有new `bindForUse`、verified read open、Operation dispatch relation、Artifact/Export attachment commit必须失败；existing registered reference使prepare返回`RESOURCE_IN_USE`且control/gate/Host call均0。
- 不能先`countReferences()`再delete；不能用lease代替reference truth；不能只检查Operation而忽略open reader/attachment。
- pure lineage只保留provenance ref与safe manifest digest，不提供正文authority。source必须选择：target建议lineage descendant本身不阻止正文purge，purged ancestor保留tombstone metadata；若要阻止，必须由同一central relation truth表达，禁止ACT-008扫描lineage arrays。
- reference-close成功而response丢失时，用same command inspect返回prepared fact；禁止补偿reopen。只有可证明transaction未提交才允许本次零effect失败。

### 4.6 setRetention控制顺序与error priority

1. capture/bind factory methods once；copy并closed-validateinput、signal、ref、key、retention structural fields。
2. pre-aborted → `RESOURCE_RETENTION_CANCELLED`，Clock/Store/Host/Lease调用0。
3. `inspectRetentionCommand`；same replay返回original fresh frozen receipt，changed fingerprint conflict。
4. `getControl`；missing/foreign/purged同`RESOURCE_NOT_FOUND`；malformed relation fail closed。
5. expected retention revision mismatch → `REVISION_CONFLICT(currentRevision=retentionRevision)`。
6. sample Clock exact一次；invalid/drift映accepted Clock error，write0。
7. current已expired或target until不在未来按第4.10节返回；abort再检查一次，write0。
8. pure proposal；`commitRetention`原子保留command fact并CAS。concurrent conflict只带current retention revision。
9. exact validate receipt/fresh freeze后返回；commit response loss不自动重写，caller explicit same key通过inspect replay。

timeout不由本Action计时；caller到期只触发同一AbortSignal。commit invocation后abort不能证明未提交，必须先inspect；unknown映`RECONCILIATION_REQUIRED`，不得把abort覆盖durable success。

### 4.7 explicit purge、key-first与recovery

1. closed validation与command inspect；pre-abort零写。
2. read current control并检查expected retention revision；structural/ref/CAS/error precedence同set。
3. 调`preparePurge`一次；atomic reference truth返回in-use、conflict、replay或prepared。prepared后public正文立即不可用。
4. abort若发生在effect invocation前：保留prepared，返回`RESOURCE_PURGE_CANCELLED`；explicit same-command可继续，不reopen reference gate。
5. 调`destroyContentAuthority`exact一次。成功只接受same ref/manifest/control guard、`keyDestroyed:true`、closed cleanup state与receipt digest；把narrow proof写入purge ledger。
6. effect reject/transport loss不能从exception猜commit：原子记录`destruction_unknown`并返回`PURGE_UNCERTAIN`；本invocation不再次destroy、不cleanup、不rollback。
7. caller显式same-key重调时先`inspectDestruction`：proved destroyed→record/finalize；proved active→本次可dispatch destroy一次；unknown→destroy0并再次`PURGE_UNCERTAIN`。
8. keyDestroyed durable后public永远不可读，即使record/response/cleanup失败；不得provision replacement、重建manifest或回到available。
9. 调`cleanupCiphertext`最多一次；known failure/abort/response unknown都保留`cleanup=pending`并返回成功purge receipt。cleanup不是purge success前置。
10. later GC/explicit replay只继续same cleanup command；complete后original purge receipt仍按original immutable facts replay，key destroy调用总数不增加。

### 4.8 orphan eligibility与cleanup

unpublished stage只有同时满足以下条件才可成为orphan candidate：

- same owner、stage state为`releasable`，且从未publish manifest；
- durable producer fence是`cancelled_before_publish|terminal_without_publish|reconciled_not_published|intake_batch_aborted`之一；
- 无active writer、pending publish、unknown dispatch/intake outcome或reference gate；
- `releasableAtMs + 86_400_000 <= scanAtMs`；Clock与arithmetic均valid；
- stage command fingerprint、stage authority digest、producer fence digest、durable bytes与last update构成exact eligibility digest，GC prepare时CAS复验。

GC对orphan执行`prepareOrphanPurge → destroyOrphanAuthority → recordOrphanDestruction → cleanupCiphertext`。effect response unknown先durable记录unknown；下次取得新lease后必须`inspectOrphanDestruction`，unknown时不得再次destroy。stage ref、durable bytes、attempt/intake refs都只在internal Port/fixture descriptor，public receipt只返回aggregate counts。unknown stage永不因“够老”自动变releasable；ACT-009/016必须先完成reconcile。

### 4.9 GC query、lease、cursor与并发

- input scope closed `{kind:"owner"}`或`{kind:"session",sessionRef}`；limit integer`1..100`；optional opaque cursor max2048 UTF-8 bytes；optional AbortSignal。
- structural validation和pre-abort后sample Clock exact一次，再从Runtime CSPRNG-derived process holder与owner/scope digest生成internal lease request。lease key是`resource-gc-v1:<scopeDigest>`；TTL `30_000ms`，remaining monotonic `<=10_000ms`时在下一candidate前renew。
- caller永远不传/见holder、fence、deadline；same resource publish/read lease不能授权GC，GC lease也不能授权Resource publish。
- candidate order exact：`cleanup-pending(0) → expired-published(1) → releasable-orphan(2)`，同priority按`eligibleAtMs ASC, candidateIdentity code-unit ASC`。一页固定同`scanAtMs/scopeDigest/snapshotGeneration`。
- cursor preimage绑定schema、owner digest、scope digest、scanAtMs、snapshot generation、last priority/time/id、query digest；wrong owner/scope/version/MAC/extra=`CURSOR_INVALID`，不泄露candidate。
- 一次最多一个candidate effect in flight。每项prepare都在current lease fence下CAS复验eligibility/reference；candidate drift计`skippedChanged`，in-use计`skippedInUse`，不删。
- abort/lease lost在candidate之间立即停止；已经durable的key destroy/ledger/cleanup保留。lease lost前若没有candidate mutation，返回`GC_LEASE_LOST`；已有mutation也返回同error，caller重跑后由per-candidate command replay收敛，不在error暴露counts。
- completed page返回bounded receipt与next cursor。release best effort；release failure不回滚page，旧fence到期/takeover后绝不能处理下一candidate。
- 两个GC竞争同scope只有lease winner执行；不同scope若覆盖同resource，以candidate CAS/command fact再线性化，destroy effect最多一次。

### 4.10 stable error precedence target

| Priority | Condition | code / effect |
|---:|---|---|
| 1 | malformed input/ref/key/retention/limit/cursor shape | `RESOURCE_INVALID`或`CURSOR_INVALID`；all Ports0 |
| 2 | signal pre-aborted | `RESOURCE_RETENTION_CANCELLED` / `RESOURCE_PURGE_CANCELLED` / `RESOURCE_GC_CANCELLED`；all Ports0 |
| 3 | same key changed fingerprint | `IDEMPOTENCY_CONFLICT`；mutation/effect0 |
| 4 | absent/foreign/purged exact ref | `RESOURCE_NOT_FOUND`；same byte-safe shape |
| 5 | expected retention revision stale | `REVISION_CONFLICT(currentRevision)`；仅此code可带currentRevision |
| 6 | 仅setRetention：current已expired或target until不在future | `RESOURCE_EXPIRED` / `RESOURCE_RETENTION_INVALID`；write0；explicit/GC purge仍可处理expired |
| 7 | reference/open reader/attachment存在 | `RESOURCE_IN_USE`；Host0，无count/owner/consumer ref |
| 8 | lease held/lost/Clock unsafe | `GC_LEASE_LOST`或accepted Clock code；candidate effect0或停止下一项 |
| 9 | resource authority capability known unavailable before dispatch | `RESOURCE_PURGE_UNAVAILABLE`；保留prepared，retry=`same_input` |
| 10 | destroy outcome不可证明 | `PURGE_UNCERTAIN`；保留purging/unknown，retry=`after_reconcile` |
| 11 | malformed Store/Host proof、impossible state/digest drift | `RECONCILIATION_REQUIRED`或storage-corrupt mapping；fail closed |
| 12 | cleanup known/unknown failure after key proof | purge success with `cleanup="pending"`；不以error覆盖irreversible success |

source必须新增`RESOURCE_RETENTION_INVALID`、`RESOURCE_RETENTION_CANCELLED`、`RESOURCE_PURGE_CANCELLED`、`RESOURCE_GC_CANCELLED`、`RESOURCE_PURGE_UNAVAILABLE`并冻结safe retry/recovery；或给出语义等价的单一central code mapping。所有error最多携带`resourceRef`、conflict的`currentRevision`和opaque safe causeRef；禁止retention timestamp、scope/owner、reference count、stage、key/path/raw cause。

### 4.11 crash / response-loss / restart truth table

| Fence | durable truth | restart / explicit replay |
|---|---|---|
| retention proposal前 | none | safe重新执行validation/Clock |
| retention commit invocation unknown | old或new未知 | inspect command；proved original replay，proved absent可重试，unknown reconcile |
| purge prepare前 | available | safe same input重试 |
| purge prepare commit unknown | available或purging | inspect command；绝不盲目destroy |
| prepared、destroy未dispatch | purging + reference closed | explicit same command可dispatch；public不可读 |
| destroy dispatch response lost | destruction_unknown | explicit replay先inspect；unknown时destroy0 |
| key destroyed、ledger未确认 | Host proof存在、public control可能unknown | inspect Host + ledger CAS；不重建key |
| key proof recorded、cleanup未调用/失败/unknown | purged + cleanup pending | GC/explicit replay只cleanup |
| cleanup complete response lost | key destroyed、cleanup old/new未知 | inspect/cleanup same key幂等收敛；不再destroy |
| orphan prepare unknown | stage available或closing | candidate command inspect；不盲目destroy |
| lease lost/restart mid-page | prior candidates各自durable | new lease + same candidate keys replay；cursor不代表commit authority |

rollback边界只有effect dispatch前且transaction可证明absent的内存proposal；reference gate、purging ledger、key destroy、purged tombstone与cleanup complete均不回滚。实现不得因进程重启清空command facts、fence或cursor generation。

## 5. Contract target（source接受后才生效）

### 5.1 Domain closed types与pure API

ACT-007 accepted source必须先在`domain/result-resource.ts`声明下面的publish-time control schema并由同一publish transaction初始化`available/revision1`；这是ACT-008的source Contract，不是本WO execution改ACT-007的许可：

```ts
interface RetentionControlBaseV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly manifestDigest: Sha256Digest;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly updatedAtMs: number;
}

export type ResultResourceRetentionControlV1 =
  | Readonly<RetentionControlBaseV1 & { readonly state: "available" }>
  | Readonly<RetentionControlBaseV1 & {
      readonly state: "purging";
      readonly purgeCommandFingerprint: Sha256Digest;
      readonly purgeGuardDigest: Sha256Digest;
      readonly preparedAtMs: number;
      readonly keyDestruction: "pending" | "unknown";
    }>
  | Readonly<RetentionControlBaseV1 & {
      readonly state: "purged";
      readonly purgeCommandFingerprint: Sha256Digest;
      readonly purgeGuardDigest: Sha256Digest;
      readonly keyDestroyed: true;
      readonly cleanup: "pending" | "complete";
      readonly purgedAtMs: number;
    }>;

export function validateResultResourceRetentionControl(
  input: unknown,
): ResultResourceRetentionControlV1;
```

ACT-008 dedicated domain只导入上述schema并拥有transition/proof narrowing：

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "./result-resource.js";

export interface ResultResourceKeyDestructionProof {
  readonly ref: ExactRef<"result-resource">;
  readonly manifestDigest: Sha256Digest;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
}

export function proposeResultResourceRetentionMutation(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  expectedRetentionRevision: number;
  target: ResultResourceRetention;
  sampledAtMs: number;
  commandFingerprint: Sha256Digest;
}>): Readonly<{
  applied: boolean;
  expectedRetentionRevision: number;
  next: ResultResourceRetentionControlV1;
}>;
export function acceptResultResourceKeyDestruction(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  proof: ResultResourceKeyDestructionProof;
  acceptedAtMs: number;
}>): ResultResourceRetentionControlV1;
export function acceptResultResourceCleanup(input: Readonly<{
  current: ResultResourceRetentionControlV1;
  cleanup: "pending" | "complete";
}>): ResultResourceRetentionControlV1;
```

pure functions sync、fresh frozen、无I/O/Clock/Port/key/idempotency ledger。closed `ResultResourceRetention` value、`ResultResourceRetentionControlV1` union及其唯一validators从accepted ACT-007 `result-resource.ts`导入，本文件不得复制grammar。ACT-007只初始化available revision1；后续transition唯一owner仍是ACT-008。`acceptResultResourceKeyDestruction`只接受state purging、exact ref/manifest/guard relation与literal true；Host raw cleanup/key/idempotency/owner字段不能进入Domain。

### 5.2 Application API与public receipts

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ResultResourceRetention,
  Sha256Digest,
} from "../domain/result-resource.js";
import type { ResultResourceClockPort } from "../ports/resource-prerequisites.js";
import type {
  ResultResourceGcLeasePort,
  ResultResourceGcScope,
  ResultResourcePurgeEffectsPort,
  ResultResourceRetentionStorePort,
} from "../ports/resource-retention.js";

export interface ResultResourceRetentionMutationReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly applied: boolean;
  readonly updatedAtMs: number;
  readonly replayed: boolean;
}

export interface ResultResourcePurgeReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly keyDestroyed: true;
  readonly cleanup: "pending" | "complete";
  readonly purgedAtMs: number;
  readonly replayed: boolean;
}

export interface ResultResourceGcReceipt {
  readonly inspected: number;
  readonly purged: number;
  readonly skippedInUse: number;
  readonly skippedChanged: number;
  readonly cleanupCompleted: number;
  readonly cleanupPending: number;
  readonly unpublishedOrphansPurged: number;
  readonly nextCursor?: string;
}

export interface ResultResourceRetentionApplication {
  setRetention(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    retention: ResultResourceRetention;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceRetentionMutationReceipt>;
  purge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourcePurgeReceipt>;
  runGc(input: Readonly<{
    scope: ResultResourceGcScope;
    limit: number;
    cursor?: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceGcReceipt>;
}

export function createResultResourceRetentionApplication(input: Readonly<{
  clock: ResultResourceClockPort;
  store: ResultResourceRetentionStorePort;
  effects: ResultResourcePurgeEffectsPort;
  gcLease: ResultResourceGcLeasePort;
}>): ResultResourceRetentionApplication;
```

`runGc`是composition-internal maintenance method；ACT-014 public root只投影`setRetention/purge`。如果source选择公开maintenance，必须另行版本评审且仍不暴露lease/holder/fence/candidate identity。

### 5.3 authoritative retention / purge transaction Port

factory在composition时绑定Runtime owner；Port input/output都没有owner、raw lease、reference count、consumer ref、key/path/bytes。opaque cursor与internal stage ref不得export到`@prologue/sdk`。

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type {
  ResultResourceKeyDestructionProof,
} from "../domain/result-resource-retention.js";
import type {
  ResultResourceRetention,
  ResultResourceRetentionControlV1,
  Sha256Digest,
} from "../domain/result-resource.js";

declare const gcCursorBrand: unique symbol;
declare const orphanStageBrand: unique symbol;
export type ResultResourceGcCursor = string & { readonly [gcCursorBrand]: true };
export type ResultResourceOrphanStageRef = string & { readonly [orphanStageBrand]: true };
export type ResultResourceGcScope =
  | Readonly<{ kind: "owner" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface StoredRetentionMutationReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly applied: boolean;
  readonly updatedAtMs: number;
}

export interface StoredResourcePurgeReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly keyDestroyed: true;
  readonly cleanup: "pending" | "complete";
  readonly purgedAtMs: number;
}

export type RetentionCommandInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{
      kind: "retention-receipt";
      commandFingerprint: Sha256Digest;
      receipt: StoredRetentionMutationReceiptV1;
    }>
  | Readonly<{
      kind: "purge-prepared";
      commandFingerprint: Sha256Digest;
      control: ResultResourceRetentionControlV1;
    }>
  | Readonly<{
      kind: "purge-receipt";
      commandFingerprint: Sha256Digest;
      receipt: StoredResourcePurgeReceiptV1;
    }>;

export type ResultResourceGcCandidate =
  | Readonly<{
      kind: "cleanup-pending";
      ref: ExactRef<"result-resource">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "expired-published";
      ref: ExactRef<"result-resource">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      expiresAtMs: number;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "releasable-orphan";
      stageRef: ResultResourceOrphanStageRef;
      sessionRef: ExactRef<"session">;
      stageCommandFingerprint: Sha256Digest;
      producerFenceDigest: Sha256Digest;
      authorityDigest: Sha256Digest;
      eligibleAtMs: number;
      eligibilityDigest: Sha256Digest;
    }>;

export interface ResultResourceRetentionStorePort {
  inspectCommand(input: Readonly<{
    operation: "set-retention" | "purge";
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
  }>): Promise<RetentionCommandInspection>;
  getControl(ref: ExactRef<"result-resource">): Promise<ResultResourceRetentionControlV1 | null>;
  commitRetention(input: Readonly<{
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    expectedRetentionRevision: number;
    proposal: ResultResourceRetentionControlV1;
    receipt: StoredRetentionMutationReceiptV1;
  }>): Promise<Readonly<{
    receipt: StoredRetentionMutationReceiptV1;
    replayed: boolean;
  }>>;
  preparePublishedPurge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    trigger:
      | Readonly<{ kind: "explicit" }>
      | Readonly<{
          kind: "expired-gc";
          reasonBindingDigest: Sha256Digest;
          gcLease: ResultResourceGcLeaseToken;
        }>
      | Readonly<{
          kind: "session-purge";
          reasonBindingDigest: Sha256Digest;
        }>;
    preparedAtMs: number;
  }>): Promise<Readonly<{
    control: ResultResourceRetentionControlV1;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    replayed: boolean;
  }>>;
  prepareOrphanPurge(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    eligibilityDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    preparedAtMs: number;
    gcLease: ResultResourceGcLeaseToken;
  }>): Promise<Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    replayed: boolean;
  }>>;
  recordDestruction(input: Readonly<{
    commandFingerprint: Sha256Digest;
    proof: ResultResourceKeyDestructionProof;
    purgedAtMs: number;
  }>): Promise<Readonly<{
    receipt: StoredResourcePurgeReceiptV1;
    replayed: boolean;
  }>>;
  recordDestructionUnknown(input: Readonly<{
    ref: ExactRef<"result-resource">;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
  }>): Promise<Readonly<{
    control: ResultResourceRetentionControlV1;
    replayed: boolean;
  }>>;
  recordOrphanDestruction(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    keyDestroyed: true;
    purgedAtMs: number;
  }>): Promise<Readonly<{
    cleanup: "pending" | "complete";
    replayed: boolean;
  }>>;
  recordOrphanDestructionUnknown(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    commandFingerprint: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
  }>): Promise<Readonly<{
    state: "destruction-unknown";
    replayed: boolean;
  }>>;
  recordCleanup(input: Readonly<{
    target:
      | Readonly<{ kind: "published"; ref: ExactRef<"result-resource"> }>
      | Readonly<{ kind: "orphan"; stageRef: ResultResourceOrphanStageRef }>;
    commandFingerprint: Sha256Digest;
    cleanupReceiptDigest: Sha256Digest;
  }>): Promise<Readonly<{ cleanup: "complete"; replayed: boolean }>>;
  listGcCandidates(input: Readonly<{
    scope: ResultResourceGcScope;
    scanAtMs: number;
    limit: number;
    cursor?: ResultResourceGcCursor;
    gcLease: ResultResourceGcLeaseToken;
  }>): Promise<Readonly<{
    candidates: readonly ResultResourceGcCandidate[];
    nextCursor?: ResultResourceGcCursor;
  }>>;
}
```

`preparePublishedPurge`是reference close + control CAS + command fact的唯一transaction boundary；如果实际adapter不能在一个owner内证明，Port实现不得存在。它返回`RESOURCE_IN_USE`而不是count。所有responses closed/fresh/frozen；malformed/aliased/extra relation映reconcile且effect0。

### 5.4 opaque key-destroy / cleanup effects Port

```ts
import type { ExactRef } from "../../kernel/identity.js";
import type { Sha256Digest } from "../domain/result-resource.js";

export interface ResultResourceDestroyedProof {
  readonly kind: "destroyed";
  readonly ref: ExactRef<"result-resource">;
  readonly manifestDigest: Sha256Digest;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export interface ResultResourceOrphanDestroyedProof {
  readonly kind: "destroyed";
  readonly stageRef: ResultResourceOrphanStageRef;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export type ResultResourceDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceDestroyedProof>;

export type ResultResourceOrphanDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceOrphanDestroyedProof>;

export interface ResultResourcePurgeEffectsPort {
  destroyContentAuthority(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<ResultResourceDestroyedProof>;
  inspectContentDestruction(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceDestructionInspection>;
  destroyOrphanAuthority(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestroyedProof>;
  inspectOrphanDestruction(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestructionInspection>;
  cleanupCiphertext(input: Readonly<{
    target:
      | Readonly<{ kind: "published"; ref: ExactRef<"result-resource"> }>
      | Readonly<{ kind: "orphan"; stageRef: ResultResourceOrphanStageRef }>;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<Readonly<{
    cleanup: "pending" | "complete";
    cleanupReceiptDigest: Sha256Digest;
  }>>;
}
```

Port adapter内部解析opaque authority；TypeScript无authority ref/key/path。`destroyContentAuthority`与`destroyOrphanAuthority` success必须是exact `kind="destroyed"`的专用closed proof，不能用active/unknown union伪装success。Host capability absent/transport/malformed/unknown按第4.10节映射，exception永不是commit verdict。

### 5.5 semantic GC lease Port

```ts
declare const gcLeaseTokenBrand: unique symbol;
export type ResultResourceGcLeaseToken = Readonly<{
  readonly [gcLeaseTokenBrand]: true;
  readonly scopeDigest: Sha256Digest;
  readonly expiresAtMonotonicMs: number;
}>;

export interface ResultResourceGcLeasePort {
  acquire(input: Readonly<{
    scopeDigest: Sha256Digest;
    ttlMs: 30000;
  }>): Promise<ResultResourceGcLeaseToken>;
  renew(input: Readonly<{
    token: ResultResourceGcLeaseToken;
    ttlMs: 30000;
  }>): Promise<ResultResourceGcLeaseToken>;
  assertCurrent(token: ResultResourceGcLeaseToken): Promise<void>;
  release(token: ResultResourceGcLeaseToken): Promise<void>;
}
```

adapter以ITEM-02 LeaseStorePort实现并私有保存holder/raw bigint fence；token不可序列化、不可public export，factory以brand/descriptor严格验证。fake也必须模拟takeover/old token loss，不用boolean lock。

### 5.6 Session purge consumer capability

```ts
export interface ResultResourceSessionPurgeImpact {
  readonly sessionRef: ExactRef<"session">;
  readonly publishedCount: number;
  readonly cleanupPendingCount: number;
  readonly releasableOrphanCount: number;
  readonly inUseCount: number;
  readonly truncated: boolean;
  readonly impactDigest: Sha256Digest;
}

export interface ResultResourceSessionPurgePort {
  inspectImpact(input: Readonly<{
    sessionRef: ExactRef<"session">;
    limit: number;
  }>): Promise<ResultResourceSessionPurgeImpact>;
  purgeBatch(input: Readonly<{
    sessionRef: ExactRef<"session">;
    impactDigest: Sha256Digest;
    idempotencyKey: string;
    limit: number;
    cursor?: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceGcReceipt>;
}
```

`inspectImpact`只返回counts/digest，不返回resource/stage/consumer refs。impact digest绑定Session exact ref、control/reference snapshot generation与candidate set；ACT-012-A的outer preview再唯一绑定Session revision、本impact digest和它自己的expiry。任何新增reference/control/resource使preview stale。`purgeBatch`使用reason `session-purge`与同一engine，不写Session state、不destroy Session key、不绕过reference truth。limit target `1..100`；preview expiry只由ACT-012-A裁决，ACT-008不创建第二policy。

### 5.7 Contract六要素

- **Input / output：** exact resource/control refs、retention value/revision/key/signal或bounded internal scope → narrow immutable retention/purge/GC receipts；无content snapshot/body/key/fence。
- **Errors：** 只用第4.10节accepted central codes；foreign/absent同形，unknown不猜commit，cleanup pending不是purge failure。
- **Version：** retention-control `1`、purge-ledger `1`、GC cursor `1`、preimage `1`、fixture `1`；field/state/preimage/reference semantics变化均breaking review。
- **Mock：** deterministic Clock、semantic lease fake、retention transaction fake、scripted opaque effects；Memory只证明logic parity。
- **Consumers：** ACT-007 current projection、ACT-009 recovery status、ACT-010/011 adapters、ACT-012-A Session purge、ACT-014 facade、ACT-016 orphan producer。
- **Owner：** ITEM-04 ACT-008唯一写retention/purge/GC truth；consumer只能取得public methods或第5.6节窄capability。

## 6. 行为与边界

### 6.1 idempotency / CAS / lease / FIFO / concurrency

- Port factory逐method descriptor验证后capture+bind一次；后续不重新读取mutable object/getter，不接受extra/inherited/symbol/generic invoke。
- 每个owner的retention command、reference gate、purge ledger与candidate command在一个authoritative mutation queue/transaction内FIFO；不同owner隔离。JS Promise queue不证明multi-process correctness。
- set CAS只比较retention revision；content revision/manifest digest作为relation preimage，不被increment。
- explicit purge same key并发join/replay；different keys同revision只有prepare transaction一个winner。loser得到conflict/not-found/in-use中的source-fixed结果，不触发Host。
- bind/read/attachment与purge必须用barrier证明one-winner；purge winner后旧useGuard不可commit，reference winner后purge zero effect。
- GC lease只限制scanner；每个candidate仍以eligibility/reference/control CAS决定。lease takeover后old worker在下一个Port call前失败。
- cleanup concurrent calls用same command fingerprint/idempotency truth，Host cleanup可多次调用但effect幂等，record complete只一次；不得重新destroy。

### 6.2 cancel / timeout / response loss

- 所有public async input可省略signal；own key存在却为undefined非法。signal只接受real AbortSignal descriptor，不接受duck type/getter。
- operation开始前abort：all Ports0；validation后每个effect-free boundary检查；prepare或key destroy durable后abort不能撤销。
- ACT-008不设deadline/timer；caller timeout只abort。测试不sleep，用scripted barrier/fake Clock。
- any Port invocation后reject都不能证明未commit；先走accepted inspect path。没有inspect/证明则reconcile，不补偿write/delete。
- public response loss后same key返回original logical receipt，`replayed=true`可以是Application projection；原stored receipt不因cleanup later变化而改写。

### 6.3 safety / privacy / closed bounded data

- inputs、outputs、errors、logs与fixture expected只含allowlistedrefs/digests/enums/counts/timestamps；无正文、binary/base64、media sample、prompt、secret、owner id、absolute/relative path、key label、ciphertext、OpaqueFileRef、SQL、raw fence/holder/deadline或consumer ref。
- candidate page≤100、Session impact counts≤safe integer、cursor≤2048 bytes、idempotency key使用shared exact grammar；no unbounded array/map/string。
- errors不回显retention expiry、stage age、reference count或foreign existence；`RESOURCE_IN_USE`不告诉哪个consumer。
- purge success只有literal `keyDestroyed:true`；boolean false不是success。Keychain/Host unavailable永不解释为key absent或already destroyed。
- public get/list/read/bind从purge prepare线性化起deny；cipher cleanup pending也deny。metadata tombstone仅供recovery/migration内部使用。
- Mock capability manifest必须声明`securityEvidence:"none"`；不能以fake key flag证明AEAD/Keychain/crash durability。

### 6.4 every-race assertions

| race | allowed outcomes | forbidden |
|---|---|---|
| two set same revision/different target | one applied；other revision conflict | both applied/last-writer-wins |
| same set key response loss/replay | one durable command；original receipt replay | second revision/Clock-dependent changed receipt |
| bind/read vs explicit purge | reference success + purge in-use，或purge prepared + bind/read deny | both success/no durable guard |
| attachment commit vs GC | attachment success + GC skip，或GC prepare + attachment deny | deleted attached body |
| two explicit purge keys | one prepare/effect；other safe conflict/nonexistence | two key destroys |
| GC vs explicit purge | same candidate command/state converges；effect once | independent ledgers/double destroy |
| two GC workers same scope | one lease worker；old token stops | both scan/mutate undersame fence |
| owner-GC vs session-GC overlap | candidate CAS one winner | cross-owner delete/raw owner leak |
| cancel vs prepare | zero write ordurable purging + cancel | reopened resource after prepare |
| abort/response loss vs destroy | active proof, destroyed proof, orunknown | exception-as-commit/auto replay |
| cleanup vs restart | pending orcomplete，key stays destroyed | key recreation/receipt rewrite |
| orphan GC vs publish | publish wins→not orphan，orphan prepare wins→publish deny | published manifest pointing destroyed stage |

## 7. 验收设计

### 7.1 `FX-ITEM-04-017` closed schema

Plan接受producer后，fixture path exact：

```text
packages/sdk/test/fixtures/item-04/resource-retention-gc-v1.json
```

root own enumerable keys顺序exact：

```ts
interface ResourceRetentionGcFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourceContractVersion: "CTR-ITEM-04-006-target-1";
  readonly constants: Readonly<{
    gcLimitMax: 100;
    gcLeaseTtlMs: 30000;
    gcRenewThresholdMs: 10000;
    orphanGraceMs: 86400000;
    cursorMaxBytes: 2048;
  }>;
  readonly retentionCases: readonly RetentionFixtureCase[];
  readonly purgeCases: readonly PurgeFixtureCase[];
  readonly gcCases: readonly GcFixtureCase[];
  readonly recoveryCases: readonly RecoveryFixtureCase[];
  readonly concurrencyCases: readonly ConcurrencyFixtureCase[];
  readonly securityCases: readonly SecurityFixtureCase[];
}

interface FixtureExpectedCalls {
  readonly clock: number;
  readonly inspectCommand: number;
  readonly getControl: number;
  readonly commitRetention: number;
  readonly preparePurge: number;
  readonly listCandidates: number;
  readonly leaseAcquire: number;
  readonly leaseRenew: number;
  readonly leaseAssert: number;
  readonly leaseRelease: number;
  readonly destroyContentAuthority: number;
  readonly inspectContentDestruction: number;
  readonly destroyOrphanAuthority: number;
  readonly inspectOrphanDestruction: number;
  readonly cleanupCiphertext: number;
  readonly recordDestruction: number;
  readonly recordDestructionUnknown: number;
  readonly recordOrphanDestruction: number;
  readonly recordOrphanDestructionUnknown: number;
  readonly recordCleanup: number;
}

type FixtureExpected = Readonly<{
  result:
    | "retention-applied" | "retention-noop" | "purged-complete" | "purged-pending"
    | "gc-page" | "orphan-purged" | "error";
  code: null
    | "RESOURCE_INVALID" | "RESOURCE_NOT_FOUND" | "RESOURCE_EXPIRED"
    | "RESOURCE_RETENTION_INVALID" | "RESOURCE_RETENTION_CANCELLED"
    | "RESOURCE_PURGE_CANCELLED" | "RESOURCE_GC_CANCELLED"
    | "RESOURCE_IN_USE" | "REVISION_CONFLICT" | "IDEMPOTENCY_CONFLICT"
    | "RESOURCE_PURGE_UNAVAILABLE" | "PURGE_UNCERTAIN" | "GC_LEASE_LOST"
    | "CURSOR_INVALID" | "RECONCILIATION_REQUIRED";
  state: "available" | "purging" | "purged" | "orphan" | "absent";
  retentionRevision: number | null;
  keyDestroyed: boolean;
  cleanup: "not-started" | "pending" | "complete";
  replayed: boolean;
  counts: Readonly<{
    inspected: number;
    purged: number;
    skippedInUse: number;
    skippedChanged: number;
    cleanupCompleted: number;
    cleanupPending: number;
    unpublishedOrphansPurged: number;
  }>;
  calls: FixtureExpectedCalls;
}>;

interface RetentionFixtureCase {
  readonly caseId: string;
  readonly initial: "session-r1" | "until-future-r1" | "until-expired-r3" | "pinned-r2" | "absent";
  readonly mutation: "session" | "pinned" | "until-future" | "until-now" | "until-past" | "malformed";
  readonly expectedRevision: number;
  readonly keyMode: "new" | "same-replay" | "same-conflict";
  readonly abortFence: "none" | "pre-call" | "before-commit" | "after-commit";
  readonly expected: FixtureExpected;
}

interface PurgeFixtureCase {
  readonly caseId: string;
  readonly initial: "available-session" | "available-until" | "available-pinned" | "expired" | "purging-pending" | "purging-unknown" | "purged-pending" | "purged-complete" | "absent";
  readonly referenceMode: "none" | "operation" | "reader" | "attachment" | "guard-race";
  readonly effectMode: "success-complete" | "success-pending" | "known-unavailable" | "response-loss-active" | "response-loss-destroyed" | "response-loss-unknown" | "malformed";
  readonly cleanupMode: "not-called" | "complete" | "known-failure" | "response-loss";
  readonly abortFence: "none" | "pre-call" | "after-prepare" | "during-destroy" | "before-cleanup";
  readonly expected: FixtureExpected;
}

interface GcFixtureCase {
  readonly caseId: string;
  readonly scope: "owner" | "session-a" | "session-b";
  readonly candidate: "cleanup-pending" | "expired" | "future" | "pinned" | "referenced" | "changed" | "orphan-releasable" | "orphan-young" | "orphan-unknown";
  readonly leaseMode: "acquired" | "held" | "lost-before-candidate" | "lost-after-candidate" | "renewed";
  readonly cursorMode: "absent" | "valid" | "wrong-owner" | "wrong-scope" | "wrong-generation" | "malformed";
  readonly expected: FixtureExpected;
}

interface RecoveryFixtureCase {
  readonly caseId: string;
  readonly fence: "retention-commit" | "purge-prepare" | "destroy-dispatch" | "destruction-record" | "cleanup" | "orphan-prepare" | "lease-loss";
  readonly durableTruth: "old" | "new" | "active" | "destroyed" | "unknown" | "pending" | "complete";
  readonly replayKind: "explicit-same-key" | "gc-rerun" | "restart-inspect";
  readonly expected: FixtureExpected;
}

interface ConcurrencyFixtureCase {
  readonly caseId: string;
  readonly race: "set-set" | "bind-purge" | "read-purge" | "attach-gc" | "purge-purge" | "purge-gc" | "gc-gc" | "session-owner-gc" | "publish-orphan-gc";
  readonly linearization: "left-first" | "right-first";
  readonly expected: FixtureExpected;
}

interface SecurityFixtureCase {
  readonly caseId: string;
  readonly mutation: "extra-key" | "accessor" | "symbol" | "prototype" | "alias-output" | "raw-owner" | "raw-fence" | "path" | "key-label" | "cipher-bytes" | "unsafe-cause" | "oversized-cursor";
  readonly expected: FixtureExpected;
}
```

JSON rows只使用literal descriptor；AbortSignal、barrier、fake response与aliased/accessor object由test constructor按closed enum生成。每row own keys exact且operation-specific不适用字段也必须按上面shape出现；expected不得extra/missing。fixture不含body/base64/path/secret/owner/ref existence details或candidate source payload。

### 7.2 exact case counts

- `retentionCases`: exact24；validation、all transitions、no-op、CAS、idempotency、Clock、cancel/response-loss。
- `purgeCases`: exact28；session/until/pinned/expired、all reference kinds、prepare/destroy/cleanup每个fence。
- `gcCases`: exact28；candidate priority/eligibility、scope/cursor、lease held/lost/renew、bounds。
- `recoveryCases`: exact20；old/new/active/destroyed/unknown与restart explicit replay。
- `concurrencyCases`: exact16；explicit barrier两种linearization，不固定winner。
- `securityCases`: exact12；descriptor/alias/raw sensitive output/source guards。
- total exact128；`caseId`全局unique且code-unit lexicographically sorted；无skip/todo/only。

### 7.3 independent oracle

- fixture hand-authored；loader先验证exact root/nested keys、counts、closed enums、safe integer、digest grammar与sorted IDs；不得import candidate types/defaults/schema生成expected。
- oracle独立实现FRAME/SHA-256 preimages、retention equality、expiry arithmetic、candidate order/cursor binding、state transition与receipt projection；不调用candidate exported helper。
- fake store/effects/lease分别拥有不可被candidate读取的test state；每次call复制input并记录literal tuple，返回fresh frozen output。candidate不能用debug/inspect-test method。
- race以deferred barriers控制prepare/commit/effect boundary，不sleep、Date、Promise timing或固定winner；按observed linearization匹配left/right expected。
- mutation-kill至少翻转：expectedRetentionRevision、manifest/guard/eligibility digest、expiry `<=`、candidate priority、lease token、keyDestroyed literal、cleanup ordering、response-loss inspection与reference gate；每次必须使focused suite失败。
- Operation/Event/Usage/Artifact/AppData repositories、ACT-007 chunks/read bytes、SecureContent、Provider/Tool、filesystem/network调用exact0；reference transaction fake只按fixture closed verdict工作。

### 7.4 positive / negative / recovery / concurrency matrix

| Matrix | 必须覆盖 |
|---|---|
| positive | each retention transition/no-op；explicit purge complete/pending；expired/cleanup/orphan GC；Session impact bounded |
| negative | malformed descriptors/refs/keys/revisions/times/cursors；absent/foreign；expired rescue；pinned auto-GC；reference present；Host malformed |
| cancel/timeout | pre-call、before commit、after prepare、during destroy、before cleanup、between candidates；no internal timer |
| recovery | every commit/effect response loss；active/destroyed/unknown inspection；restart pending cleanup；orphan/lease page resume |
| concurrency | set/set、bind/read/attach vs purge、explicit vs GC、GC/GC、publish vs orphan GC；one winner/no double effect |
| safety | zero body/path/key/raw owner/fence/cause；bounded pages/cursor；foreign same shape；Mock claim absent |

### 7.5 unique write allowlist / denylist

Plan接受dedicated domain/Port/fixture producer后，execution唯一allowlist target：

```text
packages/sdk/src/session/domain/result-resource-retention.ts
packages/sdk/src/session/application/resource-retention.ts
packages/sdk/src/session/ports/resource-retention.ts
packages/sdk/test/fixtures/item-04/resource-retention-gc-v1.json
packages/sdk/test/item-04/resource-gc-purge.test.ts
```

current Plan只列application与test，因此此allowlist当前**不生效**。设计阶段本轮只允许本`WO-ITEM-04-008.md`与ITEM-04 `README.md`状态投影。

execution exact denylist：

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/src/session/ports/resource-store.ts
packages/sdk/src/session/ports/resource-prerequisites.ts
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/application/canonical-event-journal.ts
packages/sdk/src/session/application/session-service.ts
packages/sdk/src/session/application/session-directory-core.ts
packages/sdk/src/host/**
packages/sdk/src/testing/**
crates/**
docs/product/**
docs/items/ITEM-02-*/**
docs/items/ITEM-03-*/**
docs/items/ITEM-23-*/**
docs/items/ITEM-27-*/**
```

如果实现需要任一denylist文件，停止并回到第0节唯一source owner；不得以“small helper/refactor”夹带。

### 7.6 direct validation argv

以下命令只在30个blocker关闭、五个allowlist文件与accepted WO-007/Host/reference source存在后运行。cwd固定`/Users/yijunwang/code/prologue`，env固定`CI=1`、`NO_COLOR=1`；executor逐元素传参，不经shell重组。

#### 7.6.1 focused Vitest

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/resource-gc-purge.test.ts"]
```

- timeout`300000 ms`；success exit`0`；exact128 rows、no skip/todo/only。

#### 7.6.2 direct ResultResource predecessor regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/result-resource.test.ts"]
```

- timeout`300000 ms`；success exit`0`；ACT-007 manifest/read/bind suite unchanged。

#### 7.6.3 direct Operation use-relation regression

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-service.test.ts"]
```

- timeout`240000 ms`；success exit`0`；accepted ACT-004 resource guard cases no drift。

#### 7.6.4 direct ES2024 strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node","--skipLibCheck","false","packages/sdk/src/session/domain/result-resource-retention.ts","packages/sdk/src/session/application/resource-retention.ts","packages/sdk/src/session/ports/resource-retention.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts"]
```

- timeout`180000 ms`；success exit`0`；不得降target/strict或以skipLibCheck掩盖Port drift。

#### 7.6.5 fixture JSON parse / exact counts

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/resource-retention-gc-v1.json','utf8'));const keys=['schemaVersion','sourceContractVersion','constants','retentionCases','purgeCases','gcCases','recoveryCases','concurrencyCases','securityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root keys');const expected={retentionCases:24,purgeCases:28,gcCases:28,recoveryCases:20,concurrencyCases:16,securityCases:12};for(const [k,n] of Object.entries(expected))if(!Array.isArray(x[k])||x[k].length!==n)throw new Error(k);const ids=Object.keys(expected).flatMap(k=>x[k].map(v=>v.caseId));if(new Set(ids).size!==128||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('case ids');"]
```

- timeout`30000 ms`；success exit`0`。

#### 7.6.6 direct source ownership/conformance Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const files=['packages/sdk/src/session/domain/result-resource-retention.ts','packages/sdk/src/session/application/resource-retention.ts','packages/sdk/src/session/ports/resource-retention.ts'];const s=files.map(f=>fs.readFileSync(f,'utf8')).join('\\n');for(const bad of ['Date.now','performance.now','setTimeout','setInterval','SecureContentHostPort','LeaseStorePort','leaseFence','OpaqueFileRef','node:fs','child_process','process.env','console.'])if(s.includes(bad))throw new Error('forbidden '+bad);for(const required of ['expectedRetentionRevision','preparePublishedPurge','destroyContentAuthority','inspectContentDestruction','inspectOrphanDestruction','recordDestructionUnknown','recordOrphanDestructionUnknown','ResultResourceGcLeaseToken'])if(!s.includes(required))throw new Error('missing '+required);"]
```

- timeout`30000 ms`；success exit`0`；raw Lease/SecureContent/Host/path/timer禁止。

#### 7.6.7 direct state/preimage/fixture constants Node

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const d=fs.readFileSync('packages/sdk/src/session/domain/result-resource-retention.ts','utf8');const a=fs.readFileSync('packages/sdk/src/session/application/resource-retention.ts','utf8');const f=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/resource-retention-gc-v1.json','utf8'));for(const x of ['prologue-result-resource-retention-value-v1','prologue-result-resource-set-retention-input-v1','prologue-result-resource-purge-input-v1','prologue-result-resource-gc-candidate-key-v1'])if(!(d+a).includes(x))throw new Error('preimage '+x);const c=f.constants;if(c.gcLimitMax!==100||c.gcLeaseTtlMs!==30000||c.gcRenewThresholdMs!==10000||c.orphanGraceMs!==86400000||c.cursorMaxBytes!==2048)throw new Error('constants');"]
```

- timeout`30000 ms`；success exit`0`；source/fixture constants zero drift。

#### 7.6.8 scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/session/domain/result-resource-retention.ts","packages/sdk/src/session/application/resource-retention.ts","packages/sdk/src/session/ports/resource-retention.ts","packages/sdk/test/fixtures/item-04/resource-retention-gc-v1.json","packages/sdk/test/item-04/resource-gc-purge.test.ts"]
```

- timeout`30000 ms`；success exit`0`。

本Action无Rust output；真实Host resource authority/storage adapter归ACT-011，Memory parity归ACT-010，因此本WO Rust/cargo argv真实N/A。lint使用未来ITEM-01 accepted direct tooling，不发明package script。

## 8. 失败与恢复

### 8.1 Definition of Done

- [ ] `DOD-01` 第0节30项source blocker全部关闭、accepted SHA重pin，页首设计状态由maintainer改为ready。
- [ ] `DOD-02` immutable manifest与separate retention control revision在CTR/Plan/Behavior/API report中一致；content ref/digest永不因retention变化。
- [ ] `DOD-03` exact domain/application/Port types、FRAME preimages、closed errors与public/internal boundary通过strict TS/source conformance。
- [ ] `DOD-04` reference-close + purging control是一个authoritative transaction；Operation/read/attachment vs purge每种race只有一个winner。
- [ ] `DOD-05` explicit purge每个prepare/destroy/record/cleanup fence、abort、timeout、response loss、restart与same-key replay通过。
- [ ] `DOD-06` success只接受keyDestroyed literal true；unknown不auto replay/rollback/recreate；cleanup pending继续且不重写original receipt。
- [ ] `DOD-07` expiry/pinned/Session purge/orphan eligibility/grace/unknown rules与one Clock sample全部通过。
- [ ] `DOD-08` GC scope/cursor/order/limit/lease TTL/renew/takeover/one-in-flight/candidate CAS全部通过，public无raw fence。
- [ ] `DOD-09` Session impact digest/batch capability只组合Resource，不写Session或建立第二preview owner。
- [ ] `DOD-10` exact128 fixture rows、independent preimage/state/cursor/race oracle与mutation-kill通过。
- [ ] `DOD-11` Memory/real Host capability claim区分；SecureContent/Operation/Event/Usage/Artifact/AppData/Provider/Tool/FS/network越权调用exact0。
- [ ] `DOD-12` execution diff exact五文件，无denylist、upstream、consumer或额外归档目录；errors/logs无正文/secret/path/owner/raw cause。
- [ ] `DOD-13` 第7.6节八条direct argv在exact cwd/env/timeout下exit0，无skip/todo/only或argv wrapper drift。

### 8.2 handoff

完成后只交五个allowlist文件、direct argv结果与未决问题：

- ACT-007将current retention/control revision投影进唯一Resource snapshot/get/list/bind/read gate，不让ACT-008成为content query owner。
- ACT-009只读purging/unknown/cleanup/orphan safe状态做classifier/status，不执行destroy/cleanup。
- ACT-010 Memory实现同Port/fixture但security evidence为none；ACT-011实现真实transaction/resource authority/lease并跑同codec/preimage oracle。
- ACT-012-A消费第5.6节impact digest/batch并继续唯一拥有Session preview/purge state。
- ACT-014只公开setRetention/purge；ACT-016只把reconciled stage交给同一orphan ledger。
- ITEM-03/05/14/23/27只通过accepted reference/use capability参与purge race，不得到retention store或GC authority。

### 8.3 failure与stop conditions

- 任一实现需要修改content manifest/ref revision、Operation/Event/Attachment/Session/Host source时立即停止；先由对应owner接受最小Contract/Plan/Behavior修订。
- Host不能证明resource authority destroyed，或reference transaction不能原子关闭new use时，本Action保持blocked；不能用fake/SQL count/process lock降级。
- fixture/source出现第二retention/purge/GC truth、raw fence/key/path/body或unbounded candidate list，review直接拒绝。
- checker通过不等于design ready；所有source blocker、真实前置与consumer能力仍须accepted。

## 9. 开工顺序

1. 保持本WO`incomplete / blocked`，按第0节先关闭WO-007、Host resource authority、reference transaction、CTR/Plan/Behavior与consumer source；不写产品/fixture/test。
2. source接受后重pinSHA，并把ACT-008 Plan output改为第7.5节五文件、增加`FX-ITEM-04-017`与direct validations。
3. reviewer确认separate revision、API/Ports/preimages、purge transaction、128-case oracle、allow/deny与error/recovery矩阵，才可把设计状态改为`ready`。
4. 只有页首`ready / ready`且真实前置accepted时，执行者按allowlist实现并运行第7.6节全部direct argv。
