# ITEM-10 HITL 与 Effect Behavior

## BEH-ITEM-10-010 — stable original ref读取current lineage

给定revision-1 original prepared Effect ref，ITEM-10 owner只按同一Effect id读取一个durable row，并在同一次validated snapshot中返回current exact ref、state、session/operation/inputHash及state-specific Policy/Fence/terminal refs。`prepared | awaiting-approval | authorized | dispatching | succeeded | failed | reconciliation-required | cancelled | denied`均由literal row覆盖；其中`awaiting-approval | authorized | dispatching | succeeded | failed | reconciliation-required`必须保留accepted Policy lineage，缺失即`EFFECT_INVALID`。authorize、begin-dispatch、settle或restart不改变original lookup id；并发变化只会使后继mutation按accepted stale-ref语义失败后重新inspect，不能按最大revision选latest或做revision arithmetic。inspect自身稳定错误闭集恰为`EFFECT_INVALID | EFFECT_NOT_FOUND`，不返回mutation transition/stale/exhaustion或idempotency错误。missing、foreign owner、id/lineage/presence malformed fail closed；response-loss retry仍从同一row返回current committed snapshot。composition、Model与Host不得读取Effect codec/row或自证current ref。

## BEH-ITEM-10-011 — M3 prepared Effect source

`prepare` 只落盘 revision-1 prepared 行并签发闭集 handle；same key replay 不新增 revision。`inspect` 只凭 original prepared ref 读 current lineage，commit=0。extra-key / 非法 ref → `EFFECT_INVALID` 且 persist=0。absent inspect → `EFFECT_NOT_FOUND`。不签发 Grant/Fence/Policy、不 authorize/dispatch、不写 composition。

## BEH-ITEM-10-012 — M3 authorized Effect source

`authorize` leftover-pin 12-013 allow handle 并引用 caller `policyReceiptRef` 后落盘 authorized 行。non-allow / extra-key persist=0。same key same receipt replay 不新增 revision。12-013 handleDigest 不是 receipt 证明。不 mint PolicyReceipt/Grant/Fence，不 begin-dispatch，不 leftover-pin checkpoint。

## BEH-ITEM-10-013 — M2 dispatch-fence leftover-pin

Given shipped `createRuntime` 已过 sandbox logical lease，When `authority.prepare` 调 `fences.issue`，Then in-memory Port 用 `compileIssueDispatchFenceIntentV1` 交出七键 `status=active`，不得 `FENCE_UNAVAILABLE`。Given issue extra-key，Then 仍 `FENCE_UNAVAILABLE`。Given composition 选择 fence Port，Then 一律 in-memory Port，不得 wrap Tauri Host fence，不得把 10-003-A 整页标 ready。Given bindPrepared 失败，Then 仍 051 error recon；本页不是 execute。Host execute 成功不得当本页证据。不把 M2 标 complete。

## 1. Canonical state machine

```text
prepared
  ├ hard/policy deny → denied
  ├ policy ask → awaiting-approval
  ├ policy allow → authorized
  └ operation cancel → cancelled
awaiting-approval
  ├ allow → authorized
  ├ adjust → prepared(new revision)
  ├ deny/expiry → denied
  ├ later → awaiting-approval(Effect unchanged; Pending new revision)
  └ operation cancel → cancelled
authorized → dispatching | cancelled(before fence)
dispatching → succeeded | failed | reconciliation-required
reconciliation-required → succeeded | failed | reconciliation-required
```

### 1.1 ACT-ITEM-10-001 pure proposal boundary（已`done/accepted`）

ACT-001只证明closed record/command经pure reducer得到什么proposal，不证明proposal已提交。每个changed record的`ExactRef.revision`恰好`+1`；proposal携带before ref，后继repository必须把涉及的Pending/Effect作为一个atomic commit校验。两个并发caller可从同一before计算两个valid proposal，这不产生winner；CAS winner、idempotency receipt、outbox与restart recovery归WO-003/004。

Pending行为冻结为：

- text只接受bounded text；single_choice command只含optionId，reducer必须从冻结options exact解析selectedValue并放入accepted canonical response；confirmation exact为confirmed:boolean且无machine options；kind不匹配一律零变化。
- effect allow把Pending置resolved并提议Effect authorized；adjust只把旧Pending置resolved、携带detached canonical input并返回不可单独提交的adjustment intent，不产出Effect/hash，ACT-003必须经ACT-002算hash后调用`commit-adjusted-prepared`并把两者一次atomic commit；deny置resolved+denied；later只产生新open Pending revision，Effect/issuance ref零写且不授权、不延expiry；cancel/expiry分别产生cancelled/cancelled和expired/denied pair proposal。
- 普通Pending的cancel/expiry只改变Pending；terminal Pending不能再响应、later、cancel或expiry。

Effect legal edge exact采用Contract §CTR-ITEM-10-000 table；未列state/command、terminal reopen、dispatching cancel/authorize/retry、reconciliation自动retry全部稳定拒绝。`keep-reconciliation`是唯一reconciliation→自身的no-change proposal，不触发执行。

prepared Effect进入awaiting时，Application提供revision-1 open effect_approval Pending record；reducer只验证并返回`pendingCreate + afterEffect` proposal，后继必须atomic create/update。它不mint Pending ref，也不允许先单写awaiting Effect留下悬空approvalPendingRef。

decoder/projector先做plain closed descriptor preflight，再调用accepted ref validator；capability/effect-class按CTR-004/X-01冻结literal做本record closed membership，不import Policy Domain或复制classifier。extra/missing/symbol/inherited/accessor/class/null-prototype/sparse array/throwing或revoked Proxy均closed error，getter读取0次。输出fresh recursively frozen且不alias input；Pending projection只有optionIds和原expiresAt string，不含selectedValue/text/adjust canonical input；Effect record逐值保留optional expiresAt，projection仍不增加CTR-004字段；safe output也不含raw option label、path、secret或dependency cause。

### 1.1c ACT-ITEM-10-003 prepare/adjust/expiry + Grant mint（当前`ready/ready`）

`WO-ITEM-10-003` 父页设计已完整、可编码：prepare/adjust 的 `inputHash` / identity / request 必须经 CTR-061 `compute`（`BLOCK-10-003-01` 已关）；adjust 必须把 10-001 intent 与新 hash 一次 atomic commit，旧 grant 失效；awaiting expiry 固定 Pending=`expired` + Effect=`denied(approval-expired)`，不得自动 reprepare；unknown 固定 `reconciliation-required` 且 executor=0。`BLOCK-10-003-02` 已关：响应通道真实性是 Grant 行闭集 digest+check（CTR-062；tag `prologue-grant-response-channel-v1\0`；constituents = ownerNamespaceDigest + session + operation + pendingIssuance revision-1 + respondedPendingRevision + `"allow"`）。不是 `ExactRef<"response-channel">`，不是 005-D/TIME receipt，不是 Pending event，不是 ITEM-25 callback。Grant mint 走 02-029 三 command；nonce consume 名 `consume_authorization_grant_nonce`（crate-internal）；lookup 复算 digest 且须 nonce 已消费。重启后仍能从 durable 行重算 digest；`authorized` 无 fence 仍 004-H `re-evaluate`，consume/lookup=`GRANT_STALE`。`BLOCK-10-003-04` 已关：pair persist 走已验收 10-004。不得把 003-A / 12-005 / 03-012 / 13-004 标 ready。不得新建 `003-D`。

### 1.1d ACT-ITEM-10-003-B prepare 信封半边（已验收）

`WO-ITEM-10-003-B` 已按 CTR-004 编译 PrepareEffectInput 信封并调 002-A 出 `inputHash`。不吐 `policyRequestFingerprint`，不算 identity/request，不 persist。10-003 整页仍 blocked。

### 1.1e ACT-ITEM-10-003-C prepared record 组装半边（已验收）

`WO-ITEM-10-003-C` 已把 003-B 信封与 caller `effectRef` 收成 10-001 prepared record。不 persist，不 mint，不算 identity。10-003 整页仍 blocked。

### 1.1k ACT-ITEM-10-004-A prepared persist + get（已验收）

`WO-ITEM-10-004-A` 已交付 prepared 行 CAS + exact-ref get。不算 identity，不 mint Grant。10-004 / 10-003 整页仍 blocked。

### 1.1l ACT-ITEM-10-004-B session 索引（已验收）

`WO-ITEM-10-004-B` 已交付 session/operation 索引 persist + get。refs 只从 004-A 行拷贝。不 list。10-004 / 10-003 整页仍 blocked。

### 1.1m ACT-ITEM-10-004-C open Pending persist + get（已验收）

`WO-ITEM-10-004-C` 已交付 open Pending 第一次写入 + exact-ref get。effect_approval 必须命中 004-A 行。不 respond。10-004 / 10-003 整页仍 blocked。

### 1.1n ACT-ITEM-10-004-D 普通 respond persist + get（已验收）

`WO-ITEM-10-004-D` 已交付普通三种 kind respond CAS + exact after-ref get。信封可选 `acceptedResponse`。不 approval respond。10-004 / 10-003 整页仍 blocked。

### 1.1o ACT-ITEM-10-004-E 普通 cancel/expire persist（已验收）

`WO-ITEM-10-004-E` 已交付普通 cancel/expire CAS。信封可选 `terminal`。不读 Clock。不 approval pair。10-004 / 10-003 整页仍 blocked。

### 1.1p ACT-ITEM-10-004-F Pending session 索引（已验收）

`WO-ITEM-10-004-F` 已交付 Pending session/operation 索引 persist + get。refs 只从 Pending 行拷贝。不 list。10-004 / 10-003 整页仍 blocked。

### 1.1q ACT-ITEM-10-004-G prepared Effect cancel/deny（已验收）

`WO-ITEM-10-004-G` 已交付 prepared Effect standalone cancel/deny CAS + exact after-ref get。信封可选 `terminal`。不 authorize-by-policy。10-004 / 10-003 整页仍 blocked。

`WO-ITEM-10-004-H` 交付单条 Effect startup class：`authorized` 一律 `re-evaluate`，不把 `policyReceiptRef` 当跨重启权威。不 inspect Host，不改 record。`authorize-by-policy` persist 已由 004-J 关；pair / `later` 见 1.1t。

`WO-ITEM-10-004-I` 交付 dispatching `require-reconciliation` CAS。不写 terminal，不证明 Host receipt。10-004 整页仍 blocked。

`WO-ITEM-10-004-J` 交付 prepared `authorize-by-policy` CAS。`policyReceiptRef` 是 citation。004-H 对 after 行仍是 `re-evaluate`。不 inspect Host。

`WO-ITEM-10-004-K` 交付 authorized `begin-dispatch` CAS。`fenceRef` 是 citation。004-H 对 after 行是 `reconcile`。不 inspect Host fence。

`WO-ITEM-10-004-L` 交付 dispatching settle-succeeded/failed CAS。`effectReceiptRef` 是 citation。004-H 对 after 行是 `local-replay`。不 inspect Host。

`WO-ITEM-10-004-M` 交付 reconciliation-required reconcile-succeeded/failed CAS。`effectReceiptRef` 是 citation。004-H 对 after 行是 `local-replay`。

`WO-ITEM-10-004-N` 已交付 keep-reconciliation persist：只推进信封 `lastCommand`，record revision 不变。

`WO-ITEM-10-005-B` 已交付 Effect recovery view：snapshot + startup class。不 public facade。

`WO-ITEM-10-005-C` 已交付 Pending recovery view：snapshot + startup class。不读 Clock。不 public facade。

`WO-ITEM-10-005-D` 已验收 PendingResponseReceipt 核心信封：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef }`。必须调用 `validateExactRef`。`responseRevision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`outcome` leftover 钉三字面 `accepted|rejected|deferred`。`fingerprint` / `respondedAt` extra。001 合法 Pending record 对本刀非法。缺 `operationRef` 不得退回 001。不解 persist / Clock / facade / digest。不发明 `PENDING_RECEIPT_INVALID`。不得把 10-005 整页标 ready。fixture `FX-ITEM-10-036`。

`WO-ITEM-10-005-TIME` 已验收 PendingResponseReceipt respondedAt 信封：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }`。必须抽出 005-D 五键。`respondedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`fingerprint` extra。005-D 合法五键对本刀非法。缺 `respondedAt` 不得退回 005-D。不解 persist / Clock / facade / digest / Date。不发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID`。不得把 10-005 整页标 ready。fixture `FX-ITEM-10-037`。

`WO-ITEM-10-005` leftover 已交付：receipt persist 必须先走 005-TIME，再 CAS 独立 kind；fingerprint extra persist=0。Clock / public facade 仍 out of scope。

`WO-ITEM-10-004-O` 已交付 dispatching 启动恢复 persist：只对 `dispatching` 调 004-I；prepared / authorized 写 0。不调 Host。不自动重放。

`WO-ITEM-10-004-P` 已交付 Pending 启动 class：`open`=`recoverable-wait`；`resolved`/`cancelled`/`expired`=`local-replay`。不读 Clock。不 persist。

### 1.1t ACT-ITEM-10-004 整页剩余（`ready/done/accepted`）

`WO-ITEM-10-004` 父页已交付 pair persist、effect_approval respond、`later`、adjust persist、identity 消费边界、index list。AtomicStore 单行，pair 权威 = 一次 `effect-record` CAS，信封 `pair` 持 after-pending；`pending-record` 只 materialize，不是第二 ledger。Grant nonce 不进本行；`grantRef` 只 citation。adjust 收 caller `inputHash`，不调 061。list 只扫 004-B/F。无 `004-Q`。不得把 12-005 / 03-012 标 ready。

`WO-ITEM-10-006-A` 已验收 testing MockEffectLedger persist/get（CTR-ITEM-10-055）：捕获 store，调用 004-A。不 pair / list。10-006 整页仍 blocked。fixture `FX-ITEM-10-032`。

`WO-ITEM-10-006-B` 已验收 testing MockHitlController 普通 Pending（CTR-ITEM-10-056）：捕获 store，调用 004-C/D。不 pair / list。10-006 整页仍 blocked。fixture `FX-ITEM-10-033`。

`WO-ITEM-10-006-C` 已验收 testing MockHitlKit（CTR-ITEM-10-057）：一次 bind 调用 006-A + 006-B。不 pair / list。10-006 整页仍 blocked。fixture `FX-ITEM-10-034`。

`WO-ITEM-10-006-D` 已验收 testing MockHitlTerminal 普通 cancel/expire（CTR-ITEM-10-058）：捕获 store，调用 004-C/E。不 pair / later / list。10-006 整页仍 blocked。fixture `FX-ITEM-10-035`。

`WO-ITEM-10-006` leftover 已交付：pair/later/list mock 必须调用 shipped persist/list。Grant / public TestKit 仍 out of scope。

### 1.1s ACT-ITEM-10-005-A safe snapshot get（已验收）

`WO-ITEM-10-005-A` 已交付 exact-ref get + 10-001 projector。不回显正文。不 public facade。10-005 整页仍 blocked。

### 1.1b ACT-ITEM-10-003-A Host-private fence candidate（当前`incomplete/blocked`）

`WO-ITEM-10-003-A` 只设计 Host process-private fence 表：mint `dispatch-fence`、inspect/revoke、same-command `assert_active` 比较 `effectRef` / revision / `inputHash`。10-001 `begin-dispatch` 仍只贴 caller ref。shape-only ref 不是权威。ITEM-02 登记与 10-003 整页未关前不得实现 Host 产品。不自动 replay，不关 `BLOCK-12-005-04`。

### 1.1f ACT-ITEM-10-003-A-A issue 信封 + Domain assert（已验收）

`WO-ITEM-10-003-A-A` 已编译 issue 五键并对已给 snapshot 比较三元组。不 mint，不写 Host 表。003-A / 12-005 整页仍 blocked。

### 1.1g ACT-ITEM-10-003-A-C inspect/revoke Domain（已验收）

`WO-ITEM-10-003-A-C` 已编译 inspect/revoke 信封，并把已给 active snapshot 推成 revoked。不 mint。003-A / 003-A-B 仍 blocked。

### 1.1h ACT-ITEM-10-003-A-D retry 表 + mint 字面（已验收）

`WO-ITEM-10-003-A-D` 已冻八码 retry/recovery 与 `fence:` + CSPRNG mint 文法。不写 Host 表。不抄 `re_evaluate`。003-A / 003-A-B 仍 blocked。

### 1.1i ACT-ITEM-10-003-A-E Host fence 表（已验收）

`WO-ITEM-10-003-A-E` 已交付 process-private fence 表与 private `assert_active`。不注册 JS command。003-A / 12-005 / 007 / 008 整页仍 blocked。

### 1.1j ACT-ITEM-10-003-A-F JS Port + 三 command（已验收）

`WO-ITEM-10-003-A-F` 已交付 internal `createTauriDispatchFencePort` 与三 typed command。accepted 拓扑 34/11。无 `PrologueHost` field。无 `assert` IPC。003-A / 12-005 / 10-003 整页仍 blocked。

### 1.2b ACT-ITEM-10-002-A inputHash 半边（已验收）

`WO-ITEM-10-002-A` 已按 §4.2 已写死公式算 `inputHash`。不读 snapshot hash，不算 identity/request fingerprint。不得改本切片函数体。

### 1.2c ACT-ITEM-10-002-B identity/request 公式半边（已验收）

`WO-ITEM-10-002-B` 按 §4.2 已写死 tag 算 `identityFingerprint` / `requestFingerprint`。caller `permissionSnapshotHash` 只验 `sha256:` 形并原样绑定。本切片不是 current binding。生产路径见 1.2。

### 1.2 ACT-ITEM-10-002 identity/fingerprint（整页 `ready/ready`）

- Identity只绑定Architecture §9的七类fact：Runtime-derived owner、session、operation、canonical capability、exact implementation ref、canonical input hash、permission snapshot hash。`effectClass`、Effect exact ref/revision与expiry属于request fingerprint，不属于Effect identity；state、idempotency key、PolicyReceipt、Grant、Fence和terminal receipt两者都不包含。
- Object insertion order不影响canonical input hash；任一identity fact变化必须改identity fingerprint。任一identity fingerprint、Effect ref/revision、effectClass或expiry变化必须改request fingerprint。
- Adjust消费WO-001的detached adjustment intent，重算input/identity，再用next Effect revision重算request fingerprint；WO-003只能把新input hash交给`commit-adjusted-prepared`并做atomic relation commit。旧grant绑定旧request fingerprint/ref revision，无论输入是否canonical-equivalent都不得复用。
- 公式函数（002-A/B）必须同步、pure、descriptor-safe、non-throwing、fresh recursively frozen；对getter/Proxy/cycle/sparse/unsafe Unicode/number/超限input都是closed safe error，getter读取0。不读Clock/random/env/path，不做CAS/Host/Policy求值/权威校验/ref mint。
- 生产 verified consume（CTR-ITEM-10-061）捕获 12-009 `revalidate`：`contextRef.kind="agent-run"`；成功 HAND `hash` 才喂 002-B。unattached/replace leftover 钉 `EFFECT_PERMISSION_SNAPSHOT_STALE`，identity SHA=0。caller `permissionSnapshotHash` / 009-C `publication` extra → `EFFECT_INVALID` 且 revalidate=0。不 import `policy/**`，不自签 snapshot digest，不调 009-B。
- Kill/restart只丢失未使用的pure value与未缓存的 HAND；durable fact=0；下一次 use 必须重新 revalidate。并发同input得到byte-identical value但不产生winner。Public event/error/log不得输出canonical input、owner、path、secret或raw dependency cause。
- Exact ref、009-C `publication`、PolicyReceipt digest 不能替代 snapshot hash。`BLOCK-10-002-02` 已关。不得把 10-003 / 12-005 整页标 ready。

## 2. Behavior matrix

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-10-001 | ask Effect确认且executor返回durable receipt | grant nonce消费、fence先commit、executor=1、Effect succeeded；确认前executor=0 |
| BEH-ITEM-10-002 | invalid option/kind/revision、response 与 Pending.kind 不匹配或 hard deny | state不变或 denied；hard deny 不创建 Pending；executor=0；stable error/audit |
| BEH-ITEM-10-003 | Operation cancel、approval expiry、executor timeout | open request→cancelled/expired；expiry Effect确定denied；timeout only known-no-effect→failed，否则reconcile |
| BEH-ITEM-10-004 | repeated response/prepare/terminal replay | 同key同input原receipt；异input conflict；terminal executor count不增加 |
| BEH-ITEM-10-005 | crash at prepared/awaiting/authorized/dispatching/terminal | 前两恢复原等待/终态；authorized grant失效；dispatching无receipt→reconcile；terminal local replay |
| BEH-ITEM-10-006 | two responders、cancel-vs-allow、receipt-vs-recovery race | journal/CAS唯一winner；最多一个grant/fence/terminal receipt |
| BEH-ITEM-10-007 | input含secret/path/long body | public event/error/audit只type/ref/hash/size/reason；正文只在授权resource |
| BEH-ITEM-10-008 | Hook/Gate adjust已批准Effect input | 新Effect revision/hash，旧grant/fence不匹配；重新policy/approval；executor旧调用=0 |
| BEH-ITEM-10-009 | reconcile提供valid/invalid/unknown proof | valid durable receipt→known terminal；invalid error且保持reconcile；unknown保持reconcile；auto replay=0 |

ACT-001 对上表只交付纯状态部分：001覆盖确认前的proposal与legal edge，不覆盖grant/fence/executor count；003覆盖cancel/expiry/unknown proposal，不覆盖Clock、timeout classifier或restart；004不覆盖durable idempotency；005只证明同输入可重算和authorized/reconcile分类，不冒充kill/restart；006只证明竞争proposal共享before ref，不证明CAS winner；009只证明unknown保持reconcile，proof authority与terminal commit后置。

## 3. Pending details

- text 最大 bytes、single_choice option set、confirmation boolean 与 effect_approval decision union 由创建 snapshot 冻结；response 不可改变 Pending schema。Single choice caller只提交optionId，reducer从冻结record解析canonical selectedValue；label不进入机器语义。
- `later` 只产生新open Pending revision并保留原Effect；Effect.approvalPendingRef是revision-1 issuance ref，按same id关联current Pending，不生成Grant、不执行、不自动延长expiry。
- Session/Operation cancel与response CAS竞态：先commit者决定；cancel先则response=`HITL_CANCELLED`，allow先且fence未创建仍可cancel并失效grant，fence后只能按effect outcome处理。
- Expiry 由后继Application注入Clock fact；ACT-001只返回Pending terminal+相关Effect denied pair proposal。后继repository才原子commit并写outbox；重启扫描补做未投影的确定 expiry，不重新 prepare。
- 迁移期读取 `pending-input/decision-gate` 必须投影成同一 `PendingSnapshot`；new write、outbox、query index 中旧 kind count 恒为 0。

## 4. Crash/partial/rollback rules

- `prepare` journal partial不可见；committed Effect可重放snapshot。
- grant是可撤销authorization fact，不代表execute；fence是不可忽略dispatch fact。fence后业务side effect不由数据库rollback。
- receipt已存在/event未发只补ITEM-04 outbox；executor调用数0。
- reconciliation proof必须绑定原Effect identity、executor、idempotency与dispatch fence；不能用新attempt receipt关闭旧Effect。
- 任何实现把unknown标failed并retry、让approval覆盖hard deny、复活grant、把expiry变成自动reprepare、或使用domain-specific Effect class alias，必须停止并进入`contract_review`。
