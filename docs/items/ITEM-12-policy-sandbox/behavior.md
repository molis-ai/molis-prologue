# ITEM-12 Policy 与 Sandbox Behavior

ACT-ITEM-12-001 pure domain、ACT-ITEM-12-002 pure logical evaluator、ACT-ITEM-12-003 named-profile projection、ACT-ITEM-12-004 internal permission-rule-set aggregate Admin、ACT-ITEM-12-004-A canonical definition bytes/content digest、ACT-ITEM-12-008 PolicyReceipt authority、ACT-ITEM-12-006-A hard-deny canonical source与ACT-ITEM-12-009-A relation transaction均已 `done/accepted`。ACT-ITEM-12-009 parent 现 `ready/ready`（root issue/revalidate）。Profile current/precedence、approval ledger、public、sandbox Host与ACT-006-B fact integration仍由后续WO及外部owner逐项细化；后续consumer不得反向扩大已accepted slice的输入或让它们承担未声明I/O/authority。不得把 10-002 / 12-005 / 13-004 整页标 ready。

ACT-ITEM-12-010 已 `done/accepted`，只重组当前 Policy 内部路径：`core` 保持既有 Domain/Application/Port 行为，Admin/relation seam进入 `adapters`，三个Policy Mock进入module-local `testing`，外国production consumer统一经过`core/index.ts`。`BEH-ITEM-12-088`：27-file/346-test baseline结果逐字段不变；`BEH-ITEM-12-089`：core反向依赖与外国production core deep import均为0；`BEH-ITEM-12-090`：Domain与relation Port重复的rule-set binding只保留Domain唯一声明；`BEH-ITEM-12-091`：public/API/package capability仍unavailable且Host command/ACL/wire/DB调用不变。旧内部路径直接消失，不保留shim。

ACT-ITEM-12-011 已 `ready / done`：Policy core ExactRef 不再经 Admin helper。`BEH-ITEM-12-092`：合法/非法/hostile ref 仍在原触点以原错误失败，错误码与 fixture expected 不变。`BEH-ITEM-12-093`：core 与 Policy-owned testing 的 `kernel/admin` import、Admin ExactRef helper、本地 ExactRef grammar 与第二 owner 为 0；Admin mutation/query/delete/snapshot/error 只留在 adapter。`BEH-ITEM-12-094`：Policy production core+adapter 无多节点 SCC，public/permissions 仍 unavailable，Host command/ACL/wire 不变。

## BEH-ITEM-12-095 — M3 Policy evaluate-only source

`evaluate` 只签发 `m3-policy-decision` handle。deny/ask/allow（含 `HARD_DENY_MATCHED`）均为 ok。`ask` + `never` → deny/`POLICY_APPROVAL_DISABLED` 仍 ok。prepared handle leftover-pin 失败或 extra-key → `POLICY_INPUT_INVALID`。same closed input digest 相等。不 mint PolicyReceipt、不 apply Host lease、不 import `agent/**`。本 handle 不是 Host authority。

## BEH-ITEM-12-096 — M2 PolicyReceipt leftover-pin

Given shipped `createRuntime` 已 createCredential+attachProvider+attachPromptBuilder，When `functions.run`，Then `evaluatePolicy` 对 `approvalPolicy="untrusted"` 与空 rules 给出 `deny` `POLICY_DEFAULT_DENY`，public 投影 `kind=failed` `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `{code:"NETWORK_DENIED", path:"/model"}`，不得 `NETWORK_ENFORCEMENT_UNAVAILABLE`，不得 recon。Given 同一 Runtime `model.start` 在 WebView pair 后，Then `kind=failed` `NETWORK_DENIED`。Host execute=0。

Given shipped `createRuntime` 装配 PolicyReceipt，When composition 选择 receipt Port，Then 一律使用 ITEM-12 in-memory Port persist IssueFacts，不得 wrap Tauri Host `policyReceipt.issue`，不得改 Memory Host topology stub。Given 尚未接线的旧 `{kind:disabled}` 直传，Then 不得当本页通过。Given wrap Host persist 得 `attempt_prepare` recon，Then 不得当本页通过。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete；execute 成功不得当本页证据。

## BEH-ITEM-12-097 — M2 sandbox honest-none leftover-pin

Given shipped `createRuntime` 已 createCredential+attachProvider+attachPromptBuilder，且 composition `rules` 含一条 network connect allow，When `functions.run`，Then `evaluatePolicy` allow 之后 `capabilities()` 诚实 `osAdapter="none"` + `provenBoundaries=[]` 给出 authority `kind=deny` `POLICY_DEFAULT_DENY`，public 投影 `kind=failed` `FUNCTION_NOT_EXECUTABLE`，`issueRefs` 含 `{code:"NETWORK_DENIED", path:"/model"}`，不得 `NETWORK_ENFORCEMENT_UNAVAILABLE`，不得 recon，不得 `apply`。Given 同一 Runtime `model.start` 在 WebView pair 后，Then `kind=failed` `NETWORK_DENIED`。Host execute=0。

Given `capabilities()` throw 或快照畸形，When authority.prepare，Then 仍 `kind=unavailable` `SANDBOX_UNAVAILABLE`。Given Host sandbox Port，When composition 选择 sandbox，Then 一律 honest-none Port，不得 wrap Tauri Host sandbox，不得 `bindMockSandboxHostV1`，不得改 `osAdapter` 字面。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete；execute 成功不得当本页证据。

## BEH-ITEM-12-098 — M2 sandbox logical-lease leftover-pin

Given shipped `createRuntime` 已 createCredential+attachProvider+attachPromptBuilder 且 composition 含 network allow，When `functions.run`，Then `capabilities()` 诚实 `osAdapter="none"` 之后 `apply`/`assert` 逻辑 lease `status=active`，fence 缺席则 public `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`，不得因 none 得 `NETWORK_DENIED`，不得 recon，不得把 none 写成 isolation。Given `model.start` 在 WebView pair 后，Then 观察下一诚实码；Host execute 成功不得当本页证据。

Given apply extra-key，When authority.prepare，Then 仍 `SANDBOX_UNAVAILABLE`。Given composition sandbox Port，Then 一律 in-memory lease Port，不得 `bindMockSandboxHostV1`，不得 wrap Tauri Host sandbox，`osAdapter` 仍 `"none"`，`provenBoundaries` 仍空。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；本页不是 M2 complete。

`WO-ITEM-12-001-A` 已验收 Domain `sandboxMode`：`read_only|workspace_write|danger_full_access`。未知字面为 `POLICY_INPUT_INVALID`。posture 映射仍归 003；Host lease 仍归 005。

`WO-ITEM-12-001-B` 已验收 Domain `approvalPolicy`：`untrusted|on_request|never`。未知字面为 `POLICY_INPUT_INVALID`。approval ledger / Host 仍归 005 / 008。

`WO-ITEM-12-001-C` 已验收 Domain `posture`：`strict|auto|dangerous`。未知字面为 `POLICY_INPUT_INVALID`。posture→sandbox/approval 映射仍归 003。

`WO-ITEM-12-001-D` 已验收 Domain rule `action`：`allow|ask|deny`。未知字面为 `POLICY_INPUT_INVALID`。evaluator precedence 仍归 002。

`WO-ITEM-12-001-E` 已验收 Domain rule `source`：`managed|runtime|project|user`。未知字面为 `POLICY_INPUT_INVALID`。source rank 仍归 002。

`WO-ITEM-12-005-A` 已验收 Domain apply 信封：`schemaVersion` + `rootRef` + `mode` + `expectedCapabilityDigest` + `ttlMs` + `idempotencyKey`。非法一律 `SANDBOX_INPUT_INVALID`。不签发 lease。Host apply / fence 仍归 005 整页。

`WO-ITEM-12-005-B` 已验收：revoke `{schemaVersion,ref,idempotencyKey}` + 收窄 assert `{schemaVersion,policyReceiptRef,effectRef,effectRevision,dispatchFenceRef}`。拒绝 `executorRef` 与 digest 键。不调 Host。12-005 整页仍 blocked。

`WO-ITEM-12-005-C` 冻结 Host-private lease 表 + private `assert_active`（CTR-ITEM-12-021）。不注册 JS command，不改 accepted 34/11，不领 02-016 §4.3。过期/revoked/mismatch 失败；成功只返回 bounded fact。CTR-ITEM-12-005 Port/OS/same-command 仍 candidate。12-005 整页仍 blocked。

`CTR-ITEM-12-005` applicability amendment（2026-08-28）：当已按外层Agent/Tool/领域Contract授权的命令进入AppData durable persistence，AtomicStore、SecureContent stage/publish与recovery checkpoint只是同一命令的内部执行步骤，额外Effect、Policy evaluation、ApprovalRequest与PolicyReceipt计数均为0；外层需要审批的命令仍必须在进入AppData前完成唯一授权链。直接App-owned且产品Contract不要求审批的CRUD不会因为调用Host storage primitive而新增审批，但identity/capability/ACL/CAS/recovery门保持生效。该解释不占用新的Behavior ID，也不解锁12-005其余Host enforcement blocker。

`WO-ITEM-12-007-A` 已验收 testing MockPolicyEvaluator（CTR-ITEM-12-024）：`bindMockPolicyEvaluatorV1` 调用生产 `evaluatePolicy`。不写 sandbox Host mock，不建 crate，不声称 OS isolation。12-005 / 007-B 整页仍 blocked。fixture `FX-ITEM-12-020`。

`WO-ITEM-12-007-C` 已验收 testing MockSandboxHost（CTR-ITEM-12-025）：`bindMockSandboxHostV1` 实现 `HostSandboxPort`。capabilities 诚实 `osAdapter="none"`。clock / revoke / capability loss 可注入。不建 crate。12-005 / 007-B 整页仍 blocked。fixture `FX-ITEM-12-021`。

`WO-ITEM-12-007-D` 已验收 testing Mock policy+sandbox kit（CTR-ITEM-12-026）：一次绑定 007-A evaluate 与 007-C sandbox。不重写。不建 crate。12-005 / 007-B 整页仍 blocked。fixture `FX-ITEM-12-022`。

`WO-ITEM-12-005-D` 已落地 lease 产品接线（CTR-ITEM-12-023）：`createTauriHostSandboxPort` + 四 command + `HostState` 挂 005-C 表。JS 只见 ExactRef / bounded snapshot，无 path。capabilities 诚实 `osAdapter="none"`。产品测试拓扑 38/12；正式 accepted 投影待主 Session。不解 `BLOCK-03-012-02` 整行。12-005 整页仍 blocked。

`WO-ITEM-12-005-LIVE` 冻结 Domain `validateSandboxLeaseActiveFactV1`：闭集四键 `assert_active` fact，`leaseVersion="sandbox-lease-v1"`，`status` 仅 `"active"`。不是 005-C wrap，不是 inspect 九键，不是 `005-E`。不得把 12-005 整页标 ready。

`WO-ITEM-12-009-HAND` 已冻 Domain verified `{ref,hash}` 信封：闭集四键。`hash` 必须等于 `ref.id`。带 `value` / `candidateRef` / `contextRef` 非法。不是 revalidate，不是 current。revalidate 必须调用本刀。fixture `FX-ITEM-12-024`。

`WO-ITEM-12-009-VIEW` 已冻 Domain PermissionSnapshot 自洽信封：闭集五键，必须调用 009-B CAS `ref/hash`。HAND 四键非法。不是 009-C get，不是 revalidate。fixture `FX-ITEM-12-025`。

`WO-ITEM-12-009` parent 现 `ready/ready`：root `issue` 读 07-010 七键 slots（`null` island = 空列表，不等 18/20 CRUD）、Host 读 02-028 `current()`、persist/get 走 009-D；`revalidate` 只读 08-011 inspect。不 attach。unattached/replace leftover 钉 `PERMISSION_SNAPSHOT_SOURCE_STALE`。不得把 10-002 / 12-005 / 13-004 整页标 ready。fixture `FX-ITEM-12-027`。

### 1.1r ACT-ITEM-12-009-B snapshot content hash（已验收）

`WO-ITEM-12-009-B` 已交付按 CTR-ITEM-12-011 已写死 frame 计算 content hash 与 `ref.id=hash`。parent issue 必须调用本刀。不 attach current。

### 1.1s ACT-ITEM-12-009-C persist-intent + exact-ref get（已验收）

`WO-ITEM-12-009-C` 已交付 Domain persist-intent + exact-ref get。成功只出 `PublishedPermissionSnapshotV1` candidate 或 `PermissionSnapshotV1`。不 attach current。ITEM-10 不得把 candidate 当 identity fact。

### 1.1t ACT-ITEM-12-009-D candidate persist/get（已交付）

`WO-ITEM-12-009-D` 已交付 application candidate persist/get（CTR-ITEM-12-027）：捕获 009-A 形 Port，调用 009-C compile/read。parent issue/get 必须经本刀。不 attach。fixture `FX-ITEM-12-023`。

## ACT-ITEM-12-001 focused behavior

| Focused ID | 场景 | exact结果 |
|---|---|---|
| `FOCUS-001` | canonical path/process/network/tool target与typed pattern | 返回detached/deep-frozen copy；fixed-key canonical bytes与independent SHA相同；match只携带safe ref/fingerprint/enum/count |
| `FOCUS-002` | missing/extra/symbol/inherited/accessor/Proxy/sparse/bounds、wrong ref kind、absolute/dot path、shell basename、noncanonical origin | `POLICY_INPUT_INVALID` closed reason；matcher/consumer/I/O调用0；error不含raw input |
| `FOCUS-003` | literal/one/rest、exact/any selector | `one`恰好1项、末尾`rest`匹配0..n；capability/pattern/target cross-kind不匹配；disabled rule不匹配 |
| `FOCUS-004` | 同action多个matching rule | source→literal desc→wildcard asc→canonical byte length desc→exact ref tuple得到total order；action/hard不参与specificity |
| `FOCUS-005` | managed hard deny与伪造hard allow | 仅`managed+deny`可hard；其他组合input invalid；comparator不实现最终deny/ask/allow precedence |
| `FOCUS-006` | 重复、反序、caller mutation、并发、失败后重跑 | 相同frozen input逐字段相同；same ref/different fact fail closed；无cache/state/cleanup/recovery side effect |

## ACT-ITEM-12-002 focused evaluator behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-012` | matching hard deny与任意normal deny/ask/allow同时存在 | `deny/HARD_DENY_MATCHED/hard=true`；winner来自ordered hard set，allow无法覆盖 |
| `BEH-ITEM-12-013` | normal deny/ask/allow组合、空规则或全部unmatched/disabled | fixed `deny > ask > allow > default deny`；空或无match=`deny/POLICY_DEFAULT_DENY/winner=null` |
| `BEH-ITEM-12-014` | selected ask + never；selected allow/deny + never | ask变`deny/POLICY_APPROVAL_DISABLED`并保留ask winner；allow/deny逐字段不变 |
| `BEH-ITEM-12-015` | 同action多match、规则反序、重复同ref+同fingerprint | accepted total ordering选择同一winner；exact重复collapse；unique matched count稳定 |
| `BEH-ITEM-12-016` | 同ref不同fingerprint、outer/array/capability-target非法 | matching前`POLICY_INPUT_INVALID` closed reason；normal decision/consumer/I/O count 0 |
| `BEH-ITEM-12-017` | 重复、caller mutation、并发、一次throw后重跑 | output detached/deep-frozen且逐字段相同；raw target/pattern/rule body泄漏0；无state/cleanup/recovery side effect |

## ACT-ITEM-12-003 focused profile behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-018` | strict/auto/dangerous + empty refs | exact映射分别为`read_only+untrusted`、`workspace_write+on_request`、`danger_full_access+never`；不产生decision/rule |
| `BEH-ITEM-12-019` | refs原序/反序、same exact duplicate、same id different revision | exact tuple stable sort；same exact collapse；不同revision均保留且不选latest |
| `BEH-ITEM-12-020` | unknown posture、wrong ref kind/id/revision、extra/missing/sparse/65 refs | `POLICY_INPUT_INVALID` closed reason；dependency/raw error和partial profile泄漏0 |
| `BEH-ITEM-12-021` | dangerous + refs，后续hard deny/Host unavailable | resolver只返回两轴+refs，不声称bypass/authority；hard deny和Host求交仍归后续owner |
| `BEH-ITEM-12-022` | 两次、caller mutation、并发、一次throw后重跑 | request/result detached/deep-frozen且逐字段相同；无cache/current/state/cleanup |
| `BEH-ITEM-12-023` | consumer将resolved axes/refs送往evaluator composition | resolver不dereference rule、不调用evaluator、不拥有ProfileReceipt；第三求值器调用0 |

## ACT-ITEM-12-004 focused permission-rule-set Admin behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-024` | Runtime-derived owner创建0..1024条accepted rules的set | 单个`permission-rule-set` revision 1原子提交；每个child `ruleSetRef`与rule revision均exact等于set ref/revision；full get detached/deep-frozen |
| `BEH-ITEM-12-025` | replace exact current set，增加/删除/修改/不变rules | 单行CAS产生set revision+1；全部child refs/ruleSetRefs同步到新revision且fingerprint已由accepted validator证明；旧exact get逐字段不变 |
| `BEH-ITEM-12-026` | malformed/extra/sparse、bad rule fingerprint、same id不同exact fact、child set/ref revision drift、1025 rules | mutation/Clock/Store写0；same exact collapse；其余统一`ADMIN_INPUT_INVALID`，不泄漏`POLICY_INPUT_INVALID`、raw pattern/path/argv或dependency cause |
| `BEH-ITEM-12-027` | same key replay、response loss/restart、两个replace同expected revision | replay原receipt且不重跑Clock/reducer/commit；并发one success/one accepted conflict；无last-write-wins、半新半旧set |
| `BEH-ITEM-12-028` | get/list、cursor continuation、remove/tombstone | exact get返回full set；list只返回`ref/ruleCount/fingerprint/updatedAtMs` summary并透传Host cursor；remove使用`enabled/revoke_on_next_use`且不physical delete |
| `BEH-ITEM-12-029` | future resolver/public/approval/Host消费 | 本WO不解析profile current、不调用evaluator、不产生decision/explanation/receipt/grant/lease；public input无owner/source/hard override；consumer不能反向改变aggregate bytes |

## ACT-ITEM-12-004-A rule-set content identity behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-054` | empty、少量unique rules原序/反序、1024 same-exact duplicates | domain serializer先复用accepted canonical definition；bytes使用原prefix+fixed-key JSON且逐字节稳定，direct SHA-256 digest稳定；少量unique按accepted ref order排序，1024 same-exact collapse后与single-rule bytes/digest相同 |
| `BEH-ITEM-12-055` | same rule id不同exact fact、1025 rules、1024 long unique使canonical definition bytes >262144 | 统一`ADMIN_INPUT_INVALID`；collision不返回bytes/digest，1025在child read前拒绝，byte overlimit在SHA-256前拒绝；无Clock/Store/Admin mutation |
| `BEH-ITEM-12-056` | 同一definition计算content digest、Admin definitionFingerprint、snapshot fingerprint与create/replace operation digests | content digest只等于`sha256(prefix+fixed-key definition JSON)`；与三类非content fingerprint/digest全部不同，任一都不能替代WO-009 source binding |
| `BEH-ITEM-12-057` | Admin create/replace/get/list/replay/restart与原14-case/8-mutant fixture | Admin删除私有第二serializer并消费domain bytes owner；codec IDs/version、registrationVersion、operation prefixes、persisted bytes、receipt/snapshot行为与call count逐字节/逐字段不变 |
| `BEH-ITEM-12-058` | future permission snapshot resolver消费digest export | 只可deep-import internal domain module并重算definition content；无package root/subpath export、current声明或authority。BLOCK-12-009-05已由accepted 008-C + done/accepted 009-A关闭 |

## ACT-ITEM-12-009-A permission snapshot relation behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-059` | Admin factory production/Memory组装及旧v1 row/ledger | closed input required exact `{owner,store,clock,referenceTruth}`，missing/extra/default/fallback全部input invalid且I/O 0；production显式注入internal Tauri relation，14/8 suite只注入count-zero scripted double；registration/stored-record codec `1/1`、旧live/tombstone/prepared/committed bytes不变 |
| `BEH-ITEM-12-060` | exact4 request/response的missing/extra/symbol/accessor/inherited/undefined，bindings反序或duplicate | plain exact own-data和canonical scalar/base64才进Host；bindings必须0..1024、exact-ref code-unit严格升序且唯一；违反时`RUNTIME_OPTIONS_INVALID`、IPC/DB 0；malformed success=`HOST_RESPONSE_INVALID`并quarantine |
| `BEH-ITEM-12-061` | publish zero/multiple edges、typed get、commit中SQL failure或child abort/reopen | 唯一`BEGIN IMMEDIATE`同时产生row+mandatory marker+all edges+each target guard head once+specialized/atomic receipts；crash只all-none；typed get核对marker/row/full edge set后可读，generic get无authority，generic commit/list在Clock/DB前拒绝reserved kind |
| `BEH-ITEM-12-062` | publish/tombstone same-key replay、changed fingerprint、response loss/restart及任一half state | replay在Clock/current/guard前；same fingerprint交叉核对specialized+atomic receipt与durable truth后返原结果，changed=`IDEMPOTENCY_CONFLICT`；missing/drift/collision/marker-row-edge-head half state=`STORAGE_CORRUPT`，不自动adopt/repair |
| `BEH-ITEM-12-063` | publish preflight遇valid/missing/tombstone/raced/malformed permission-rule-set target或caller digest错 | Rust只解FRAME→snapshot fixed-key JSON→definition fixed-key JSON，以004-A exact prefix bytes重算SHA-256；不复制rule canonicalizer/sort/dedupe。Durable malformed=`STORAGE_CORRUPT`，caller digest/wire/duplicate=`RUNTIME_OPTIONS_INVALID`，missing/tombstone=`NOT_FOUND`，race=`REVISION_CONFLICT` |
| `BEH-ITEM-12-064` | inspect/tombstone、exact legacy prepared、old atomic receipt与old committed ledger | current `0 edges + absent head`且prepared exact `guardRevision/referenceCount=0/0 + accepted no-active digest`才等价empty；commit成功仍返原prepared guard；matching old atomic receipt只same-command completion；任一edge/head/digest漂移=`guard_changed`；old committed ledger ledger-first且relation call 0 |
| `BEH-ITEM-12-065` | publish与guarded delete并发，或两个snapshot并发add同same publish replay | 只有publish-first（delete看到new guard/count）或delete-first（publish live proof失败且row/marker/edges 0）；guard单调、每target每transaction只增1，same replay不增head，无last-write-wins |
| `BEH-ITEM-12-066` | ACL/capability/command缺失、raw error/security leak或consumer尝试把candidate当current | exact relation permission缺失时handler/SQLite 0；error/log不含owner/bytes/rule/body/path；`PrologueHost`与public `createTauriHost`无field、API-report仍unavailable；publish/get只产生candidate，context current/revalidate/handoff/release/GC均为0 |

## ACT-ITEM-12-008 focused PolicyReceipt behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-030` | valid allow/ask/deny issue | service closed-copy后evaluate exactly once；Host mint ref revision1并绑定attested owner/runtime/epoch；三种decision都返回active snapshot但executor=0 |
| `BEH-ITEM-12-031` | same key/same facts、same key/changed facts、response loss | replay同ref/immutable issuance facts并返回current live status，CSPRNG/row write不增加；changed=`POLICY_RECEIPT_IDEMPOTENCY_CONFLICT`；Runtime不自动重放，caller只有已知ref时inspect，未知ref时才可显式same-service-input/key重试并由Host replay |
| `BEH-ITEM-12-032` | inspect active、TTL 1/300000、now到expiry | Host monotonic同锁推进active→expired；terminal不复活，JS clock/caller time调用0；restart后旧ref=`POLICY_RECEIPT_NOT_FOUND` |
| `BEH-ITEM-12-033` | revoke、two revoke、revoke-vs-inspect/assert | same key replay原terminal；同mutex给出唯一线性化顺序；revoke winner后active assert success=0 |
| `BEH-ITEM-12-034` | wrong owner/runtime/epoch、capability或target mismatch、shape-only/Store ref | private assert stable closed deny且future executor=0；receipt body/digest/ref均不能替代Host row lookup |
| `BEH-ITEM-12-035` | Proxy/accessor/inherited/symbol/extra/missing/sparse/1025 rules/bad fingerprint/TTL/key | evaluate/IPC/CSPRNG/map mutation=0；`POLICY_RECEIPT_INPUT_INVALID`且raw target/rule/path/argv/origin/owner泄漏0 |
| `BEH-ITEM-12-036` | per-authority第16384/16385行、concurrent issue | 前者可commit，后者`POLICY_RECEIPT_UNAVAILABLE`零mutation；无eviction/last-write-wins；不同keys各自唯一row |
| `BEH-ITEM-12-037` | default/root/policy-receipt ACL组合与malformed wire | default16/root4/receipt3 pairwise disjoint；未显式receipt permission在handler/state前deny；malformed typed envelope current=`HOST_RESPONSE_INVALID`，well-formed `POLICY_RECEIPT_PROTOCOL_INVALID`保留domain code，两者均使whole adapter terminal quarantine，后续全部Port=`HOST_RESPONSE_INVALID`且IPC=0 |

## ACT-ITEM-12-006-A hard-deny source behavior

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-047` | package v1调用current一次、两次或并发调用 | 每次返回fresh/deep-frozen同值；sourceVersion=`hard-deny-corpus-v1`、sourceRef=`null`、每句exact guarantee进入canonical bytes且digest逐字节相同；无mutable latest/cache |
| `BEH-ITEM-12-048` | strict/auto/dangerous、untrusted/on-request/never、always-allow/user/project/Plugin/Skill建议组合 | current entries与digest完全不变；没有override/remove/filter入口，Dangerous/never不能降低hard floor |
| `BEH-ITEM-12-049` | known pair、canonical unknown、known class/wrong domain、invalid shape/value、future version | known返回domain-discriminated closed-union entry且ID由pair派生；两种unknown=`null`且不等于allow；固定shape/descriptors/prototype→schema/value→version unavailable→lookup precedence |
| `BEH-ITEM-12-050` | command/path/network query来自caller、Mock或尚未accepted Host candidate | hit只含catalog metadata，不含decision/authorized/hostVerified；只有owner证明对应normative guarantee才可投影，classifier/physical truth/executor count均为0，ACT-006-B仍blocked |
| `BEH-ITEM-12-051` | fixture/caller mutation、entry反序/duplicate/domain-class-ID-guarantee collision、一次失败后重跑 | source literal不受caller影响；canonical order稳定，same exact collapse、任一pair coherence错误拒绝；失败后valid重跑得到原digest |
| `BEH-ITEM-12-052` | Runtime/Host restart、package downgrade读取future permission snapshot hardDeny binding | 同package restart重算同digest且不恢复任何authority；旧package无法提供future sourceVersion时version-unavailable，不以v1静默替代 |
| `BEH-ITEM-12-053` | getter/accessor/throwing Proxy与source/error/hit安全审计 | property getter调用0；reflective trap exception只映射`HARD_DENY_INPUT_INVALID/invalid_shape`且raw exception泄漏0；raw path/command/URL/IP等泄漏0；普通inline code/recursive delete/pipe-to-shell不误命中hard floor；source无regex/path prefix/network/Rust/public/PolicyReceipt/Effect引用 |

## ACT-ITEM-12-009 permission snapshot issue / revalidate behavior

以下行为现为 WO-009 parent focused oracle（`FX-ITEM-12-027`）。`BLOCK-12-009-01/02/03/04/05/06` 已按 canonical absent / 07-010 / 08-011 / 02-028 收口。本表不得弱化。child/Skill current、18/20 contribution CRUD、12-005 / 13-004 / 10-002 整页仍不是本表。

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-038` | 同owner、同authoritative source facts重复issue，或content publication response loss后重试 | canonical value逐字节相同；`hash=sha256(preimage)`且`ref.id=hash/revision=1`；AtomicStore只有一行并返回同一published candidate。未发生context attach时verified handoff仍为0 |
| `BEH-ITEM-12-039` | 只改变Host semantic ceiling、sandbox/approval、任一rule-set/rule source digest、Character/Skill/Subagent island、Start override、hard-deny version/digest或parent | 新snapshot hash/ref不同；适用slot缺失直接失败；不适用island/Start用empty/null编码，不能靠省字段保持旧identity |
| `BEH-ITEM-12-040` | caller提交自报hash/source digest、shape-only ref、PolicyReceipt/rule-set Admin fingerprint/grant/lease，或source resolver返回不完整集合 | issuer拒绝且content publication/context attach/handoff/ITEM-10 prepare为0；只接受authoritative composition ref并由各owner重算content facts |
| `BEH-ITEM-12-041` | Runtime/Host restart后读取durable snapshot与context relation | owner-scoped `get(ref)`返回相同value/hash并重算ref relation，但不声明current；context owner恢复其唯一current binding后，`revalidate(contextRef,ref)`另查exact binding与current source/Host/hard-deny。snapshot本身不恢复PolicyReceipt/grant/fence/lease，live authority count为0 |
| `BEH-ITEM-12-042` | stored value、codec version、ref id/revision、parent ref↔hash、rule-set content digest、任一source digest或context-current binding不匹配 | content破坏为`PERMISSION_SNAPSHOT_INTEGRITY_INVALID`，source/current relation stale为closed lifecycle failure；verified handoff/Effect prepare/executor为0；错误无raw rule/path/argv/network body/owner |
| `BEH-ITEM-12-043` | root、child、Skill/Subagent execution context及ITEM-07双字段旧shape | root允许`parent=null`；child/Skill/Subagent必须parent lineage且subset可等于不可扩大；content store可有多个historical rows，但context owner的CAS relation只输出一个current `permissionSnapshotRef`，第二execution ref或content latest不得形成独立identity |
| `BEH-ITEM-12-044` | source在resolve与publication间漂移、两个issuer并发同facts/不同facts、content row+rule-set active-reference edges发布crash，或两个candidate并发attach/replace同一context | pre-publication二次复验使mixed candidate不commit；同factscreate-or-verify同row+全体dependency edges，不同facts产生可并存content id；content recovery只见all-or-none，且edges不声明current。Context owner CAS只允许一个attach/replace winner；loser与publication后attach前crash row保持unattached/historical，verified handoff为0，无last-write-wins/shadow current index |
| `BEH-ITEM-12-045` | rule-set tombstone、composition revision失效、hard-deny升级、Host semantic capability loss、parent不再可复验，或context current已replace | 旧snapshot仍可`get`审计但`revalidate(contextRef,oldRef)`失败；未dispatch Effect不继续。已dispatch uncertain effect只进入ITEM-10 receipt/reconcile，不由snapshot自动重放或回滚 |
| `BEH-ITEM-12-046` | ITEM-10准备Effect、revalidate期间current replace、crash后恢复、最终reference-aware GC | ITEM-12在source复验前后读取同一authoritative current relation，只有exact context→ref及relation revision未变才交deep-frozen `{schemaVersion,snapshotVersion,ref,hash}`；Domain不读source。恢复后重新revalidate；仍被context/Run/Effect/reconcile/audit引用时不得GC，missing row或binding mismatch fail closed且不重建旧authority |
| `BEH-ITEM-12-085` | 07-010 七键 `character/skill/start/parent === null` 的 root issue | `islands.character/skill/subagent=[]`；`startInputOverride=null`；`parent=null`；inspect/attach 调用=0；publication 可 get；revalidate 在脚本 inspect 匹配前 = `PERMISSION_SNAPSHOT_SOURCE_STALE` |
| `BEH-ITEM-12-086` | present Character/Skill/Start locator 或 `skill:[]` | present 非 null → `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE`；`skill:[]` fail closed；persist=0。不得把 present 静默写成空 island |
| `BEH-ITEM-12-087` | 08 inspect `PERMISSION_CURRENT_NOT_FOUND` / 其它 `currentRef` / 前后 `relationRevision` 不同 | 一律 `PERMISSION_SNAPSHOT_SOURCE_STALE`；成功 HAND=0；**不是** `PERMISSION_SNAPSHOT_INTEGRITY_INVALID` |

## ACT-ITEM-12-005-C Host-private lease 表（切片冻结；整页仍 candidate）

`WO-ITEM-12-005-C` 冻结下表。实现后 focused Rust 必须逐项可观察。本表不是 Port/OS/same-command oracle；BEH-ITEM-12-001～011 仍 candidate。

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-067` | 同 attested + 同 key + 同 root/mode/digest/ttl apply 两次 | 同一 `sandbox-lease` ref；CSPRNG/mint 只一次；status=`active` |
| `BEH-ITEM-12-068` | 同 key 换 digest 或 mode 或 root 或 ttl | `SANDBOX_IDEMPOTENCY_CONFLICT`；旧行不变 |
| `BEH-ITEM-12-069` | revoke 后 `assert_active` | `SANDBOX_LEASE_REVOKED`；成功 fact=0 |
| `BEH-ITEM-12-070` | injected `now_ms >= expiresAt` 后 assert | 同锁推 `expired`；`SANDBOX_LEASE_EXPIRED` |
| `BEH-ITEM-12-071` | `restart()` 后 inspect 旧 ref | `SANDBOX_LEASE_NOT_FOUND`；行数 0 |
| `BEH-ITEM-12-072` | authority mismatch、extra-key/`origin`/`path`/`execute` | mismatch=`SANDBOX_AUTHORITY_INVALID`；闭集破坏=`SANDBOX_INPUT_INVALID`；`COMMAND_NAMES.len()==34` |

## ACT-ITEM-12-005-D lease 产品接线（切片冻结；整页仍 candidate）

`WO-ITEM-12-005-D` 冻结下表。实现后 focused Port / plugin 必须逐项可观察。本表不是 OS / same-command oracle；BEH-ITEM-12-001～011 仍 candidate。

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-073` | Port apply 合法 `workspace_write`；extra-key | 九键 snapshot 无 path；extra-key invoke=0 且 `SANDBOX_INPUT_INVALID` |
| `BEH-ITEM-12-074` | Port revoke 后 JS assert | `SANDBOX_LEASE_REVOKED` / `never` / `fix_input`；成功 fact=0 |
| `BEH-ITEM-12-075` | JS assert 送 005-B Domain 五键或 `executorRef` | invoke=0；`SANDBOX_INPUT_INVALID` |
| `BEH-ITEM-12-076` | capabilities | `osAdapter="none"` 且 `provenBoundaries=[]`；无 `inspect` 方法 |
| `BEH-ITEM-12-077` | 仅 default16；显式 `prologue-host:host-sandbox` 且 advertised | 四 command 在 handler 前 deny；授权后可达且不自动获得 root/receipt/fence/file-read/touch；host-sandbox4 与 default16 等 pairwise disjoint |
| `BEH-ITEM-12-078` | 本切片 accepted 后的拓扑 | `COMMAND_NAMES.len()==38`；capability 12；default16=16；12-005 整页仍 blocked |

## ACT-ITEM-12-007-C MockSandboxHost（切片冻结；OS 仍 candidate）

`WO-ITEM-12-007-C` 冻结下表。实现后 focused Memory mock 必须逐项可观察。本表不是 OS isolation / 12-005 整页 oracle。

| Behavior ID | 场景 | exact结果 |
|---|---|---|
| `BEH-ITEM-12-079` | capabilities | `osAdapter="none"` 且 `provenBoundaries=[]` |
| `BEH-ITEM-12-080` | apply 后用返回 ref 做 005-D 五键 assert | 四键 `{schemaVersion,leaseVersion,ref,status:"active"}` |
| `BEH-ITEM-12-081` | VirtualClock `advanceBy` 使 `now >= expiresAt` 后 assert | 行标 `expired`；`SANDBOX_LEASE_EXPIRED` / `never` / `fix_input` |
| `BEH-ITEM-12-082` | revoke 后再 assert | `SANDBOX_LEASE_REVOKED` / `never` / `fix_input` |
| `BEH-ITEM-12-083` | `loseCapability` 后四方法 | `SANDBOX_UNAVAILABLE` / `after_restart` / `reopen_runtime` |
| `BEH-ITEM-12-084` | assert 带 `policyReceiptRef`；factory 根带 `list` | 前者 `SANDBOX_INPUT_INVALID`；后者 `RUNTIME_OPTIONS_INVALID` |

以下Host行仍是Item-level candidate behavior，不是可实现的frozen oracle。WO-005 整页 `incomplete/blocked`；005-C 只冻表，005-D 只冻接线，不使 BEH-001～011 变成可实现 fixture。

| Behavior ID | 场景 | candidate验收结果 |
|---|---|---|
| BEH-ITEM-12-001 | Host支持workspace_write、root grant、matching allow、on_request | evaluator allow receipt；Host matching lease/fence assert后才执行；assert count=1+ per touch |
| BEH-ITEM-12-002 | noncanonical target、unknown capability、stale rule、outside-root或hard deny | fail closed；hard deny在all posture/approval/allow下不变；executor=0 |
| BEH-ITEM-12-003 | apply/assert timeout/cancel/revoke/expiry | 无可用receipt；后续executor=0；partial OS setup cleanup/revoke evidence存在 |
| BEH-ITEM-12-004 | 相同version/snapshots/target/profile重复求值 | decision/fingerprint/winner相同；rule更新只影响后续Effect，不改dispatching receipt |
| BEH-ITEM-12-005 | PolicyReceipt后、dispatch前crash/restart | old grant失效；sandbox lease不恢复；re-apply/re-evaluate/re-approval required |
| BEH-ITEM-12-006 | rules update与evaluate、两Runtime lease并发 | evaluator绑定一个完整snapshot；无半新半旧；Host不以last-write-wins扩权 |
| BEH-ITEM-12-007 | managed pattern/path/credential URL匹配 | explanation/error/audit仅rule ref/class/reason；raw pattern/path/query/header泄漏0 |
| BEH-ITEM-12-008 | final ask + never，或untrusted safe/unsafe Effect | never→deny非allow；untrusted safe_read可按显式rule allow，其余ask/deny按matrix |
| BEH-ITEM-12-009 | handshake后process/network/sandbox capability loss或target change | execution-time assert拒绝、lease失效；SDK不软fallback；executor=0 |
| BEH-ITEM-12-010 | parent read/write、child/Skill/Start only read | write deny；allowlist不恢复排除；receipt解释最窄ceiling |
| BEH-ITEM-12-011 | P0 Host 只证明 root/network/process/workspace 子集，或 P1 container/OS adapter 已装配 | capability truth 只列已证明边界；缺项使相应 operation unavailable/deny，不能升级为 full isolation；local/container/remote 每次副作用仍经过同一 Policy/Approval/Effect/Host assert，绕过计数为 0 |

## Determinism and tie behavior

Decision action先于source/specificity；因此任何deny永远胜ask/allow，任何ask胜allow。Source/specificity只确定audit winner，不制造例外。完全相同排序键但内容不同为invalid，禁止依赖storage iteration order。

## Lease and crash behavior

- Lease最多5分钟且绑定runtime instance；restart、capability digest变化或revocation epoch变化立即无效。
- 一个PolicyReceipt不可换target/Effect/fence重用；Host assert mismatch稳定拒绝。
- Apply失败若创建过OS resources，adapter必须清理；无法证明清理完成则Host capability标unavailable，不能返回部分lease。
- 已dispatch external effect不可由policy rollback；由ITEM-10 receipt/reconcile拥有。
- 005-C 表半边：无 OS，故无 applying/quarantined；`restart()` 清空；旧 ref 不恢复。整页 Port/OS 行为仍看上表 candidate 行。

任何实现让`never`自动allow、Dangerous关闭hard deny、source-specific allow覆盖deny、JS-only fallback声称sandbox、Effect class alias或公开owner override，必须停止并进入`contract_review`。
