# WO-ITEM-04-014-B 技术任务书

> 本页已完成 P1 public/TestKit source 审计。ACT-012-B、ACT-013、ACT-014-A、Runtime P0/P1 module acquisition 与 package source-binding 尚未形成 accepted fixed point；第 4～8 节给出供唯一 owner 上收的最小 target。全部 blocker 关闭前不授权任何产品或 fixture 写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前唯一 owner | ITEM-04 P1 public declaration/facade shape 与 P1 testing fragment；不拥有 P0、Runtime、metadata/replay source 或 package aggregation |
| canonical split | B 只新增 P1 四文件；`WO-ITEM-04-014-A` 及其 P0 baseline byte-identical |

## 0. 当前裁决、source pins 与 exact blockers

### 0.1 canonical 裁决

1. B 只消费 accepted ACT-012-B / CTR-ITEM-04-012 / BEH-ITEM-04-019 与 ACT-013 / CTR-ITEM-04-011 / BEH-ITEM-04-016；它不实现 metadata、directory cursor、event window、projection 或 replay iterator。
2. P1 是独立 additive projection，不是给 P0 `SessionOperationResourceP0RuntimeApiV1`、`SessionP0ApiV1` 或 error union做 declaration merge。P0 object、export set、method set、testing set与 baseline digest必须 byte-identical。
3. B 只拥有 `public-p1.ts` 的 explicit type-only surface、`testing/item-04-p1.ts` 的 single-composition TestKit fragment、自己的 fixture/test。业务 state、CAS、idempotency、cursor、preimage、recovery与 error factory仍归 source owner。
4. production P0/P1 publication、module lifecycle、capability gate、detach/shutdown/stale generation归 ITEM-02/01；B 不建 global registry、WeakMap、第二 Runtime、public service-injection factory或 prototype patch。
5. package `@prologue/sdk/session` / `@prologue/sdk/testing` aggregation、API Report、tarball和 clean consumer归 ITEM-01；四个 source files存在不等于 P1 已发布。
6. `S-09` metadata由本 P1 surface暴露；`S-10` privacy mode没有 accepted source，必须 exact absent。readonly replay只声明 CTR-011/BEH-016能力，不反向扩大 requirement owner。
7. public facade不包裹 source method。两属性必须分别 `Object.is` accepted `SessionMetadataApplicationService` 与 `SessionReadonlyReplayApplicationService`，outer object frozen。
8. B 不修改 A 四文件或重签 P0 expected。任一 P0 diff、digest drift、optional placeholder或 P1→P0 dependency都使本 Action fail。

### 0.2 current source pins

下表文件已完整审计；executor 开工前必须重算 SHA-256。任一 source name/path/export/version/digest变化都先回 Contract review：

| source | SHA-256 | current conclusion |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO 单文件、public boundary、无额外结果目录 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | `S-09` P1；`S-10` 未在本链闭合；public 六要素 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | App→public→Application→Port；Runtime root 与 TestKit parity |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-014 A/B 三文件 split，尚缺 B fixture |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | CTR-011/012 broad source；current mixed-priority candidates |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | BEH-016/019；P1 independent |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | Operation Domain incomplete |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | Operation Application incomplete |
| `WO-ITEM-04-005.md` | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | durable event writer/page incomplete |
| `WO-ITEM-04-006.md` | `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | live subscription incomplete |
| `WO-ITEM-04-007.md` | `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | ResultResource incomplete |
| `WO-ITEM-04-008.md` | `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` | retention/purge/GC incomplete |
| `WO-ITEM-04-009.md` | `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` | recovery/status incomplete |
| `WO-ITEM-04-010.md` | `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` | Memory composition incomplete |
| `WO-ITEM-04-011.md` | `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | native adapter incomplete |
| `WO-ITEM-04-012-A.md` | `1936b7141a6b536f022a40464d7e8b1170d223355f67680eef3846f9c66a3fa8` | P0 directory/purge incomplete |
| `WO-ITEM-04-012-B.md` | `d381de900597635f1ca28b7c51312e559ed2fb7d871c10afb107e7ce563d998a` | metadata target incomplete；36 blockers |
| `WO-ITEM-04-013.md` | `ad81df97221e222dc312d3f563f8f178311e0f36d8cddee570a2d7e8285c3fe3` | readonly replay target incomplete；30 blockers |
| `WO-ITEM-04-014-A.md` | `1a90700b86a96a60acc60c97253994b6f3bb23bdaffddae1942c2cb560f0e42f` | P0 public target incomplete；39 blockers与未签发 baseline |

current product source只有 accepted Session core/service/repository/effects 与 operation-ref；metadata、readonly replay、P0/P1 public/testing与 Runtime module binding source都不存在。

### 0.3 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-014-B-01` | 014-A仍 `incomplete / blocked`，P0四文件与 literal baseline未accepted | ACT-014-A | 关闭其39项gap，验收四文件与 `FX-ITEM-04-021`；签发唯一 P0 baseline digest |
| `BLOCK-04-014-B-02` | 012-B仍 `incomplete / blocked`且六个 target source/test/fixture不存在 | ACT-012-B / CTR-012 owner | 关闭其36项gap，accept exact metadata service/types/errors/capability 与 `FX-020` |
| `BLOCK-04-014-B-03` | 013仍 `incomplete / blocked`且五个 target source/test/fixture不存在 | ACT-013 / CTR-011 owner | 关闭其30项gap，accept exact replay service/types/errors/window 与 `FX-010` |
| `BLOCK-04-014-B-04` | 003～011/012-A尚未accepted，012-B/013无法取得真实 state/journal/native source | 各 predecessor owner | canonical 顺序接受真实 source/fixture/tests；B 不用 stub/deep import补 |
| `BLOCK-04-014-B-05` | Runtime无 P0 facade publication/acquisition，更无 capability-scoped P1 projection | ITEM-02 Runtime lifecycle + ITEM-01 composition | 接受同一 ITEM-04 module bundle的独立 P0/P1 reader与binding |
| `BLOCK-04-014-B-06` | architecture只列 `runtime.sessions/operations/resultResources`，没有 P1 acquisition name/disabled truth | ITEM-01/02 public Runtime owner | 冻结不改变 P0 root shape的 P1 reader；禁止 B 猜 `runtime.sessionsP1` 等 root property |
| `BLOCK-04-014-B-07` | Plan只列 B 三文件，无 fixture producer | ITEM-04 Plan | 登记 `FX-ITEM-04-022` 与第7.5节 exact four-file allowlist |
| `BLOCK-04-014-B-08` | P1 facade property names/order未冻结 | ACT-014-B public owner | 接受第5.1节 exact `sessionMetadata,sessionReadonlyReplay` 两属性 |
| `BLOCK-04-014-B-09` | current CTR-012未上收 012-B target Application/type/source path | CTR-012 / ACT-012-B | accepted source须 byte-consistent 于第5.2节；B只 type-re-export/direct-reference |
| `BLOCK-04-014-B-10` | current CTR-011 的 `SessionReadonlyReplayApi` 与 WO013 target Application/iterator命名漂移 | CTR-011 / ACT-013 | 上收唯一 `SessionReadonlyReplayApplicationService` 与 closed iterator types |
| `BLOCK-04-014-B-11` | metadata target增加 archived/purging/unavailable，但 central registry未接受 | CTR-012 + central error owner | 接受或删除 source codes并同步第5.4节；B不得自行映射 |
| `BLOCK-04-014-B-12` | replay target增加 `SESSION_REPLAY_SOURCE_UNAVAILABLE`，current CTR-011无该code | CTR-011 + central error owner | source registry accepted后才进 P1 union；否则本页同步缩减 |
| `BLOCK-04-014-B-13` | current `SessionApi` 混入 P1 update，current contract又单列 replay candidate | CTR-001/011/012 public owner | 接受 A P0 exact absent + B独立 projection；不得 optional-never 或 declaration merge |
| `BLOCK-04-014-B-14` | A baseline digest尚无 literal canonical hex/digest | ACT-014-A | fixture签发后 B literal pin；不得由candidate source现场生成/重签 |
| `BLOCK-04-014-B-15` | P1 exact named type/value export manifest与 source-owner mapping不存在 | ACT-014-B | 接受第5.3节；value exports空，foreign shared types不重导出 |
| `BLOCK-04-014-B-16` | `ExactRef/StablePage/EventCursor/CanonicalEvent/SessionSnapshot/SessionDirectory*` 分属 shared/P0/event owner | ITEM-02/04-A/05 owners | 只 import type；P1 fragment不复制或作为第二 export owner |
| `BLOCK-04-014-B-17` | same module identity、P0/P1 generation、detach/shutdown/stale behavior未冻结 | ITEM-02 lifecycle + ACT-014 | 接受第4.2/6.2节；old P1 projection永不跟随 new Runtime |
| `BLOCK-04-014-B-18` | requirement写 `CAPABILITY_UNAVAILABLE`，current kernel命名仍未统一 | ITEM-01/02 central error owner | 单一 spelling/retry/recovery；P1 unavailable source calls0且P0不受影响 |
| `BLOCK-04-014-B-19` | facade direct service identity/freeze/descriptor规则没有 source | ACT-014-B composition | accepted exact property descriptors；不wrap、clone、bind、Proxy或memoize |
| `BLOCK-04-014-B-20` | P1 TestKit API和single-pass P0/P1 composition不存在 | ACT-010/014-A/014-B | 接受第5.7节；一次 composition返回同一P0 state与独立P1 projection |
| `BLOCK-04-014-B-21` | metadata/replay TestKit capability与security/durability/replay evidence不诚实 | ACT-010/012-B/013/014-B testing owners | fixed `none/simulated` declaration；Memory不证明encryption/native/process |
| `BLOCK-04-014-B-22` | P1 additive error union/safe context/precedence未冻结 | source errors + ACT-014-B | 接受第5.4/6.1节；P0 error union byte-identical |
| `BLOCK-04-014-B-23` | P1 public/testing/additive-bundle canonical preimages不存在 | ACT-014-B + ITEM-01 API owner | 接受第5.5节三个 domain separators与 literal vectors |
| `BLOCK-04-014-B-24` | `FX-ITEM-04-022` 无 schema/count/oracle/mutation producer | ACT-014-B Plan | 接受第7.1～7.4节120 local + 536 predecessor cases与18 mutants |
| `BLOCK-04-014-B-25` | VAL-007/008把 public P1 test列入 source producer gate，形成 source/public circular acceptance | ITEM-04 Plan validation owner | source WOs先各自accepted；014-B再单向运行 source suites + public test |
| `BLOCK-04-014-B-26` | session/testing P1 package binding、API Report、tarball、clean consumer不存在 | ITEM-01 package/API owner | B accepted后做独立 additive source-binding cut |
| `BLOCK-04-014-B-27` | `S-10` privacy mode无 source/owner/API但易被 metadata surface误宣称 | S-10 future owner + ACT-014-B | public/testing/fixture exact deny privacy property/code；另立 source Action后再 additive |
| `BLOCK-04-014-B-28` | facade cancel/timeout/crash/restart N/A边界未在 Item behavior冻结 | ACT-014-B Behavior | 接受第6.3～6.6节；metadata无signal/timer，replay只以iterator `return()` cancel |
| `BLOCK-04-014-B-29` | B不得改A但没有 static baseline/no-diff gate | ACT-014-A/B | 接受第7.8节 P0 literal compare与 A four-file zero-diff gate |
| `BLOCK-04-014-B-30` | downstream ITEM-17/19/16/20/30与native App未 pin public P1 projection | consumer owners + ITEM-01 | B只交付 source surface；后置 consumer/API gate引用 accepted bundle digest |
| `BLOCK-04-014-B-31` | direct Node/Vitest/ES2024 strict TS argv、cwd/timeout/exit未冻结 | ACT-014-B | 接受第7.8节13个 exact descriptors；本WO Rust N/A |
| `BLOCK-04-014-B-32` | Plan/Contract/Behavior仍只有 broad三文件描述，未接受本页 target | ITEM-04 design owner | 最小同步 property/export/error/testing/preimage/fixture/allowlist/lifecycle；更新 pins后复审 |

解锁顺序：先关闭 `02～04/09～12` 真实 producers；再由014-A关闭 `01/13/14/29`；ITEM-01/02关闭 `05/06/16～18/26`；ITEM-04上收 `07/08/15/19～25/27/28/31/32`；最后 downstream关闭 `30`。32项全部 accepted 前，设计状态不能改为 `ready`。

## 1. 功能与目标

### 1.1 用户结果

- P1-enabled App经正式 Runtime module reader取得独立、frozen、两属性的 `SessionOperationResourceP1RuntimeApiV1`，不 deep import；
- `sessionMetadata` 直接暴露 accepted metadata get/update/list/filter/recovery inspection；title/tags/favorite与 Session唯一 revision/CAS truth一致；
- `sessionReadonlyReplay` 直接暴露 exact Session/cursor projection与有限 event replay；complete/partial/gap保持 source truth，Provider/Tool/mutation均为0；
- module未安装、未ready、disabled、detached、shutdown或stale时，P1 acquisition/call稳定 unavailable、P1 source calls=0；P0 API仍按自己的 capability truth可用；
- P1 TestKit一次 composition返回同一 P0 state上的 `p0` 与 `p1`，支持 bounded semantic fault/restart并诚实声明安全、durability、metadata storage与replay evidence；
- ITEM-01后置把 accepted fragments additive聚合到正式 `@prologue/sdk/session` / `@prologue/sdk/testing`，P0 baseline不变。

覆盖 `S-09`、`CTR-ITEM-04-011`、`CTR-ITEM-04-012`、`BEH-ITEM-04-016`、`BEH-ITEM-04-019`。不声称 `S-10` privacy mode，也不关闭任何 P0 milestone。

### 1.2 本任务唯一交付

在 owner接受第5节后，本 Action恰好交付：

1. P1 explicit type-only public fragment；
2. independent two-service P1 facade declaration；
3. P0/P1 single-composition testing fragment；
4. literal P0 baseline + P1 preimage fixture；
5. AST/TypeChecker/runtime parity/mutation contract test。

### 1.3 明确非目标

- 不实现或修改 metadata normalization、Session record/revision、directory cursor/index、repository/transaction/purge；
- 不实现或修改 event journal/page/cursor/window、terminal fact projection、gap mint、replay iterator；
- 不修改 A 的 P0 facade/TestKit/fixture/test，不 module-augment、prototype-patch或添加 optional P1 placeholder；
- 不导出 Domain proposal/record、repository、Port、factory、RuntimeIdentity、owner、cursor codec、command/claim、Store/Host/native seam；
- 不创建 public factory接受 production services，不创建第二 Runtime/Session core/event journal/idempotency ledger；
- 不修改 package exports、API Report、tsconfig、package/lock、Cargo/Rust/Tauri/ACL；
- 不加入 privacy toggle/reasoning visibility、UI route/filter state、Thread/AppData/Nexus DTO或 compat alias；
- 不把 Memory/scripted fixture当作真实encryption、SQLite、Keychain、native process或cross-process restart证据。

## 2. 必要背景与系统边界

### 2.1 为什么必须独立 P1 projection

A 的 P0 contract把 facade shape、method/error/export set和 testing export一起纳入 `prologue.item04.public-p0.v1\0` baseline。给 P0 object直接增加 metadata/replay属性或 declaration merge都会把 additive release伪装成 breaking P0 rewrite。

B因此只定义一个独立 projection。P0/P1来自同一 ITEM-04 module instance、共享 source state与 lifecycle generation，但 capability truth分别判断。P1未安装不能降低 P0；P0未accepted则 P1也无合法 baseline。

`public-p1.ts` 是声明 fragment，不是 barrel/runtime factory：public value export exact为空。Runtime module composition使用 internal accepted binding创建 facade；App不能注入service或绕过 lifecycle gate。

### 2.2 唯一 owner 矩阵

| fact / capability | 唯一 owner | B 权限 |
|---|---|---|
| P0 facade/export/error/testing/baseline | ACT-014-A | literal pin + byte compare；零修改 |
| Session metadata normalization/mutation/filter/recovery | ACT-012-B / CTR-012 | explicit type re-export + direct service reference |
| Session revision/core/command/idempotency/purge | ACT-002/012-A/012-B | consume source behavior；不复制 state/ledger |
| replay projection/gap/window/iterator | ACT-013 / CTR-011 | explicit type re-export + direct service reference |
| journal page/cursor/terminal observations | ACT-004/005/006 | type-import through ACT-013；不重导出 writer/Port |
| Runtime module binding/lifecycle/unavailable | ITEM-02/01 | consume projection reader；不建 registry |
| Memory/native/test composition | ACT-010/011 + source Actions | additive testing fragment + honest evidence |
| package/testing aggregation/API Report | ITEM-01 | handoff accepted digests；本WO零 package write |
| privacy mode | future `S-10` owner | exact absent |
| UI/product migration | ITEM-27/30/App | consumer only；不进入 SDK schema |

### 2.3 producer / consumer

Producers必须为真实 accepted source：

- ACT-012-B提供 `SessionMetadataApplicationService`、public-safe metadata types/codes与 production capability truth；
- ACT-013提供 `SessionReadonlyReplayApplicationService`、projection/iterator/gap/error types；
- ACT-014-A提供 P0 facade/TestKit declarations、P0 baseline literal与 same-module composition prerequisites；
- ITEM-02/01提供 Runtime module reader、generation gate、unavailable error和 package merge；
- ACT-010/011提供 shared testing/native state；B自身不做 store/Host adapter。

Consumers：

- native App、ITEM-27/30消费 metadata/filter与 history/export；
- ITEM-17/19/16/20只消费 readonly replay/provenance，不取得 event writer；
- Function/Agent/other SDK modules只能经 official public surface或其 own internal capability，不能 deep import B source；
- `S-10` future consumer不得从 metadata existence推断 privacy mode。

### 2.4 source acceptance precondition

相似名字、current broad Item interface、fixture local type、聊天说明、untracked draft、TestKit fake、deep import或 ambient declaration都不算 accepted source。每个 producer必须同时有 canonical Contract/Behavior、真实 source export、fixture/test、accepted status与 pinned digest。

## 3. 架构位置与调用链

### 3.1 production acquisition

```text
App
→ ITEM-01/02 accepted Runtime module reader
→ one ITEM-04 module bundle (one runtimeInstanceId + generation)
   ├─ p0: accepted SessionOperationResourceP0RuntimeApiV1 (unchanged)
   └─ p1: SessionOperationResourceP1RuntimeApiV1 (only when both sources ready)
→ direct accepted Application service
→ Domain → narrow Port → Host/storage adapter
→ immutable snapshot/page/projection/iterator/error
```

P1 acquisition的 public name由 ITEM-01/02接受，不能由B猜 root property。语义必须是 same bundle + separate projection；禁止将 `sessionMetadata` 或 `sessionReadonlyReplay` 塞进 P0 `runtime.sessions` object。

### 3.2 metadata 调用链

```text
p1.sessionMetadata.get/update/listDirectory/inspectRecovery
→ exact accepted SessionMetadataApplicationService method
→ ACT-012-B normalization / command / Session-revision CAS
→ SessionMetadataRepository + DirectorySourcePort + ClockPort
→ native/Memory adapter
→ immutable SessionSnapshot / StablePage / recovery inspection / source error
```

B层的 calls、Clock、Store、Host全部为0；每个业务调用只 delegate一次，不二次normalize、silent refresh、memoize、retry或改 expectedRevision/idempotencyKey。

### 3.3 readonly replay 调用链

```text
p1.sessionReadonlyReplay.readProjection/replayEvents
→ exact accepted SessionReadonlyReplayApplicationService
→ ACT-013 pure projector / finite iterator
→ SessionReadonlyReplaySourcePort
→ ACT-005 frozen event page/cursor + ACT-004 terminal observation
→ immutable projection / ordered CanonicalEvent / source error
```

B不调用 ACT-006 wake/subscription、不打开 live follow、不 prefetch、不 mint/decode cursor/gap、不读取 ResultResource body。`replayEvents` cancellation只有 source iterator `return()`。

### 3.4 TestKit 调用链

```text
Test App
→ @prologue/sdk/testing createSessionOperationResourceP1TestKit
→ one accepted internal ITEM-04 test composer
→ P0 production Domain/Application over Memory/scripted Ports
→ metadata + replay production services over same state/generation
→ {p0, p1, capabilities, inspect/releaseBarrier/restart}
```

P1 testing factory不能先创建一个 P0 kit再另建 metadata store/journal。一次 composer必须共享 Session revision、directory generation、journal与 lifecycle gate。

### 3.5 module responsibilities

Plan接受 fixture producer后，唯一四文件：

| path | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/session/public-p1.ts` | explicit P1 type exports + two-property facade/error declarations | business logic、factory、state/I/O、P0 merge、export-star |
| `packages/sdk/src/testing/item-04-p1.ts` | single-composition P1 TestKit factory/types/capability truth | 第二 store/runtime/reducer、真实security claim |
| `packages/sdk/test/fixtures/item-04/session-public-p1-v1.json` | literal P0 pin、P1 preimage/export/type/facade/behavior/deny cases | production-generated expected、正文/secret/path |
| `packages/sdk/test/item-04/public-p1-contract.test.ts` | AST/TypeChecker/digest/identity/lifecycle/parity/mutation oracle | source self-approval、package activation、Host security proof |

本WO没有新 Port、Adapter、Rust或 durable schema。若实现发现需要第五个 product/test file或修改 source producer，立即停止并返回 `contract_review_required`。

## 4. 技术逻辑

### 4.1 preflight 与 explicit export

1. 验证 012-B、013、014-A和 Runtime binding均 accepted，重算第0.2节 pins；
2. 从 A fixture读取 literal P0 baseline vector并独立复算，不从 candidate source生成 expected；
3. 逐个核对 metadata/replay accepted export name、kind、path、schema和digest；
4. `public-p1.ts`只写 explicit `export type { ... }` 与本地 P1 facade/error declarations；
5. shared/P0/foreign types只 `import type`，不从 P1 fragment重导出；
6. value export必须空；无default/namespace/export-star/dynamic import/declaration merge；
7. TypeScript AST + checker检查 transitive symbol owner、duplicate、alias和 P0 absence；
8. 任一 drift在首个 product write前失败。

### 4.2 facade composition 与 lifecycle

1. Runtime owner验证 P0 bundle、metadata、replay三个 source digests与 capability truth；
2. 两个source均ready才 publish P1 projection；partial one-service object禁止；
3. outer object own keys exact按 `sessionMetadata,sessionReadonlyReplay` 顺序，data property、enumerable、non-writable、non-configurable；
4. property value分别 `Object.is` accepted service；不得wrap/clone/bind/proxy；
5. outer object递归不触碰/冻结 source service内部；只 `Object.freeze` outer；
6. same ready Runtime repeated acquisition返回same projection identity；
7. detach/shutdown/restart使旧 projection stale；new Runtime/new generation取得new object；
8. capability gate在读取 caller business descriptor/getter之前；unavailable时source calls0；
9. gate打开后原Promise/iterator/error identity与 source behavior保持。

### 4.3 delegation 与错误

- facade不读 input字段、不normalize、不生成ref/cursor/digest/key/time；
- facade不catch source error后 remap、fallback、retry或返空 page/default metadata；
- metadata completed same-key replay、prepared recovery、CAS winner、purge response-loss归 ACT-012-B；
- replay window、page bounds、partial/gap/digest、iterator FIFO/return归 ACT-013；
- central lifecycle unavailable只由 Runtime gate产生；source business error仍由 source factory产生；
- source method/property missing属于 module binding drift，不能 optional-chain后省略 capability。

### 4.4 P0/P1 isolation 与 baseline

- B加载前后 A四文件 Git bytes、P0 canonical manifest与digest必须相同；
- P1 types/values/properties/error/testing不出现在 P0 AST/declaration/API fixture；
- P0 method call不触发 metadata/replay/service capability read；
- P1 unavailable不把 P0标成 unavailable；
- P1 source acceptance不能成为 P0 build/test/package gate；
- ITEM-01 additive merge只能在 P1 specifier/capability requested时要求 B bundle。

### 4.5 TestKit construction

1. closed input先完整验证/复制/freeze，错误时 composition/source calls0；
2. internal composer一次建立 shared Runtime identity、Session state、metadata store/index、journal与 generation；
3. requested P0/P1 capability各自排序、去重并计算 truth；P1缺任一 source则整个P1 unavailable，P0保持；
4. fault program只允许第5.7节 semantic points、一次触发、最多32 steps；
5. inspection只返回counts/refs/digests/capability，不返records/title/tags/event payload/raw cursor；
6. restart保留 accepted simulated durable truth，返回new p0/p1/generation；old两projection都stale；
7. security永远 `none`，metadata/replay evidence只 `simulated` 或 `none`。

### 4.6 本 facade 的 state / side effect

B production fragment和facade自身没有 state machine、repository、Port、Clock、CAS、lease、idempotency ledger或 recovery record。唯一 state是 Runtime lifecycle projection：

```text
unpublished
  -- same-module P0 accepted + metadata ready + replay ready --> published(N)
published(N)
  -- detach / shutdown starts / binding drift --> stale(N)
stale(N)
  -- any new P1 call --> capability unavailable; P1 source calls 0
Runtime restart
  -- accepted new binding --> published(N+1), old remains stale
```

所有 durable old/new、command/preimage、event window与reconciliation由前置 source裁决。

## 5. Contract

> 本节是 canonical owners必须接受的最小 target。accepted source若选择不同但等价安全的名字/shape，须先同步 Plan/Contract/Behavior、本页与 fixture；executor不得在 P1 fragment用 alias/wrapper自行消除差异。

### 5.1 exact P1 facade

```ts
export interface SessionOperationResourceP1RuntimeApiV1 {
  readonly sessionMetadata: SessionMetadataApplicationService;
  readonly sessionReadonlyReplay: SessionReadonlyReplayApplicationService;
}
```

- own key/order exact `sessionMetadata,sessionReadonlyReplay`；
- outer prototype exact `Object.prototype`，无symbol/accessor/inherited/extra；
- outer frozen；properties enumerable、non-writable、non-configurable；
- values分别direct source service identity；
- public value factory exact absent；
- 不包含 `sessions/operations/resultResources/privacy`，也不复制 P0 methods。

### 5.2 exact consumed source APIs

下列 declaration由 012-B/013唯一拥有；`public-p1.ts`只 explicit type-re-export，不重复声明 implementation：

```ts
export interface SessionMetadataApplicationService {
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  update(input: SessionUpdateInput): Promise<SessionSnapshot>;
  listDirectory(
    input: SessionDirectoryInput,
  ): Promise<StablePage<SessionDirectoryEntry>>;
  inspectRecovery(input: Readonly<{
    idempotencyKey: string;
  }>): Promise<SessionMetadataRecoveryInspection>;
}

export interface SessionReadonlyReplayApplicationService {
  readProjection(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly through?: EventCursor;
  }): Promise<SessionReadonlyProjection>;

  replayEvents(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly after?: EventCursor;
    readonly through?: EventCursor;
    readonly limit: number;
  }): SessionReadonlyEventReplay;
}
```

metadata method paths exact4；replay exact2。B不新增 signal/timeout/default limit/filter、generic replay result或 App view state。P1 `get`是 exact ref；`update`必须 expectedRevision+idempotencyKey；`listDirectory` cursor/filter semantics来自 012-B；`replayEvents` 是 finite lazy iterator，不是 live subscription。

### 5.3 exact named export manifest

`public-p1.ts` public value exports exact为空。type exports exact、按以下顺序：

```text
Facade / Error:
  SessionOperationResourceP1RuntimeApiV1
  SessionOperationResourceP1ErrorCode
  SessionOperationResourceP1Error

Metadata (ACT-012-B-owned):
  SessionMetadataPatch
  NormalizedSessionMetadata
  SessionUpdateInput
  SessionMetadataRecoveryInspection
  SessionMetadataApplicationService
  SessionMetadataCapability

Readonly replay (ACT-013-owned):
  SessionReplaySha256
  SessionReplayGapRef
  SessionReadonlyProjection
  SessionReadonlyEventReplay
  SessionReadonlyReplayApplicationService
  SessionReadonlyReplayErrorCode
  SessionReadonlyReplayErrorDescriptor
```

foreign/shared/P0 `ExactRef`、`StablePage`、`RuntimeIdentity`、`SessionSnapshot`、`SessionDirectoryInput`、`SessionDirectoryEntry`、`EventCursor`、`CanonicalEvent`仅type-import；P1 fragment不重导出。Domain records/proposals/commands/repositories/Ports/factories/capability internals/window observations/cursor codec exact absent。

### 5.4 P1 additive errors

```ts
export type SessionOperationResourceP1ErrorCode =
  | "CAPABILITY_UNAVAILABLE"
  | "SESSION_NOT_FOUND"
  | "SESSION_ARCHIVED"
  | "SESSION_PURGING"
  | "REVISION_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "SESSION_METADATA_INVALID"
  | "SESSION_METADATA_UNAVAILABLE"
  | "CURSOR_INVALID"
  | "EVENT_GAP"
  | "SESSION_REPLAY_RANGE_INVALID"
  | "SESSION_REPLAY_SOURCE_UNAVAILABLE";

export interface SessionOperationResourceP1Error extends Error {
  readonly code: SessionOperationResourceP1ErrorCode;
  readonly operation:
    | "acquire-p1"
    | "metadata-get"
    | "metadata-update"
    | "metadata-list"
    | "metadata-inspect-recovery"
    | "replay-read-projection"
    | "replay-events";
  readonly retry:
    | "never"
    | "same_input"
    | "after_refresh"
    | "after_source_recovery"
    | "after_capability_change";
  readonly recovery:
    | "fix_input"
    | "refresh_ref"
    | "choose_new_key"
    | "restart_query"
    | "reconcile"
    | "restore_capability";
  readonly sessionRef?: ExactRef<"session">;
  readonly currentRevision?: number;
  readonly lastReliableCursor?: EventCursor;
}
```

这是 additive public type projection，不是 B-owned error factory/class。`CAPABILITY_UNAVAILABLE`来自 central Runtime；其余值必须来自 accepted source。若 source owners不接受 proposed `SESSION_METADATA_UNAVAILABLE` / `SESSION_REPLAY_SOURCE_UNAVAILABLE`，先从 source与本union同步移除，不能 public layer现场映射。

safe context exact optional fields只有 `sessionRef/currentRevision/lastReliableCursor`：`currentRevision`仅 revision conflict，`lastReliableCursor`仅 replay gap/source failure。禁止 title/tags/favorite/query/cursor body/idempotency key/owner/path/body/secret/raw cause/stack/SQL/Host receipt。

P0 `SessionOperationResourceP0ErrorCode` 与 `SessionOperationResourceP0Error` byte-identical；P1不 extends/module-augment P0 interface。

### 5.5 canonical preimages

所有digest使用 SHA-256，输出 `sha256:<64 lowercase hex>`。canonical JSON为 UTF-8、无whitespace、object keys按下列 literal顺序、arrays按 manifest顺序、无 `undefined`。`FRAME(x)` exact为4-byte unsigned big-endian UTF-8 byte length + UTF-8 bytes；长度上限65535。

P1 public manifest keys exact：

```text
schemaVersion
p0BaselineDigest
publicTypeExports
publicValueExports
facadeProperties
metadataMethods
replayMethods
p1ErrorCodes
```

preimage：

```text
UTF8("prologue.item04.public-p1.v1\0")
|| UTF8(canonical public manifest JSON)
```

P1 testing manifest keys exact：

```text
schemaVersion
p0BaselineDigest
testingTypeExports
testingValueExports
p1CapabilityIds
evidenceFields
apiProperties
controlMethods
```

preimage domain separator `prologue.item04.testing-p1.v1\0`。

additive bundle：

```text
UTF8("prologue.item04.p1-additive-bundle.v1\0")
|| FRAME(p0BaselineDigest)
|| FRAME(p1PublicDigest)
|| FRAME(p1TestingDigest)
|| FRAME(metadataAcceptedSourceDigest)
|| FRAME(replayAcceptedSourceDigest)
```

fixture保存 literal canonical hex + expected digest。test用 Node crypto独立复算；candidate source/helper不得生成 expected。ITEM-01 API Report/tarball绑定同 bundle digest；P0 baseline drift不能重签。

### 5.6 Runtime binding target（非public）

Runtime owner须接受 byte-equivalent internal source，B不得自行创建：

```ts
interface SessionOperationResourceP1ProjectionBindingV1 {
  readonly schemaVersion: 1;
  readonly runtimeInstanceId: string;
  readonly generation: number;
  readonly moduleFingerprint: `sha256:${string}`;
  readonly p0BaselineDigest: `sha256:${string}`;
  readonly p1BundleDigest: `sha256:${string}`;
  readonly state: "ready" | "unavailable" | "stale";
  readonly p1?: SessionOperationResourceP1RuntimeApiV1;
}
```

`state="ready"`时 `p1`必须存在且 source capabilities均ready；其他state必须exact absent。descriptor closed、copied/frozen。P1 unavailable不改变同bundle的 P0 object/capability。Runtime reader不从public package导出，不让App提供binding或service。

### 5.7 P1 TestKit

semantic fault program exact：

```ts
export type SessionOperationResourceP1FaultStepV1 =
  | Readonly<{
      ordinal: number;
      kind: "metadata-before-commit-barrier";
      barrierId: string;
    }>
  | Readonly<{
      ordinal: number;
      kind: "metadata-after-commit-response-loss";
    }>
  | Readonly<{
      ordinal: number;
      kind: "metadata-source-unavailable";
    }>
  | Readonly<{
      ordinal: number;
      kind: "replay-after-window-open-barrier";
      barrierId: string;
    }>
  | Readonly<{
      ordinal: number;
      kind: "replay-after-page-read-barrier";
      barrierId: string;
    }>
  | Readonly<{
      ordinal: number;
      kind: "replay-source-unavailable";
    }>
  | Readonly<{
      ordinal: number;
      kind: "replay-event-gap";
    }>;

export interface SessionOperationResourceP1FaultProgramV1 {
  readonly schemaVersion: 1;
  readonly steps: readonly SessionOperationResourceP1FaultStepV1[];
}
```

`ordinal` integer 1..32、strict ascending/unique；steps最多32；barrierId safe ASCII 1..64 bytes且unique。step one-shot；program无 raw error/record/title/tag/event/path/key/owner。它只触发 accepted source semantic seam，不允许test control直接改 revision/command/journal/cursor。

testing public target：

```ts
export type SessionOperationResourceP1TestCapabilityIdV1 =
  | "session_metadata"
  | "session_readonly_replay";

export interface SessionOperationResourceP1TestCapabilityDeclarationV1 {
  readonly schemaVersion: 1;
  readonly p0BaselineDigest: `sha256:${string}`;
  readonly capabilities: readonly Readonly<{
    id: SessionOperationResourceP1TestCapabilityIdV1;
    state: "available" | "unavailable";
    reason:
      | "requested_and_composed"
      | "not_requested"
      | "predecessor_unavailable";
  }>[];
  readonly securityEvidence: "none";
  readonly durabilityEvidence: "simulated" | "none";
  readonly metadataStorageEvidence: "simulated" | "none";
  readonly replayEvidence: "simulated_frozen_journal" | "none";
  readonly declarationDigest: `sha256:${string}`;
}

export interface SessionOperationResourceP1TestInspectionV1 {
  readonly schemaVersion: 1;
  readonly generation: number;
  readonly runtimeReads: number;
  readonly metadataCalls: number;
  readonly replayCalls: number;
  readonly storeReads: number;
  readonly storeWrites: number;
  readonly hostCalls: number;
  readonly providerCalls: 0;
  readonly toolCalls: 0;
  readonly networkCalls: 0;
  readonly activeSessionRefs: readonly ExactRef<"session">[];
  readonly lastMetadataDigest?: `sha256:${string}`;
  readonly lastProjectionDigest?: `sha256:${string}`;
}

export interface SessionOperationResourceP1TestKitInputV1 {
  readonly schemaVersion: 1;
  readonly seed: string;
  readonly requestedP0Capabilities:
    readonly SessionOperationResourceTestCapabilityIdV1[];
  readonly requestedP1Capabilities:
    readonly SessionOperationResourceP1TestCapabilityIdV1[];
  readonly p0FaultProgram: SessionOperationResourceFaultProgramV1;
  readonly p1FaultProgram: SessionOperationResourceP1FaultProgramV1;
}

export interface SessionOperationResourceP1TestKitV1 {
  readonly p0: SessionOperationResourceP0RuntimeApiV1;
  readonly p1: SessionOperationResourceP1RuntimeApiV1;
  readonly capabilities: SessionOperationResourceP1TestCapabilityDeclarationV1;
  inspect(): SessionOperationResourceP1TestInspectionV1;
  releaseBarrier(input: Readonly<{ barrierId: string }>): void;
  restart(): Promise<Readonly<{
    p0: SessionOperationResourceP0RuntimeApiV1;
    p1: SessionOperationResourceP1RuntimeApiV1;
    generation: number;
  }>>;
}

export function createSessionOperationResourceP1TestKit(
  input: SessionOperationResourceP1TestKitInputV1,
): Promise<SessionOperationResourceP1TestKitV1>;
```

input exact own keys；seed safe ASCII 1..64 bytes；capabilities按 literal rank排序、无duplicate；P0 types只type-import A。invalid descriptor在任何composer/source/Store/Host call前抛 accepted `RUNTIME_OPTIONS_INVALID`。

`item-04-p1.ts` value exports exact只有 `createSessionOperationResourceP1TestKit`；type exports exact为本节七个 P1 testing types。`p0`必须是 same composer的 A shape；`p1` exact第5.1节。inspection最多256 refs、fresh frozen；restart返回new generation，old p0/p1都stale。

capability declaration preimage使用第5.5节 testing domain；digest字段自身不进入preimage。`securityEvidence`不可配置，永远 `none`。

### 5.8 public Contract 六要素

| surface | input | output | stable errors | Mock / consumer | versioning |
|---|---|---|---|---|---|
| P1 acquisition | same-module ready binding | frozen two-service projection | unified capability unavailable | P1 TestKit；App/ITEM-27/30 | projection schema 1；property/order breaking |
| metadata | exact source ref/update/query/key | immutable snapshot/page/recovery inspection | accepted CTR-012 + central | same production service over Memory/native | metadata/filter schema 1 |
| readonly replay | exact Session + range/limit | immutable projection / finite iterator | accepted CTR-011 + central | frozen journal fake；history/export | replay schema 1；zero write |
| TestKit | closed seed/capabilities/P0+P1 fault programs | same P0 state + P1 projection + honest controls | options/source capability | tests/clean consumer | testing schema 1 |
| public baseline | literal P0 + P1 manifests/source pins | public/testing/bundle digests | fixture invalid / source drift | ITEM-01 API/tarball | digest/domain change breaking |

Breaking：修改 P0 baseline；移除/改名 P1 property/type/method/error；改变 service identity、preimage、capability truth、lifecycle或 same-state composition。Additive：新的独立 P1 capability需新minor、独立 source/action/fixture，并保持既有 P0/P1 digests。

## 6. 行为与边界

### 6.1 control / error precedence

| priority | condition | exact outcome | P1 source calls |
|---:|---|---|---:|
| 1 | Runtime/module not ready、disabled、binding drift、detach/shutdown/stale | unified capability unavailable；P0不变 | 0 |
| 2 | TestKit input descriptor/capability/fault program invalid | accepted options error | 0 |
| 3 | ready facade + malformed metadata input | accepted metadata validation error | source-defined preflight；write0 |
| 4 | ready facade + malformed replay range/cursor | accepted replay range/cursor error | source-defined preflight；write0 |
| 5 | source missing/foreign/revision/state/idempotency conflict | source exact error/safe context | source-defined |
| 6 | source unavailable/corrupt/gap | source exact error；不default/partial伪装 | source-defined |
| 7 | post-dispatch response loss/unknown | source inspect/reconcile truth；不auto replay | no additional automatic call |
| 8 | fulfilled valid | source immutable result/iterator | exact one delegate |

capability gate先于读取caller descriptor，防止 getter/Proxy side channel。gate打开后 B不二次validate或改 source precedence。

### 6.2 lifecycle

- unpublished/P1-disabled：P1 acquisition unavailable；P0正常；
- published generation N：两属性identity稳定，重复read同object；
- one source capability later失效：module owner atomically使整个P1 stale/unavailable，不返回半facade；
- shutdown/detach winner之后new call source0；
- gate前已accepted的in-flight call按 source fence complete/error/reconcile；
- Runtime restart产生 generation N+1，新 P1 object；old永远stale；
- package import或fragment evaluation本身 I/O/state/calls均0。

### 6.3 idempotency / CAS / lease / state

facade自身全部 N/A：

- 无idempotency key派生/保存；same-key每次exact delegate，join/replay由metadata source；
- 无revision、CAS、mutation queue、FIFO、last-write-wins或silent refresh；
- 无lease/fence/Store transaction；caller/consumer不能通过 P1 surface提交 raw lease；
- replay read-only：storeWrite/Host/Provider/Tool均0，不改 cursor/journal/projection；
- metadata update的single Session revision、atomic command commit、purge tombstone、Clock和response-loss由 ACT-012-B；
- P1 TestKit barrier只控制semantic schedule，不直接写record。

### 6.4 cancel / timeout / backpressure

- metadata四method v1无 `AbortSignal` 或timeout；B不得加 timer/synthetic cancel；
- pre-dispatch caller放弃Promise不等于取消 durable command；recovery按same key/inspect source；
- replay v1无 signal/timeout；`SessionReadonlyEventReplay.return()`是唯一caller cancel，幂等关闭且后续 `next()` done；
- concurrent `next()` FIFO settle、内部page上限与无界queue禁止均来自 ACT-013；
- Runtime shutdown不是已提交metadata rollback或 replay source cancel证明；
- TestKit barrier release只接受known pending barrier；unknown/double release稳定 options/control error且source state不变。

### 6.5 concurrency matrix

| race | exact B invariant |
|---|---|
| two P1 acquisitions same Runtime | same object identity，single binding |
| P0 call vs P1 installation | P0 bytes/object/method/result unchanged |
| P1 unavailable vs P0 call | P1 source0；P0按自身truth |
| two same-key metadata updates | facade各delegate一次；source one command/replay |
| two different-key same revision updates | source CAS one winner；B不serialize/rebase |
| metadata update vs directory page | source snapshot/cursor generation；B不merge latest |
| metadata update/purge | purge source ordering/tombstone；B不rollback cleanup |
| replay projection vs journal append | accepted frozen window；old projection deterministic |
| concurrent replay `next` | source FIFO/page cap；B不prefetch |
| replay `return` vs `next` | source accepted iterator winner；B不swallow result |
| shutdown vs new P1 call | lifecycle gate winner；shutdown后source0 |
| shutdown vs in-flight source | source fence outcome |
| TestKit restart vs old p0/p1 | both old stale；new generation shares one state |
| two kits same seed | deterministic public results but isolated mutable state |

### 6.6 crash / response loss / restart

- facade/public fragment零durable write；crash前未publish不能产生half-facade；
- Runtime publish response loss由 module reader identity处理，不由B registry/cache；
- metadata crash/response loss：使用 accepted command stage、same-key replay/`inspectRecovery`；B不生成new key或重放unknown effect；
- replay crash：已返回 projection/value不可变；iterator object不跨process恢复，caller以最后 accepted opaque cursor建立新有限 replay；
- EVENT_GAP/partial不通过猜ref/event补齐；Provider/Tool/network始终0；
- TestKit restart只证明 simulated durable state，old projections stale；不升级security/native evidence；
- API/package activation失败只回退 B四文件/ITEM-01 binding，不改已 durable metadata或 journal truth，也不修改 A。

### 6.7 security / privacy

1. public/testing fragment import side-effect0，不读 env/fs/network/clock/random；
2. no owner/RuntimeIdentity/repository/Store/Port/Host adapter/lease/native handle/path/bytes；
3. metadata public values按 source bounded normalization；fixture/error/inspection不含真实title/tag/favorite/query/key；
4. replay event/error只含 bounded safe payload/ref/cursor；正文/binary走 ResultResource且本 facade不读；
5. public error无 raw cursor body、idempotency key、source window、event payload、SQL/cause；
6. P1 TestKit inspection只counts/refs/digests，最多256 refs；
7. `securityEvidence="none"` fixed；`metadataStorageEvidence/replayEvidence`只能 simulated/none；
8. `S-10` privacy property/method/code exact absent；metadata facade不能暗示 reasoning concealment；
9. no Adeptify/CodePilot/Nexus runtime dependency或product UI DTO；
10. consumer只用official specifier，no relative/deep import。

### 6.8 priority / version boundary

- B不成为 M2/P0 test/build/source-binding前置；
- P1 feature unavailable不是 empty metadata/page/projection；
- P1 metadata/replay必须同时ready才取得本 exact two-property projection；未来若要独立安装单项，需新 projection schema而不是 optional property；
- A baseline变化是breaking review，不以 P1 minor重签；
- source metadata/replay schema/error变化先由各owner版本化，再更新 P1 manifest/bundle；
- privacy/new P1 capability必须另立 source与 additive minor。

## 7. 验收

### 7.1 `FX-ITEM-04-022` closed header

Plan接受 BLOCK-07/24后，唯一 fixture：

`packages/sdk/test/fixtures/item-04/session-public-p1-v1.json`

```ts
export interface SessionPublicP1FixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-022";
  readonly p0BaselineDigest: `sha256:${string}`;
  readonly caseCounts: {
    readonly p0Baseline: 12;
    readonly p1Preimage: 12;
    readonly publicExports: 16;
    readonly typeRelations: 16;
    readonly facadeLifecycle: 16;
    readonly metadataBehavior: 16;
    readonly replayBehavior: 16;
    readonly testingPriorityDeny: 16;
  };
  readonly localCaseTotal: 120;
  readonly predecessorCaseTotal: 536;
  readonly acceptanceCaseTotal: 656;
  readonly mutationCount: 18;
  readonly predecessorSuites: readonly [
    "session-public-p0:144",
    "session-metadata:200",
    "session-readonly-replay:192"
  ];
}
```

536只计 A/012-B/013各自local cases；其更深 predecessor不在本 fixture重复虚增。fixture必须 pin 三套 accepted source/test/fixture SHA与 P0 literal baseline；任一 drift fail，不现场改 expected。

### 7.2 closed case schema

```ts
export type SessionPublicP1MethodPathV1 =
  | "sessionMetadata.get"
  | "sessionMetadata.update"
  | "sessionMetadata.listDirectory"
  | "sessionMetadata.inspectRecovery"
  | "sessionReadonlyReplay.readProjection"
  | "sessionReadonlyReplay.replayEvents.next"
  | "sessionReadonlyReplay.replayEvents.return";

export type SessionPublicP1FixtureActionV1 =
  | Readonly<{ kind: "inspect-p0-baseline"; vectorRef: string }>
  | Readonly<{ kind: "inspect-p1-preimage"; vectorRef: string }>
  | Readonly<{ kind: "inspect-public-exports" }>
  | Readonly<{ kind: "inspect-testing-exports" }>
  | Readonly<{ kind: "acquire-p1"; runtimeCaseRef: string }>
  | Readonly<{
      kind: "invoke";
      method: SessionPublicP1MethodPathV1;
      inputCaseRef: string;
    }>
  | Readonly<{ kind: "create-test-kit"; optionsCaseRef: string }>
  | Readonly<{ kind: "restart-test-kit"; optionsCaseRef: string }>;

export type SessionPublicP1FixtureStepV1 =
  | Readonly<{ ordinal: number; kind: "call" }>
  | Readonly<{ ordinal: number; kind: "release"; barrierId: string }>
  | Readonly<{ ordinal: number; kind: "detach-runtime" }>
  | Readonly<{ ordinal: number; kind: "shutdown-runtime" }>
  | Readonly<{ ordinal: number; kind: "restart-runtime" }>
  | Readonly<{ ordinal: number; kind: "mutate-caller-alias" }>;

export interface SessionPublicP1ExpectedCallsV1 {
  readonly runtimeRead: number;
  readonly metadataGet: number;
  readonly metadataUpdate: number;
  readonly metadataList: number;
  readonly metadataInspect: number;
  readonly replayProjection: number;
  readonly replayIteratorCreate: number;
  readonly replayNext: number;
  readonly replayReturn: number;
  readonly storeRead: number;
  readonly storeWrite: number;
  readonly host: number;
  readonly provider: 0;
  readonly tool: 0;
  readonly network: 0;
  readonly p0Calls: number;
}

export type SessionPublicP1ExpectedV1 =
  | Readonly<{
      kind: "preimage";
      canonicalHex: string;
      expectedDigest: `sha256:${string}`;
      calls: SessionPublicP1ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "exports";
      typeNames: readonly string[];
      valueNames: readonly string[];
      calls: SessionPublicP1ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "facade";
      frozen: true;
      generation: number;
      sourceIdentityEqual: true;
      calls: SessionPublicP1ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "result";
      resultCaseRef: string;
      calls: SessionPublicP1ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "error";
      code:
        | SessionOperationResourceP1ErrorCode
        | "RUNTIME_OPTIONS_INVALID";
      calls: SessionPublicP1ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "finding";
      findings: readonly string[];
      calls: SessionPublicP1ExpectedCallsV1;
    }>;

export interface SessionPublicP1FixtureCaseV1 {
  readonly recordType: "case";
  readonly caseId: `P04-014-B-${string}`;
  readonly category:
    | "p0Baseline"
    | "p1Preimage"
    | "publicExports"
    | "typeRelations"
    | "facadeLifecycle"
    | "metadataBehavior"
    | "replayBehavior"
    | "testingPriorityDeny";
  readonly sourcePinsRef: string;
  readonly action: SessionPublicP1FixtureActionV1;
  readonly schedule: readonly SessionPublicP1FixtureStepV1[];
  readonly expected: SessionPublicP1ExpectedV1;
}

export interface SessionPublicP1FixtureV1 {
  readonly header: SessionPublicP1FixtureHeaderV1;
  readonly sourcePinSets: readonly Readonly<{
    pinSetId: string;
    entries: readonly Readonly<{
      path: string;
      sha256: `sha256:${string}`;
      accepted: true;
    }>[];
  }>[];
  readonly cases: readonly SessionPublicP1FixtureCaseV1[];
}
```

root own keys exact `header,sourcePinSets,cases`。case IDs ASCII ascending/unique；schedule ordinal integer 1..32、strict ascending。`canonicalHex`只允许偶数个 lowercase hex bytes。paths只允许 repo-relative pinned allowlist，无absolute path。

input/result bodies通过 test内 hand-authored closed builder的 safe case ref取得；fixture无真实 title/tags/favorite/idempotency key/owner/cursor body/event payload/result body/path/secret/Host receipt。

### 7.3 exact case matrix

| category | count | 必须覆盖 |
|---|---:|---|
| `p0Baseline` | 12 | A manifest/type/value/facade/method/error/testing literal pin；B load后 byte-equal；A四文件zero diff |
| `p1Preimage` | 12 | public minimal/full、testing minimal/full、facade、error set、capability declaration、source bundle、additive bundle及frame boundary |
| `publicExports` | 16 | exact16 types/value-empty/source owner；foreign/internal/P0 duplicate absent；side-effect0 |
| `typeRelations` | 16 | two properties、4+2 methods、source return/error identity、shared types foreign owner、no privacy/P0 merge |
| `facadeLifecycle` | 16 | ready/unavailable/partial-source/detach/shutdown/stale/restart/freeze/identity/capability-before-getter |
| `metadataBehavior` | 16 | get/update/list/inspect、same-key、revision race、response-loss、purge/unavailable、安全call counts |
| `replayBehavior` | 16 | complete/partial/gap/range、next FIFO/return、restart cursor、source unavailable、zero write/provider/tool |
| `testingPriorityDeny` | 16 | single composition、capability truth、restart/two-kit、bounded inspection、evidence、P0 isolation、privacy/deep/package deny |

local恰好120，不以 parameter loop、predecessor rows或重复alias虚增。每case至少一个 exact output/error/findings与全字段call counter。

### 7.4 independent oracle 与 mutation score

contract test不得 import candidate export manifest、facade builder、preimage helper、error list或 capability digest生成 expected。independent oracle必须同时使用：

1. TypeScript Compiler AST + checker枚举type/value exports、source module、declaration merge、foreign duplicate与 P0/P1 structural relations；
2. Node crypto从 fixture literal canonical hex计算 public/testing/additive/P0 SHA-256；
3. own property descriptor、`Object.freeze`、`Object.is` 检查两source service identity；
4. hand-authored metadata/replay fake services与 exact per-method/counter/rejection/response-loss schedule；
5. independent Runtime generation gate验证 capability-before-input-getter、detach/shutdown/stale；
6. A fixture literal baseline复算 + A四文件Git zero diff；
7. source accepted 200/192 suites原样运行，不用 public test替 source self-approval；
8. TestKit same-state、restart/two-kit isolation、capability/evidence/digest；
9. caller/source alias mutation不改变已返回结果；
10. static import/security/priority/package deny。

18 mutants逐个 kill：

1. 修改 A P0 export或method；
2. drift后重签 P0 expected；
3. P1 `export *` / default / namespace；
4. 重导出 foreign `ExactRef/StablePage/EventCursor`；
5. 泄漏 repository/Port/factory/record/window；
6. public value factory接受services；
7. P1 property多/少/改名/换序；
8. clone/wrap/bind/proxy source service；
9. outer未freeze或descriptor writable；
10. capability gate晚于input getter；
11. one source unavailable仍返half-facade；
12. P1 unavailable使 P0失效；
13. stale P1在restart后delegate；
14. metadata call被memoize/retry/silent refresh；
15. replay被pre-fetch/live wake或 swallow `return()`；
16. TestKit创建第二 Session/metadata/journal state或宣称real evidence；
17. privacy property/error/placeholder混入；
18. deep/Adeptify/Nexus/package-owner或 A-file scope越界。

score必须 `18/18`；snapshot update、candidate-generated expected、unused mutant、string-only grep或 `expect.anything()` 不算 kill。

### 7.5 unique write allowlist / denylist

Plan接受 BLOCK-07后，execution唯一allowlist恰好：

1. `packages/sdk/src/session/public-p1.ts`
2. `packages/sdk/src/testing/item-04-p1.ts`
3. `packages/sdk/test/fixtures/item-04/session-public-p1-v1.json`
4. `packages/sdk/test/item-04/public-p1-contract.test.ts`

current Plan仅列1/2/4，漏3，所以目前 product/fixture write allowlist为空。

exact deny：

- A四文件：`session/public.ts`、`testing/item-04.ts`、`session-public-p0-v1.json`、`public-contract.test.ts`；
- 012-B、013及所有 Domain/Application/Port/repository/native/Memory source/test/fixture；
- Runtime/composition/module registry/lifecycle/capability truth；
- root/package/session/testing entrypoint、API Report、dist/generated、package/lock/tsconfig；
- Rust/Cargo/Tauri/ACL/Host；
- other Item/WO/design source（本轮只允许README必要状态投影）；
- extra result/archive/dump directories。

static/import deny：`export *`、default/namespace/dynamic import、deep consumer import、module augmentation/prototype/global/WeakMap registry、repository/Port/Store/Host/RuntimeIdentity/owner/lease/path/body/secret/raw cursor、`Record<string, unknown>`、`any`/double-cast、env/fs/network/clock/random/timer、privacy/Nexus/UI/compat alias。

### 7.6 acceptance matrix

| class | exact acceptance |
|---|---|
| positive | two-service acquisition；4 metadata + 2 replay source methods；P1 TestKit same state |
| negative | unavailable/partial-source/stale；invalid TestKit；source error identity；binding/export drift |
| boundary | exact16 public types/value0、2 facade props、4+2 methods、120 cases、32 fault steps、256 inspect refs |
| concurrency | metadata CAS races、replay next/return、P0/P1 install、shutdown/in-flight、restart/old projections |
| cancel/timeout | metadata no cancel/timer；replay return only；no live wake/prefetch |
| recovery | metadata same-key/inspect；replay new iterator from cursor；TestKit new generation；no auto effect |
| security | no title/tag/query/key/owner/path/body/raw cursor/Port；evidence honest；privacy absent |
| priority | A files/digest exact unchanged；P1 not P0 prerequisite；one-source absence no half facade |
| mutation | 18 named mutants all killed |

### 7.7 Definition of Done

- [ ] 32 blockers全部由唯一owner accepted，pins重算无漂移；
- [ ] 012-B/013/014-A真实 source/fixture/tests accepted；
- [ ] Runtime same-module P0/P1 binding、unavailable/stale/generation accepted；
- [ ] only four B allowlist files changed；A/source/package/Rust fileszero diff；
- [ ] P0 baseline literal byte-equal且未重签；
- [ ] P1 public exact16 type exports、value exports0、foreign/internal/P0 duplicate0；
- [ ] facade exact two properties、outer frozen、service identity exact；
- [ ] metadata4 + replay2 methods delegate once，Promise/iterator/error identity不改写；
- [ ] P1 unavailable/partial/stale source calls0且 P0不受影响；
- [ ] metadata idempotency/CAS/recovery与 replay window/gap/return完全沿 accepted source；
- [ ] TestKit single composition、same P0 state、new-generation restart、evidence none/simulated；
- [ ] fixture 120 local + 536 predecessor = 656 cases，18/18 mutants；
- [ ] 第7.8节13个 direct argv全部 exit0，无skip/todo/only/snapshot update；
- [ ] ITEM-01后置 API Report/tarball/clean consumer绑定 additive bundle digest；
- [ ] unresolved exact为空后才可 handoff。

### 7.8 direct zero-drift validation argv

以下只在全部blocker关闭、四文件allowlist生效、三套predecessor accepted后执行。cwd固定 repository root `.`；argv逐元素直传，无shell/glob/package-script alias；timeout必须终止process tree，expected exit为0。

Focused P1 public contract：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/public-p1-contract.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
```

Accepted metadata/replay source suites：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-metadata.test.ts","packages/sdk/test/item-04/session-directory-metadata.test.ts","packages/sdk/test/item-04/session-readonly-replay.test.ts"],"timeoutMs":420000,"expectedExitCode":0}
```

P0 baseline contract：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/public-contract.test.ts"],"timeoutMs":240000,"expectedExitCode":0}
```

ES2024 / NodeNext strict TypeScript：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/public-p1.ts","packages/sdk/src/testing/item-04-p1.ts","packages/sdk/test/item-04/public-p1-contract.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

Fixture schema/count/order/digest：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import crypto from'node:crypto';const p='packages/sdk/test/fixtures/item-04/session-public-p1-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));if(JSON.stringify(Object.keys(x))!==JSON.stringify(['header','sourcePinSets','cases']))throw new Error('ROOT_KEYS');const h=x.header,c={p0Baseline:12,p1Preimage:12,publicExports:16,typeRelations:16,facadeLifecycle:16,metadataBehavior:16,replayBehavior:16,testingPriorityDeny:16};if(h.recordType!=='header'||h.schemaVersion!==1||h.fixtureId!=='FX-ITEM-04-022'||JSON.stringify(h.caseCounts)!==JSON.stringify(c)||h.localCaseTotal!==120||h.predecessorCaseTotal!==536||h.acceptanceCaseTotal!==656||h.mutationCount!==18)throw new Error('HEADER');if(!Array.isArray(x.cases)||x.cases.length!==120)throw new Error('COUNT');const ids=x.cases.map(v=>v.caseId);if(new Set(ids).size!==120||ids.some((v,i)=>i>0&&v<=ids[i-1]))throw new Error('ORDER');for(const[k,n]of Object.entries(c))if(x.cases.filter(v=>v.category===k).length!==n)throw new Error('CATEGORY_'+k);for(const v of x.cases.filter(v=>v.expected?.kind==='preimage')){if(!/^([0-9a-f]{2})+$/.test(v.expected.canonicalHex))throw new Error('HEX:'+v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.expected.canonicalHex,'hex')).digest('hex');if(d!==v.expected.expectedDigest)throw new Error('DIGEST:'+v.caseId)}if(!Array.isArray(x.sourcePinSets)||x.sourcePinSets.some(s=>!Array.isArray(s.entries)||s.entries.some(e=>e.accepted!==true||typeof e.path!=='string'||e.path.startsWith('/')||!/^sha256:[0-9a-f]{64}$/.test(e.sha256))))throw new Error('PINS');"],"timeoutMs":30000,"expectedExitCode":0}
```

P1 public static surface/security：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/src/session/public-p1.ts',s=fs.readFileSync(p,'utf8');for(const q of ['export *','export default','export as namespace','declare module','prototype','globalThis','Repository','SourcePort','RuntimeIdentity','SessionCoreRecord','CommandRecord','EventWindow','createSessionMetadataApplicationService','createSessionReadonlyReplayApplicationService','process.env','node:fs','fetch(','Date.now','Math.random','privacy'])if(s.includes(q))throw new Error('DENY:'+q);for(const q of ['SessionOperationResourceP1RuntimeApiV1','sessionMetadata','sessionReadonlyReplay','SessionOperationResourceP1ErrorCode'])if(!s.includes(q))throw new Error('MISSING:'+q);"],"timeoutMs":30000,"expectedExitCode":0}
```

P1 testing capability/security：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/src/testing/item-04-p1.ts',s=fs.readFileSync(p,'utf8');for(const q of ['export *','export default','declare module','prototype','globalThis','securityEvidence: \"real\"','durabilityEvidence: \"real\"','metadataStorageEvidence: \"real\"','replayEvidence: \"real\"','Repository','SourcePort','HostPort','AtomicStore','node:fs','node:path','process.env','fetch(','Date.now','Math.random','@adeptify/','Nexus','privacy'])if(s.includes(q))throw new Error('DENY:'+q);for(const q of ['createSessionOperationResourceP1TestKit','session_metadata','session_readonly_replay','securityEvidence','metadataStorageEvidence','replayEvidence'])if(!s.includes(q))throw new Error('MISSING:'+q);"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact four-file product allowlist：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/session/public-p1.ts','packages/sdk/src/testing/item-04-p1.ts','packages/sdk/test/fixtures/item-04/session-public-p1-v1.json','packages/sdk/test/item-04/public-p1-contract.test.ts'].sort();const r=spawnSync('git',['diff','--name-only','--','packages/sdk'],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(/\\r?\\n/u).filter(Boolean).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

A four-file zero-diff：

```json
{"cwd":".","argv":["git","diff","--quiet","--exit-code","--","packages/sdk/src/session/public.ts","packages/sdk/src/testing/item-04.ts","packages/sdk/test/fixtures/item-04/session-public-p0-v1.json","packages/sdk/test/item-04/public-contract.test.ts"],"timeoutMs":30000,"expectedExitCode":0}
```

本文 TypeScript snippets：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-B.md';const ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'ts'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null||bs.length!==8)throw new Error('TS_BLOCKS:'+bs.length);for(const[i,s]of bs.entries()){const o=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true}),ds=(o.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(ds.length)throw new Error('TS_'+i+':'+ds.map(d=>d.code).join(','));}"],"timeoutMs":30000,"expectedExitCode":0}
```

Exact argv JSON：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-B.md',ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10)),f=String.fromCharCode(96).repeat(3),bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'json'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null)throw new Error('UNCLOSED');const xs=bs.map(JSON.parse);if(xs.length!==13)throw new Error('ARGV_COUNT:'+xs.length);for(const[i,x]of xs.entries())if(x.cwd!=='.'||!Array.isArray(x.argv)||x.argv.length<2||!Number.isInteger(x.timeoutMs)||x.timeoutMs<=0||x.expectedExitCode!==0)throw new Error('ARGV_SCHEMA:'+i);"],"timeoutMs":30000,"expectedExitCode":0}
```

Documentation structure：

```json
{"cwd":".","argv":["node","scripts/check-docs.mjs"],"timeoutMs":30000,"expectedExitCode":0}
```

Scoped whitespace：

```json
{"cwd":".","argv":["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-B.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/public-p1.ts","packages/sdk/src/testing/item-04-p1.ts","packages/sdk/test/fixtures/item-04/session-public-p1-v1.json","packages/sdk/test/item-04/public-p1-contract.test.ts"],"timeoutMs":30000,"expectedExitCode":0}
```

本 Action无 Rust source/fixture/Cargo write，所以 Rust gate为 N/A。metadata/replay/native真实 Rust gate必须已在012-B/013/011 accepted evidence中通过；若 B implementation需要新增或修改 Rust，视为 owner/scope gap并停工。

## 8. 失败与恢复

### 8.1 failure matrix

| failure/window | public outcome | recovery owner |
|---|---|---|
| source pin/export/schema drift | precondition failure；B product write0 | corresponding source owner re-accept |
| A baseline missing/drift | contract failure；P1 activation0 | ACT-014-A / ITEM-01 review；不重签 |
| only metadata或only replay ready | P1 whole projection unavailable；P0不变 | module composition owner |
| Runtime not ready/detached/shutdown/stale | unified capability unavailable；source0 | ITEM-02 lifecycle/recompose |
| malformed binding/property descriptor | capability unavailable/fail closed | Runtime + ACT-014-B |
| metadata validation/CAS/idempotency/state error | source exact error | caller/source rules |
| metadata response loss | source same-key/inspect recovery | ACT-012-B；B不retry |
| metadata purge unknown | source reconcile/purge inspection | ACT-012-A/B |
| replay invalid cursor/range/gap/source unavailable | source exact safe error/partial | ACT-013/005 |
| replay iterator response loss/process restart | new iterator from last accepted cursor | caller + ACT-013 |
| TestKit invalid/fault drift | options/contract mismatch；all source0 | testing owner |
| TestKit restart | new p0/p1/generation；old stale | ACT-010/014 testing |
| package/API aggregation failure | official subpath P1 unavailable | ITEM-01；source truth不改 |
| privacy requested | no such P1 property/capability | future `S-10` owner |

### 8.2 rollback boundary

B facade/testing fragment没有 production durable state，所以没有自己的 rollback、compensation或 reconciliation ledger。实现/API mismatch只回退 B四文件；不得修改 A、012-B、013或 durable Session/journal truth。

已经 committed metadata revision、command fact、purge tombstone、canonical event/window或 immutable projection不能由 B回滚。B只原样暴露 source inspect/replay/reconcile路径。

ITEM-01 activation失败也不回滚 accepted B source；由 package owner修复 binding/API/tarball。若失败揭示 P0/source digest drift，回到 Contract review，不现场alias或重签fixture。

### 8.3 crash / response-loss invariants

1. facade无hidden ack/checkpoint/cache/idempotency identity；
2. caller key/revision/cursor原样进入source；
3. unknown effect不自动重发、不生成new key、不silent latest；
4. replay partial/gap不补猜，Provider/Tool/network/write始终0；
5. Runtime restart只能取得new projection，old不可复活；
6. TestKit restart evidence保持simulated/none；
7. P1 unavailable不会污染 P0；
8. P0 baseline/A files不因B error被改写。

### 8.4 handoff

accepted handoff只包含：

- 012-B/013/014-A/Runtime source pin表；
- P0 baseline、P1 public/testing/additive bundle literal digests；
- 四文件 diff；
- 120/536/656 case counts、18 mutation与 assertion summary；
- 13 direct command结果；
- ITEM-01 API Report/tarball/clean consumer activation ref；
- unresolved exact `[]`。

不创建额外结果目录。任何 unresolved、source drift、A diff、P0 baseline rewrite、privacy symbol或 partial facade都拒绝 handoff。

## 9. 开工顺序

### 9.1 exact unlock sequence

1. 按 canonical 顺序 accepted ACT-003～011/012-A及其真实 native/Memory sources；
2. accepted 012-B exact metadata source、`FX-020`与36项blockers；
3. accepted 013 exact readonly replay source、`FX-010`与30项blockers；
4. accepted 014-A四文件、`FX-021`、39项blockers与 literal P0 baseline；
5. ITEM-02/01接受 same ITEM-04 module的 P0/P1 projection reader、generation/lifecycle/unavailable；
6. ITEM-04上收本页 property/export/error/testing/preimage/fixture/priority/lifecycle target，解决 source/public circular gates；
7. ITEM-04 Plan登记 `FX-022`、四文件allowlist与13 direct descriptors；
8. 重算全部pins，逐项关闭32 blockers；review后才可 `design=ready`；
9. 所有真实前置accepted且四文件scope生效后才可 `execution=ready`；
10. executor顺序：fixture literal → public-p1 explicit types → testing single composer → contract test；
11. 13 direct gates全exit0、18/18 mutants、A zero diff；
12. ITEM-01独立做 additive API Report/tarball/clean consumer；
13. reviewer复核 owner/source/P0 isolation/capability/security/recovery后关闭 Action。

### 9.2 current handoff

- `design=incomplete`；
- `execution=blocked`；
- product/fixture write allowlist当前为空；
- exact blockers=32；
- 当前唯一推进链：source producers → 014-A baseline → Runtime binding → ITEM-04 public/testing Contract → ITEM-01 package cut；
- executor不得用 barrel/stub/alias/ambient type/service injection/global registry/second store/empty entrypoint/deep import或 TestKit fake伪造 ready。
