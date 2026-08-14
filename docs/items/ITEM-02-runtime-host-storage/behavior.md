# ITEM-02 Runtime Host Storage Behavior

Behavior version：`1.0.0-rc.29`。

## Runtime 与 migration 状态

```text
Runtime:   starting → ready → stopping → stopped
              └───────────────┴──────→ failed
Migration: prepared → applied → verified
               └──────────→ failed_or_unknown (namespace unavailable)
TauriHost: created → handshaking → sampling_clock → ready
                   └────────────────────────────→ quarantined
MemoryHost: created → handshaking → ready
                     └─ invalid request/config → created (zero state mutation)
FaultHost:  armed -- exact occurrence at before/after boundary --> fired
               └─ nonmatching/pass-through/delegate error ----------┘
ProcessHarness parent: preparing → children_ready → racing → verifying → cleanup → passed
                              └──────── child/protocol/store failure ────────→ failed
ProcessHarness child: booting → ready → command_loop → shutdown
                         └─ invalid bootstrap/frame/store failure → failed
Secure key scope: absent → provisioning → active → destroy_pending → destroyed
                       └─ crash before commit → absent
```

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-02-001 | Happy path | valid App/current-registry plan/exact adapter set、compatible Host、空或可迁 namespace 创建 Runtime | source-bound snapshot与ITEM-01唯一plan validator在Host前完整核对plan digest/partition/requirements及per-module adapter metadata；adapter exact closed metadata/Host requests被copied/deep-frozen，own attach/detach callable在各自ownership transfer点capture+bind，caller mutation不改变order/identity/cleanup target；唯一builder产生`[1.0,1.0]` request；preflight→handshake→identity→truth→source-owned production catalog下的schema lease/migration/release→module-order attach→continuous ready clock；startup整链一个budget且零Provider/Tool/network calls；只发布frozen ready Runtime。current production registry仍是15行全unavailable，因此default current plan不存在可匹配implemented descriptor的adapter set并在Host前稳定`RUNTIME_OPTIONS_INVALID`；happy lifecycle只可由internal factory显式注入synthetic implemented registry/truth/catalog证明，不得投影为current production availability |
| BEH-ITEM-02-002 | Validation / deny | AppIdentity或verified Host identity有missing/extra/ambiguous/coerced/超界字段，caller注入任一owner/instance/proof/nonce override，Web Crypto nonce非法，principal attestation/binding invalid，canonical manifest/negotiated digest不同，Tauri capability未授予`prologue-host:default`，protocol/capability/16-command permission set不足，或wire有missing/extra/duplicate/unknown key/discriminant | App错误为`RUNTIME_OPTIONS_INVALID`；Host handshake按CTR-ITEM-02-002 exact error table分类，identity/attestation binding错误为`RUNTIME_IDENTITY_REJECTED`；ACL deny/transport unavailable不走fallback；均在verified identity与领域service可观察前fail closed且错误不回显输入。ACT-002只产生pure validation/error result；ACT-008真实Tauri adapter在任一nonce/manifest/wire/clock typed envelope错误后永久quarantined，非handshake Port在ready前及quarantine后IPC=0；无raw/generic invoke；failed Runtime/adapter不可复用 |
| BEH-ITEM-02-003 | Isolation / stability | 同 appId+owner 在不同 appVersion、dataCompatibilityVersion、runtimeInstanceId、hostInstanceId 下创建 Runtime；改变 appId/owner；caller 修改原 input/返回对象；两个 app/owner 使用相同业务 ID；AtomicStore 分页期间发生 create/update/delete 或 cursor 被跨 owner/query/codec/window/restart/重复使用；shared ref/owner type从kernel与Host compatibility path消费；accepted领域Port被type-only组合进`PrologueHost` | 同 appId+owner 的 exact namespace digest 恒定；改变 appId 或 owner 必须改变 digest；version/migration/restart 不换 namespace；RuntimeIdentity 深不可变且不 alias input。`ExactRef<K>` / `OwnerScope` 只在kernel identity声明，Host exact identity import/re-export双向assignable且无runtime/public surface，Domain可直接依赖kernel。Host其余imports全部type-only且只允许Contract登记的accepted Port闭集；`AuthorizedRootPort`/`PolicyReceiptPort`仍分别归ITEM-13/12声明，composition不产生第二identity或Port owner。AtomicStore value 对 Host opaque，raw window 固定按 `(kind,id,revision)` 排序且各页共享同一 snapshot digest；cursor 只由 Host 签发/单次消费并绑定最后扫描 raw tuple，旧 window 不注入 live mutation。namespace、AAD、cursor、lease、secure ref 均不可交叉读取/消费；mismatch/replay 为 `CURSOR_INVALID`，跨 owner 与不存在同形 |
| BEH-ITEM-02-004 | Cancel / timeout | startup already/later abort或total deadline，Host/lease/migration/attach late settlement；shutdown total deadline在drain/detach切断，或clock/detach不完整 | startup整链scheduler exact一次并分别稳定`RUNTIME_CANCELLED`/`RUNTIME_STARTUP_TIMEOUT`，publication永久失效；late valid lease exact-once release、late valid attachment exact-once detach，malformed不调用不可信cleanup，原error不被cleanup覆盖且已提交Host mutation不伪造回滚。shutdown先关单gate；drain cut=`SHUTDOWN_TIMEOUT`+真实unfinished/storage false，detach/clock cut=`SHUTDOWN_INCOMPLETE`+真实incomplete IDs/storage fact；completedAt始终最后连续accepted Host reading，所有字段按partial矩阵保留 |
| BEH-ITEM-02-005 | Idempotency | 相同 key+fingerprint 重放 commit/secret write/destroy；Atomic 同 record 先接受 A、再接受 B、最后 replay A；JS Atomic ledger达到8192行 | 返回对应原 receipt；A replay不读取/回退 B current record且不再验证 fence；同 key 异 fingerprint为 `IDEMPOTENCY_CONFLICT`。Atomic所有 retained rows按 owner+key lookup，不只保存latest；JS满载后已有 key仍可 replay/conflict，新 key零 mutation `STORAGE_UNAVAILABLE`；真实Host不得silent eviction或reuse旧 key |
| BEH-ITEM-02-006 | Crash / recovery | CAS commit/delete、physical journal append、schema migration或secure destroy在call boundary失联/真实Host内部crash | caller不能从exception猜commit；Atomic从full ledger恢复原receipt。identity-bearing Journal append以same owner/stream/key+fingerprint从retained row和entry exact relation恢复原receipt，即使stream已前进；changed fingerprint conflict，half fact corrupt；legacy无identity append仍只按exact offset+bytes digest恢复。schema先判identity conflict，再要求current `runtime-schema` Clock/fence，最后交叉验证retained receipt/state/ordered verified steps；same identity可由higher current fence replay，旧fence=`MIGRATION_LEASE_LOST`，half relation corrupt，legacy fence-bound row不adopt。secure按key authority+destroy revision；不能完整证明则reconciliation/corrupt且不自动重放。FaultHost只模拟boundary，真实transaction old/new由Rust证据证明 |
| BEH-ITEM-02-007 | Key-first purge | key 销毁后、cipher cleanup 前崩溃 | ref 永久不可解密；重启只继续 cleanup，不重建 key；receipt 为 pending/complete |
| BEH-ITEM-02-008 | Concurrency | 两 writer 同 expectedRevision，或 fenced commit与lease takeover竞争 | 单一 mutation owner/CAS linearization下仅一个成功；revision loser得到 frozen `REVISION_CONFLICT`及机器可读 numeric `currentRevision`，字段不进入safeRef；fence loser为`LEASE_LOST`且零record/ledger mutation；都需上层创建新 command/key 显式重试 |
| BEH-ITEM-02-009 | Lease fencing | 新 holder 接管后旧 holder 迟到 | 所有带旧 fence 的 append/commit 被 `LEASE_LOST` 拒绝 |
| BEH-ITEM-02-010 | Corruption/migration | envelope/journal/migration receipt 损坏或 schema 较新 | namespace/object unavailable + safe causeRef；不猜测修复/降级 |
| BEH-ITEM-02-011 | Redaction | Host/Keychain/storage/Tauri transport/adapter/lifecycle cause 含路径、secret、App input、attestation、raw args 或 debug text；wire error field-code relation非法；Kernel/Application需要生成同一 stable runtime error；accepted predecessor source test仍按旧Host-local owner断言 | public error只有code/retry/recovery、relative/safe ref，以及仅 `REVISION_CONFLICT` required的bounded numeric `currentRevision`；revision不得编码进safeRef。raw cause留Host受控 evidence；transport reject归一 `HOST_TRANSPORT_UNAVAILABLE`，malformed response或非法currentRevision=`HOST_RESPONSE_INVALID`且不复制untrusted context，unknown adapter/lifecycle=`RUNTIME_FAILED`/`SHUTDOWN_INCOMPLETE`；shutdown partial facts只含safe refs/adapter IDs/clock。`kernel/runtime-error.ts`是唯一type/policy/factory owner，`host/errors.ts`只兼容re-export且factory identity exact相同；Kernel/Application不反向import Host、不复制error policy。独立owner oracle与Atomic predecessor CASE-A12必须同时确认该graph，且CASE-A01～A11及Atomic/error policy/context oracle不得删减 |
| BEH-ITEM-02-012 | Mock parity | MemoryHost 以closed seed/clock/exact six-capability config运行；required root/receipt topology methods被调用；FaultHost按closed one-shot plan包裹它；或测试尝试把Mock当Tauri/Keychain/AEAD/sandbox/跨进程/crash durability evidence | MemoryHost same seed/options/schedule/commands产生byte-equivalent public facts与contract-transcript digest；manifest只广告六项ITEM-02 capability且不广告root/receipt/relation，Host shape保留required root四方法与receipt三方法stubs且无relation field。七stub先由accepted parser/decoder裁决invalid，再按created/handshaking/ready返回`RUNTIME_NOT_READY/HOST_CAPABILITY_MISSING`。可instrument Clock/Atomic/Journal/Lease/Secure/backend运行时调用=0；private schema/picker/IPC/Tauri-wire、parser/getter owner与无secret副本由fresh scoped review证明。FaultHost仍只typed拦截4个mutation的8个point；test surface始终`securityEvidence=none`。Phase A runner self-test不证明candidate，Phase B 13 direct observations、真实suite receipt与六-mutant oracle必须通过，不能替代real Host证据 |
| BEH-ITEM-02-013 | Event ownership | ITEM-04 append canonical event，ITEM-24 消费 projection | ITEM-02只保存opaque bytes/offset与opaque retained append identity/receipt relation；不解释event ID/payload，无第二sequence/cursor/backpressure/emitter API |
| BEH-ITEM-02-014 | AppData boundary | ITEM-27 用 AtomicStore/SecureContent 保存产品数据 | ITEM-27 拥有 typed collection/header/reference transaction；ITEM-02 无产品 collection/entity |
| BEH-ITEM-02-015 | Multi-process lease（P1） | 两个真实独立进程/窗口同时 acquire，holder 超时后 takeover，旧 holder 迟到 renew/commit | 任一时刻只有一个 current fence；旧 fence 的所有 mutation 为 `LEASE_LOST`；clock 不可信时双方均不得获权；单进程 primitive 测试不能代替该证据 |
| BEH-ITEM-02-016 | Clock determinism / restart | handshake/lifecycle先消费唯一pure validator/continuity；后续Pending/lease/timeout/Heartbeat共用virtual schedule；Tauri以Host baseline+同adapter `performance.now()` elapsed投影；rollback/regression/nonfinite/overflow/restart fingerprint漂移 | baseline/ready/shutdown readings使用同一closed validator与same-epoch continuity，invalid不替换last accepted且receipt无system fallback；projection不读`Date.now()`/`performance.timeOrigin`；异常clock fail closed并quarantine；旧lease/grant不续期；durable mutation仍由Rust Host clock/fence复验 |
| BEH-ITEM-02-017 | Host-only Session key scope | owner-bound caller经closed bridge第16个method `secureProvisionKeyScope`以`purpose="session"` provision；AAD multibyte byte-boundary/control/surrogate与idempotency safe-ASCII边界；same-key replay/conflict、并发、commit-response-loss、destroy、跨owner、pending transport和terminal adapter尝试 | public source只暴露`createTauriHost`，provision AAD与write调用同一accepted `isValidAad`，provision idempotency key与write/destroy调用同一accepted `isValidIdentifier`；invalid/pre-ready分别`RUNTIME_OPTIONS_INVALID/RUNTIME_NOT_READY`且IPC/key generation/mutation=0；attested-owner mismatch=`RUNTIME_IDENTITY_REJECTED`且lookup前拒绝。Host内OS CSPRNG只生成一次32-byte key并写入existing durable secure ledger/ref/token/destroy truth；success只返回frozen ref/receipt digest且JS/IPC/fixture/error/log无key bytes；same input replay原receipt，changed fingerprint=`IDEMPOTENCY_CONFLICT`，different owner零泄漏；Port无caller timeout/AbortSignal/hidden timer，pending transport保持pending；response loss只允许caller显式same-key replay；destroy key-first且provision replay不复活；terminal adapter只由new `createTauriHost()`恢复；MemoryHost只造fake事实并保持`securityEvidence=none` |

## AtomicStore immutable window / cursor behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| canonical live value | write的non-null value含plain nested null，codec deterministic roundtrip且bytes在0..1MiB；或value/decoded graph非法、top-level null、bytes nondeterministic/越界 | 合法值以fresh copied bytes存储并返回deep-frozen fresh graph；非法write=`RUNTIME_OPTIONS_INVALID`零mutation，非法stored decode=`STORAGE_CORRUPT`无partial envelope/page | 把top-level null当live value、接受class/accessor/cycle/nonfinite、JSON/structuredClone替代closed clone、信任TypeScript type |
| create/delete/recreate | absent create、live delete、tombstone recreate；delete receipt丢失后same-key replay；新command revision错 | revisions严格`1→2→3...`不重置；delete receipt `valueDigest=null`，get隐藏tombstone；same-key恢复原receipt；新command得到`REVISION_CONFLICT.currentRevision` | empty digest/旧value digest代表delete、从get(null)猜revision、把revision塞safeRef、recreate reset为1 |
| retained A-B-A | 同record以不同idempotency key依次commit A/B，再replay A；或A key改fingerprint | replay exact A原receipt且B current record不变；changed为`IDEMPOTENCY_CONFLICT`；lookup先于fence/CAS/capacity | latest-only receipt、用current record重算A、silent evict/reuse旧key、replay再增revision |
| explicit lease binding | commit同时携带合法`leaseKey/leaseFence`，只携带一项，或旧fence | pair合法时在publish前按exact owner/key/fence验证；单边/undefined=`RUNTIME_OPTIONS_INVALID`，旧fence=`LEASE_LOST`且record/ledger不变；fingerprint固定包含leaseKey再leaseFence | 从record id/kind猜lease key、只校验fence number、先publish再fence check |
| fixed order | 同 kind 的 rows 以乱序写入，definition bytes 含可排序 domain fields | list 只按 `id` code-unit、再按 revision numeric 全局排序；Host 不读取 definition field | domain JSON decode、locale sort、按插入顺序或 domain name 排序 |
| immutable window | 第一页后 create/update/delete before/at/after 当前 tuple | 后续页仍返回第一页冻结的 exact bytes/ref/revision；新 mutation 只进入新 query | live scan、删掉旧 row、把新 revision 注入旧 window |
| constant digest | 同一 cursor chain 读取多页 | 每页 `snapshotDigest` 相同并标识完整 window；row integrity 继续由 envelope digest证明 | 用每页 row set 生成不同 snapshot digest |
| raw cursor position | 上层 filter 丢弃本页部分或全部 raw rows | cursor 从最后扫描 raw tuple 之后继续；允许空 items + nextCursor；只在 nextCursor 缺省时结束 | 以最后匹配 row 定位、items 少于 limit 即判 end、缓存 overscan row |
| binding / replay | cursor 换 owner/kind/query/codec/window，tamper、过期、restart、顺序或并发复用 | 至多首次合法消费成功，其余 `CURSOR_INVALID`；无 live/first-page fallback | Item-06/domain 自签 cursor、offset/page number、second cursor table/cache |
| limit change | continuation 使用不同但合法的 `limit` | 同一 window 从原 raw tuple 继续并按新 limit 返回；其他 binding 不变 | 因 limit 改变重开 snapshot 或重新解释旧 token |

## ClockPort / VirtualClock / projection behavior matrix

Clock authority状态只有：

```text
VirtualClock(epoch N, valid)
  ├─ advanceBy(valid) ───────────────→ VirtualClock(epoch N, valid)
  ├─ restart(valid) ─────────────────→ VirtualClock(epoch N+1, valid)
  └─ invalid/overflow ── CLOCK_UNSAFE → state unchanged

TauriClock(created)
  → baseline_accepted
  → origin_sampled(elapsed=0)
  → projecting
  └─ invalid/regression/overflow → quarantined (terminal for this adapter)
```

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| closed reading | plain exact safe reading进入kernel validator | copied/deep-frozen same value；input mutation无影响 | alias input、accessor/inherited/extra key、trim/coerce |
| malformed reading | missing/extra/symbol/accessor、negative/fraction/unsafe integer、unsafe fingerprint | `HOST_RESPONSE_INVALID`；无partial reading/raw input | JS TypeError、默认0、字符串转数字、回显值 |
| same epoch | previous/current same fingerprint且wall/monotonic均不回退 | continuity成功并返回frozen current；相等reading允许 | 分别采样、要求wall delta=monotonic delta、locale compare |
| wall rollback | same fingerprint且current wall较小 | `CLOCK_UNSAFE`；无clamp/替代sample/状态修改 | `Math.max`、忽略wall、用monotonic补偿后success |
| monotonic regression | same fingerprint且current monotonic较小 | `CLOCK_UNSAFE`；所有短期authority不变 | clamp、读取system timer、自动restart或retry |
| fingerprint drift | current fingerprint与previous不同 | 对旧continuity/lease/grant为`CLOCK_UNSAFE`；新Runtime可把新reading作为新baseline | 静默采用latest epoch、保留旧lease/grant |
| checked projection | safe baseline + nonnegative safe elapsed | wall/monotonic同时加exact elapsed、fingerprint不变、result frozen | wall取另一个clock、两字段不同elapsed、浮点未floor |
| projection invalid | elapsed负/非有限/unsafe或任一加法overflow | `CLOCK_UNSAFE`；pure kernel无result，Tauri adapter永久quarantined | wrap、saturate、clamp、只让一个字段overflow |
| virtual initial/now | closed options创建clock并重复now | exact epoch0 fingerprint；byte-equivalent copied/frozen readings；不读system source | default seed/time、random epoch、返回mutable singleton |
| virtual advance | delta=0或positive safe integer | 两字段同增；0不换epoch；overflow时`CLOCK_UNSAFE`且state exact unchanged | timer/auto advance、partial update、fallback bigint/string |
| virtual restart | closed new wall/monotonic，即使小于旧值 | private epoch+1、新fingerprint、新reading；旧checkpoint随后fail closed | 复用fingerprint、caller指定epoch/fingerprint、把restart当same epoch rollback |
| Tauri first projection | handshake+clock baseline accepted，first finite nonnegative monotonic sample | 只建立origin，first reading exact等于baseline；same adapter重复now不IPC | first sample直接加absolute performance值、第二次clock command |
| Tauri floor | later local sample与origin差为正fraction | elapsed exact `floor(current-origin)`；两字段同增 | round/ceil、`performance.timeOrigin`、`Date.now()` |
| Tauri regression/nonfinite | current local source小于last、NaN/Infinity/negative，或checked projection overflow | current call=`CLOCK_UNSAFE`且adapter terminal quarantined；后续Host/Port IPC=0 | 自动重采、reset origin、返回last good、创建hidden fallback clock |
| Memory parity | 同VirtualClock注入MemoryHost并读取host.clock/执行lease | reading byte-equivalent；restart后旧lease/grant mutation=`CLOCK_UNSAFE`且state digest不变 | MemoryHost own clock、分别sample、旧epoch自动续租 |
| Rust command | test app正常安装plugin、完成handshake并调用clock command两次 | closed safe reading；same process fingerprint稳定，wall/monotonic不回退 | private clock backdoor、硬编码fixture reading、仅编译不调用command |
| evidence claim | Vitest、验收测试、Rust test均通过 | 只证明kernel/Virtual/Tauri-injected/Memory parity与real Rust command；real WebView/navigation/OS restart仍归ACT-008 | 用MockRuntime/fixture扩大real Host或OS restart claim |

## Tauri Host、ACL 与 macOS security behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| public source/package | consumer从`@prologue/sdk/host/tauri` import，或尝试deep import adapter/bridge | `packages/sdk/src/host/tauri.ts`只把adapter的同一`createTauriHost` identity named re-export到fixed package target；runtime export exact一项，deep import不在exports | wrapper factory、第二Host composition、公开factory/transport/decoder/command、改package target绕owner |
| plugin install | App调用`builder.plugin(prologue_host_tauri::init())`且capability含`prologue-host:default` | Tauri只注册16个generated-ACL command；manifest/permission/handler exact set相等；新增command exact为`secure_provision_key_scope_v1` | `invoke_handler`复制command、`allow-all`、额外scope或App-owned handler |
| focused plugin gate | `VAL-ITEM-02-024`以Tauri 2.11.5 test app运行`plugin_contract.rs`的positive/negative/recovery矩阵 | positive exact 16 set且handshake/clock/provision typed path可达synthetic backend；absent/partial/extra/swap ACL/handler、malformed wire、owner mismatch均safe deny且zero mutation；同一installed test app随后correctly-bound valid request成功且command/permission set不变 | 用VAL-032 JS test替代Rust plugin gate、把MockRuntime扩大成real WebView/Keychain、deny后自动扩大permission |
| ACL absent | App未授予`prologue-host:default`或只授予其中一部分 | Tauri在handler前拒绝；adapter归一safe transport/response failure并不得尝试别名/fallback | core command alias、绕过ACL调用Rust service、自动扩大capability |
| same adapter replay | 同一adapter两次传byte-equivalent handshake request | 首次生成一个nonce并执行handshake+clock各一次；第二次返回same frozen receipt，IPC不增加 | 每次mint新runtime、以last request覆盖、第二次clock sample |
| new adapter | 同WebView创建第二个`createTauriHost()`并发送相同public request | 第二个32-byte nonce、Host-minted runtimeInstanceId与proofRef不同；ownerSubjectId/namespace仍稳定 | Host仅按public request cache导致两个Runtime同instance |
| invalid Host bootstrap | nonce collision/shape错、Keychain owner或attestation key malformed/unavailable、manifest/clock typed response错 | verified identity不可观察；adapter永久quarantined；business IPC=0；新adapter才可恢复 | JS生成owner/proof、username/home path代替principal、继续部分capability |
| storage transaction | two writers/late fence/schema step同时竞争同owner key | 一个`BEGIN IMMEDIATE` owner串行化CAS/idempotency/fence；loser得到exact safe current fact，数据库只见完整old/new | autocommit多statement、last-writer-wins、handler内第二状态机 |
| secure write/use | real Keychain KEK可用，write后authorize same owner/ref/purpose/request | plaintext/DEK只在Host buffer；SQLite只有ciphertext/wrapped key；one-use token在60秒内exact一次可消费 | JS encrypt/decrypt、plaintext digest/evidence、reusable bearer token |
| secure key provision | real Keychain/CSPRNG可用，Session caller只传closed owner/AAD/purpose/idempotency key；transport pending/lost或owner mismatch | 32-byte key只在Host生成/包装；success仅frozen ref/receipt digest；same-key replay不生成第二把key；owner mismatch在lookup/generation前`RUNTIME_IDENTITY_REJECTED`；无per-call timeout/auto retry，response loss后只允许explicit same-input replay；destroy与同一ledger truth裁决 | JS/WebCrypto生成或接收key、以ref/hash/Clock作key、第二ledger/destroy owner、hidden timer、response loss自动换key |
| key-first crash | destroy删除wrapped DEK并commit后、ciphertext cleanup前崩溃 | ref永久`KEY_NOT_FOUND`；restart只把cleanup pending推进complete；历史receipt不改写 | 重建DEK、以ciphertext存在判active、自动重放未知destroy |
| real smoke cleanup | isolated `com.prologue.test.item02.<random>` Keychain+OS-temp DB测试success/error | finally逐record删除并查无、temp DB删除；evidence只有stable case/digest | 固定production service、保留测试key、把fixture/mock记作real Host |
| authorized-root topology delegation | WO-ITEM-13-001实现accepted docs-only delegation | 同一union22 diff产生20 commands / 7 capabilities；existing16/6逐项不变；`permissions/default.toml`随shared16进入该diff并保持exact16；root permission explicit-only exact4并在ACL后委托typed handlers | 两个implementation owner、默认包含root、generic invoke、public bridge、漏列default.toml、只写semantic6或shared16即交付 |
| authorized-root guard module registration | WO-001 `done/accepted` 后，WO-002按008-A后继3-file委托写入一行private `mod root_guard` | 产品crate编译`root_guard`；20/7/default16与`plugin_contract`回归不变；`#[path]`不能替代产品`lib.rs` compilation；commands/ACL/HostState/handlers/Cargo/`authorized_root.rs`零改 | 同时双writer、第三topology WO、改`plugin_contract` source、宣称Gate4已完成或WO-002产品已实现 |
| authorized-root ACL absent | consumer只有`prologue-host:default` | 四root command在handler/native chooser前deny；chooser/state call=0，existing16行为不变 | 自动扩大default、alias到core command、App-owned handler |
| authorized-root real picker smoke | 官方Gate4 argv + `PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1` 命中既有lifecycle `[[test]] harness=false` runner | process main thread打开真实rfd selected然后cancel；JS/path canary=0；可人工操作 | Cargo `#[test]` NonWindowed worker跑rfd、`--test-threads=1`冒充main thread、新test file、mock/scripted picker替代真实UI、跳过真实selected/cancel、改Gate4 argv |
| policy-receipt topology delegation | WO-ITEM-13-001 accepted后先由WO-ITEM-13-002完成root guard与20/7回归；两者accepted后WO-ITEM-12-008实现008-B exact union20 | additive23 commands / 8 capabilities；existing20/7逐项不变；default16/root4/receipt3 pairwise disjoint；explicit receipt ACL后才委托typed ITEM-12 handlers；malformed receipt typed envelope沿用whole-adapter quarantine、后续全部Port IPC=0 | 两个shared writer、跳过WO-002的20/7门、per-Port第二lifecycle、默认/root包含receipt、generic invoke、只写semantic8或shared12即交付、提前登记sandbox/fence |
| policy-receipt ACL absent | consumer只有default或default+authorized-root | 三个receipt commands在handler/Host table前deny；existing16/root4行为不变，receipt mutation=0 | 自动扩大permission、alias到storage/root、shape-valid ref或AtomicStore row冒充authority |
| permission-snapshot relation topology delegation | ITEM-12先修CTR-006 required injection、再修CTR-011并创建后继implementation WO，随后按008-C union31由单一writer执行 | additive27 commands / 9 capabilities；default16/root4/receipt3/relation4 pairwise disjoint；exact publish/get/reference-inspect/tombstone只在explicit ACL后到typed handlers；four generated command TOML+reference与shared/physical/semantic同一diff，PolicyReceipt regression只改two 23→27 literals | 两个shared writer、默认/既有permission包含relation、漏generated output、改generated schema、generic invoke/commitMany、只写physical或semantic半边、提前实现aggregate/context-current/release/GC |
| permission-rule-set required injection / v1 release compatibility | registration构造或shared Host source增加exact4 internal methods | Admin factory input exact required`{owner,store,clock,referenceTruth}`，无default/no-active fallback；production注入internal Tauri relation object，14/8 Memory只注入count-zero scripted adapter且不声明Host durability。Registration/stored-record codec保持`1/1`，outer/nested live/tombstone bytes不变，旧v1 rows/ledger可读重放；`PrologueHost`无新field且API report继续判`@prologue/sdk/host/tauri` unavailable | optional/default referenceTruth、production no-active factory、scripted test冒充Host、codec/registration v2、拒绝旧row/ledger、改14/8 fixture、增加public Host field或激活API Report |
| permission relation closed wire / error | 四typed command收到exact DTO，或input/DB durable fact有invalid/missing/tombstone/unmarked/duplicate/drift | request/response只接受008-C exact own keys；invalid/duplicate=input invalid，get unmarked/miss和initial target missing/tombstone=not found，target race=revision conflict，durable malformed/unmarked collision/half state=corrupt，same-key drift=idempotency conflict；malformed success quarantine | generic payload union、silent dedupe、tombstone建edge、unmarked adopt、把durable corruption当not-found、自选错误或raw cause |
| permission snapshot publish / typed get | 0..1024 strict sorted unique live permission-rule-set bindings与revision-1 snapshot candidate；zero-edge同样适用 | Rust只decode v1 stored-record/snapshot/definition fixed bytes并按004-A hash，不复制rule canonicalizer；一个`BEGIN IMMEDIATE`使row+全部edges+每target guard increment+marker+specialized/atomic receipts同时可见；typed get只在marker、row、edge/receipt全一致时返回published projection，不把candidate当current/handoff | externally committed staging、Rust复制rule sort/dedupe/fingerprint、generic Atomic get作为publication proof、扫snapshot、第二reverse index、只写row或edges、把edge当context current |
| permission snapshot reserved kind | caller直接调public Rust atomic commit/list或default commands传`kind=permission-snapshot`，或legacy raw row无marker | public functions在ordinary validation/Clock/connection/SQL前`RUNTIME_OPTIONS_INVALID`且default16/count不变；handler只defense in depth，relation private helper仍可在own transaction写；generic get最多观察raw row，无marker时typed get not-found且publish collision corrupt | handler-only fence、generic先占位、publish后revision2、list推断latest/GC、ITEM-02解析snapshot content、unmarked row升级candidate |
| permission relation replay / legacy / race | publish或guarded tombstone response loss/restart；old no-active prepared跨升级；或add与delete并发 | replay先查specialized并交叉验证atomic receipt+durable truth；committed需两receipt，noncommitted只specialized，half state corrupt。Exact legacy`0/0+accepted digest`仅在edges0/head absent收口same command并返回原guard，matching old atomic receipt可补specialized；committed old ledger relation call0；edge/head/digest drift=guard_changed。Publish/delete仅两种线性化结果 | replay先看current、new-protocol atomic-only adopt、generic ledger migration、改legacy guard、response loss换key、last-writer-wins或补偿remove |
| permission-snapshot relation ACL absent | consumer未显式授予`prologue-host:permission-snapshot-relation` | 四命令在handler/SQLite前deny；relation/publication/tombstone mutation=0，existing default/root/receipt行为不变 | 自动扩大default/storage permission、alias到atomic command、shape-valid ref/row/marker由JS伪造 |

## MemoryHost capability-honesty behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| invalid options | missing/extra key、noncanonical seed/owner/platform、unsorted/duplicate/unknown capability、缺clock、secure mode/list不一致 | `RUNTIME_OPTIONS_INVALID`；无Host对象或state；clock/kernel调用=0 | default options、trim/coerce、读取OS、忽略unknown、caller manifest |
| deterministic handshake | same seed/options/request与同clock first reading创建两个Host | host/runtime/proof/manifest/negotiated/clock receipt byte-equivalent；`kind=memory`、`securityEvidence=none` | Date/randomUUID/Math.random/env/process/path、`kind=tauri` |
| new test identity | 只改变canonical seed | owner namespace仍由app+owner决定；host/runtime/proof/nonce/test refs与identity-bound contract transcript改变 | 同seed自动mint nondeterministic instance、把seed混入owner namespace |
| replay/conflict | same Host重放byte-equivalent request，或改变任一request字段 | same request返回原frozen receipt且clock/Port计数不增；changed为`IDEMPOTENCY_CONFLICT` | 每次重采clock、last-request-wins、返回mutable alias |
| required/optional capability | request required缺失或optional缺失 | required=`HOST_CAPABILITY_MISSING`且所有store mutation=0；optional只不出现在manifest | 自动启用、advertise but unavailable、用unknown capability占位 |
| topology-stub invalid input | root/receipt七个methods收到missing/extra/inherited/accessor/coerced或invalid value input | direct call稳定`RUNTIME_OPTIONS_INVALID`并优先于lifecycle/capability；Clock与exact-eight returned Port/captured backend增量=0。accepted parser/decoder direct import、无grammar copy、private schema/picker/IPC/Tauri-wire/second-secret零路径由fresh scoped review确认 | candidate-owned inspect/counter、方法体AST或握手digest冒充private零调用；复用Tauri Port；先报not-ready/capability；返回domain error |
| pre-ready / absent Port | handshake前或注入validator执行中的handshaking stage调用valid business/root/receipt Port，或ready后调用未配置primitive | valid root/receipt七方法：created/handshaking exact `RUNTIME_NOT_READY`、ready exact `HOST_CAPABILITY_MISSING`；其余business Port遵循本Contract unavailable code；public receipt与可instrument counters不变且零后台工作 | 复用created object冒充handshaking、success no-op、late auto-enable、后台重试、`ROOT_*`/`POLICY_RECEIPT_*`/`SANDBOX_*` |
| topology capability honesty | MemoryHost constructed/handshaken while `PrologueHost` requires authorizedRoot/policyReceipt fields | manifest仍仅configured six-capability subset；`authorized-root@1`、`policy-receipt@1`、`permission-snapshot-relation@1`全部缺席；relation也不是Host field | 从method shape推capability、把relation加进Host、advertise unavailable topology |
| atomic/journal parity | canonical CAS/idempotency/page及physical append/read schedule | 与accepted kernels相同revision/fingerprint/offset/bytes/digest；owner隔离；返回copy/frozen | generic Record Map、JSON.stringify caller object、localeCompare、last-write-wins |
| lease/clock parity | acquire/renew/release/takeover与clock advance/restart | 同一次injected reading决定wall+monotonic expiry/fingerprint；rollback/epoch drift=`CLOCK_UNSAFE`；旧fence=`LEASE_LOST` | Date/timer、分别采样、两个object冒充real multi-process evidence |
| secure disabled | mode disabled且manifest无secure | provision/write/authorize/destroy均`SECURE_CONTENT_UNAVAILABLE`，无fake record | 暗中启用、返回空token、把失败算partial capability |
| opaque fake secure | mode fake且manifest含secure，synthetic provision或secret write/use/destroy | provision只造deterministic fake ref/receipt/idempotency/destroy facts且不生成key bytes；public receipts不泄漏secret；captured transport copy finally归零、caller bytes不改；fresh review确认private Map只存不可逆fingerprint/ref/token/destroy facts且无plaintext/ciphertext/DEK；securityEvidence仍none | 用public object字符串扫描声称证明private retention、candidate inspect自报、JS/WebCrypto加密并声称AEAD、Map存plaintext/key bytes、read/export、真实security claim |
| schema parity | empty/same/forward/unknown/newer/stale-fence matrix | public `schema.inspect/apply`产生accepted ordered verified receipts/errors且只声明memory durability；stub/private schema零调用另由fresh review确认 | 把coordinator或未接线counter冒充private callback observation、callback migration、猜latest、宣称crash-safe或真实transaction |
| error/redaction | backend/codec/clock抛raw path/secret/cause | copied/frozen stable error，message=code，无enumerable cause/input；suite/evidence只含assertion/digest | 透传Error、console raw state、用exit=0替代assertion parse |
| contract transcript | two independent Host用same seed/options/clock schedule/commands完成ASSERT-01～12；Schema场景先以同一owner对exact `runtime-schema` acquire真实current fence，再覆盖same-fence replay、takeover后old-fence stale与higher-current-fence replay | honesty oracle从exact `{schemaVersion:1,facts}` core独立计算同一domain-separated digest；facts固定dense 12 rows且每row只含assertionId/outcome/errorCode/factDigest，单fact preimage ≤4096 UTF-8 bytes、core ≤8192 UTF-8 bytes，不含正文、raw receipt/error/path、absolute Clock或secret材料，也不读取private state。different seed改变identity-bound transcript；stable error frozen且message=code | handshake receipt hash、自报stateDigest/inspect、raw Map dump、把内部布局当public Contract、猜`leaseFence:1` |
| shared suite mutation | candidate suite/factory被改为skip case、伪造13-ID receipt、manifest passthrough、root/policy/relation overclaim、stub gate/error漂移、hidden side effect或Tauri Port复用 | Phase A只证明runner能拒绝mechanical transforms；Phase B同一judge产生13项真实direct observation，并实际调用`runItem02ContractSuite`两次、独立decode receipt且核对其stateDigest等于oracle transcript。candidate regression/receipt不能覆盖该结论 | revision-3 honest mini-Host/Store、oracle自投影suite-shaped receipt、`FX-ITEM-02-004 CASE-20-fake-state-no-retention/inspect-test-state`、Phase B修改honesty test、只跑candidate test、让candidate suite自证、把Mock成功当real Host proof |

### Current production migration catalog behavior

| Case | Input / event | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| source read | internal caller调用`getCurrentRuntimeMigrationCatalog()` | 每次得到fresh/frozen dense array与fresh/frozen closed row `{stepId:"runtime-schema.compat-epoch:0-1",fromVersion:0,toVersion:1}`；两次调用不alias；无I/O/Host/fixture/App input；symbol不进入public package/API Report | 返回共享mutable constant、读`migration-matrix-v1.json`、目录/env发现、让App注入rows、root/public export |
| empty owner namespace | accepted coordinator从Host inspect得到version `0`，target=`1` | 唯一plan/apply path为exact row；row只要求Host在current owner lease/clock/idempotency authority下发布compatibility epoch、verified receipt与`schema_state.current_version=1` | 把row解释为建表/ALTER/业务数据/codec/callback，或让JS执行SQL/domain mutation |
| same/newer target boundary | current=`1`, target=`1`；或target=`2+` | `1→1` no-op且apply=0；`0→2`/`1→2`稳定`SCHEMA_PATH_UNAVAILABLE`且apply=0 | 猜`1→2`、用`[]`声称支持empty `0→1`、用"latest"/range/跳步补路 |
| physical SQLite schema | Host打开store | tables/columns/additive shape repair仍由`SqliteStore::open` owner完成；Host不读取JS catalog，也不按step ID选择DDL | 复制open-time DDL/表名/SQL进catalog row，或把generic step ledger当physical migration证据 |
| Host success receipt | Rust apply完成ordered path并发布target state，adapter收到closed success | Rust receipt与wire/adapter result都必须`currentVersion=targetVersion`；旧input current投影或adapter按旧值验收均`HOST_RESPONSE_INVALID`/gate失败 | 用input旧version填currentVersion、只改Rust不改adapter、放宽coordinator projector |
| canonical schema lease | lifecycle/Host对同一owner migration attempt授权 | exact key只为`runtime-schema`；Host在mutation transaction内以current Clock与fence复验。takeover后旧fence即使命中retained row也`MIGRATION_LEASE_LOST`，零step/state/row mutation | `schema:{namespace}`、先replay后鉴权、把schema-context旧fence映射普通`LEASE_LOST` |
| higher-fence replay | attempt fence1已commit但response loss，fence2已成为`runtime-schema` current fence，同key/path再次apply | conflict check通过；fence2授权后验证retained receipt+state+ordered verified steps并返回original byte-equivalent receipt，verified step执行数不增加 | fingerprint绑定fence、以数值更大代替current-fence验证、跳过relation验证 |
| legacy fence-bound row | upgrade前row的fingerprint把leaseFence纳入identity，新代码收到same logical input/key | new canonical fingerprint与legacy row不相等，稳定`IDEMPOTENCY_CONFLICT`；row/state/steps不rewrite/adopt/delete | 从old receipt反推或重写new fingerprint、按当前fence静默adopt、把legacy conflict当higher-fence replay |
| real Tauri execution claim | ACT-006-B getter/source tests与ACT-006-C Host correction均accepted | catalog、target receipt、`runtime-schema` current-fence授权、fence-independent identity与retained relation replay均已由对应owner验收；WO-007 revision 5已在checkpoint `e978c5b` `done/accepted` | 用scripted Host、generic旧Cargo case或docs-only claim替代006-C accepted focused Storage/plugin/adapter证据 |

## FaultHost call-boundary / reconciliation behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| invalid plan | options/plan missing/extra/accessor/inherited key、unknown point、unsafe faultId、occurrence非`1..32`整数、delegate method shape不closed | `RUNTIME_OPTIONS_INVALID`；无delegate调用、无harness state、无partial wrapper | default plan、trim/coerce、unknown point忽略、Proxy兜底 |
| nonmatching pass-through | 调用与armed point不同的handshake/read/inspect/lease/mutation | exact typed delegate method被调用一次并原样返回accepted closed value/error；FaultObservation不变 | generic dispatch、缓存/改写receipt、用fault wrapper实现第二套Port |
| before occurrence | matching mutation第N次到达before point | observation `armed→fired`，`reached=N`；delegate mutation调用数0；caller得safe `HOST_TRANSPORT_UNAVAILABLE`；inspection仍为完整old | 先调用delegate再声称before、返回synthetic receipt、根据point直接判old而不inspect |
| after occurrence | matching mutation delegate第N次成功返回，receipt尚未交给caller | delegate mutation调用数1；receipt被discard；observation `armed→fired`且不含receipt/outcome；caller得同一safe transport error；随后typed inspection只在exact事实匹配时判new | 把receipt返回caller、在observation泄露applied、after gate提前触发、自动重放 |
| delegate error before after-point | after point armed，但delegate自己返回stable conflict/corrupt/deny error | delegate error按accepted safe policy透出；after `reached`不增、state仍armed；不转成fault error | 吞错并fire、把异常类型当commit verdict、增加occurrence |
| one-shot fired | point已经fired后再次调用任意method | 所有method exact typed pass-through；inspect保持同一frozen fired facts；无reset/rearm | 每次matching都故障、公开mutable scheduler、复用旧plan hidden counter |
| atomic inspection | before/after receipt loss后读取target key/revision/valueDigest | absent/old exact revision为old；intended revision+digest为new；跳revision/错digest/半envelope/read失败为reconciliation/corrupt；old后也不自动重放旧key | exception=old/new、last-write-wins、只看value不看revision/digest |
| journal inspection | receipt loss后读取intended physicalOffset、next offset与bytes digest | offset absent且next未前进为old；exact entry为new；other entry/gap/advanced-without-entry/digest mismatch为current conflict或reconciliation/corrupt | 看到transport error就append、只看next offset、覆盖冲突entry |
| schema inspection | apply receipt loss后inspect currentVersion/integrity与verified path facts | old version完整为old；target+verified facts为new；intermediate/unknown/corrupt为reconciliation，只能走accepted same-idempotency resume | JS逐step重跑、猜latest、point=after就直接判new |
| secure destroy inspection | destroy receipt loss后检查authorize、ref revision、keyDestroyed/purge fact | same ref仍usable且revision旧为old；KEY_NOT_FOUND+durable destroy facts为new；PURGE_UNCERTAIN/authority未知为reconciliation | 重建key、重放destroy、以ciphertext存在判active、泄露plaintext/token |
| lease parity | wrapper下运行accepted acquire/takeover/late-fence schedule | wrapper不拦lease；同ClockPort schedule/fence/error与delegate byte-equivalent；只证明single-process parity | 新fault point、两个object冒充real process、用fault plan扩大lease authority |
| evidence claim | FaultHost、fixture与MemoryHost tests全通过 | receipt只声明test call-boundary parity/securityEvidence none；真实crash/Keychain/SQLite/Tauri/multi-process仍pending到对应Rust evidence | 把mock success映射production capability、把after-delegate模拟称process crash |

## Multi-process lease conformance behavior matrix（P1）

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| bootstrap | parent创建OS-temp SQLite并以`current_exe`启动client-a/client-b | 两个不同nonzero PID、两个独立process nonce digest、各自独立connection/service；都ready后才进入race；receipt只保留distinct proof digest | thread/task、同process connection/object、MockRuntime/WebView、MemoryHost、`:memory:`DB、输出PID/path |
| malformed child | bootstrap/NDJSON有extra/missing/duplicate/out-of-order，child EOF/crash/stderr raw error | 整体test failed；parent进入cleanup并kill/wait所有child；无case receipt冒充pass | 忽略unknown、重启child并续跑、用最后response补洞、把raw cause写evidence |
| simultaneous acquire | 两child在同一barrier、同lease/owner/clock/fence base同时acquire | 恰好一个success成为`initial-holder`且fence=1；另一个`LEASE_HELD`成为`initial-contender`；winner可为任一client，stateDigest唯一 | 固定client-a winner、先后发送、sleep赌scheduler、两个success或fence并列 |
| current renew | initial-holder在同epoch安全reading续期 | success，holder/fence仍原值，expiry只向前；contender无权 | caller只改expiry、renew分配新fence、根据缓存而非transaction授权 |
| pre-expiry contender | initial-contender在expiry前acquire | `LEASE_HELD`；holder/fence/stateDigest不变 | 提前takeover、等待sleep到expiry、last-writer-wins |
| exact-expiry takeover | initial-contender在`monotonicMs == expiresAtMonotonicMs` acquire | success成为current holder；fence exact从1增到2，historical max保留 | fence复用1、按wall clock/timer决定、删除历史fence |
| late renew | initial-holder携带fence1续期 | `LEASE_LOST`；current holder/fence/expiry不变 | 把过期holder恢复、返回`LEASE_HELD`模糊旧授权、静默no-op success |
| late fenced mutation | initial-holder以fence1对target执行atomic commit | `LEASE_LOST`且revision/valueDigest/stateDigest不变；不能产生idempotency receipt | 先commit后检查fence、只检查holder string、自动换fence重试 |
| current fenced mutation | takeover holder以fence2执行同target commit | success、revision exact+1且receipt fence=2；一个transaction内重检 | parent直接写DB、绕过typed atomic seam、last-writer-wins |
| fingerprint drift | 已有clock baseline lease，另一client以不同fingerprint acquire/takeover | `CLOCK_UNSAFE`；双方均未获得新authority，holder/fence/stateDigest不变 | 把新fingerprint当restart自动接管、fallback wall clock、分配新fence |
| monotonic regression | current holder以同fingerprint但monotonic小于accepted reading renew | `CLOCK_UNSAFE`；expiry/fence/stateDigest不变 | clamp/取max/读取系统time后success |
| cleanup | 全10case结束或任一阶段失败 | parent shutdown→wait/kill fallback→close→删除DB/WAL/SHM/temp directory并查无；cleanup失败则validation fail | 遗留child/DB、删除前签pass、evidence记录absolute scratch path |
| evidence claim | Rust Cargo、TS fixture regression、`维护者` 持有的验收测试均pass | 只声明real two-process shared-SQLite lease/fence/clock conformance；Tauri ACL/Keychain/crash claim不扩大 | 用fixture/TS/static 验收测试代替Cargo process proof，或把storage proof称完整App window security |

## Identity behavior matrix

| Case | Input / event | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| valid bootstrap | canonical AppIdentity + one fully verified current handshake identity | copied/deep-frozen RuntimeIdentity；digest 等于 CTR-ITEM-02-001 exact byte algorithm | caller object reuse、generic stringify、locale sort |
| app metadata upgrade | appId/owner 不变，只改变 appVersion 或 dataCompatibilityVersion | namespace digest 不变；后者进入 schema migration path | 通过新 namespace 跳过 migration |
| process/Host restart | appId/owner 不变，新 runtimeInstanceId/hostInstanceId/proofRef | Runtime instance 字段更新，namespace digest 不变 | 复用历史 runtimeInstanceId/proof 或用 JS UUID |
| owner/app separation | 只改变 appId 或只改变 ownerSubjectId | namespace digest 与所有 owner-bound ref 不同 | 只按 entity ID 或 appVersion 分区 |
| invalid public identity | extra owner/instance/proof key、Unicode/whitespace/path、SemVer/data version 非 canonical | `RUNTIME_OPTIONS_INVALID`，handshake/Port/storage 调用数均为零 | trim/coerce/default/drop-unknown 后继续 |
| invalid Host identity | missing/mixed receipt field、无 runtimeInstanceId、proof/manifest binding 不一致 | `RUNTIME_IDENTITY_REJECTED`，finalizer 不返回 identity，Runtime failed | JS random/time/env 补字段或信任 shape 等于 authentication |
| alias/mutation | finalization 后修改 source app/verified object 或尝试修改 result.app/result | 返回 identity 与 digest 完全不变；严格模式写入失败或值不变 | 仅 shallow-freeze outer object |

## Runtime lifecycle behavior matrix

| Case | Trigger | Exact observable result | Forbidden shortcut |
|---|---|---|---|
| preflight deny | composition plan/adapter set不closed、重复、缺失、额外，plan digest/registry binding/partition/requirements非法，或fingerprint/capability不匹配 | ITEM-01唯一internal plan validator在Host前拒绝并由lifecycle归一`RUNTIME_OPTIONS_INVALID`；handshake/lease/migration/attach=0 | 只比`moduleRegistryDigest`、复制private `parsePlan`/digest算法、drop unknown、用adapter自报truth或继续partial plan |
| adapter snapshot / callable | adapter或attachment有missing/extra/symbol/inherited/accessor/non-enumerable key，adapterId/version越界，callable非own data function，或caller在preflight/resolve后修改原对象 | adapter exact keys分别为`module/adapterId/version/fingerprint/requiredCapabilities/attach`与`module/adapterId/fingerprint/detach`；adapterId是UTF-8 `1..256`+exact safe regex，version是UTF-8 `1..64` canonical SemVer2；lifecycle只使用fresh/frozen metadata与capture+bound callable，attachment只比overlap metadata，malformed在ownership transfer前fail closed | 重读live metadata/callable、unbound method、把attachment强行加`version/requiredCapabilities`、接受class/prototype method、用trim/coerce修正ID/version |
| injected-seam accounting | focused test记录factory注入的14个authority seams | 只统计`create-runtime.ts`/`lifecycle.ts`对injected reference的direct call，并按stage reached断言zero/one/repeated-by-use；wrapper内部validator/getter复用、coordinator/controller返回方法和Host Port不冒充同injected seam的第二次lifecycle call | patch authority module内部统计导致假重入，或断言每个key对每次createRuntime均exact一次 |
| capability deny | synthetic implemented registry或未来accepted current implemented registry通过preflight，accepted handshake后Host requirement使truth `ready=false` | `RUNTIME_CAPABILITY_UNAVAILABLE`；lease/migration/attach=0；不选择更小preset。现有15-row all-unavailable current cut走上一行preflight deny，不伪造成该post-handshake分支 | 先migration/attach再算truth、把optional/extra Host能力激活模块、用current unavailable row冒充implemented adapter |
| migration ready | synthetic truth ready或未来current truth ready，且source-owned current production catalog可证明schema same/forward path | acquire `runtime-schema` lease→一个 coordinator call→release；随后按module closed order attach。default runtime只读取`schema-migration.ts#getCurrentRuntimeMigrationCatalog`；fixture catalog仅限internal factory test | `[]`冒充production catalog、从fixture/runtime目录扫描、逐step JS callback、并行attach |
| attach failure | 第N个adapter attach抛known或unknown error | Runtime不发布；前N-1个attachment严格反序best-effort detach；unknown为safe `RUNTIME_FAILED` | 保留partial Runtime、正序cleanup、透传raw cause |
| operation gate | ready期间两个不同exact refs begin/complete | snapshot只有真实active refs；complete exact-once；stopping后begin为`RUNTIME_NOT_READY` | 每个adapter自建active truth、double-complete删除别的ref |
| clean shutdown | gate关闭后active全部complete，reverse detach均成功 | deep-frozen schema-1 receipt，state=stopped、storageFlushed=true、两个列表空、accepted Host clock | 新建Host flush command、在关闭gate前等待 |
| shutdown timeout | deadline时仍有active ref | state=failed、errorCode=`SHUTDOWN_TIMEOUT`、storageFlushed=false、unfinished exact排序；running不变completed | throw丢失partial facts、伪报all flushed |
| detach/clock incomplete | 已drain但任一detach或final clock sample失败 | state=failed、errorCode=`SHUTDOWN_INCOMPLETE`、incomplete adapter IDs排序；使用最后accepted clock | 丢弃已完成事实、泄露adapter exception |
| shutdown replay | stopping/stopped/failed后相同deadline并发/重放 | 同一Promise/byte-equivalent immutable receipt；不同deadline=`IDEMPOTENCY_CONFLICT` | 第二条detach链、last-call-wins deadline |
| startup abort/deadline | scheduler signal/deadline在任一await点触发 | stable cancel/timeout；不声称撤销Host commit；新Runtime才可恢复 | `Date.now()`作truth、自动重放unknown mutation、复用failed instance |
| startup late settlement | budget已cancel/timeout后 handshake、lease、migration、release或attach Promise才settle | ready永远0；late valid lease release≤1、late valid attachment detach≤1；malformed cleanup handle不调用；后续stage=0；primary startup error不变 | 继续publish、后台retry/replay、换key、从malformed response猜fence/detach |
| shutdown detach incomplete/deadline | gate已drain，反序detach reject、fulfill non-`undefined`，或一个pending直到total budget cut | reject/malformed记录当前ID并继续；deadline则failed `SHUTDOWN_INCOMPLETE`，unfinished=[]、storageFlushed=true，incomplete IDs含earlier reject/malformed + current pending + remaining unstarted；late settlement不改receipt | 把detach deadline报`SHUTDOWN_TIMEOUT`、把non-void当success、清空remaining IDs、cut后启动第二cleanup chain |
| shutdown clock fallback | start/final clock malformed、rollback或fingerprint drift | cleanup继续；failed `SHUTDOWN_INCOMPLETE`；completedAt保留最后连续accepted reading，其他partial facts独立保真 | system clock fallback、clamp、让clock failure清空unfinished/incomplete或storage事实 |

## 实现期 failure 与 handoff 行为

- port/codec Action 在提交前失败不改变 Host/schema；adapter/plugin partial registration、manifest 或 clock sample 失败使 TauriHost quarantined 和 Runtime 启动失败，不能暴露部分 capability。
- data mutation 的恢复只依据 durable receipt/fence/idempotency fingerprint；不得依据异常类型猜测是否提交。
- key destruction、已应用 forward migration 不可回滚；使用 cleanup/forward repair 或人工 reconcile，绝不重建 key/降 schema。
- 发现 contract/owner/capability/version 变化立即停止并报告exact current mismatch；executor 不改 Contract 继续。
- handoff 缺任一 Rust/TS parity、crash fixture、secret scan、mock capability report 或 unresolved 非空时，reviewer 必须拒绝。
