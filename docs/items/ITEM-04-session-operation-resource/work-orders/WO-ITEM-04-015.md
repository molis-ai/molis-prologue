# WO-ITEM-04-015 技术任务书

> 本页已完成 verified Sync staging import 的逐任务 source 审计。ACT-005/007/008/011 与 ITEM-26 ACT-001/009 尚未形成 accepted fixed point，current Contract也没有 staging envelope、local base conditional append、materialization或 durable import command source。第 4～8 节给出供唯一 owner 上收的最小 target；全部 blocker关闭前不授权产品、fixture或测试写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-015` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P2` / `P2` |
| Requirement / Contract / Behavior | `SYNC-01` / `CTR-ITEM-04-013` / `BEH-ITEM-04-020` |
| 当前唯一 owner | ITEM-04 verified local import use case；不拥有 SyncPort、remote adapter、Session/Event/ResultResource repository |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.8` / import target `1` / command target `1` / `FX-ITEM-04-012` target `1` |

## 0. 当前裁决、source pins 与 exact blockers

### 0.1 canonical 裁决

1. ITEM-26唯一拥有 remote `SyncPort`、device/attestation/cursor/conflict与 content-addressed pull staging；它不得得到 ITEM-04 repository、journal writer、sequence或 local base handle。
2. ACT-015唯一拥有“verified local staging → local canonical import fact”的 Application/Domain/Port contract；它不执行 network pull/push/conflict resolution，也不复制 SyncPort。
3. local landing target固定为：verified projection先经 ITEM-04 narrow materializer成为 content-addressed local ResultResource，再以一个 deterministic `sync_projection_imported@1` event追加到唯一 canonical journal。remote event sequence/eventId绝不复制。
4. resource-first是安全边界：event只引用已完整 published且digest verified的resource；base conflict或crash留下的未关联resource只是 orphan candidate，由 ACT-008规则清理，不算 local import committed。
5. canonical import truth只由 conditional event append receipt决定；command ledger只记录幂等/recovery facts，不是第二 Session/Event/Resource truth。
6. unknown materialization或append结果只调用 exact inspect；不得再次 pull、换key、重建resource、盲 append或把 missing proof报成功。
7. 本 Action不进入 V1 public facade、不修改014-A/B、不成为 P0/P1前置。P2 production adapter/current Runtime仍 unavailable，conformance fake不能冒充production。
8. staging metadata、projection body、remote cursor和attestation receipt均不可由caller自报；Application只接受 ITEM-26-issued exact staging ref并经 owner-bound narrow Port检查。

### 0.2 current source pins

下表均已完整审计；executor开工前必须重算 SHA-256。任一 path/export/schema/status/digest变化即停止并重审：

| source | SHA-256 | current conclusion |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | 单WO、owner/public/Host边界、无额外结果目录 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | `SYNC-01` P2、local ITEM-04 sole owner、public六要素 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | fixed remote pull→staging→verified import→journal receipt chain |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-015只列Application/test；stable FX-012另列 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | CTR-013 broad input/error；无 exact declarations |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | invalid/conflict write0；unknown inspect-only；offline network0 |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | Operation Domain incomplete |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | Operation Application incomplete |
| `WO-ITEM-04-005.md` | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | event writer/page/inspect target incomplete |
| `WO-ITEM-04-006.md` | `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | live delivery incomplete；本WO runtime calls应为0 |
| `WO-ITEM-04-007.md` | `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | ResultResource materialization incomplete |
| `WO-ITEM-04-008.md` | `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` | orphan/retention/purge incomplete |
| `WO-ITEM-04-009.md` | `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` | recovery status incomplete |
| `WO-ITEM-04-010.md` | `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` | Memory composition incomplete |
| `WO-ITEM-04-011.md` | `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | native multi-record/materializer source incomplete |
| `WO-ITEM-04-012-A/B.md` | `1936b7141a6b536f022a40464d7e8b1170d223355f67680eef3846f9c66a3fa8` / `d381de900597635f1ca28b7c51312e559ed2fb7d871c10afb107e7ce563d998a` | local directory/base/metadata consumers incomplete |
| `WO-ITEM-04-013.md` | `ad81df97221e222dc312d3f563f8f178311e0f36d8cddee570a2d7e8285c3fe3` | readonly replay consumer incomplete |
| `WO-ITEM-04-014-A/B.md` | `1a90700b86a96a60acc60c97253994b6f3bb23bdaffddae1942c2cb560f0e42f` / `66d92bcfe33db50ddd888a42e7df7205612f8019f9bc7a547bb72f7ff4fd2fc3` | public surfaces；ACT-015 exact absent |
| ITEM-26 `plan.md` | `df6dad9803fa71cbac72a87b26928c3bdc4c0eecf326c53612e06140c11fc506` | ACT-009 spec/fake only；FX-26-009 |
| ITEM-26 `contract.md` | `70cb98a9f699aa8e49e3e8528c38791325d6b062bdf2ad91954367345e1eac38` | Sync method names only，nested types未冻结 |
| ITEM-26 `behavior.md` | `ab8008fd8d8b60748c22f4211431439b227e8aceb30bf8bb54a349373b3da903` | no LWW、pull unverified write0、offline network0 |
| `WO-ITEM-26-001.md` | `893f69cca9bf76190db1ccf271bd0f49a78e6456d190e34e20b159ebeb07fdd2` | P2 identity/effect/attestation placeholder |
| `WO-ITEM-26-009.md` | `c62d0b35c74f2f27645bc6809ab0bf764c1380e300205e0d2018243823457d07` | SyncPort/staging placeholder |

current product source仅有 accepted Session core/service/repository/effects 与 operation-ref；event、resource、sync import、ITEM-26 P2 port/fake、native materializer和 `FX-ITEM-04-012` 全部不存在。

### 0.3 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-015-01` | ACT-005仍 incomplete，canonical writer/receipt/inspect source不存在 | ACT-005 / CTR-003 | accepted event Domain/Application/Store source、100-case fixture与 lifetime idempotency |
| `BLOCK-04-015-02` | ACT-005无 verified local base capture与 conditional append | ACT-005 event sequencing owner | 接受第5.7节internal `SyncImportEventPort`语义或 byte-equivalent source |
| `BLOCK-04-015-03` | ACT-005 writer没有 public/internal append inspection method | ACT-005 recovery owner | accepted event-id/fingerprint inspect；unknown不blind append |
| `BLOCK-04-015-04` | `sync_projection_imported@1` payload registry entry不存在 | ACT-005 registry + ACT-015 payload owner | 接受第5.5节 bounded ref-only payload与source schema owner |
| `BLOCK-04-015-05` | ACT-007 ResultResource source不存在 | ACT-007 / CTR-005 | accepted resource create/materialization/ref/digest/orphan behavior |
| `BLOCK-04-015-06` | ACT-007无 Host-direct staging→resource materializer；JS不可读大projection bytes | ACT-007/011 + ITEM-26 bridge | 接受第5.7节 materialize/inspect Port，bytes/path/credential留Host |
| `BLOCK-04-015-07` | base conflict后已materialized resource的orphan可见性/清理未冻结 | ACT-007/008 | 资源可安全存在但未关联；ACT-008按import fence bounded cleanup，不回滚event |
| `BLOCK-04-015-08` | ACT-011 native transaction/consistent read/materializer source不存在 | ACT-011 | accepted owner-bound codec/transaction/base window与真实 Host bridge |
| `BLOCK-04-015-09` | ITEM-26 ACT-001 identity/effect/attestation仍placeholder | ITEM-26 ACT-001 | accepted exact P2 owner/device/attestation/ref/error primitives |
| `BLOCK-04-015-10` | ITEM-26 ACT-009 SyncPort/ADR/fake仍placeholder | ITEM-26 ACT-009 | accepted CTR-017/018 exact source/FX-26-009/test |
| `BLOCK-04-015-11` | `SyncPullInput/Page`只有名字，无 exact keys/caps/cursor/conflict/staging ref | ITEM-26 CTR-017/018 | 接受 `SyncPullStagingRef` 与 pull page exact schema/version |
| `BLOCK-04-015-12` | 没有 owner-bound local staging inspect bridge，ACT-015无法验证而不联网 | ITEM-26/04 composition | accepted one-method staging source Port；ACT-015 network/pull calls0 |
| `BLOCK-04-015-13` | staging envelope缺 dataset/device/owner/attestation/cursor-range/base/schema/digest/size/expiry | ITEM-26 staging owner | 接受第5.2节或 byte-equivalent closed envelope |
| `BLOCK-04-015-14` | device revoke与attestation expiry在已pull staging上的含义未冻结 | ITEM-26 device/attestation owner | import前 revalidate；revoked/expired write0，dispatch后按 local receipt |
| `BLOCK-04-015-15` | remote conflict set是否可进入 staging未冻结 | ITEM-26 conflict owner | unresolved/gap/rebootstrap staging不得 handed off；ACT-015不resolve conflict |
| `BLOCK-04-015-16` | imported projection本地 landing shape未定义 | ITEM-04 CTR-013 | 接受“一projection resource + one local event”target；禁止复制remote sequence |
| `BLOCK-04-015-17` | projection schema/body caps/canonical digest无定义 | ITEM-04/26 schema owners | 接受 `prologue.sync-projection@1`、64MiB/4096 facts caps与digest rules |
| `BLOCK-04-015-18` | local base revision含义不清，Session revision与journal tail不能原子读 | ITEM-04 CTR-003/013 + ACT-011 | 冻结第5.3节 event-stream base receipt；metadata/state merge另立schema |
| `BLOCK-04-015-19` | conditional append race中base验证与sequence分配不在同lease | ACT-005 | append内部重验 base anchor；caller不传sequence/fence |
| `BLOCK-04-015-20` | durable import command与 logical-import/idempotency双唯一约束不存在 | ACT-015 Port + ACT-011 adapter | 接受第5.6/5.7节 command Port；production需真实single transaction |
| `BLOCK-04-015-21` | AtomicStore单logical record不能原子reserve key+logical claim | ITEM-02/ACT-011 storage owner | 提供multi-key transaction/unique constraint或 byte-equivalent primitive；本WO不顺序双写 |
| `BLOCK-04-015-22` | Plan只列Application/test，无法容纳 pure Domain、Port与stable fixture | ITEM-04 Plan | 接受第7.5节 exact five-file allowlist |
| `BLOCK-04-015-23` | `FX-ITEM-04-012`存在于stable table但无 producer/schema/count/oracle | ITEM-04 Plan / ACT-015 | 接受192 local cases、18 mutants与第7.1～7.4节 |
| `BLOCK-04-015-24` | exact Application method/input/output/inspection API不存在 | CTR-013 / ACT-015 | 接受第5.1节 `importProjection/inspect/reconcile` |
| `BLOCK-04-015-25` | command stages/codec/fact monotonicity/preimages不存在 | CTR-013 / ACT-015 | 接受第4.4、5.4、5.6节 |
| `BLOCK-04-015-26` | current六error codes缺 malformed/idempotency/staging expired/device revoked/storage corrupt | CTR-013 + central error owner | 接受第5.8节 closed additions/mapping |
| `BLOCK-04-015-27` | capability/error precedence与 foreign-owner existence masking未冻结 | CTR-013 Behavior | 接受第6.1节，owner mismatch同形且下一call0 |
| `BLOCK-04-015-28` | cancel/timeout/deadline语义缺失 | CTR-013 Behavior | local durable import v1无mid-flight cancel/timer；preinvoke cancel0，dispatch后inspect |
| `BLOCK-04-015-29` | same/different key、same projection、two base racers无linearization | CTR-013 + command/event Ports | 接受第6.4节 dual-claim + conditional append invariants |
| `BLOCK-04-015-30` | materialize/append每个crash/response-loss/restart fence无恢复顺序 | CTR-013 + source owners | 接受第4.5/6.5/8节；unknown只inspect |
| `BLOCK-04-015-31` | raw remote cursor/body/path/token/attestation leakage gate缺失 | architecture + ACT-015 security owner | 接受第6.6/7.4 static+runtime deny |
| `BLOCK-04-015-32` | P2 fake/testing入口与 `test-only/unavailable_for_production` marker未绑定 | ITEM-26/04 testing composition | fixture fake仅internal；createRuntime/public source exact absent |
| `BLOCK-04-015-33` | ITEM-30 migration是consumer mapping，不能替代真实 source/API | ITEM-30 consumer owner | accepted ACT-015后只消费 receipt/ref；不建compat journal writer |
| `BLOCK-04-015-34` | current VAL-009只有 focused test，无 predecessor/strict TS/fixture/owner/offline gates | ITEM-04 Plan validation owner | 接受第7.6节12个 direct descriptors |
| `BLOCK-04-015-35` | local Clock source与import occurrence time未冻结 | ITEM-02 Clock + CTR-013 | accepted Clock sample一次；replay/inspect/reconcile Clock0 |
| `BLOCK-04-015-36` | staging cleanup/release owner与commit后失败语义不清 | ITEM-26 staging owner | cleanup由ITEM-26 TTL/explicit close；ACT-015不把cleanup失败改写local commit |
| `BLOCK-04-015-37` | no V1 export虽已声明，但缺 static unreachable/no-deep-import gate | ITEM-01 architecture + ACT-015 | accepted public/package/runtime scans；P2不阻塞P0/P1 |
| `BLOCK-04-015-38` | Rust/native materializer与dual-unique transaction无 accepted路径；本Action又无Rust output | ACT-011/future P2 production Item | source gates先accepted；ACT-015本身Rust N/A，不在此WO创建crate |

解锁顺序：先关闭 `01～08` local event/resource/native producers与 `09～15` ITEM-26 staging source；再由 ITEM-04接受 `16～21/24～31/35/36` exact import Contract；Plan/testing关闭 `22/23/32/34/37/38`；最后consumer关闭 `33`。38项全部 accepted 前设计状态不能改为 `ready`。

## 1. 功能与目标

### 1.1 用户结果

- 本地 history/replay/export在无 Sync adapter时继续完整工作且network=0；
- future ITEM-26 SyncPort完成pull后，只交给 ITEM-04 一个 owner-bound、content-addressed、已验证的 staging ref；
- ACT-015验证 device/attestation/owner/schema/digest/caps/expiry/conflict/local base后，把projection materialize为local ResultResource；
- 一个 deterministic local `sync_projection_imported@1` event成为canonical import fact，remote event sequence/eventId不会进入local sequencer；
- same command/same projection在response loss/restart后返回原receipt；changed input稳定conflict；
- invalid、owner mismatch、digest corrupt、schema incompatible、device revoke、unresolved conflict、base drift均local event write0；
- materialization或append outcome unknown只inspect/reconcile，不重复pull/materialize/append；
- P2 capability未装配时structured unavailable，Session/Event/Resource truth不变，P0/P1无依赖。

覆盖 `SYNC-01`、`CTR-ITEM-04-003`、`CTR-ITEM-04-013`、`CTR-ITEM-26-017`、`CTR-ITEM-26-018`、`BEH-ITEM-04-020`、`BEH-ITEM-26-016`。它不关闭 production Sync adapter、账号/设备设置、冲突UI或 V1 public API。

### 1.2 本任务唯一交付

owner接受第5节后，本Action恰好交付：

1. pure sync-import descriptors、state与preimage helpers；
2. internal verified import Application service；
3. narrow staging/command/materializer/event/Clock Ports；
4. `sync_projection_imported@1` payload declaration；
5. `FX-ITEM-04-012` closed fixture与独立oracle；
6. focused contract/behavior test。

### 1.3 明确非目标

- 不实现 `SyncPort.pull/push/status/resolve/revoke`、network、identity、device registration、credential或remote storage；
- 不接受 remote adapter传 repository/journal/resource store handle、sequence、lease/fence、owner、path或raw bytes；
- 不直接改 Session core/metadata、复制 remote canonical event、重放 remote Operation/Attempt或改写old local event；
- 不解决 remote conflict set、不做 LWW/merge、rebootstrap、cursor reset或silent latest；
- 不读取 projection body到 JS heap；大正文只走 Host-direct materializer→ResultResource；
- 不修改 ACT-005/007/008/011或 ITEM-26 source；blocker必须先由对应owner独立accepted；
- 不修改 P0/P1 facade、Runtime/package/API Report、public entrypoint、package/lock或Rust/Cargo；
- 不加入 product account/device/settings/channel/page/copy/Nexus DTO或 migration alias；
- 不让conformance fake被createRuntime选为production adapter。

## 2. 必要背景与系统边界

### 2.1 为什么不能让 SyncPort 直接写 local repository

remote adapter只证明“远端返回了某个projection/staging receipt”，不能拥有local Session/Event/Resource的owner、sequence、CAS、key或repair权限。若 adapter直接写repository：

- remote sequence会成为第二local sequencer；
- owner/base/schema/digest validation可被绕过；
- response loss无法区分pull重复与local append重复；
- local offline truth依赖remote adapter；
- malicious/buggy adapter可写正文、secret或silent LWW。

因此 trust boundary固定在 ACT-015：外部只给opaque staging ref；本地 Application通过窄Port读取安全manifest并调用已有owner capability。

### 2.2 为什么选择“一resource + 一event”

直接把remote projection拆成多个 local events会引入batch partial commit、远端sequence映射、跨event resume与更大的attack surface。目标方案将完整redacted/encrypted projection作为一个content-addressed ResultResource，event只携带safe refs/digests/provenance。

这保证：

- remote ordering保存在projection resource内，但不占用local canonical sequence；
- local import linearization只有一个conditional event append；
- resource-first后 event永不引用不存在的正文；
- append失败只留下可识别orphan，不留下half journal batch；
- future consumer可按schema/version显式解释resource，不由barrel猜remote record。

若owner拒绝这个landing shape，必须先给出具备同等atomicity/recovery的替代；executor不能自行改成multi-event import。

### 2.3 唯一 owner 矩阵

| fact / capability | 唯一 owner | ACT-015 权限 |
|---|---|---|
| remote Sync/device/attestation/cursor/conflict/staging | ITEM-26 ACT-001/009 | import exact types + inspect staging；network0 |
| local Session identity/visibility | ACT-001/002 | exact ref relation read；不改core/metadata |
| local event envelope/sequence/cursor/writer | ACT-005 | conditional append/inspect capability consumer |
| ResultResource bytes/manifest/ref/orphan | ACT-007/008/011 | materialize/inspect narrow capability consumer |
| import command/idempotency/logical claim | ACT-015 | own durable recovery facts；不成为business journal |
| Clock | ITEM-02 | consume accepted reading；不复制 Clock Contract |
| Memory/native Port adapters | ACT-010/011/future P2 production Item | test fake或production implementation；ACT-015不冒充 |
| public/package Runtime | ITEM-01/02/014 | exact absent；no export/composition |
| conflict resolution/product UI | ITEM-26/App | input staging必须already conflict-free |
| compat/migration | ITEM-30 | receipt/ref consumer only |

### 2.4 producers / consumers

Producers：

- ITEM-26 ACT-009的accepted fake/future adapter产出 `SyncPullStagingRef` 与 verification envelope；
- ACT-005产出 consistent local base + conditional append/inspect；
- ACT-007/008/011产出 Host-direct content materialization/inspect/orphan cleanup；
- ACT-015 command Port产出 durable unique claim与stage facts。

Consumers：

- ITEM-26 sync orchestration调用internal Application service并读取safe import receipt；
- ACT-013/ITEM-24/ITEM-30从canonical event/resource读取imported projection；
- App只经future consumer projection显示status/conflict，不能调用repository；
- P0/P1 Runtime不发现或自动启用本P2 source。

### 2.5 accepted source precondition

聊天说明、contract中的type name、60行WO、unavailable fake、deep import、local test interface或compat mapping都不是accepted source。每个producer必须同时有 exact Contract/Behavior、真实source export、fixture/test、accepted status与pinned digest。

## 3. 架构位置与调用链

### 3.1 normal import

```text
ITEM-26 SyncPort.pull
→ local content-addressed staging + SyncPullStagingRef
→ ITEM-26 owner/device/attestation/conflict verification
→ ACT-015 SyncedProjectionImportService.importProjection
→ SyncImportStagingSourcePort.inspect (network 0)
→ SyncImportEventPort.captureBase
→ SyncImportCommandPort.reserve (idempotency + logical claim)
→ durable materialization-dispatched fence
→ SyncImportProjectionMaterializerPort.materialize
→ local ResultResource receipt
→ durable event-append-dispatched fence
→ SyncImportEventPort.appendAtBase
→ ACT-005 unique local sequence + CanonicalEventReceipt
→ command committed + SyncImportReceiptV1
```

### 3.2 response loss / reconciliation

```text
same explicit command or reconcile(key)
→ read durable SyncImportCommandEnvelope
→ materialization-dispatched: inspectMaterialization only
→ event-append-dispatched: inspectAppend only
→ committed receipt found: advance/replay exact receipt
→ definite absent: return resumable; next explicit import may dispatch same fenced action
→ unknown/conflict: reconciliation_required; automatic dispatch 0
```

reconcile不调用SyncPort.pull、不取new cursor、不换key、不生成new import/event/resource identity。

### 3.3 offline/unavailable

```text
no P2 adapter / test fake not selectable
→ Sync import acquisition = unavailable
→ staging/materializer/event/command calls 0
→ existing local Session/Event/ResultResource/replay/export unchanged
→ network 0
```

### 3.4 module responsibilities

Plan接受BLOCK-22后，target五文件：

| path | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/session/domain/sync-import.ts` | closed descriptors/state/preimages/event payload pure helpers | I/O、Clock、Port、remote conflict merge、sequence |
| `packages/sdk/src/session/application/import-synced-projection.ts` | validate→inspect→claim→materialize→conditional append→receipt orchestration | direct Store/Host/SyncPort/network、business reducer |
| `packages/sdk/src/session/ports/sync-import.ts` | narrow staging/command/materializer/event/Clock Port declarations | generic repository/SQL/path/bytes、second journal |
| `packages/sdk/test/fixtures/item-04/sync-import-v1.json` | 192 synthetic cases/literal preimages/source pins | remote/user data、candidate expected |
| `packages/sdk/test/item-04/sync-import.test.ts` | independent domain/state/Port/crash/concurrency/security oracle | production adapter、source self-approval |

本Action不写Rust。future production adapter须由ACT-011/future P2 production Item实现这些Ports并运行真实native gates。

## 4. 技术逻辑

### 4.1 factory / descriptor preflight

factory在构造期校验：

- options own keys exact `identity,staging,commands,materializer,events,clock`；
- Port prototypes/own method names与第5.7节exact；
- method必须own data function、无accessor/symbol/inherited/extra；
- copy/bind一次并freeze descriptor snapshot；
- missing/Proxy/accessor/throwing getter在任何source call前返回 accepted options/capability error。

service不读取 env/fs/network/clock/random；Clock只经injected Port。

### 4.2 new import exact control order

1. lifecycle/capability gate；
2. closed input descriptor、exact refs、idempotency key；
3. derive owner-bound idempotency-key digest并 `commands.get`；
4. existing same input：按stage replay/resume；changed input=`IDEMPOTENCY_CONFLICT`，其余Port0；
5. new input调用 `staging.inspect` 一次；不调用pull/network；
6. closed validate owner/session/device assertion/attestation/schema/conflict-free/caps/digests；
7. Clock sample一次，检查 staging/attestation expiry；
8. `events.captureBase` 一次并验证 session/stream/generation/base digest等于 envelope expected base；
9. derive logical import digest、command fingerprint/id/import/event identities与prepared record；
10. `commands.reserve` 原子执行 idempotency-key + logical-import unique claim；
11. loser：same command读取winner；same logical different key=`IDEMPOTENCY_CONFLICT`；不得第二record；
12. advance `prepared→materialization-dispatched`，先持久化 materialization identity/fingerprint；
13. call `materializer.materialize` exact一次；response loss只inspect；
14. validate resource ref/digest/bytes/receipt，advance `→materialized`；
15. build fixed `sync_projection_imported@1` intent；advance `→event-append-dispatched`，持久化base+intent fingerprint；
16. `events.appendAtBase`在同event stream lease内重验base并分配next sequence；
17. response loss只 `inspectAppend`；base changed转terminal `base-conflicted`；
18. valid event receipt后 derive result receipt，advance `→committed`；
19. return fresh recursively frozen receipt。

任一 validation/owner/schema/digest/base failure在第10步前 local write0。resource materialized后发生base conflict时event write0；resource保留orphan candidate，不能在error path同步delete或回滚。

### 4.3 existing command / replay

- committed：Clock/staging/base/materializer/event calls0，验证command/result digest后返回原receipt并 `replayed=true`；
- base-conflicted：返回原 `SYNC_IMPORT_BASE_CONFLICT`，所有effect0；
- prepared：revalidate stored facts；explicit import可继续materialization；
- materialization-dispatched：先inspect，committed→record materialized；absent→return resumable，unknown→reconcile error；
- materialized：conditional append仍使用stored original base；不refresh到latest；
- event-append-dispatched：先inspect，committed→commit command；absent→return resumable，conflict/unknown→stable error；
- corrupt/rewrite/stage skip/cross-row mismatch：`STORAGE_CORRUPT`，下一effect0。

### 4.4 command state / exact presence

```text
prepared
  → materialization-dispatched
  → materialized
  → event-append-dispatched
  → committed

event-append-dispatched
  → base-conflicted
```

合法edge只增加下一个fact：

| stage | newly required facts |
|---|---|
| `prepared` | identity/input/envelope/base/Clock/logical+command fingerprints |
| `materialization-dispatched` | materializationId/fingerprint |
| `materialized` | exact resource/materialization receipt |
| `event-append-dispatched` | exact event intent/fingerprint/base |
| `committed` | canonical event receipt + result receipt/digest |
| `base-conflicted` | expected/observed base digests + orphan resource ref |

已有fact必须canonical byte-equivalent。不存在failed→prepared、committed reopen、base-conflicted retry、resource rewrite、event ID change或“cleanup complete”改写import truth。

### 4.5 response-loss fences

| fence | crash/response-loss | only legal recovery |
|---|---|---|
| before command reserve | local write0 | full preflight again |
| after reserve | prepared durable | same command continue |
| after materialization fence before call | no resource proof | inspect；absent→explicit resume |
| after resource commit before response | resource may exist | inspect exact materialization ID |
| after materialized command fact | resource exact known | conditional append path |
| after event fence before call | event unknown absent | inspect event identity |
| after event append before response | event may be committed | inspect original event ID/fingerprint |
| after event receipt before command commit | canonical event truth exists | inspect then commit same result |
| after command commit before response | result durable | replay original receipt |

cleanup/release staging失败不改 committed receipt；ITEM-26后续status/TTL处理。

### 4.6 idempotency / logical dedupe

- idempotency unique key：owner + raw key digest；same key changed session/staging/fingerprint conflict；
- logical unique key：owner + dataset + device + remote range + projection digest；different key不能第二import；
- both claims必须在一个真实transaction/unique primitive完成；
- importRef/eventId/materializationId由 logical digest确定，不由race winner/time生成；
- two callers same command只一个materialize/event append；
- two projections same base只有conditional append第一个成功；loserbase-conflicted；
- same projection after process restart仍same logical identity；
- no Memory map、process lock、unbounded journal scan或last-writer-wins。

### 4.7 canonical framing / preimages

所有hash为 SHA-256，输出 `sha256:<64 lowercase hex>`。`FRAME(x)` exact为4-byte unsigned big-endian UTF-8 byte length + UTF-8 bytes；单frame≤65535 bytes。refs以canonical JSON key order `kind,id,revision`；canonical JSON无whitespace，optional absent省略、禁止undefined。

source-owned staging envelope digest target：

```text
UTF8("prologue.sync-pull-staging-envelope.v1\0")
|| UTF8(canonical staging envelope JSON excluding envelopeDigest)
```

local base：

```text
UTF8("prologue.sync-import-local-base.v1\0")
|| FRAME(sessionRef canonical JSON)
|| FRAME(streamRef canonical JSON)
|| FRAME(journalGeneration decimal)
|| FRAME(tailSequence or "empty")
|| FRAME(tailEventDigest or "empty")
```

idempotency digest：

```text
sha256(
  UTF8("prologue.sync-import-idempotency.v1\0")
  || FRAME(ownerNamespaceDigest)
  || FRAME(raw idempotencyKey)
)
```

logical import digest：

```text
sha256(
  UTF8("prologue.sync-import-logical.v1\0")
  || FRAME(ownerNamespaceDigest)
  || FRAME(datasetRef)
  || FRAME(sourceDeviceRef)
  || FRAME(remoteRangeDigest)
  || FRAME(projectionDigest)
)
```

command fingerprint canonical key order：

```text
schemaVersion,sessionRef,stagingRef,stagingEnvelopeDigest,
localBaseDigest,logicalImportDigest,idempotencyKeyDigest
```

domain `prologue.sync-import-command-fingerprint.v1\0`。command ID domain `prologue.sync-import-command-id.v1\0` over owner + idempotency digest；importRef ID domain `prologue.sync-import-ref.v1\0` over logical digest；eventId domain `prologue.sync-import-event-id.v1\0` over logical digest；materializationId domain `prologue.sync-import-materialization-id.v1\0` over logical digest。

result receipt canonical keys：

```text
schemaVersion,importRef,sessionRef,datasetRef,sourceDeviceRef,
projectionResourceRef,projectionDigest,remoteRangeDigest,
localBaseDigest,eventId,eventCursor,eventDigest,importedAtMs,replayed
```

receipt digest domain `prologue.sync-import-receipt.v1\0`；`replayed`固定按logical result编码为false，API replay只在returned copy中标true且不进入durable digest。

## 5. Contract

> 下列是解除blocker所需的最小 source amendment target，不是current accepted export。unique owners可接受byte-equivalent更安全shape；接受前必须同步Plan/Contract/Behavior、本页与fixture，executor不得local alias/ambient declaration补猜。

### 5.1 Application input / output / recovery

```ts
export type SyncImportSha256 = `sha256:${string}`;

export interface ImportSyncedProjectionInputV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly stagingRef: SyncPullStagingRef;
  readonly idempotencyKey: string;
}

export interface SyncImportReceiptV1 {
  readonly schemaVersion: 1;
  readonly importRef: ExactRef<"sync-import">;
  readonly sessionRef: ExactRef<"session">;
  readonly datasetRef: ExactRef<"sync-dataset">;
  readonly sourceDeviceRef: ExactRef<"sync-device">;
  readonly projectionResourceRef: ExactRef<"result-resource">;
  readonly projectionDigest: SyncImportSha256;
  readonly remoteRangeDigest: SyncImportSha256;
  readonly localBaseDigest: SyncImportSha256;
  readonly eventId: CanonicalEventId;
  readonly eventCursor: EventCursor;
  readonly eventDigest: SyncImportSha256;
  readonly importedAtMs: number;
  readonly replayed: boolean;
  readonly receiptDigest: SyncImportSha256;
}

export type SyncImportInspectionV1 =
  | Readonly<{ readonly status: "not-found" }>
  | Readonly<{
      readonly status: "in-progress";
      readonly importRef: ExactRef<"sync-import">;
      readonly stage:
        | "prepared"
        | "materialization-dispatched"
        | "materialized"
        | "event-append-dispatched";
    }>
  | Readonly<{
      readonly status: "resumable";
      readonly importRef: ExactRef<"sync-import">;
      readonly next: "materialize" | "append-event";
    }>
  | Readonly<{
      readonly status: "committed";
      readonly receipt: SyncImportReceiptV1;
    }>
  | Readonly<{
      readonly status: "base-conflicted";
      readonly importRef: ExactRef<"sync-import">;
      readonly expectedBaseDigest: SyncImportSha256;
      readonly observedBaseDigest: SyncImportSha256;
    }>
  | Readonly<{
      readonly status: "reconciliation-required";
      readonly importRef: ExactRef<"sync-import">;
      readonly uncertainStep: "materialization" | "event-append";
    }>;
```

input exact own keys。`sessionRef` exact revision；`stagingRef`由 ITEM-26 source owner定义，caller不可构造 raw locator。idempotency key safe ASCII/UTF-8 `1..256` bytes，不存储/返回/log。

### 5.2 ITEM-26 staging observation target

```ts
export interface SyncImportStagingObservationV1 {
  readonly schemaVersion: 1;
  readonly stagingRef: SyncPullStagingRef;
  readonly datasetRef: ExactRef<"sync-dataset">;
  readonly targetSessionRef: ExactRef<"session">;
  readonly sourceDeviceRef: ExactRef<"sync-device">;
  readonly ownerNamespaceDigest: SyncImportSha256;
  readonly deviceAssertionDigest: SyncImportSha256;
  readonly adapterAttestationDigest: SyncImportSha256;
  readonly capabilityReceiptDigest: SyncImportSha256;
  readonly verificationReceiptRef:
    ExactRef<"sync-staging-verification">;
  readonly verificationReceiptDigest: SyncImportSha256;
  readonly remoteBaseRevision: number;
  readonly remoteRangeDigest: SyncImportSha256;
  readonly expectedLocalBaseDigest: SyncImportSha256;
  readonly projectionSchema: "prologue.sync-projection@1";
  readonly projectionClass: "redacted" | "encrypted";
  readonly projectionDigest: SyncImportSha256;
  readonly projectionByteLength: number;
  readonly projectionFactCount: number;
  readonly conflictState: "none";
  readonly observedAtMs: number;
  readonly expiresAtMs: number;
  readonly envelopeDigest: SyncImportSha256;
}

export interface SyncImportLocalBaseReceiptV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly streamRef: ExactRef<"event-stream">;
  readonly journalGeneration: number;
  readonly tailSequence: string | null;
  readonly tailEventDigest: SyncImportSha256 | null;
  readonly baseDigest: SyncImportSha256;
}
```

exact bounds：

- remoteBaseRevision integer `0..2147483647`；
- projection bytes `1..67108864`；
- facts `1..4096`；
- times safe integer且 `observedAtMs <= expiresAtMs`；
- empty local stream要求tail sequence/digest均null；nonempty要求positive decimal sequence、digest present；
- envelope owner/session/staging exact match Runtime/input；
- attestation/device/verification receipt必须source Port重新验证，不接受bare `verified:true`；
- unresolved conflict/gap/rebootstrap/device revoke不得产出 `conflictState:"none"` observation。

### 5.3 local landing types

```ts
export interface SyncImportMaterializationReceiptV1 {
  readonly schemaVersion: 1;
  readonly materializationRef:
    ExactRef<"sync-import-materialization">;
  readonly importRef: ExactRef<"sync-import">;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly projectionDigest: SyncImportSha256;
  readonly byteLength: number;
  readonly contentAddressDigest: SyncImportSha256;
  readonly replayed: boolean;
  readonly orphanCandidate: true;
  readonly receiptDigest: SyncImportSha256;
}

export interface SyncProjectionImportedEventPayloadV1 {
  readonly importRef: ExactRef<"sync-import">;
  readonly datasetRef: ExactRef<"sync-dataset">;
  readonly sourceDeviceRef: ExactRef<"sync-device">;
  readonly projectionResourceRef: ExactRef<"result-resource">;
  readonly projectionDigest: SyncImportSha256;
  readonly remoteRangeDigest: SyncImportSha256;
  readonly localBaseDigest: SyncImportSha256;
  readonly deviceAssertionDigest: SyncImportSha256;
  readonly adapterAttestationDigest: SyncImportSha256;
}
```

event kind exact `sync_projection_imported`、payload schema version1。payload encoded max2048 bytes，只有safe refs/digests；无staging ref、remote cursor、owner、title/body/path/token/conflict decisions。resource receipt必须是published完整content-addressed value；`orphanCandidate=true`仅表示event未commit前可由import recovery识别，不能由caller直接purge。

### 5.4 durable command schema

```ts
export type SyncImportStageV1 =
  | "prepared"
  | "materialization-dispatched"
  | "materialized"
  | "event-append-dispatched"
  | "committed"
  | "base-conflicted";

export interface SyncImportCommandRecordV1 {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: SyncImportSha256;
  readonly logicalImportDigest: SyncImportSha256;
  readonly idempotencyKeyDigest: SyncImportSha256;
  readonly importRef: ExactRef<"sync-import">;
  readonly ownerNamespaceDigest: SyncImportSha256;
  readonly sessionRef: ExactRef<"session">;
  readonly stagingRef: SyncPullStagingRef;
  readonly staging: SyncImportStagingObservationV1;
  readonly localBase: SyncImportLocalBaseReceiptV1;
  readonly acceptedClock: Readonly<{
    readonly wallTimeMs: number;
    readonly monotonicMs: number;
    readonly epoch: string;
  }>;
  readonly stage: SyncImportStageV1;
  readonly materializationId: string | null;
  readonly materializationFingerprint: SyncImportSha256 | null;
  readonly materializationReceipt:
    SyncImportMaterializationReceiptV1 | null;
  readonly eventIntent: CanonicalEventIntentV1 | null;
  readonly eventIntentFingerprint: SyncImportSha256 | null;
  readonly eventReceipt: CanonicalEventReceipt | null;
  readonly observedConflictBaseDigest: SyncImportSha256 | null;
  readonly resultReceipt: SyncImportReceiptV1 | null;
}

export interface SyncImportCommandEnvelopeV1 {
  readonly revision: number;
  readonly valueDigest: SyncImportSha256;
  readonly record: SyncImportCommandRecordV1;
}
```

presence exact：

- prepared：所有nullable fields null；
- materialization-dispatched：ID/fingerprint present，其余null；
- materialized：materialization receipt present，event/result/conflict null；
- event-append-dispatched：event intent/fingerprint present，event/result/conflict null；
- committed：event/result present，conflict null；
- base-conflicted：materialization present、observed conflict digest present、event receipt/result null。

revision integer1..2147483647、每edge +1。record/envelope fresh frozen。codec/preimage/claim rowsfull-retained；raw idempotency key、projection body、remote cursor、path/token不持久化。

### 5.5 Domain API / event payload registry

```ts
export type SyncImportDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{
      readonly status: "error";
      readonly code:
        | "SYNC_IMPORT_INVALID"
        | "SYNC_IMPORT_OWNER_MISMATCH"
        | "SYNC_IMPORT_SCHEMA_UNSUPPORTED"
        | "SYNC_IMPORT_DIGEST_INVALID"
        | "SYNC_IMPORT_BASE_CONFLICT";
    }>;

export function validateSyncImportStagingObservation(
  input: unknown,
): SyncImportDomainResult<SyncImportStagingObservationV1>;

export function deriveSyncImportPreparedRecord(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  command: ImportSyncedProjectionInputV1;
  staging: SyncImportStagingObservationV1;
  localBase: SyncImportLocalBaseReceiptV1;
  acceptedClock: ClockReading;
}>): SyncImportDomainResult<SyncImportCommandRecordV1>;

export function proposeSyncImportAdvance(input: Readonly<{
  current: SyncImportCommandEnvelopeV1;
  targetStage: SyncImportStageV1;
  materializationReceipt?: SyncImportMaterializationReceiptV1;
  eventIntent?: CanonicalEventIntentV1;
  eventReceipt?: CanonicalEventReceipt;
  observedConflictBaseDigest?: SyncImportSha256;
}>): SyncImportDomainResult<SyncImportCommandRecordV1>;

export function projectSyncImportReceipt(
  command: SyncImportCommandEnvelopeV1,
  replayed: boolean,
): SyncImportDomainResult<SyncImportReceiptV1>;
```

functions pure/sync/non-throwing、fresh recursively frozen；无I/O/Clock/Port/Store/Host。payload descriptor由ACT-015拥有fields/meaning，registration/encoding/sequence仍归ACT-005 registry。unknown schema不可用 `source_event_unknown`绕过。

### 5.6 Application service

```ts
export interface SyncedProjectionImportService {
  importProjection(
    input: ImportSyncedProjectionInputV1,
  ): Promise<SyncImportReceiptV1>;

  inspect(input: Readonly<{
    idempotencyKey: string;
  }>): Promise<SyncImportInspectionV1>;

  reconcile(input: Readonly<{
    idempotencyKey: string;
  }>): Promise<SyncImportInspectionV1>;
}

export function createSyncedProjectionImportService(input: Readonly<{
  identity: RuntimeIdentity;
  staging: SyncImportStagingSourcePort;
  commands: SyncImportCommandPort;
  materializer: SyncImportProjectionMaterializerPort;
  events: SyncImportEventPort;
  clock: SyncImportClockPort;
}>): SyncedProjectionImportService;
```

`inspect`只读command，staging/materializer/event/Clock/network0。`reconcile`仅对 dispatched stage调用相应inspect Port并可用已committed receipt推进command；不得调用materialize/append/pull。`importProjection`是唯一dispatch path，且existing dispatched stage也必须inspect后才决定resumable。

### 5.7 exact Ports

```ts
export interface SyncImportStagingSourcePort {
  inspect(input: Readonly<{
    stagingRef: SyncPullStagingRef;
  }>): Promise<SyncImportStagingObservationV1>;
}

export type SyncImportReserveResultV1 =
  | Readonly<{
      readonly kind: "reserved" | "same-command";
      readonly command: SyncImportCommandEnvelopeV1;
    }>
  | Readonly<{
      readonly kind: "logical-conflict";
      readonly existingImportRef: ExactRef<"sync-import">;
    }>;

export interface SyncImportCommandPort {
  get(input: Readonly<{
    idempotencyKeyDigest: SyncImportSha256;
  }>): Promise<SyncImportCommandEnvelopeV1 | null>;
  reserve(input: Readonly<{
    command: SyncImportCommandRecordV1;
  }>): Promise<SyncImportReserveResultV1>;
  advance(input: Readonly<{
    current: SyncImportCommandEnvelopeV1;
    next: SyncImportCommandRecordV1;
  }>): Promise<SyncImportCommandEnvelopeV1>;
}

export interface SyncImportProjectionMaterializerPort {
  materialize(input: Readonly<{
    stagingRef: SyncPullStagingRef;
    materializationRef: ExactRef<"sync-import-materialization">;
    importRef: ExactRef<"sync-import">;
    projectionDigest: SyncImportSha256;
    byteLength: number;
  }>): Promise<SyncImportMaterializationReceiptV1>;
  inspect(input: Readonly<{
    materializationRef: ExactRef<"sync-import-materialization">;
    projectionDigest: SyncImportSha256;
  }>): Promise<
    | Readonly<{ readonly status: "absent" }>
    | Readonly<{
        readonly status: "committed";
        readonly receipt: SyncImportMaterializationReceiptV1;
      }>
    | Readonly<{ readonly status: "reconciliation-required" }>
  >;
}

export interface SyncImportEventPort {
  captureBase(input: Readonly<{
    sessionRef: ExactRef<"session">;
  }>): Promise<SyncImportLocalBaseReceiptV1>;
  appendAtBase(input: Readonly<{
    expectedBase: SyncImportLocalBaseReceiptV1;
    intent: CanonicalEventIntentV1;
  }>): Promise<CanonicalEventReceipt>;
  inspectAppend(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: SyncImportSha256;
  }>): Promise<
    | Readonly<{ readonly status: "absent" }>
    | Readonly<{
        readonly status: "committed";
        readonly receipt: CanonicalEventReceipt;
      }>
    | Readonly<{
        readonly status: "base-conflicted";
        readonly observedBaseDigest: SyncImportSha256;
      }>
    | Readonly<{ readonly status: "reconciliation-required" }>
  >;
}

export interface SyncImportClockPort {
  sampleClock(): Promise<ClockReading>;
}
```

method counts exact `1/3/2/3/1`。Port input/output closed；无generic query/callback/transaction handle/owner/path/bytes/SQL/remote credential/network client。`commands.reserve`必须原子enforce idempotencyKeyDigest和logicalImportDigest双unique；`events.appendAtBase`在同stream lease内验证base再分配sequence。

### 5.8 stable errors

```ts
export type SyncImportErrorCodeV1 =
  | "SYNC_IMPORT_UNAVAILABLE"
  | "SYNC_IMPORT_INVALID"
  | "SYNC_IMPORT_OWNER_MISMATCH"
  | "SYNC_IMPORT_SCHEMA_UNSUPPORTED"
  | "SYNC_IMPORT_DIGEST_INVALID"
  | "SYNC_IMPORT_STAGING_EXPIRED"
  | "SYNC_IMPORT_DEVICE_REVOKED"
  | "SYNC_IMPORT_CONFLICT_UNRESOLVED"
  | "SYNC_IMPORT_BASE_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "SYNC_IMPORT_RECONCILIATION_REQUIRED"
  | "STORAGE_CORRUPT";

export interface SyncImportErrorV1 extends Error {
  readonly code: SyncImportErrorCodeV1;
  readonly operation:
    | "import"
    | "inspect"
    | "reconcile";
  readonly retry:
    | "never"
    | "same_command"
    | "after_source_recovery"
    | "after_reconcile";
  readonly recovery:
    | "fix_input"
    | "repull"
    | "resolve_conflict"
    | "refresh_base"
    | "restore_capability"
    | "inspect_receipt"
    | "repair_storage";
  readonly importRef?: ExactRef<"sync-import">;
  readonly sessionRef?: ExactRef<"session">;
  readonly currentBaseDigest?: SyncImportSha256;
  readonly causeRef?: string;
}
```

error由source/central factory创建；Application不建open code/string wrapper。safe optional fields只如上。owner mismatch/missing/foreign同形；无staging locator、dataset/device existence detail、cursor/body/path/token/key/attestation receipt/raw cause/stack/SQL。

### 5.9 Contract 六要素

| surface | input | output | stable errors | Mock / consumer | version |
|---|---|---|---|---|---|
| import | exact Session/staging/key | immutable import receipt | closed sync-import + source safe | synthetic staging/materializer/event fake；ITEM-26 | import schema1 |
| inspect/reconcile | raw key→owner digest | bounded stage/receipt/uncertainty | not-found/corrupt/reconcile | crash schedule fake；startup/operator | recovery schema1 |
| staging Port | opaque ref only | verified bounded observation | unavailable/owner/schema/digest/device | ITEM-26 test-only fake | staging observation1 |
| command Port | digests/closed record CAS | envelope/reserve result | idem/conflict/storage | Memory/native transaction fake | command codec1 |
| materializer | staging ref + expected digest/cap | resource receipt/status | unavailable/digest/reconcile | Host-direct fake | materialization1 |
| event Port | verified base + intent | canonical receipt/status | base/event/reconcile | accepted journal fake | follows event envelope1 |

Breaking：stage/presence、preimage/domain、Port method、payload fields、base/claim semantics、error/receipt/schema变化。Additive projection schema需新 version/registry entry；不能silent accept unknown fields。

## 6. 行为与边界

### 6.1 capability / error precedence

同一次调用只返回下表最先命中的错误；命中后右侧及所有 effect call 均为0。source 抛出的 open exception 只能由 central error owner 映射到表内 closed code，不能把 message、stack 或 raw cause 透出：

| 顺序 | 条件 | exact outcome / calls |
|---:|---|---|
| 1 | P2 import capability 未安装、Runtime 非 ready/detached/shutdown/stale | `SYNC_IMPORT_UNAVAILABLE`；input getter、全部 Port 与 network=0 |
| 2 | input own keys/ref/key length/encoding 非法 | `SYNC_IMPORT_INVALID`；command/staging/base/effect=0 |
| 3 | existing key record digest、stage presence 或 codec corrupt | `STORAGE_CORRUPT`；staging/base/effect=0 |
| 4 | existing key same command / changed command | exact replay-resume / `IDEMPOTENCY_CONFLICT`；staging/base/Clock=0 |
| 5 | staging missing、foreign owner/session/dataset 或 existence masked | 同形 `SYNC_IMPORT_OWNER_MISMATCH`；下一 Port=0 |
| 6 | device revoked、attestation invalid/expired、unresolved conflict/gap/rebootstrap | `SYNC_IMPORT_DEVICE_REVOKED` 或 `SYNC_IMPORT_CONFLICT_UNRESOLVED`；Clock/base/write=0 |
| 7 | staging schema/caps/closed descriptor/envelope/projection digest invalid | schema→`SYNC_IMPORT_SCHEMA_UNSUPPORTED`；其余→`SYNC_IMPORT_DIGEST_INVALID`；base/write=0 |
| 8 | accepted Clock 证明 staging 已过期 | `SYNC_IMPORT_STAGING_EXPIRED`；base/write=0 |
| 9 | captured local base 与 staging expected base 不等 | `SYNC_IMPORT_BASE_CONFLICT`；reserve/materialize/append=0 |
| 10 | idempotency 或 logical unique claim 输掉 | same command读取winner；changed/logical duplicate→`IDEMPOTENCY_CONFLICT`；effect=0 |
| 11 | materialization dispatched 后结果未知 | `SYNC_IMPORT_RECONCILIATION_REQUIRED`；append=0；只允许inspect |
| 12 | conditional append base drift | terminal `SYNC_IMPORT_BASE_CONFLICT`；第二append=0；resource留orphan candidate |
| 13 | append dispatched 后结果未知 | `SYNC_IMPORT_RECONCILIATION_REQUIRED`；第二append=0；只允许inspect |
| 14 | 全部 receipt/postimage 匹配 | commit同一command并返回 frozen receipt |

对步骤5的 missing 与 foreign observation不得通过不同status、latency、call count或context泄漏存在性。步骤6中 source 无法区分 revoke 与验证资料损坏时必须返回更保守的 `SYNC_IMPORT_OWNER_MISMATCH`/unavailable source error，不得猜 `verified`。

### 6.2 descriptor、caps 与 validation 边界

- 所有 public/internal input、Port input/output、command、receipt、fixture record 均校验 exact own enumerable string keys；symbol、accessor、prototype pollution、extra/duplicate key拒绝；
- ref 只接受 source-owned exact parser产生的 canonical value，不从 string split、`as` cast或 caller object重建；
- SHA-256 exact `sha256:` + 64 lowercase hex；decimal sequence禁止符号、前导零、指数、number coercion；
- projection byte cap `1..67108864`、fact cap `1..4096`、payload encoded cap `2048`、idempotency key `1..256` UTF-8 bytes；先检查声明cap，再调用任何正文能力；
- staging observation及每个 receipt均独立重算 canonical digest；expected与observed不一致即fail closed；
- command envelope revision每edge恰好+1，old fact byte-identical；skip/backward/reopen/fact rewrite/cross-import ref均 `STORAGE_CORRUPT`；
- `importedAtMs`只来自首次accepted Clock reading，event/resource/native time不覆盖；inspect/reconcile/replay不采Clock；
- body、raw staging locator、remote cursor、secret、path与Host handle均不进入 Domain/Application、event、error、log或fixture。

### 6.3 cancel / timeout

V1 local import input没有 `AbortSignal`、deadline或timeout field，service不创建timer。理由是dispatch前无必要异步cancel，dispatch后任意中断都必须走durable fence而不能把“caller不再等待”解释为“effect未发生”。

| window | caller cancel / local timeout |
|---|---|
| capability/input/preflight前 | caller可不发起调用；Port/write0 |
| staging/base/Clock read中 | source safe error；reserve/effect0；service不retry |
| command reserved、effect尚未fence | command可inspect；explicit same command继续 |
| materialization或append已fence/dispatch | 返回/映射 reconciliation required；只inspect exact identity |
| committed后response loss | same key返回original receipt + `replayed=true` |

network timeout属于 ITEM-26 pull，不得穿透到ACT-015；ACT-015 offline path network calls恒为0。

### 6.4 concurrency / linearization

| race | linearization / invariant |
|---|---|
| same key + same command | command dual-unique transaction一个winner；其他读取同record；materialize/append各至多1 |
| same key + changed command | `IDEMPOTENCY_CONFLICT`；staging/base/effect0 |
| different key + same logical projection | logical unique claim一个winner；loser不建第二command/event/resource |
| different projections + same captured base | conditional append under event-stream lease最多一个commit；其余terminal base conflict |
| same projection + restart | deterministic import/materialization/event identities；只inspect原identity |
| command advance CAS race | winner revision+1；loserreload exact envelope并按stage处理；不last-writer-wins |
| staging revoke/expiry与reserve race | reserve前revalidate；reserve后不联网，按durable local stage/receipt恢复 |
| resource materialization与GC | ACT-008须识别active import fence；event commit前不可清除active resource |
| append commit与staging cleanup | local event receipt独立决定commit；cleanup失败不改receipt |
| two Runtime owners | owner namespace进入全部claims/preimages；foreign observation同形拒绝 |

FIFO只适用于 ACT-005 event-stream lease内 sequence分配；ACT-015不建第二queue。command Port只提供CAS/unique transaction，不承诺跨Session全局FIFO。

### 6.5 crash / response-loss / restart

1. 每次restart先读command envelope并验证digest/stage/presence，再调用任何source/effect；
2. `materialization-dispatched`只 `materializer.inspect`：committed推进，absent返回resumable，unknown保持reconciliation；
3. `event-append-dispatched`只 `events.inspectAppend`：committed推进，base-conflicted转terminal，absent返回resumable，unknown保持reconciliation；
4. inspect为absent不等于可在同一次reconcile自动dispatch；只有explicit `importProjection` same command可从resumable继续；
5. command advance response loss先reload；若fact已present且byte-equal视为成功，missing才以original preimage CAS，conflict重新分类；
6. canonical event已commit而command未commit，event inspect receipt是唯一postimage；不得扫描payload、按latest sequence猜或追加replacement；
7. materialized resource无event时只是bounded orphan candidate；不得在failure path同步purge，也不得把resource receipt当import成功；
8. committed command/result事实不可rollback/reopen；repair只能由source owner修复corrupt store，Application不重签digest。

### 6.6 security / privacy / logging

- JS只看bounded manifest/ref/digest/byte count；projection bytes从 ITEM-26 staging authority Host-direct进入ACT-007/011 materializer；
- staging Port无network client、credential、path、file handle、repository、journal或resource store；materializer Port无owner/sequence/transaction handle；
- event payload与error只含第5节safe refs/digests；禁止title、body、prompt、tool input/output、remote cursor、conflict body、account/device label、absolute path或raw cause；
- raw idempotency key只在调用栈内做domain-separated digest，不持久化、不log、不回传；
- owner mismatch/missing/foreign同形；resource/session/device/dataset existence不通过error context泄漏；
- conformance fake标记 `test-only` / `unavailable_for_production`，不得提供security/durability/attestation为real的声明；
- static deny包括 `fetch`/WebSocket/http/fs/path/env/process credentials/timer/random/global registry/dynamic import/deep import；
- logs若存在只允许code、operation、safe refs/digests和stage，不允许完整command/staging observation序列化。

### 6.7 unavailable / offline / priority

- 无ITEM-26 module时P2 import整体unavailable，P0/P1 Runtime、Session、event、resource与package activation不受影响；
- offline local history/replay/export不装配ACT-015 adapter且network=0；
- ITEM-26 pull已完成后网络断开，只要staging authority仍能local inspect且未过期，ACT-015可离线完成local import；否则structured unavailable，不偷偷repull；
- no V1 public export、no Runtime automatic startup import、no background retry、no product UI DTO；
- ITEM-30、App或migration consumer只能读committed receipt/event/resource，不得获得staging/materializer/event/command Port。

## 7. 验收

### 7.1 `FX-ITEM-04-012` closed fixture header

```ts
export interface SyncImportFixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-012";
  readonly caseCounts: Readonly<{
    readonly descriptorEnvelope: 32;
    readonly preimage: 24;
    readonly validationBase: 32;
    readonly importState: 40;
    readonly recovery: 24;
    readonly concurrency: 24;
    readonly securityOffline: 16;
  }>;
  readonly localCaseTotal: 192;
  readonly mutationCount: 18;
  readonly projectionSchema: "prologue.sync-projection@1";
  readonly importSchemaVersion: 1;
}
```

### 7.2 fixture root / case schema

```ts
export type SyncImportFixtureCategoryV1 =
  | "descriptorEnvelope"
  | "preimage"
  | "validationBase"
  | "importState"
  | "recovery"
  | "concurrency"
  | "securityOffline";

export interface SyncImportFixtureCaseV1 {
  readonly recordType: "case";
  readonly schemaVersion: 1;
  readonly caseId: string;
  readonly category: SyncImportFixtureCategoryV1;
  readonly inputRef: string;
  readonly stagingRef: string;
  readonly localBaseRef: string;
  readonly scheduleRef: string;
  readonly expected:
    | Readonly<{
        readonly kind: "receipt";
        readonly receiptRef: string;
        readonly terminalStage: "committed";
      }>
    | Readonly<{
        readonly kind: "inspection";
        readonly status:
          | "not-found"
          | "in-progress"
          | "resumable"
          | "base-conflicted"
          | "reconciliation-required";
      }>
    | Readonly<{
        readonly kind: "error";
        readonly code: SyncImportErrorCodeV1;
      }>
    | Readonly<{
        readonly kind: "preimage";
        readonly canonicalHex: string;
        readonly expectedDigest: SyncImportSha256;
      }>;
  readonly expectedCalls: Readonly<{
    readonly stagingInspect: number;
    readonly commandGet: number;
    readonly commandReserve: number;
    readonly commandAdvance: number;
    readonly captureBase: number;
    readonly materialize: number;
    readonly inspectMaterialization: number;
    readonly appendAtBase: number;
    readonly inspectAppend: number;
    readonly clock: number;
    readonly network: 0;
  }>;
}

export interface SyncImportFixtureV1 {
  readonly header: SyncImportFixtureHeaderV1;
  readonly sourcePinSets: readonly Readonly<{
    readonly pinSetId: string;
    readonly entries: readonly Readonly<{
      readonly path: string;
      readonly sha256: `sha256:${string}`;
      readonly accepted: true;
    }>[];
  }>[];
  readonly cases: readonly SyncImportFixtureCaseV1[];
}
```

root own keys exact `header,sourcePinSets,cases`。case own keys exact上述字段；refs只指向test内hand-authored closed literal table，不含remote/user正文。case ID ASCII ascending/unique；canonicalHex必须偶数lowercase hex。source pin path必须repo-relative、无`..`/absolute path，digest exact64 lowercase hex且`accepted:true`。

### 7.3 exact case matrix

| category | count | 必须覆盖 |
|---|---:|---|
| `descriptorEnvelope` | 32 | factory Port descriptor、input keys/ref/key、staging closed schema/caps、owner/session/device/attestation/conflict/expiry |
| `preimage` | 24 | FRAME边界、empty/nonempty base、idempotency/logical/command/import/event/materialization/result domains与literal SHA-256 |
| `validationBase` | 32 | schema/digest/cap/Clock、owner masking、base exact/mismatch/generation/tail、validation write0与error precedence |
| `importState` | 40 | six stages、presence、合法edge、reserve dual unique、materialize→append→commit、same-key replay与corrupt rows |
| `recovery` | 24 | two dispatch fences各before/after/unknown/absent/committed、advance response-loss、restart、orphan与cleanup failure |
| `concurrency` | 24 | same/different key、same logical、two base racers、CAS loser reload、GC fence、two owners、append FIFO |
| `securityOffline` | 16 | body/path/token/cursor/error/log deny、network0、P2 unavailable、fake honesty、V1 unreachable与P0/P1 isolation |

local恰好192，不用parameter loop、source predecessor row或duplicate alias虚增。每case至少一个exact output/error和完整call counters；所有 invalid/pre-reserve cases必须assert command reserve/materialize/append=0。

### 7.4 independent oracle / mutation score

测试不得import candidate preimage helper、error list、stage transition table、fixture expected builder、payload registry或ID derivation函数来生成expected。oracle必须同时使用：

1. hand-authored canonical encoder + Node crypto从literal hex复算所有preimage/digest；
2. independent closed descriptor/ref/decimal/digest validator，不调用Domain candidate validator；
3. fake command Port以真实dual-unique + revision CAS语义实现，不以Application结果自证；
4. fake materializer/event Port能“postimage committed但response丢失”，inspect从独立postimage table返回；
5. event fake在同lease内重验base并独立分配sequence，remote sequence永不进入；
6. immutable fixture literals + mutation前后call-counter delta；
7. accepted ACT-005/007/008/011与ITEM-26 sync suites原样运行，ACT-015 test不能替source自验；
8. static AST/import scan验证five-file scope、no public export、no network/fs/env/path/body/secret/second owner；
9. restart通过fresh service + same durable fake state，不能复用closure cache；
10. recursively frozen/alias mutation、error safe context与owner-existence masking检查。

18 mutants逐个kill：

1. bypass owner/session binding；
2. accept unresolved conflict/rebootstrap；
3. ignore envelope/projection/receipt digest；
4. accept byte/fact/payload cap overflow；
5. skip accepted Clock expiry；
6. base drift时refresh/rebase到latest；
7. copy remote sequence/eventId；
8. put projection body/cursor/path in event/error/log；
9. read projection bytes into JS；
10. materialize前不持久化dispatch fence；
11. unknown materialization时重新materialize；
12. append前不持久化event fence；
13. unknown append时blind append；
14. append不在stream lease内重验base；
15. same key changed command仍返回old receipt；
16. different key same logical projection写第二event；
17. CAS advance重写old fact或skip stage；
18. production/public/deep import暴露test fake或第二repository owner。

score必须 `18/18`；snapshot update、candidate-generated expected、unused mutant、string-only success或`expect.anything()`不算kill。

### 7.5 unique write allowlist / denylist

Plan接受 `BLOCK-04-015-22/23` 后，execution唯一allowlist恰好五个文件：

1. `packages/sdk/src/session/domain/sync-import.ts`
2. `packages/sdk/src/session/application/import-synced-projection.ts`
3. `packages/sdk/src/session/ports/sync-import.ts`
4. `packages/sdk/test/fixtures/item-04/sync-import-v1.json`
5. `packages/sdk/test/item-04/sync-import.test.ts`

current Plan仅列2/5，fixture stable table列4但Action output未绑定，且漏1/3；因此目前产品、fixture与test write allowlist均为空。

exact deny：

- ACT-005/007/008/011及其Domain/Application/Port/store/native/fixture/test；
- ITEM-26所有source/fake/fixture/test/ADR；
- Session core/repository/metadata/directory/replay/public-014-A/B/testing/Runtime/composition/lifecycle；
- package/root/session/testing entrypoint、API Report、dist/generated、package/lock/tsconfig；
- Rust/Cargo/Tauri/ACL/Host、ITEM-30 migration/compat、产品UI/DTO；
- other Item/WO/plan/contract/behavior（本轮只允许本WO与README必要投影）；
- 额外结果、dump、archive目录。

source/static deny：`export *`、default/namespace/dynamic import、deep consumer import、module augmentation/prototype/global registry、repository/Store/Host/SyncPort/network client/owner/path/bytes/secret/raw cursor、open `Record<string, unknown>`、`any`/double cast、env/fs/path/http/WebSocket/fetch/clock/random/timer、Adeptify/Nexus/UI/compat alias。

### 7.6 acceptance matrix

| class | exact acceptance |
|---|---|
| positive | verified staging→one resource→one local event→committed receipt；same-key replay；offline local completion |
| negative | invalid/owner/schema/digest/expired/revoked/conflict/base/idem/storage errors与exact zero-call suffix |
| boundary | exact keys；1/64MiB；1/4096 facts；1/256 key bytes；2048 payload；empty/nonempty base；revision max |
| state | six stages、five legal forward edges + one base-conflict edge、presence/digest/fact monotonicity |
| concurrency | dual unique、same logical、base racers、CAS reload、GC fence、two owners |
| cancel/timeout | no signal/deadline/timer；preinvoke0；post-dispatch inspect-only |
| recovery | both fences absent/committed/unknown；advance response loss；restart；orphan；cleanup failure |
| security | no JS bytes/path/token/cursor/body/raw cause；owner masking；network0；fake honest；V1 unreachable |
| priority | P2 unavailable不影响P0/P1；no startup/background import；ITEM-30 read-only consumer |
| mutation | 18 named mutants全部kill |

### 7.7 Definition of Done

- [ ] 38 blockers全部由唯一owner accepted，source pins重算无漂移；
- [ ] ACT-005/007/008/011及ITEM-26 ACT-001/009 source/fixtures/tests accepted；
- [ ] staging observation、local base conditional append/inspect、Host-direct materializer/inspect、dual-unique command transaction accepted；
- [ ] ITEM-04 Plan/Contract/Behavior上收第4～6节exact API/state/preimages/error/recovery与five-file allowlist；
- [ ] only five allowlist files changed；public/Runtime/package/Rust/upstream source zero diff；
- [ ] one projection materializes exactly one content-addressed resource and one deterministic local event；remote sequence/eventId copy0；
- [ ] validation/pre-reserve failure local write0；unknown materialize/append blind retry0；
- [ ] command stage/presence/revision/fact monotonicity和two unique claims真实transaction验证；
- [ ] base conditional append在event lease内重验；resource-first/orphan/cleanup边界验证；
- [ ] fixture exact192 cases、source pin literals、18/18 mutants；
- [ ] 第7.8节12个direct argv全部exit0，无skip/todo/only/snapshot update；
- [ ] Rust gate N/A 边界未被ACT-015实现越过；native predecessor真实gate已accepted；
- [ ] no public export/production fake/second owner/network/body/path/secret；
- [ ] unresolved exact为空后才可handoff。

### 7.8 direct zero-drift validation argv

以下只在38个blocker关闭、five-file allowlist生效、source predecessor accepted后执行。cwd固定repository root `.`；argv逐元素直传，无shell/glob/package-script alias；timeout必须终止process tree，expected exit为0。

Focused sync import：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/sync-import.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
```

Accepted local event/resource/native-facing source suites：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
```

Accepted ITEM-26 SyncPort/staging fake：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-26/sync.test.ts"],"timeoutMs":300000,"expectedExitCode":0}
```

ES2024 / NodeNext strict TypeScript：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/sync-import.ts","packages/sdk/src/session/application/import-synced-projection.ts","packages/sdk/src/session/ports/sync-import.ts","packages/sdk/test/item-04/sync-import.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

Fixture schema/count/order/digest：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import crypto from'node:crypto';const p='packages/sdk/test/fixtures/item-04/sync-import-v1.json',x=JSON.parse(fs.readFileSync(p,'utf8'));if(JSON.stringify(Object.keys(x))!==JSON.stringify(['header','sourcePinSets','cases']))throw new Error('ROOT_KEYS');const h=x.header,c={descriptorEnvelope:32,preimage:24,validationBase:32,importState:40,recovery:24,concurrency:24,securityOffline:16};if(h.recordType!=='header'||h.schemaVersion!==1||h.fixtureId!=='FX-ITEM-04-012'||JSON.stringify(h.caseCounts)!==JSON.stringify(c)||h.localCaseTotal!==192||h.mutationCount!==18||h.projectionSchema!=='prologue.sync-projection@1'||h.importSchemaVersion!==1)throw new Error('HEADER');if(!Array.isArray(x.cases)||x.cases.length!==192)throw new Error('COUNT');const ids=x.cases.map(v=>v.caseId);if(new Set(ids).size!==192||ids.some((v,i)=>i>0&&v<=ids[i-1]))throw new Error('ORDER');for(const[k,n]of Object.entries(c))if(x.cases.filter(v=>v.category===k).length!==n)throw new Error('CATEGORY_'+k);for(const v of x.cases.filter(v=>v.expected?.kind==='preimage')){if(!/^([0-9a-f]{2})+$/.test(v.expected.canonicalHex))throw new Error('HEX:'+v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.expected.canonicalHex,'hex')).digest('hex');if(d!==v.expected.expectedDigest)throw new Error('DIGEST:'+v.caseId)}if(!Array.isArray(x.sourcePinSets)||x.sourcePinSets.some(s=>!Array.isArray(s.entries)||s.entries.some(e=>e.accepted!==true||typeof e.path!=='string'||e.path.startsWith('/')||e.path.includes('..')||!/^sha256:[0-9a-f]{64}$/.test(e.sha256))))throw new Error('PINS');"],"timeoutMs":30000,"expectedExitCode":0}
```

Source/public/offline/security static gate：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const ps=['packages/sdk/src/session/domain/sync-import.ts','packages/sdk/src/session/application/import-synced-projection.ts','packages/sdk/src/session/ports/sync-import.ts'],ss=ps.map(p=>fs.readFileSync(p,'utf8')).join('\n');for(const q of ['export *','export default','declare module','globalThis','Repository','SyncPort','node:fs','node:path','process.env','fetch(','WebSocket','setTimeout','Math.random','projectionBody','rawCursor','absolutePath','@adeptify/','Nexus'])if(ss.includes(q))throw new Error('DENY:'+q);for(const p of ['packages/sdk/src/index.ts','packages/sdk/src/session/public.ts','packages/sdk/src/session/public-p1.ts'])if(fs.existsSync(p)&&fs.readFileSync(p,'utf8').includes('importSyncedProjection'))throw new Error('PUBLIC:'+p);"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact five-file product allowlist：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/session/domain/sync-import.ts','packages/sdk/src/session/application/import-synced-projection.ts','packages/sdk/src/session/ports/sync-import.ts','packages/sdk/test/fixtures/item-04/sync-import-v1.json','packages/sdk/test/item-04/sync-import.test.ts'].sort();const r=spawnSync('git',['diff','--name-only','--','packages/sdk'],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(/\\r?\\n/u).filter(Boolean).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

Architecture single-owner gate：

```json
{"cwd":".","argv":["node","scripts/check-architecture.mjs","--fixture","FX-ITEM-04-008"],"timeoutMs":30000,"expectedExitCode":0}
```

本文TypeScript snippets：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-015.md',ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'ts'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null||bs.length!==10)throw new Error('TS_BLOCKS:'+bs.length);for(const[i,s]of bs.entries()){const o=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true}),ds=(o.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(ds.length)throw new Error('TS_'+i+':'+ds.map(d=>d.code).join(','));}"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact argv JSON：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-015.md',ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'json'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null)throw new Error('UNCLOSED');const xs=bs.map(JSON.parse);if(xs.length!==12)throw new Error('ARGV_COUNT:'+xs.length);for(const[i,x]of xs.entries())if(x.cwd!=='.'||!Array.isArray(x.argv)||x.argv.length<2||!Number.isInteger(x.timeoutMs)||x.timeoutMs<=0||x.expectedExitCode!==0)throw new Error('ARGV_SCHEMA:'+i);"],"timeoutMs":30000,"expectedExitCode":0}
```

Documentation structure：

```json
{"cwd":".","argv":["node","scripts/check-docs.mjs"],"timeoutMs":30000,"expectedExitCode":0}
```

Scoped whitespace：

```json
{"cwd":".","argv":["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-015.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/domain/sync-import.ts","packages/sdk/src/session/application/import-synced-projection.ts","packages/sdk/src/session/ports/sync-import.ts","packages/sdk/test/fixtures/item-04/sync-import-v1.json","packages/sdk/test/item-04/sync-import.test.ts"],"timeoutMs":30000,"expectedExitCode":0}
```

本Action无Rust source/fixture/Cargo write，所以Rust gate为N/A。Host-direct materializer、native transaction与resource/event storage Rust gates必须已由ACT-011/对应source WO真实通过；若ACT-015 implementation需要新增或修改Rust，视为owner/scope gap并停工。

## 8. 失败与恢复

### 8.1 failure matrix

| failure / window | exact outcome | recovery owner |
|---|---|---|
| source pin/export/schema drift | precondition failure；本Action product write0 | corresponding source owner re-accept |
| P2 capability/adapter absent | `SYNC_IMPORT_UNAVAILABLE`；P0/P1正常 | ITEM-26/composition owner |
| malformed/foreign/corrupt staging | closed validation error；local write0 | ITEM-26 repull/repair；ACT-015不联网 |
| device revoke/attestation expiry/conflict | closed revoke/conflict/expired；local write0 | ITEM-26 re-attest/resolve/repull |
| local base mismatch before reserve | base conflict；write0 | caller repull against new base |
| dual-unique loser | replay winner或idem conflict；effect0 | caller use original command/status |
| command reserve/advance CAS response loss | reload exact envelope；no duplicate effect | command Port / ACT-015 |
| materialize postimage unknown | reconciliation required；append0 | materializer source inspect/repair |
| resource committed、command fact missing | inspect receipt then CAS advance | ACT-015 same command |
| base changes after resource commit | terminal base conflict；resource orphan | ACT-008 bounded cleanup；caller repull |
| event append postimage unknown | reconciliation required；second append0 | ACT-005 inspect/repair |
| event committed、command fact missing | inspect original event ID then commit command | ACT-015 same command |
| command committed、response lost | replay original receipt | ACT-015 same key |
| staging cleanup/release failure | committed receipt不变 | ITEM-26 TTL/cleanup |
| command/event/resource store corrupt | `STORAGE_CORRUPT`；下一effect0 | unique storage owner repair |
| public/package activation accidentally exposes P2 | architecture gate failure；activation0 | ITEM-01/package owner |

### 8.2 rollback boundary

canonical event append与published content-addressed resource不可由ACT-015回滚或重写。event已commit即local import committed；command只补录同一receipt。event未commit时resource可作为orphan candidate存在，清理由ACT-008在active fence关闭后完成，ACT-015不直接purge。

input/staging/base/claim失败发生在local business effect前，因此write0，无compensation。command prepared/dispatched facts是recovery truth，只能monotonic advance；不能delete/recreate来换identity。ITEM-26 staging cleanup、remote cursor/ack和local import commit相互独立，不做分布式rollback。

### 8.3 restart invariants

1. fresh process不依赖closure/cache，唯一入口是durable command get；
2. deterministic IDs和stored fingerprints跨restart byte-identical；
3. dispatched stage必须先inspect，unknown不得重发；
4. stored original base不可refresh；base drift只能terminal conflict；
5. committed event receipt优先于missing command response，不能用journal latest推断；
6. resource orphan不进入Session canonical history，直到event receiptcommit；
7. owner、schema、digest或stage corrupt时effect0；
8. P2 module失败、restart或detach不改变P0/P1 truth与availability。

### 8.4 handoff

accepted handoff只包含：

- 38个blocker关闭表与重算source pins；
- ITEM-26 staging、ACT-005 event、ACT-007/008/011 resource/native source acceptance refs；
- exact five-file diff；
- 192-case fixture、18 mutation和call-counter summary；
- 12个direct command结果；
- one resource/one event/one command receipt relation与no-public/no-network/single-owner review；
- unresolved exact `[]`。

不创建额外结果目录。任何 unresolved、source drift、second owner、remote sequence copy、blind retry、JS body/path、public export、Rust scope change或P0/P1依赖都拒绝handoff。

## 9. 开工顺序

### 9.1 exact unlock sequence

1. accepted ACT-005 canonical event writer/base capture/conditional append/inspect/payload registry；
2. accepted ACT-007/008 ResultResource materialize/ref/orphan fence/cleanup；
3. accepted ACT-011 Host-direct materializer、consistent base window与native transaction capabilities；
4. accepted ITEM-26 ACT-001 device/effect/attestation和ACT-009 exact SyncPort/staging schema/fake/tests；
5. ITEM-04/26接受 projection schema/caps/digest、owner/device/conflict/expiry与one-resource/one-event landing；
6. ITEM-04接受第5节 Application/Domain/Port/command/state/error/preimage以及第6节behavior；
7. storage owner接受dual-unique reserve + CAS transaction，event owner接受same-lease base recheck；
8. Plan登记five-file allowlist、`FX-ITEM-04-012` producer/192 cases/18 mutants与12个direct descriptors；
9. public/package/composition owner接受P2 unavailable/no V1 export/no P0/P1 prerequisite gates；
10. 重算全部pins，逐项关闭38 blockers；review后才可 `design=ready`；
11. 所有真实predecessor accepted且five-file scope生效后才可 `execution=ready`；
12. executor顺序：fixture literals → pure Domain → narrow Ports → Application → focused test；
13. 12个direct gates全部exit0、18/18 mutants、upstream/public/Rust zero diff；
14. reviewer复核single owner、preimages、base/claim linearization、recovery/security/priority后关闭Action。

### 9.2 current handoff

- `design=incomplete`；
- `execution=blocked`；
- product/fixture/test write allowlist当前为空；
- exact blockers=`38`；
- 当前唯一推进链：local event/resource/native source + ITEM-26 staging source → ITEM-04 exact import Contract/Behavior/Plan → implementation；
- executor不得用local alias/ambient declaration/Memory map/process lock/sequential dual claim/journal scan/latest rebase/second event ledger/public stub/test fake/extra Rust来伪造ready。
