# WO-ITEM-03-022 技术任务书

> 本页已完成逐任务技术审计，但 compatible route/auth posture、P1 Model binding、ITEM-12 network enforcement、ITEM-02 typed Host protocol、ACT-012 network executor与Rust workspace尚未形成accepted fixed point。第4～8节是供唯一source owner上收的完整目标设计；不授权执行者先写URL parser、Model patch、generic invoke、Rust孤岛module、fixture或Mock成功路径。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-022` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / CTR-ITEM-03-011 target `1` / Host endpoint profile protocol target `1` / FX-ITEM-03-014 target `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-022交付的是“App显式配置一个OpenAI-compatible endpoint，并让后续ModelCall只能经Host验证后的opaque route使用它”，不是公开URL client，也不是给JS一个base URL。Domain只接受closed locator intent；Rust Host唯一解析、规范化、初始DNS分类并持有raw locator/profile；真正每次DNS/connect/TLS/send和redirect规则仍由ACT-012 + ITEM-12 enforcement执行。endpoint不可用、stale、retiring或Host能力缺失时必须fail closed，绝不能退回OpenAI、Provider default、环境变量或adapter内置hostname。

P1 endpoint-to-Model关系不能修改P0 `ModelDefinition`。目标fixed point使用ACT-022唯一拥有的weak exact-ref binding：binding引用exact Model revision与exact endpoint revision；Model或endpoint更新/删除后旧binding自然stale，use全量重验并拒绝。它不是第二Model writer，也不允许latest lookup。ACT-022对外管理endpoint/binding，对内给ACT-012一个frozen route binding；network dispatch、Credential、Policy、Attempt和Provider parser仍各归原owner。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-022-01` | 直接前置ACT-001/004/007均`ready / blocked`且未accepted；compatible adapter exact identity、Model exact read/CAS和typed Admin source尚无真实exports | ITEM-03 ACT-001/004/007及其前置 | 先accepted真实provider binding、openai-compatible `1.0.0`和Model catalog source；ACT-022只type-import exact adapter/model declarations |
| `BLOCK-03-022-02` | ACT-012仍`incomplete / blocked`；two-stage network Port、route profile、native at-most-once dispatch、DNS/TLS/redirect与error truth都未accepted | ITEM-03 ACT-012 + ITEM-02/12 owners | accepted WO012 target或byte-equivalent network executor；ACT-022只交付opaque endpoint route binding，不实现HTTP/dispatch ledger |
| `BLOCK-03-022-03` | Plan列`WO-ITEM-12-007-A`，但该WO本身占位且是Mock/audit/conformance；真实network target/per-touch assert/hard-deny分别在WO12-005/006且也`incomplete / blocked` | ITEM-12 ACT-005/006/007 + ITEM-03 dependency owner | 依赖DAG改为accepted WO12-005/006 producer + 007 conformance后置；冻结public/private/loopback/DNS/redirect/capability-loss规则和exact Policy target |
| `BLOCK-03-022-04` | WO06-006虽design ready但execution blocked；更关键的WO06-005 freeze/resolve source仍`incomplete / blocked`且Plan没列producer | ITEM-06 ACT-005/006 + ITEM-03 dependency owner | accepted typed Admin CRUD/query/delete、freeze/use guard与attachment source；Plan补真实WO06-005 edge，不能凭CTR ID仿造freeze receipt |
| `BLOCK-03-022-05` | current ITEM-02 Host manifest固定16个command/6个capability，明确没有endpoint/network；无typed bridge、command、ACL、state、Cargo dependency或capability truth | ITEM-02 Host protocol/composition owner | additive accepted `model.endpoint-profile@1`与ACT012 `model.network@1` manifest/bridge/ACL/registration；App/ACT022不能generic invoke或自建Tauri command |
| `BLOCK-03-022-06` | 仓库当前没有`crates/`或任何Cargo workspace；Plan中的两个Rust文件路径和`prologue-host-tauri` package均不存在 | ITEM-02 Rust/Tauri Host bootstrap owner | 先accepted真实workspace/crate/lib/build/permissions/dependencies/HostState；本WO只能在已注册narrow module上实现endpoint profile与focused test |
| `BLOCK-03-022-07` | 仅新增`src/model_endpoint.rs`不会被plugin注册且无法从TS Port到达；Plan也没有Tauri adapter/source-binding文件 | ITEM-02 typed bridge owner + ITEM-03 ACT-022 Plan owner | accepted typed bridge后将第6.6节adapter/admin-registration纳入allowlist；禁止direct `invoke`、ambient interface或dead Rust module制造通过 |
| `BLOCK-03-022-08` | current `ModelDefinition/ModelSnapshot`没有endpoint字段，但`ModelEndpointApi.bindModel`返回`ModelMutationReceipt`；实现必然修改P0 Model schema/fingerprint/facade | ITEM-03 CTR-ITEM-03-003/011 + ACT-019/020 | 接受第5.1节独立weak `ModelEndpointBinding*V1` source；`bindModel`不写Model且不返回P0 receipt，P0 baseline保持byte-identical |
| `BLOCK-03-022-09` | current API没有get/clear binding、binding CAS revision、binding receipt、resolution/use Port或stale lifecycle | ITEM-03 ACT-022 | 上收第5.1～5.3节binding create/update/get/clear/resolve Contract、preimages与exact weak-reference semantics |
| `BLOCK-03-022-10` | ACT008 `ModelResolutionReceipt`没有endpoint revision/profile/digest；直接加optional field会改变P0 receipt digest和WO019 baseline | ITEM-03 ACT-008/019/020/022 | 接受独立P1 `ResolvedModelEndpointBindingV1` wrapper/use seam；P0 Model resolution保持byte-identical，P1 call composition显式取得wrapper |
| `BLOCK-03-022-11` | current Model schema强制`credentialRef`且ACT008总会校验credential；M-09本地endpoint常需no-auth，current locator又没有typed auth posture | requirements/M-09 + ITEM-03 Model/Credential/endpoint owners | 产品/Contract接受`none | bearer_from_model_credential` closed mode及P1 resolution行为，或明确M-09 schema1只支持bearer；未裁决前不能宣称“本地/任意”完整 |
| `BLOCK-03-022-12` | current locator没有schema version/normalization、host grammar、default port、path-prefix grammar、auth mode、canonical bytes或digest | ITEM-03 CTR-ITEM-03-011 + ITEM-12 hard-deny owner | 接受第4.2/5.1/5.5节closed fields与Host canonicalization；JS只做shape/bounds，不声称IP/DNS安全 |
| `BLOCK-03-022-13` | `pathPrefix`与“禁止arbitrary request path”冲突；compatible adapter只产fixed routeKey但base-path join规则未冻结 | ITEM-03 ACT-004/012/022 route Contract | 固定safe segment-only prefix + exact join到`openai-compatible.chat-completions.v1` suffix；禁止query/fragment/percent/backslash/dot segment/double slash |
| `BLOCK-03-022-14` | openai-compatible route/auth profile在WO012仍是明确blocker；endpoint不能从hostname/model/provider/env猜path/header | ITEM-03 route/auth profile owner | accepted route suffix、method、content-type与auth mode→Host header mapping；Authorization永不由JS/fixture返回 |
| `BLOCK-03-022-15` | current `opaqueEndpointRef/safeOrigin/locatorFingerprint/policyFingerprint`没有Host-issued proof、profile digest、endpoint revision/owner binding或codec | ITEM-02 Host endpoint-profile owner + ITEM-03 domain owner | 接受第5.4/5.5节Host receipt/profile/snapshot preimages；Application复验后只持久化safe projection和opaque refs |
| `BLOCK-03-022-16` | current snapshot state `denied|reauth-required`混合注册hard-deny、dynamic Policy与Model Credential状态；endpoint本身没有credential且denied locator不应持久化ready row | ITEM-03 CTR-ITEM-03-011 | 接受第4.4/5.1节durable `ready|reconciliation_required`；hard deny返回error不建row，reauth在ModelCall/Credential链返回，不写Endpoint state |
| `BLOCK-03-022-17` | Endpoint与binding没有typed Admin registration/codec/filter/summary/delete declaration；Plan缺registration source文件 | ITEM-03 ACT-022 + ITEM-06 Admin owner | accepted endpoint + weak binding registration，同一domain声明binding不是delete-blocking active reference；get/list/CAS/cursor只经TypedAdminService |
| `BLOCK-03-022-18` | Host profile prepare + Admin commit是跨owner双写；register/update/delete在每个response-loss/crash fence的old/new/orphan/cleanup truth未冻结 | ITEM-03 endpoint application + native profile owner + Admin owner | 接受第4.5～4.8节native idempotency ledger、Admin ledger、inspect/resume和cleanup pending；unknown不得新profile/新key重试 |
| `BLOCK-03-022-19` | update/delete与in-flight ModelCall缺线性化：直接删除Host profile可能破坏已取得freeze/use，先删Admin又可能让stale call在Host继续authorize | ITEM-03 ACT-012/022 + ITEM-06 freeze owner + native profile owner | accepted prepare/use/retire顺序：native begin-retire先阻止新authorization，already-issued dispatch token按ACT012 truth完成，Admin CAS/tombstone后cleanup |
| `BLOCK-03-022-20` | endpoint binding add/clear与Model/endpoint update/delete无原子跨rowtransaction | ITEM-03 ACT-022 | 明确binding是weak exact selector：race可留下stale row但use全量重验、dispatch0；不得建reverse index、JS mutex或last-write-wins假装atomic |
| `BLOCK-03-022-21` | public HTTPS、literal IP、`localhost`/loopback IPv4/IPv6、mixed DNS、rebinding、metadata/reserved ranges和port policy未由accepted corpus闭合 | ITEM-12 hard-deny + Rust Host owner | accepted versioned IP/host/port corpus；所有DNS answers必须同一allowed class，connect绑定checked address并再次assert |
| `BLOCK-03-022-22` | current Contract说redirect每次重验，WO012 target schema1却`redirectPolicy=deny`；ACT022无法自行选择follow posture | security/route product owner + ITEM-12/03 | schema1固定`deny`或接受per-hop assert设计；本页目标选择`deny`，任何follow须新schema/security review，未上收前blocked |
| `BLOCK-03-022-23` | endpoint registration初始DNS检查与真实dispatch DNS/check含义未分开，可能把旧DNS receipt当future authorization | ITEM-03/12 Host Contract | 初始prepare只证明当次分类并生成profile；每次ACT012 prepare/execute必须fresh DNS/connect assert，registration `ready`不等于reachable |
| `BLOCK-03-022-24` | errors缺Admin cursor/idempotency/native profile unknown/contract contradiction的closed precedence和safe context | ITEM-03 endpoint error owner，消费ITEM-02/06/12 codes | 接受第5.6节closed error union/mapping；raw locator/IP/DNS/TLS/header/credential/path/owner/cause不跨boundary |
| `BLOCK-03-022-25` | FX-ITEM-03-014只有一句matrix，没有locator/profile/binding/admin/native ledger/preimage/recovery/concurrency或independent oracle | ITEM-03 ACT-022 Plan | 接受第7.1节exact 96-case fixture、independent TS/Rust URL/IP/digest oracle和call-count matrix |
| `BLOCK-03-022-26` | scripted Host无法证明DNS rebinding、socket target、TLS、redirect、native ledger、ACL或cross-process crash；current TestKit source也未accepted | ITEM-02/12 real Host + ITEM-03 ACT-020/022 | TypeScript scripted surface固定security/durability/network evidence none；真实Rust gates与ACT012 end-to-end loopback gate必须另过 |
| `BLOCK-03-022-27` | current七文件scope缺`admin-registration.ts`和Tauri adapter，又把Rust module归ITEM-03但Host registration/Cargo/ACL归ITEM-02 | ITEM-03 Plan + ITEM-02 Host owner | 接受第6.6节九文件本WO scope及上游Host-owned registration files；若existing accepted bridge可消除adapter，必须pin exact source而非临时内联 |
| `BLOCK-03-022-28` | ACT020 endpoint manifest仍复制current six-method shape、state union与`ModelMutationReceipt`，且package acquisition未accepted | ITEM-03 ACT-020/022 + ITEM-01 | ACT022先成为public source owner；ACT020随后byte-identical re-export本页accepted types，P0 baseline不变并跑API Report/tarball/clean consumer |

解锁顺序：先关闭`01～07/21～23/26`的Provider/Admin/Policy/Host/Rust/network source；再上收`08～17/20/24/27/28`的P1 binding、locator/profile、public/runtime/package fixed point；最后验收`18/19/25`的跨ledger crash、use-retire race与独立oracle。二十八项全部accepted前design不能改`ready`；所有真实producer accepted前execution不能改`ready`。

## 1. 功能与目标

### 1.1 用户结果

本任务目标交付P1 **local/custom OpenAI-compatible endpoint管理与显式Model binding**：

- App用typed locator注册public HTTPS或Host-verified loopback HTTP(S) endpoint；JS/public output不持有可执行URL、raw path、header或credential。
- Host返回owner-bound opaque endpoint/profile refs、safe origin、classification与tamper-evident receipt；初始DNS分类和每次dispatch revalidation含义分开。
- Endpoint register/update/delete/get/list具备typed Admin CAS、幂等、single-use cursor与crash recovery；unknown不伪装成功。
- App显式把exact Model revision绑定到exact endpoint revision，也可get/clear；关系是weak selector，不修改P0 Model row。
- P1 ModelCall在dispatch前解析并冻结exact endpoint binding；stale/deleted/unavailable/denied均network=0，绝不fallback Provider default。
- loopback no-auth与bearer-from-Model-Credential姿态在上游裁决后由closed mode表达；永不接受raw header/key/string credential。
- ordinary tests零外网/真实key；真实Host Rust gate证明URL/IP policy/native profile，ACT012后置gate证明connect-time rebind/redirect/no-fallback。

覆盖`M-09`、`CTR-ITEM-03-011`、`BEH-ITEM-03-003/011/019`。它不进入M2/M8 P0完成门。

### 1.2 明确非目标

- 不提供generic HTTP/fetch/URL API、proxy/PAC、WebSocket、arbitrary method/header/query/fragment/path、TLS bypass、certificate pin override或DNS override。
- 不实现OpenAI-compatible协议探测、brand/model/hostname heuristic、自动能力升级、fallback parser或endpoint-specific payload patch；ACT004 adapter保持portable `1.0.0`。
- 不执行Provider request、stream/parser、retry/failover/diagnostic；真正dispatch归ACT010/012/015/018。
- 不读/写Credential secret、不生成Authorization、不接受env/key/path/string credential；auth注入归Credential/Host。
- 不写P0 ModelDefinition/ModelSnapshot/ModelResolutionReceipt/P0 facade；不创建第二Model repository或latest resolution。
- 不拥有Policy evaluator/hard-deny corpus、Approval、Effect、Attempt fence、network ledger、event或ResultResource。
- 不把endpoint connectivity/policy/credential状态写成长期“health”；`ready`只表示配置+Host profile已确认，不表示当前reachable。
- 不把weak binding建成reverse index/active reference repository；stale binding显式失败。
- 不公开Host Port/profile/use token/Admin registration/codec/locator proof；consumer只从P1 facade取得public API。
- 不创建artifact/evidence目录、真实smoke输出或Adeptify/Nexus/UI DTO。

## 2. 必要背景与系统边界

### 2.1 三层事实

1. **Public intent：** closed locator fields、adapter exact ref、auth mode与Admin command。
2. **Host profile truth：** raw locator/canonical host/path、initial DNS classification、opaque profile、native idempotency/retire ledger；只有Host持有。
3. **Model binding：** ACT022 durable weak exact refs；use时结合Model/endpoint/freeze facts生成ephemeral route binding。

safe origin、class和fingerprint是Host-issued safe projection，不是可执行URL。network executor只能接受opaque route/profile binding，不能把safeOrigin重新解析成target。

### 2.2 唯一owner矩阵

| 事实/模块 | 唯一owner | ACT022行为 |
|---|---|---|
| Runtime identity/Host manifest/typed bridge | ITEM-02 | 消费verified owner/capability；不generic invoke |
| Typed Admin/CAS/cursor/freeze/attachment | ITEM-06 | 实例化endpoint/binding registration；不复制primitive |
| Policy/Approval/hard-deny/per-touch assert | ITEM-12 | Host/profile/network消费；不复制规则 |
| Model/Provider adapter/compatible protocol | ITEM-03 ACT001/004/007/008 | exact read/validate；不写Model/parser |
| Endpoint + weak binding domain/application | ITEM-03 ACT022 | public管理、canonical preimage、orchestration唯一owner |
| Raw locator/profile/DNS classification/retire | native Host endpoint-profile service | ACT022通过narrow Port调用 |
| Credential/network dispatch/at-most-once | ACT012 + ITEM-02/12 Host | 消费resolved route；ACT022不dispatch |
| P1 public facade/package | ACT020 + ITEM-01 | byte-identical re-export/acquisition |

### 2.3 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer/version |
|---|---|---|---|---|---|
| endpoint admin | locator/adapter/CAS/key/signal | safe snapshot/mutation receipt/page | endpoint/admin/cursor/reconcile | scripted Admin+Host；security none | App settings/ITEM27/30；schema1 |
| weak binding | exact model+endpoint+binding CAS/key | binding snapshot/receipt | stale/not-found/revision/idempotency | deterministic typed Admin | P1 ModelCall/App；schema1 |
| resolve bound route | accepted exact Model resolution + endpoint binding | private frozen route binding | stale/denied/unavailable/reconcile | scripted Host/use source | ACT012/015；internal1 |
| Host endpoint profile | owner-bound locator/profile/retire identity | opaque refs/safe proof/status | closed Host/profile errors | fake resolver/ledger；no real security | ACT022 + ACT012；capability1 |

Breaking：locator/auth/class/state/binding/source owner/profile/route/preimage/DNS/redirect/error/use-retire语义变化。Additive：新auth/route/locator feature须新schema/minor + security review；不能静默改schema1。

## 3. 架构位置与调用链

### 3.1 register/update调用链

```text
App → P1 facade.modelEndpoints.register/update
→ ACT022 Application closed validation + command/profile preimages
→ Model/adapter exact-read validation（no callback execution）
→ ModelEndpointHostPort.prepareProfile（raw locator only crosses narrow Host boundary）
→ Host parse/canonicalize + hard-deny + initial DNS classify
→ native idempotent opaque profile receipt
→ endpoint TypedAdminService create/update CAS
→ safe snapshot + mutation receipt
→ update success后Host retire old profile（cleanup may be pending）
```

Host prepare成功但Admin未commit的profile是private orphan，public不可见；same key重放/inspect才能完成或清理。

### 3.2 binding/use调用链

```text
App bindModel(exact Model ref, exact Endpoint ref)
→ exact Model read + exact Endpoint read + adapter equality
→ weak binding TypedAdmin CAS
→ binding receipt（Model write=0）

P1 ModelCall
→ accepted P0 ModelResolutionReceipt
→ ACT022 resolveBoundEndpoint(exact resolution)
→ binding exact get → Model exact revalidation → Endpoint freeze/use
→ private ResolvedModelEndpointBindingV1
→ ACT012 network prepare binds route/profile + request/credential/policy/Attempt digest
→ native profile authorization vs retire linearization
→ DNS/connect/TLS/send through ITEM12 asserts
```

unbound compatible Model、stale binding、endpoint unavailable或profile mismatch均dispatch0；调用链没有provider-default branch。

### 3.3 delete调用链

```text
App delete exact endpoint revision
→ validate + endpoint exact read
→ Host beginRetire(profile, command identity)  # first denies new profile authorizations
→ endpoint Admin tombstone CAS
→ Host finishRetire / cleanup in-flight resources
→ deletion receipt cleanup=complete|pending
```

bindings不级联删除；它们成为stale并在use时拒绝。clear由App显式执行。beginRetire成功但Admin tombstone未知时endpoint对新use fail closed，并只允许same command inspect/resume。

### 3.4 模块职责

| 文件 | 唯一职责 | 禁止 |
|---|---|---|
| `domain/model-endpoint.ts` | locator/endpoint/binding schemas、validators、pure reducer、canonical bytes/digests/error projection | I/O、URL/DNS security claim、Store/Host/Model write |
| `model-endpoint-admin-registration.ts` | endpoint+weak-binding typed Admin codecs/filter/summary/declaration | Host/network、第二Admin primitive、reverse index |
| `ports/model-endpoint-host.ts` | narrow prepare/inspect/begin-retire/finish-retire Contract | generic URL/client/invoke/Policy evaluator |
| `adapters/model-endpoint-host-tauri.ts` | typed bridge↔Port exact mapping/validation/redaction | direct invoke、URL parsing、fallback |
| `application/model-endpoint-admin.ts` | CRUD/binding/resolve orchestration、step identities、recovery | repository/Store direct、Model mutation、network send |
| Rust `model_endpoint.rs` | native profile parser/classifier/ledger/opaque refs/retire | plugin registration/ACL/Cargo owner、Provider HTTP parser |
| two tests + fixture | independent oracle/Host parity/race/security | real external network/key、candidate expected generation |

## 4. 技术逻辑

### 4.1 local closed validation

所有public/Port input先验证plain closed own-data object，拒绝missing/extra/symbol/inherited/accessor/class/array/proxy/coercion/explicit undefined。copy后再await；output fresh copy/deep freeze。JS validation只证明shape/bounds：

- `schemaVersion=1` exact。
- endpointId safe ASCII 1～128 bytes，首字符alphanumeric，其余只允许alphanumeric、`.`、`_`、`:`、`@`、`-`；不trim/normalize/case-fold。
- exact refs只走accepted validator；adapter必须是accepted `openai-compatible` descriptor/ref/digest exact identity。
- `scheme=https|http`；host 1～253 ASCII bytes，无whitespace/control/userinfo/path/query/fragment/percent/backslash；port integer1～65535。
- pathPrefix UTF-8 1～256 bytes，必须以single `/`开始；`/`或1～8个segment，每segment1～64 ASCII bytes，只允许alphanumeric及`-._~`；拒绝`.`、`..`、empty/double slash、trailing slash（root除外）、percent/backslash/query/fragment。
- auth mode exact `none | bearer_from_model_credential`；不含header name/value、credential ref或secret。
- idempotency key复用accepted safe identifier1～256 bytes；expected revision/binding revision为integer范围，create binding使用0。
- list limit1～200；cursor 1～4096 UTF-8 bytes/无C0/DEL、opaque不decode；class filter排序unique。

Host必须重新closed-decode全部字段并做唯一canonical parser；JS通过不构成network授权。

### 4.2 Host locator classification

schema1目标规则：

1. `http`只允许exact loopback class；`https`允许public或loopback。
2. hostname只接受ASCII lower-case canonical DNS name，无trailing dot/wildcard/underscore/IDN；IPv4必须canonical dotted decimal；IPv6必须canonical text且public safeOrigin加brackets。Host拒绝非canonical而非silent rewrite。
3. loopback只接受literal loopback IPv4、exact `::1`或exact `localhost`；`localhost`全部DNS答案必须loopback。非loopbackprivate永远deny。
4. public hostname每个DNS答案必须是accepted global-unicast public class；empty、mixed public/private、unspecified、private、link-local、carrier NAT、multicast、documentation/benchmark/reserved、metadata与IPv4-mapped等价deny。
5. initial prepare可做DNS分类但只证明该次profile receipt；ACT012每次真实dispatch重新DNS、逐IP检查并connect到同一checked address，禁止HTTP client隐式二次解析。
6. redirect schema1固定deny；response Location不follow。未来follow必须新schema并对每hop新Policy/Host assert。
7. system/env proxy、PAC、DNS override、TLS disable、SNI/Host header override均disabled；caller不能选择。
8. safeOrigin exact为scheme + canonical host + explicit port，IPv6加brackets；不含pathPrefix/auth/query/fragment/userinfo。默认端口也保留explicit，避免同一profile多字符串。

具体IP corpus bytes由ITEM12/Rust唯一source冻结；Domain fixture引用version/digest，不复制第二安全表。

### 4.3 route/auth join

- adapterRef只能是accepted portable `openai-compatible` exact semantic version；unknown/official OpenAI/Anthropic adapter均input invalid。
- routeKey fixed `openai-compatible.chat-completions.v1`，method POST，adapter public header仅content-type。
- Host path exact join为`pathPrefix == "/" ? fixedSuffix : pathPrefix + fixedSuffix`；fixedSuffix由route profile source冻结并以`/`开头。不能caller提供full request path。
- auth `none`时Host禁止Authorization/header injection；`bearer_from_model_credential`时ACT012只消费accepted Credential use token并在Host注入fixed auth profile，JS永远无header/key。
- endpoint profile/binding/model provider adapter三者必须exact相等；任何drift dispatch0。

### 4.4 endpoint/binding state

Public endpoint durable state closed：

```text
absent -- register Host profile + Admin create --> ready(revision1)
ready(rN) -- update Host new profile + Admin CAS --> ready(rN+1), old cleanup pending|complete
ready(rN) -- beginRetire + Admin tombstone --> deleted, cleanup pending|complete
any uncertain cross-owner outcome --> reconciliation_required (not normal ready projection)
```

`MODEL_ENDPOINT_DENIED`不建row；`reauth_required`属于ModelCall/Credential error，不是endpoint state。Host capability transient unavailable返回error，不改durable row。

Binding closed：

```text
absent -- bind expectedBindingRevision=0 --> active(bindingRevision1)
active(rN) -- rebind exact expected --> active(rN+1)
active(rN) -- clear exact expected --> tombstoned
```

binding引用exact Model/endpoint refs和fingerprints。任一target update/delete后binding仍可inspect但resolve返回`MODEL_ENDPOINT_BINDING_STALE`；不自动follow latest、不级联、不fallback。

### 4.5 register控制顺序

1. local closed validation、adapter descriptor exact validation、canonical locator/command digest；失败Host/Admin/Model/network0。
2. 读取adapter attachment descriptor仅证明identity，不resolve callback、不执行Provider。
3. `host.prepareProfile`恰好一次：native ledger按owner × target endpoint revision × step key保存intent/profile receipt；same identity/same fingerprint replay原receipt，different conflict。
4. Application复验endpoint target、adapter、class、safeOrigin、locator/policy/profile/receipt digests；malformed为reconcile，Admin0。
5. endpoint TypedAdmin create恰好一次，definition只存safe Host projection/opaque refs/digests/auth mode，不存raw host/path。
6. 复算mutation receipt，fresh freeze返回。Admin response loss用同public key重放，不新profile。

Host deny/invalid在Admin create前稳定失败；Host outcome unknown只能inspect same profile identity，不能换key重prepare。

### 4.6 update控制顺序

1. validate exact current ref/expected revision/replacement/key；endpoint exact get一次。
2. reject adapter drift unless replacement exact compatible descriptor；compute target revision N+1 and new profile intent。
3. Host prepare new profile same-key once；validate receipt。
4. Admin update CAS swaps complete safe definition tonew profile；CAS loser不retire winner/current profile，只retire own unreferenced candidate或标cleanup pending。
5. commit success后begin/finish retire old profile；old already-authorized ACT012 dispatch可按native ledger完成，新authorizationdeny。
6. cleanup response loss不回滚new Admin row；receipt `cleanup=pending`，same cleanup identity inspect/resume。

### 4.7 delete控制顺序

1. validate/get exact current endpoint；derive delete/retire preimages。
2. Host beginRetire once是linearization：阻止new authorization，但不伪装已完成in-flight network。
3. beginRetire denied/unknown时Admin tombstone0；inspect same identity only。
4. Admin delete exact revision/key；binding是weak selector，不作为delete-blocking active reference。
5. tombstone success后Host finishRetire；cleanup may pending。get/list不再返回endpoint，stale binding resolve失败。
6. Admin CAS loss且Host已retiring：same command resume；不得开放profile或换key再delete。

### 4.8 bind/resolve控制顺序

Bind：validate → exact Model get → endpoint get → exact compatible adapter/fingerprint match → binding typed Admin CAS。Model/Endpoint mutation count0。两target在commit前变化可留下stale weak binding，这是accepted；use会拒绝。

Resolve：

1. validate accepted `ModelResolutionReceipt` digest；binding exact get by modelRef；absent compatible route=`MODEL_ENDPOINT_UNAVAILABLE`。
2. exact Model get/recompute fingerprint and adapter；endpoint exact get/freeze/recompute snapshot/profile digest。
3. revalidate binding refs/fingerprints、route/auth/class；任一drift=`MODEL_ENDPOINT_BINDING_STALE`。
4. return private frozen `ResolvedModelEndpointBindingV1`；不含raw locator/safeOrigin executable URL/header/credential/use token。
5. ACT012 binds this projection intonetwork request digest and asksnative Host toauthorize/consume profile at dispatch fence；ACT022不发送请求。

### 4.9 idempotency、CAS、concurrency

- endpoint public mutation identity `owner × operation × idempotencyKey`；command fingerprint含target/expected revision/locator/adapter/auth/profile policy版本。same replay old receipt；different input conflict beforenew Host/Admin effect。
- Host step keys由public identity + fixed step label派生并全量保留；不能使用random/time/revision winner补key。
- Admin CAS决定endpoint/binding revision winner；Host profile candidate不决定Admin winner。
- two register same endpoint ID不同keys：一个Admin winner；loser candidate private cleanup，不覆盖。
- update/update、update/delete、bind/rebind、bind/clear分别只有CAS winner；delete beginRetire赢后new profile authorization0。
- binding race只产生winner或stale weak row，不建reverse index、不跨rowlast-write-wins。
- Runtime restart旧process attachment/use lease失效；durable Admin/native ledger保留，new bridge inspect/resume exact identity。

### 4.10 crash/response-loss/restart

| fence | durable truth | recovery |
|---|---|---|
| before Host prepare | none | same full command safe |
| Host prepare intent before profile | native prepared/unknown | inspect same identity；no new profile |
| profile committed before response | native profile exists | same prepare replay receipt |
| profile response before Admin create | private orphan candidate | same Admin command completes；orphan cleanup afterdeterministic rejection |
| Admin commit before public response | endpoint ready | same command replays original receipt |
| update Admin swap before old retire | new ready、old profile cleanup needed | no rollback；retire same cleanup key |
| delete beginRetire before Admin tombstone | endpoint visible but unavailable fornew use | same delete resume；no reopen |
| tombstone before finishRetire | public deleted、cleanup pending | finish/inspect same identity |
| binding commit response loss | binding winner durable | same key replay |
| profile authorization vs retire | native one linearization winner | authorized dispatch followsACT012；loser dispatch0 |
| Runtime/process restart | old facade/attachment/cursor invalid | newRuntime reattach/inspect durable truth |
| native/Admin contradiction | reconciliation required | owner repair/tooling；no fallback/recreate |

No rollback of externally visible committed Admin row/native retire. Compensation仅清理unreferenced profile；不能删除可能已被winner引用的profile。

## 5. Contract

### 5.1 target public schema（待上收CTR-ITEM-03-011）

```ts
export type ModelEndpointClassV1 =
  | "public-https"
  | "loopback-http"
  | "loopback-https";

export type ModelEndpointAuthenticationV1 =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "bearer_from_model_credential" }>;

export interface ModelEndpointLocatorV1 {
  readonly schemaVersion: 1;
  readonly scheme: "https" | "http";
  readonly host: string;
  readonly port: number;
  readonly pathPrefix: string;
  readonly authentication: ModelEndpointAuthenticationV1;
}

export interface ModelEndpointRegisterInputV1 {
  readonly schemaVersion: 1;
  readonly endpointId: string;
  readonly locator: ModelEndpointLocatorV1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ModelEndpointUpdateInputV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
  readonly replacement: Readonly<{
    locator: ModelEndpointLocatorV1;
    adapterRef: ExactRef<"provider-adapter">;
  }>;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ModelEndpointDeleteInputV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface ModelEndpointListInputV1 {
  readonly schemaVersion: 1;
  readonly classes?: readonly ModelEndpointClassV1[];
  readonly adapterRef?: ExactRef<"provider-adapter">;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelEndpointSnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly routeProfileRef: ExactRef<"model-network-route-profile">;
  readonly class: ModelEndpointClassV1;
  readonly safeOrigin: string;
  readonly authentication: ModelEndpointAuthenticationV1;
  readonly locatorFingerprint: `sha256:${string}`;
  readonly policyFingerprint: `sha256:${string}`;
  readonly profileDigest: `sha256:${string}`;
  readonly state: "ready" | "reconciliation_required";
  readonly cleanup: "complete" | "pending";
  readonly snapshotDigest: `sha256:${string}`;
}

export interface ModelEndpointMutationReceiptV1 {
  readonly schemaVersion: 1;
  readonly operation: "register" | "update" | "delete";
  readonly ref: ExactRef<"model-endpoint">;
  readonly currentSnapshot?: ModelEndpointSnapshotV1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly hostReceiptDigest: `sha256:${string}`;
  readonly adminReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly cleanup: "complete" | "pending";
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelEndpointBindingInputV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly endpointRef: ExactRef<"model-endpoint">;
  /** 0 creates；positive value CAS-rebinds. */
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelEndpointBindingClearInputV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly expectedBindingRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelEndpointBindingSnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint-binding">;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly endpointSnapshotDigest: `sha256:${string}`;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly bindingRevision: number;
  readonly bindingDigest: `sha256:${string}`;
}

export interface ModelEndpointBindingReceiptV1 {
  readonly schemaVersion: 1;
  readonly operation: "bind" | "clear";
  readonly modelRef: ExactRef<"model">;
  readonly currentBinding?: ModelEndpointBindingSnapshotV1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly adminReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelEndpointPageV1 {
  readonly schemaVersion: 1;
  readonly items: readonly ModelEndpointSnapshotV1[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export interface ModelEndpointApiV1 {
  register(input: Readonly<ModelEndpointRegisterInputV1>): Promise<Readonly<ModelEndpointMutationReceiptV1>>;
  update(input: Readonly<ModelEndpointUpdateInputV1>): Promise<Readonly<ModelEndpointMutationReceiptV1>>;
  delete(input: Readonly<ModelEndpointDeleteInputV1>): Promise<Readonly<ModelEndpointMutationReceiptV1>>;
  get(ref: ExactRef<"model-endpoint">): Promise<Readonly<ModelEndpointSnapshotV1>>;
  list(input: Readonly<ModelEndpointListInputV1>): Promise<Readonly<ModelEndpointPageV1>>;
  bindModel(input: Readonly<ModelEndpointBindingInputV1>): Promise<Readonly<ModelEndpointBindingReceiptV1>>;
  getModelBinding(modelRef: ExactRef<"model">): Promise<Readonly<ModelEndpointBindingSnapshotV1>>;
  clearModelBinding(input: Readonly<ModelEndpointBindingClearInputV1>): Promise<Readonly<ModelEndpointBindingReceiptV1>>;
}
```

Delete receipt的`currentSnapshot`必须absent；register/update必须present。Binding clear的`currentBinding` absent；bind/rebind present。optional property缺省不允许显式undefined。

### 5.2 private resolved binding

```ts
export interface ResolvedModelEndpointBindingV1 {
  readonly schemaVersion: 1;
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly endpointSnapshotDigest: `sha256:${string}`;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly routeProfileRef: ExactRef<"model-network-route-profile">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly class: ModelEndpointClassV1;
  readonly authentication: ModelEndpointAuthenticationV1;
  readonly bindingDigest: `sha256:${string}`;
  readonly resolutionDigest: `sha256:${string}`;
}

export interface ModelEndpointResolutionPortV1 {
  resolveBoundEndpoint(input: Readonly<{
    schemaVersion: 1;
    modelResolution: ModelResolutionReceipt;
  }>): Promise<Readonly<ResolvedModelEndpointBindingV1>>;
}
```

该Port internal only。无binding的compatible Model返回`MODEL_ENDPOINT_UNAVAILABLE`；不返回`undefined`让caller选择default。

### 5.3 typed Admin registration target

- kind exact `model-endpoint`与`model-endpoint-binding`；registration/schema version1。
- endpoint definition只存第5.1节snapshot safe fields，排除raw locator/host/path、Host ledger/use token、owner。
- binding resource ID由canonical exact Model ref digest确定，App不能选第二ID；summary只含safe exact refs/digests。
- endpoint delete capability enabled，relation declaration固定binding为weak exact selector、`activeReferenceCreatePaths="none"`；stale use revalidation是security invariant。
- both registration复用ITEM06 error/ledger/query/cursor/freeze，禁止direct AtomicStore。

### 5.4 Host Port target

```ts
export interface ModelEndpointHostPortV1 {
  prepareProfile(input: Readonly<HostEndpointPrepareInputV1>): Promise<Readonly<HostEndpointProfileReceiptV1>>;
  inspectProfile(input: Readonly<HostEndpointInspectInputV1>): Promise<Readonly<HostEndpointProfileStatusV1>>;
  beginRetire(input: Readonly<HostEndpointRetireInputV1>): Promise<Readonly<HostEndpointRetireReceiptV1>>;
  finishRetire(input: Readonly<HostEndpointRetireInputV1>): Promise<Readonly<HostEndpointRetireReceiptV1>>;
}

export interface HostEndpointPrepareInputV1 {
  readonly schemaVersion: 1;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly routeKey: "openai-compatible.chat-completions.v1";
  readonly locator: ModelEndpointLocatorV1;
  readonly locatorFingerprint: `sha256:${string}`;
  readonly stepIdempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface HostEndpointProfileReceiptV1 {
  readonly schemaVersion: 1;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly routeProfileRef: ExactRef<"model-network-route-profile">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly class: ModelEndpointClassV1;
  readonly safeOrigin: string;
  readonly authentication: ModelEndpointAuthenticationV1;
  readonly locatorFingerprint: `sha256:${string}`;
  readonly policyFingerprint: `sha256:${string}`;
  readonly profileDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface HostEndpointInspectInputV1 {
  readonly schemaVersion: 1;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly profileDigest: `sha256:${string}`;
}

export interface HostEndpointRetireInputV1 {
  readonly schemaVersion: 1;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly profileDigest: `sha256:${string}`;
  readonly stepIdempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface HostEndpointRetireReceiptV1 {
  readonly schemaVersion: 1;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly profileDigest: `sha256:${string}`;
  readonly status: "retiring" | "retired";
  readonly cleanup: "pending" | "complete";
  readonly receiptDigest: `sha256:${string}`;
}

export type HostEndpointProfileStatusV1 =
  | Readonly<{ schemaVersion: 1; status: "active"; receipt: HostEndpointProfileReceiptV1 }>
  | Readonly<{ schemaVersion: 1; status: "retiring"; profileDigest: `sha256:${string}`; receiptDigest: `sha256:${string}` }>
  | Readonly<{ schemaVersion: 1; status: "retired"; profileDigest: `sha256:${string}`; receiptDigest: `sha256:${string}` }>
  | Readonly<{ schemaVersion: 1; status: "not_found"; receiptDigest: `sha256:${string}` }>;
```

Host raw response永不含locator/IP/header/credential。`HostEndpointProfileStatusV1` active分支必须返回原byte-equivalent profile receipt；retiring/retired/not-found只返回本页closed safe fields，不能用`Record`占位。

Host capability exact `model.endpoint-profile@1`，typed bridge command IDs exact为：

```text
plugin:prologue-host|model_endpoint_prepare_v1
plugin:prologue-host|model_endpoint_inspect_v1
plugin:prologue-host|model_endpoint_begin_retire_v1
plugin:prologue-host|model_endpoint_finish_retire_v1
```

四个Port method与四个command一一对应；bridge没有`invoke(command,args)`、URL/string payload或其他action switch。

### 5.5 canonical preimages

`FRAME`固定4-byte unsigned big-endian length；integer使用unsigned big-endian fixed width；strings UTF-8；ExactRef复用唯一owner codec；optional使用`0x00`或`0x01 || FRAME(value)`。

```text
locator-v1 =
  "prologue-model-endpoint-locator-v1\0"
  || FRAME(scheme) || FRAME(host) || U16(port)
  || FRAME(pathPrefix) || FRAME(authentication.kind)

profile-v1 =
  "prologue-model-endpoint-profile-v1\0"
  || FRAME(endpointRef) || FRAME(adapterRef)
  || FRAME("openai-compatible.chat-completions.v1")
  || FRAME(SHA256(locator-v1)) || FRAME(policyFingerprint)
  || FRAME(class) || FRAME(opaqueEndpointRef) || FRAME(routeProfileRef)

endpoint-snapshot-v1 =
  "prologue-model-endpoint-snapshot-v1\0"
  || FRAME(ref) || FRAME(adapterRef) || FRAME(opaqueEndpointRef)
  || FRAME(routeProfileRef) || FRAME(class) || FRAME(safeOrigin)
  || FRAME(authentication.kind) || FRAME(locatorFingerprint)
  || FRAME(policyFingerprint) || FRAME(profileDigest)
  || FRAME(state) || FRAME(cleanup)

binding-v1 =
  "prologue-model-endpoint-binding-v1\0"
  || FRAME(modelRef) || FRAME(modelFingerprint)
  || FRAME(endpointRef) || FRAME(endpointSnapshotDigest)
  || FRAME(adapterRef) || U32(bindingRevision)

resolved-binding-v1 =
  "prologue-resolved-model-endpoint-binding-v1\0"
  || FRAME(modelResolution.receiptDigest) || FRAME(bindingDigest)
  || FRAME(endpointSnapshotDigest) || FRAME(profileDigest)
  || FRAME(opaqueEndpointRef) || FRAME(routeProfileRef)

mutation-receipt-v1 =
  "prologue-model-endpoint-mutation-receipt-v1\0"
  || FRAME(operation) || FRAME(ref) || FRAME(commandFingerprint)
  || FRAME(hostReceiptDigest) || FRAME(adminReceiptRef)
  || FRAME(cleanup) || OPTIONAL(FRAME(currentSnapshot.snapshotDigest))
```

command fingerprint另绑定owner-private namespace、operation、public key identity、expected revision和exact replacement；owner/key/raw locator不进入public receipt/error。preimage字节或canonical host规则变化需新schema。

### 5.6 stable errors与优先级

```ts
export type ModelEndpointErrorCodeV1 =
  | "MODEL_ENDPOINT_INVALID"
  | "MODEL_ENDPOINT_DENIED"
  | "MODEL_ENDPOINT_NOT_FOUND"
  | "MODEL_ENDPOINT_REVISION_CONFLICT"
  | "MODEL_ENDPOINT_BINDING_STALE"
  | "MODEL_ENDPOINT_UNAVAILABLE"
  | "CURSOR_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";
```

优先级：

1. local closed shape/bounds/ref/key/revision/locator → invalid，all I/O0；
2. cursor local shape → cursor invalid，Admin0；
3. Runtime/Host capability/attachment absent → unavailable，Host profile0；
4. exact Model/adapter/endpoint/binding not-found/stale → corresponding not-found/stale，network0；
5. hard-deny/Host locator/DNS class → denied，Admin mutation0；
6. idempotency identity conflict → idempotency conflict，no new effect；
7. Admin CAS → endpoint revision conflict；binding CAS也安全映射revision conflict且context只给safe ref；
8. Host/Admin response loss、profile/binding/digest contradiction → reconciliation required；
9. transient Host/storage/capability loss → unavailable，no fallback/retry。

Error own safe context只允许`code,retry,recovery,endpointRef?,modelRef?,causeRef?`；message exact code，stack/raw cause不公开。无locator/safeOrigin原文、host/IP/path/header/auth mode/credential/owner/key/profile/use token。

## 6. 行为与边界

### 6.1 positive/boundary matrix

| case | schedule | exact result |
|---|---|---|
| public HTTPS | canonical public host/all-public DNS | ready public-https profile；HTTP0 |
| loopback HTTP | literal127/8 or localhost all-loopback | ready loopback-http |
| loopback HTTPS | exact ::1/localhost + TLS profile | ready loopback-https |
| no auth | closed none | Host inject header0 |
| bearer mode | Model credential path | JS secret/header0；ACT012 Host inject only |
| register replay | same key/fingerprint | original profile/Admin/receipt；effects不增 |
| get/list | exact ref/filter/raw page | safe projection only；opaque cursor |
| update | new profile then CAS | new revision ready；old cleanup complete|pending |
| bind | exact matching adapter/model/endpoint | binding revision1；Model writes0 |
| rebind | exact binding CAS | revision+1，old endpoint unchanged |
| resolve | exact accepted Model resolution | private frozen route binding |
| clear | exact binding CAS | tombstone；Model/endpoint unchanged |
| delete | beginRetire→tombstone→cleanup | not found thereafter；stale binding fail |
| max bounds | endpoint/path/port/list/cursor accepted edges | deterministic digest/result |

### 6.2 negative/security matrix

| case | exact result/calls |
|---|---|
| malformed/extra/accessor input | invalid；all I/O0 |
| userinfo/query/fragment/percent/backslash/path dot | invalid/denied；profile0 |
| http public | denied；Admin0 |
| private/link-local/metadata/reserved/mapped | denied；Admin0 |
| mixed/empty/rebinding DNS | denied；HTTP0 |
| redirect response | not followed；second target0 |
| noncanonical host/IP/IPv6/port | invalid/denied；no silent normalize |
| adapter official/unknown/stale | invalid/stale；Host0 |
| auth raw header/credential field | invalid；all I/O0 |
| endpoint/binding foreign owner | same-shaped not-found；existence hidden |
| Model/endpoint revision drift | binding stale；dispatch0 |
| endpoint unavailable/retiring/deleted | unavailable/stale；no default |
| Host/profile receipt malformed | reconcile；Admin0 |
| Admin CAS/key conflict | stable conflict；winner unchanged |
| cursor tamper/replay/restart | cursor invalid；no live fallback |
| safe output/error contains raw locator/IP/header/path/owner | leakage gate fail |
| direct fetch/invoke/Store/Model update | static/call-count fail |

### 6.3 recovery/concurrency matrix

| case | oracle |
|---|---|
| Host profile committed/response lost | same prepare replay；one profile |
| Host profile then Admin reject | private orphan cleanup；public absent |
| Admin commit/response lost | same command old receipt |
| update CAS loser | current endpoint unchanged；loser candidate not referenced |
| new row committed/old cleanup lost | new ready；cleanup pending/no rollback |
| retire begun/delete CAS lost | no newuse；same delete resumes |
| tombstone/finish-retire lost | public deleted；cleanup resumes |
| bind vs Model update | binding old exact ref stale；Model unchanged |
| bind vs Endpoint update/delete | binding winner may stale；use dispatch0 |
| resolve vs retire | native authorization or retire one winner |
| same endpoint ID register race | one Admin winner；no overwrite |
| Runtime restart | oldfacade/cursor/lease invalid；durable ledgers inspectable |
| ACT012 response loss | network ledger inspect only；endpoint不重发 |

### 6.4 security/privacy

- JS may temporarily receivecaller locator intent inpublic input and pass it once tonarrow Host Port；durable JS state、snapshot、event、log、error、fixture output不得保存raw host/path combination。Application不可构造executable URL。
- Rust Host ownsraw canonical profile, resolver/connector target, auth injection and native ledger；raw values不跨IPC返回。
- safeOrigin isdisplay-only; any source treating it asnetwork target isstatic/architecture failure。
- hard-deny在all policy姿态生效；Approval allow不能覆盖private/metadata/loopback class mismatch。
- sandbox与Approval独立求交；endpoint registration不授予future network capability。
- Mock/fake resolver固定`securityEvidence=none,networkEvidence=scripted,durabilityEvidence=none`。
- no fallback：endpoint missing/stale/deny/unavailable/reauth/network error都不得调用Provider default or next endpoint。

### 6.5 forbidden substitutes

- WHATWG `URL`/regex-only/IP-prefix-only JS security判定；DNS/redirect在WebView；JS fetch/undici/http/net/dns。
- raw `{command,args}` invoke、App-owned Tauri command、ambient Host cast、empty Rust handler。
- Endpoint row保存base URL/path/header/key/credential token，或public snapshot返回可执行locator。
- ModelDefinition加endpointRef、P0 resolution digest加optional endpoint、module augmentation或alias绕baseline。
- reverse binding index、JS mutex、Map/WeakMap cache、latest endpoint、provider/model/hostname heuristic。
- registration DNS receipt复用为dispatch authorization、HTTP redirect follow、system proxy/env fallback。
- unknown outcome重发new profile/new request/new key；cleanup失败回滚winner。

### 6.6 exact allowlist/denylist

目标执行须先由Plan接受以下九文件：

```text
packages/sdk/src/model/domain/model-endpoint.ts
packages/sdk/src/model/model-endpoint-admin-registration.ts
packages/sdk/src/model/ports/model-endpoint-host.ts
packages/sdk/src/model/adapters/model-endpoint-host-tauri.ts
packages/sdk/src/model/application/model-endpoint-admin.ts
crates/prologue-host-tauri/src/model_endpoint.rs
packages/sdk/test/fixtures/item-03/model-endpoint-v1.json
packages/sdk/test/item-03/model-endpoint.test.ts
crates/prologue-host-tauri/tests/item_03_model_endpoint.rs
```

Exact deny：ACT001/004/007/008/010/012/019/020 sources、其他ITEM03 fixtures/tests、ITEM02/04/06/12 sources/docs、Host manifest/bridge/lib/build/Cargo/lock/ACL/permissions/HostState、package root/entrypoint/API Report/dist/tarball、Adeptify/CodePilot/Nexus runtime、artifact/evidence目录。上游Host owner先accepted被deny的registration files后，本WO只消费。

Static deny：generic invoke/fetch/http/net/dns/URL client/proxy/env/process/random/wall clock、raw authorization/cookie/api-key/header output、AtomicStore/repository handle、Policy evaluator/hard-deny duplicate、Credential secret/read、Operation/Attempt writer、Provider parser/dispatch、Model update/definition patch、reverse index/cache/global registry、`Record<string, unknown>`、`any`/double cast、deep public import、`@adeptify/*`、Nexus/UI DTO。

若需要修改public P1 barrel、P0 Model/Resolution、Host protocol/manifest/ACL/Cargo、ITEM12 corpus或ACT012 network Port，立即停止并返回`contract_review_required`，不能扩大本WO scope。

## 7. 验收

### 7.1 `FX-ITEM-03-014` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/model-endpoint-v1.json`；root keys exact：

```text
schemaVersion=1
seed
sourcePins
policyCorpusVersion
locators
dnsPrograms
preimageVectors
positiveCases
negativeCases
boundaryCases
recoveryCases
concurrencyCases
securityCases
```

恰好96 cases：

- 12 `preimageVectors`：public/loopback/no-auth/bearer locators、profile、snapshot、register/update/delete command、binding、resolved binding、mutation receipt。
- 14 `positiveCases`：public hostname HTTPS、public literal-IP HTTPS、loopback IPv4 HTTP、loopback IPv6 HTTP、localhost HTTP、localhost HTTPS、no-auth、bearer-auth、register+get、list、update、bind+resolve、clear、delete各一项。
- 30 `negativeCases`：locator shape/userinfo/query/fragment/path/host/port七项；public-http/private/linklocal/metadata/reserved/mapped/mixed/empty/rebind/redirect十项；adapter/auth/model/endpoint/binding/owner/cursor/receipt/profile/digest/CAS/idempotency/default-fallback十三项。
- 10 `boundaryCases`：endpoint ID1/128两项、host1/253两项、path root与max 8segments/256bytes两项、port1/65535两项、limit1/200两项。
- 12 `recoveryCases`：第4.10节十二fence各一项。
- 10 `concurrencyCases`：register/register、update/update、update/delete、bind/bind、bind/clear、bind/model-update、bind/endpoint-update、bind/delete、resolve/retire、network-prepare/retire各一项。
- 8 `securityCases`：safeOrigin non-executable、raw locator redaction、header/secret zero、hard-deny nonoverride、no proxy/env、no direct Store/invoke、Mock claims none、no provider-default fallback。

`locators`使用synthetic `example.test` names与reserved fake resolver addresses，不含真实service/key/header/user content；safeOrigin expected可以出现synthetic origin，但raw path/auth不进入expected public output。`dnsPrograms`只描述family/address-class/redirect schedule，不触发system DNS。

每non-preimage case fields exact：`caseId,category,input,initialState,hostProgram,schedule,expectedResult,expectedError,expectedCalls,expectedFindings`。`expectedCalls` exact fields：`adapterRead,modelRead,endpointAdminRead,endpointAdminWrite,bindingAdminRead,bindingAdminWrite,hostPrepare,hostInspect,hostBeginRetire,hostFinishRetire,policyAssert,dnsResolve,connect,tls,httpSend,credentialUse,providerDefaultDispatch`。

Independent oracle：

- TS test-only closed parser/framer/digest/reducer不importcandidate validators/preimage/state reducer；Node crypto复算literal digests。
- Rust test-only table oracle消费同fixture policy class，使用fake resolver/connector/ledger验证all-address classification、profile/retire state、call counts和redaction；不调用外网/system DNS。
- ACT012后置真实loopback gate只对accepted Host module跑loopback listener/connect-time rebind/redirect deny/no-fallback；不替代本fixture。
- 禁candidate生成expected、snapshot update、dynamic skip、`expect.anything()`、只grep或Mock result冒充native proof。

### 7.2 assertion groups

- `ASSERT-01` public/domain/Port schema closed、source owner、copy/freeze/no alias。
- `ASSERT-02` locator/path/auth/ID/ref/CAS/key/list/cursor bounds。
- `ASSERT-03` locator/profile/snapshot/command/binding/resolved/receipt preimage independent parity。
- `ASSERT-04` Host-only canonicalization/class/safeOrigin/profile proof；JS no URL security claim。
- `ASSERT-05` public HTTPS + loopback HTTP(S) allow；private/metadata/mixed/rebind deny。
- `ASSERT-06` route fixed suffix/method/header/auth modes；no arbitrary path/header。
- `ASSERT-07` register/update/delete Admin + native ledger control/call counts。
- `ASSERT-08` weak binding bind/get/rebind/clear and Model writes0。
- `ASSERT-09` exact P1 resolve route; stale/unbound/unavailable no default dispatch。
- `ASSERT-10` idempotency/CAS winner/orphan/cleanup semantics。
- `ASSERT-11` crash/response-loss/inspect/restart no duplicate profile/network。
- `ASSERT-12` resolve-retire/network-retire concurrency native linearization。
- `ASSERT-13` single-use Admin cursor and restart invalid/no fallback。
- `ASSERT-14` safe error/public/fixture redaction; raw locator/header/secret/path/owner absent。
- `ASSERT-15` scripted parity honest; Rust policy/profile/ledger real gate separate。
- `ASSERT-16` exact nine-file/import deny，P0 Model/public baseline unchanged，ACT020/ITEM01 handoff。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得使用shell glob、package alias、aggregate test、snapshot update或外网smoke替代。

#### `VAL-WO-03-022-001` fixture shape/count/digest（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/model-endpoint-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','seed','sourcePins','policyCorpusVersion','locators','dnsPrograms','preimageVectors','positiveCases','negativeCases','boundaryCases','recoveryCases','concurrencyCases','securityCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1)throw new Error('root');const gs=[['preimageVectors',12],['positiveCases',14],['negativeCases',30],['boundaryCases',10],['recoveryCases',12],['concurrencyCases',10],['securityCases',8]];let n=0;for(const [k,c] of gs){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==96)throw new Error('count');for(const v of x.preimageVectors){if(typeof v.canonicalHex!=='string'||!/^([0-9a-f]{2})+$/.test(v.canonicalHex))throw new Error(v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(d!==v.expectedDigest)throw new Error(v.caseId);}const s=JSON.stringify(x);for(const q of ['/Users/','authorization','bearer ','api-key','x-api-key','secretValue','credentialValue','BEGIN PRIVATE'])if(s.toLowerCase().includes(q.toLowerCase()))throw new Error(q);"]
```

#### `VAL-WO-03-022-002` focused Vitest（timeout 300s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/model-endpoint.test.ts"]
```

#### `VAL-WO-03-022-003` ES2024 / NodeNext strict TS（timeout 240s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/model-endpoint.ts","packages/sdk/src/model/model-endpoint-admin-registration.ts","packages/sdk/src/model/ports/model-endpoint-host.ts","packages/sdk/src/model/adapters/model-endpoint-host-tauri.ts","packages/sdk/src/model/application/model-endpoint-admin.ts","packages/sdk/test/item-03/model-endpoint.test.ts"]
```

#### `VAL-WO-03-022-004` focused Rust Host profile（timeout 600s）

```json
["cargo","test","--locked","--manifest-path","crates/prologue-host-tauri/Cargo.toml","--test","item_03_model_endpoint","--","--test-threads=1"]
```

#### `VAL-WO-03-022-005` exact static deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const ps=['packages/sdk/src/model/domain/model-endpoint.ts','packages/sdk/src/model/model-endpoint-admin-registration.ts','packages/sdk/src/model/ports/model-endpoint-host.ts','packages/sdk/src/model/adapters/model-endpoint-host-tauri.ts','packages/sdk/src/model/application/model-endpoint-admin.ts','crates/prologue-host-tauri/src/model_endpoint.rs'];const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n');for(const q of ['fetch(','process.env','Deno.env','Bun.env','Math.random','Date.now','new Map','new WeakMap','AtomicStore','OperationCommand','ProviderWireFrame','ModelDefinition &','declare module','@adeptify/','Nexus','Record<string, unknown>',' as any'])if(s.includes(q))throw new Error(q);const a=fs.readFileSync('packages/sdk/src/model/adapters/model-endpoint-host-tauri.ts','utf8');for(const q of ['invoke(','{ command','rawUrl','authorization','x-api-key','apiKey'])if(a.includes(q))throw new Error('adapter:'+q);"]
```

#### `VAL-WO-03-022-006` exact nine-file whitespace（timeout 60s）

```json
["git","diff","--check","--","packages/sdk/src/model/domain/model-endpoint.ts","packages/sdk/src/model/model-endpoint-admin-registration.ts","packages/sdk/src/model/ports/model-endpoint-host.ts","packages/sdk/src/model/adapters/model-endpoint-host-tauri.ts","packages/sdk/src/model/application/model-endpoint-admin.ts","crates/prologue-host-tauri/src/model_endpoint.rs","packages/sdk/test/fixtures/item-03/model-endpoint-v1.json","packages/sdk/test/item-03/model-endpoint.test.ts","crates/prologue-host-tauri/tests/item_03_model_endpoint.rs"]
```

ACT012/ITEM12 accepted后另跑Plan `VAL-ITEM-03-010` end-to-end loopback/private/DNS/redirect/no-fallback gate；本WOfocused Rust只证明profile/ledger/policy classification，不声称HTTP dispatch/TLS/credential安全。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 二十八项blocker全部由唯一owner accepted；all source path/version/SHA pins无漂移。
- [ ] `DOD-02` Provider compatible adapter、Model exact read、Admin/freeze/attachment、Policy corpus与ACT012 network source真实accepted。
- [ ] `DOD-03` ITEM02 Host endpoint/network capabilities、typed bridge、ACL/registration/Rust workspace accepted，无generic invoke。
- [ ] `DOD-04` 九个且仅九个allowlist文件修改；无P0 Model/Resolution/public、上游Host/Policy/Admin/package/artifact/evidence变更。
- [ ] `DOD-05` public locator/endpoint/binding/page/receipt/API和private resolved/Host Port exact closed。
- [ ] `DOD-06` P0 ModelDefinition/ModelResolution/facade四baseline byte-identical；binding唯一写ACT022资源。
- [ ] `DOD-07` public/loopback/auth/path/route matrix通过；private/metadata/mixed/rebind/redirect fail closed。
- [ ] `DOD-08` Host profile receipt/opaque refs/safeOrigin/preimages验证，raw locator/header/credential不跨IPC output。
- [ ] `DOD-09` register/update/delete/get/list/bind/get-binding/clear/resolve正常/负向/边界通过。
- [ ] `DOD-10` native profile + Admin dual ledger每个crash fence、response loss、restart/cleanup通过。
- [ ] `DOD-11` CAS/idempotency/weak stale binding/resolve-retire concurrency无duplicate profile/network/Model write。
- [ ] `DOD-12` 96-case fixture、12 preimages、16 assertions与independent TS/Rust oracle通过。
- [ ] `DOD-13` 六条direct argv及ACT012 end-to-end Rust gate exit0；ordinary tests无外网/真实key。
- [ ] `DOD-14` ACT020 byte-identical re-export、ITEM01 API Report/tarball/clean consumer通过，P1不成为P0 gate。
- [ ] `DOD-15` handoff只含source pins、九文件diff、96-case/16 assertion coverage、digests、direct+upstream Host results、ACT020/ITEM01 refs与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以TypeScript scripted success、dead Rust module或local loopback smoke关闭Host/security/package任务。

## 8. 失败与恢复

### 8.1 implementation failure

- locator/auth/profile/binding/Model/P0/Host/Policy Contract漂移：停止，产品写入0，报告exact owner+minimal amendment；不写alias/shim/ambient type/direct invoke。
- 九文件任一实现/fixture/test失败：回退本任务patch；不改P0 Model、删case、放宽deny、允许private/default fallback或把unknown当success。
- Rust crate/bridge/ACL/route dependency缺失由ITEM02/12 owner修复；ACT022不修改Cargo/manifest/permission求compile。
- ACT020/ITEM01 activation失败由public/package owner修复；不deep import或empty entrypoint。

### 8.2 runtime invariant

1. public locator只是intent，safeOrigin只是display；唯一可执行target来自native opaque profile。
2. register `ready`不证明future reachable；每次dispatch fresh DNS/connect/Policy/credential/fence assert。
3. endpoint/binding stale/unavailable/deny/reauth/unknown均dispatch0且no provider-default fallback。
4. Host profile/retire或Admin outcome unknown只inspect/replaysame identity；不创建second profile/request/key。
5. committed endpoint update不因old cleanup失败回滚；delete tombstone不因cleanup pending复活。
6. weak binding不级联、不阻止delete；use全量重验确保stale dispatch0。
7. old Runtime facade/cursor/attachment/use token不跨restart；durable Admin/native ledgers由newRuntime inspect。
8. raw locator/DNS/IP/header/credential/path/owner/cause永不进入public error/event/log/fixture output。

### 8.3 consumer handoff

- ACT020只re-exportaccepted endpoint public types/API/error；不导出Host Port、registration、profile/use/resolve internals或raw locator proof。
- ACT012消费private `ResolvedModelEndpointBindingV1`，把profile/binding digest并入network request/guard/dispatch preimages；无binding compatible call unavailable。
- ACT015 diagnostic若使用bound endpoint仍走normal ModelCall/ACT012 enforcement，不能扩大locator/Policy或绕no-fallback。
- App/ITEM27构建settings/status UI；route/form/view state不进入SDK domain。ITEM24只能读safe receipt/telemetry。
- ITEM30 compat可在compat package映射Adeptify endpoint配置；canonical API不导出旧名/URL client。

## 9. 开工顺序

1. **保持blocked并关闭Host/security source：** ITEM02 Host/Rust/bridge/ACL、ITEM12 WO005/006、ACT012 network fixed point；产品文件写入0。
2. **关闭Provider/Admin/Model source：** ACT001/004/007、WO06-005/006及typed endpoint/binding registration semantics accepted。
3. **裁决auth/P1 integration：** M-09 owner接受none/bearer posture、weak binding、P0 isolation和resolved route wrapper。
4. **上收Contract/Plan：** 同步CTR011/BEH019、public+private schemas、preimages、nine-file scope、96-case fixture与真实dependency DAG。
5. **同步P1/package：** ACT020 manifest byte-identical引用；ITEM01确认Runtime acquisition/API/tarball handoff。
6. **复核fixed point：** 二十八项关闭后可改`ready / blocked`；全部真实predecessor accepted后才可`ready / ready`。
7. **Luna Max执行：** 严格顺序`domain → Admin registration → Host Port/adapter → Application → Rust profile → fixture → TS/Rust tests`；不得先写Mock/Rust stub倒推Contract。
8. **direct验收：** 运行`VAL-WO-03-022-001～006`及ACT012/ITEM12 end-to-end Host gate；任一失败不扩大scope。
9. **Sol复审：** 核对owner/P0 isolation、locator/auth/route、Host proof、binding/use-retire、crash/restart、redaction、independent oracle与package handoff，再交主Session关闭Action。
