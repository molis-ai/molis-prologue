# WO-ITEM-33-006 Owner application / Usage append / terminal-bind integration conformance

> 本文件是 `ACT-ITEM-33-006` 的唯一技术任务书。它是**test-only integration conformance**；ITEM-33 不实现第二 Model Call coordinator、Port、repository 或 transaction。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-006` |
| 主题 | Model/dual-Policy/Context/prefix/fence/observation/UsageReceipt appendOnce/terminal ref-bind ordered conformance |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` end-to-end application/recovery |
| ITEM-33 predecessor | `WO-ITEM-33-001`～`005` done |

## 当前结论

Current ITEM-03 Model Call/UsageReceipt、ITEM-04 Operation/Attempt settle、ITEM-11 context receipt 与 ITEM-12 authorization 都未形成 done source fixed point。ITEM-33 若先写 application service 或两个顺序 stores，会复制 owner 并制造 terminal crash 窗口。

| Blocker | Owner | Exact unlock |
|---|---|---|
| ITEM-33 domain/codecs 未 done | WO-001 | current source/tests + commands green |
| ITEM-33 control reducer 未 done | WO-002 | current source/tests + commands green |
| ITEM-33 usage reducer 未 done | WO-003 | current source/tests + commands green |
| ITEM-33 invalidation classifier 未 done | WO-004 | current source/tests + commands green |
| Provider conformance 未 done | WO-005 | declared adapter-family tests + commands green |
| Executable attachment receipt/use lease 缺失 | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、current receipt/use lease与detach/restart tests green |
| One Model Call orchestrator/fence/invocation proof/native adapter/observation 缺失 | ITEM-03 | owner WOs done；消费ITEM-06 attachment proof的Attempt-bound projection、application/base-token/retention integration tests green；无新ref/store |
| Operation-scoped Context facts receipt 缺失 | ITEM-11 | owner WO done；ContextPack/system-tooling/compaction facts source/tests green |
| Explicit-only + retention Policy receipt 缺失 | ITEM-12 | owner WO done；application mode与selected profile semantics/duration/refresh逐字段授权，source/tests green |
| Canonical base UsageReceipt proposal/append path 缺失 | ITEM-03 `WO-013` | owner WO done；只解锁canonical base proposal、deterministic `appendOnce`、replay/get与durable orphan invisibility tests green；M-11 additive不改变其P0 completion |
| Safe cache projection → proposal / `UsageReceipt.promptCache?` 缺失 | ITEM-03 future collision-free M-11 UsageReceipt additive WO | ITEM-03 owner先分配collision-free WO ID；additive public field、proposal接收ITEM-33 safe cache projection与focused source/tests green；不得修改WO-013 P0 completion |
| Terminal usage-ref binding 缺失 | ITEM-04 | owner WO done；`settleAttempt(usageReceiptRefs)` atomic bind、crash/response-loss winner inspection tests green |
| Core Usage readiness gate 未闭合 | ITEM-03 Model composition owner | owner WO done；module/start acquisition确认WO-013 canonical base proposal/append、future M-11 UsageReceipt additive与current ITEM-04 bind dependency都ready，否则explicit opt-in=`CAPABILITY_UNAVAILABLE`；无per-Attempt settlement receipt |
| Explicit-prior-binding predecessor seam 未闭合 | ITEM-03 | owner WO done；signed exact predecessor ref；foreign/nonlinked拒绝、cross-Operation no-link skip，无latest/session-wide lookup |
| Retry/failover predecessor linkage未闭合 | ITEM-04 | owner WO done；exact previous/current Attempt binding relation签发与foreign/nonlinked tests green |

解锁前，**current implementation/test write allowlist = `∅`**。

## 1. 功能与目标

新增 cross-owner integration tests，证明 current production owner pipeline 按以下顺序消费 ITEM-33 pure reducers：

1. Disabled/omitted preference 立即 not_requested，cache-control-specific calls=0；base Model Call 正常。
2. Best-effort/required做ITEM-03 exact model/adapter resolution→ITEM-06 current attachment receipt/use lease→ITEM-03 Attempt-bound invocation proof + owner-bound capability projection→ITEM-12 base-egress decision→`explicit_prefix_only`/retention cache-control decision→ITEM-11 Operation-scoped Context facts→ITEM-03 current-Attempt serialized prefix/one breakpoint→WO-002 control→dispatch fence。Best-effort only closed four reasons can continue；required same causes pre-dispatch owner error。
3. ITEM-03 production adapter mapping/raw parser（WO-005 已 conform）按declared base-token relation产canonical base total与invocation-bound closed observation或absence。
4. WO-003以current invocation proof生成internal/public cache usage；proof/use lease不进durable projection；ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal，且不改变WO-013 P0 completion。
5. ITEM-03 WO-013先`appendOnce` immutable receipt row；ITEM-04 `settleAttempt`只绑定exact usage ref与terminal。Append-before-bind durable orphan允许但public/query不可见；无late attach/second owner。
6. Retry/new Attempt/failover只有owner exact predecessor linkage存在时才运行WO-004 semantic diagnostic；foreign/nonlinked拒绝，cross-Operation no-link skip并用current prefix/control。
7. Owner receipt drift/fence、dispatch unknown、settle crash/response loss路径 exact。

用户结果：M-11接入existing lifecycle而非第二Runtime/settlement capability；explicit opt-in在core Usage path未装配时module/start gate fail，best-effort不吞掉requested failure，成功base call也不被cache-only问题反转。

非目标：ITEM-33 application product source、production adapter、owner transaction 实现、public/package、real network/process security claim。

## 2. 必要背景与系统边界

Integration suite 只通过 owner 公开/测试 seams 驱动，不 deep import private repository、monkey-patchraw parser 或以 callback 决定 transaction。

| Owner | Test drives | Must remain owner |
|---|---|---|
| ITEM-06 | executable attachment full-descriptor resolve/current receipt/use lease/detach race | unique process-local callback registry；no second Map/ref/store |
| ITEM-03 `WO-013` | canonical base UsageReceipt proposal/appendOnce/replay/get/unbound invisibility | P0 completion不含M-11 cache projection |
| ITEM-03 future collision-free M-11 UsageReceipt additive WO | `UsageReceipt.promptCache?` + safe cache projection接入WO-013 base proposal | 先分配collision-free WO ID；不修改WO-013 P0 completion |
| ITEM-03 other owners | ModelCall options/resolution/invocation+capability projection/adapter/prefix/canonical base usage/final observation | Credential/network/raw parser/base usage/cost/failover |
| ITEM-11 | Operation-scoped Context/system-tooling/compaction facts（携带session relation） | Context authorization/content |
| ITEM-12 | base egress + explicit-only/retention cache-control allow/deny/auto-cache risk | Policy decisions/codes |
| ITEM-04 | Attempt fence、settleAttempt(refs)、unknown/reconcile | aggregate/store/single writer |
| ITEM-33 | pure control/usage/stale reducers | no I/O/persistence |

Owner Memory/Fault TestKits 只证明 their documented semantics；ITEM-33 不 re-export 它们或把 mock 结果称为 production Host/process proof。

## 3. 架构位置与调用链

```text
literal owner-integration scenario
  → current ITEM-03 Model Call orchestrator
  → ITEM-03/04 optional exact predecessor relation（no-link skips WO-004）
  → current ITEM-06 attachment receipt/use lease
  → current ITEM-03 invocation/capability proof + ITEM-12 / ITEM-11 / ITEM-03 receipts
  → ITEM-33 WO-002 pure control
  → ITEM-04 dispatch fence
  → ITEM-03 adapter scripted Host boundary
  → ITEM-33 WO-003 pure usage
  → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal
  → ITEM-03 WO-013 UsageReceiptRepository.appendOnce
  → ITEM-04 settleAttempt binds exact usage ref
  → exact Attempt/Operation/UsageReceipt/public projection/call log assertions
```

Stale classifier WO-004 只解释owner-exact-predecessor-linked semantic drift；fence 仍是 authoritative pre-dispatch relation check。它不选latest/session previous、不建lineage、不远端delete。

## 4. 技术逻辑

### 4.1 Opt-in prepare order

1. Public input closed validation。
2. Explicit opt-in先过ITEM-03/04 core Usage readiness；missing=`CAPABILITY_UNAVAILABLE`，disabled/omitted P0 path不受影响。
3. ITEM-03 exact model/adapter resolution消费ITEM-06 current attachment receipt/use lease，产Attempt-bound invocation proof + owner-bound control capability；observation axis不gate control。Unsupported→best-effort closed reason / required `MODEL_OPTION_UNSUPPORTED`。
4. ITEM-12 base-egress decision先求值；hard/base deny或uncontrolled caching risk unacceptable两种mode都exact Policy failure。Capability仅automatic/combined时按breakpoint unavailable；再求绑定`explicit_prefix_only`/retention duration+refresh的cache-control decision；只有base allowed/risk acceptable时best-effort可`control_not_authorized`。
5. ITEM-11 Operation-scoped context facts then ITEM-03 current-Attempt serializer/one-breakpoint receipt；它必须匹配existing invocation/adapter attachment receipt/use lease。
6. 若owner提供exact predecessor relation，先按WO-004比较stable semantics；foreign/nonlinked relation hard rejects，跨Operation无link则skip。Relation只gate selection，不进semantic equality。
7. ITEM-33 control resolve builds Attempt proof + stable application/retention semantic fingerprint；malformed/corrupt/stale terminates，不能降为not-applied。
8. ITEM-04 fence exact recheck current Attempt proof；only committed fence permits Host dispatch。

### 4.2 Observation / terminal order

1. ITEM-03 base parser/classifier按declared inclusive/disjoint relation产canonical base input total + at most one invocation-bound closed cache observation/absence；partial/invalid/overflow不得低报reported或double-count。
2. 三个opt-in dispositions + current invocation proof + absence→ITEM-33 absent internal/public typed unknown（best-effort-not-applied保留reason）；not-requested absence→在读取proof前cache omitted。Proof invalid/stale不能降为absence。
3. ITEM-03 future collision-free M-11 UsageReceipt additive WO使WO-013 canonical base proposal接受optional cache public projection，no durable write yet；invocation/use-lease relation只完成pre-proposal validation，不进入durable receipt。该additive不得改变WO-013 P0 completion；cache-tier price未冻结时owner cost=unknown。
4. ITEM-03 WO-013 `appendOnce` commits deterministic immutable receipt；ITEM-04 settleAttempt随后只绑定exact ref+terminal。Public/Budget/query visibility only through accepted terminal refs。
5. Cache binding invalid→safe diagnostic；required_applied 使用 absent/invalid_observation typed unknown，not-requested omit；valid base terminal 仍 settles。Whole protocol invalid follows ITEM-03 failure/reconcile。

### 4.3 Crash / response loss

| Cut | Required durable result / recovery |
|---|---|
| before fence | no dispatch/no receipt；same undispatched Attempt may refresh receipts |
| fence committed, before/at dispatch unknown | Attempt unknown/reconcile；no auto replay/fallback/warm |
| final observation normalized, before append | Attempt nonterminal；no receipt |
| append committed, before terminal bind | durable orphan row may exist；no public/query reachability；same command exact get then bind |
| append response lost | deterministic ref exact get；same bytes replay，absent same append，different/corrupt reconcile |
| terminal bind response lost | inspect winner Attempt usage ref；do not append second row |
| append/bind outcome corrupt/unknown | ITEM-03 WO-013 / ITEM-04 reconciliation；no cache-specific error/late attach/second owner |

### 4.4 Retry/failover

Required unavailable/Policy denied/core Usage unavailable默认不自动failover。Best-effort只对closed four reasons且base egress允许时继续。App explicit failover/retry必须new Attempt + fresh model/adapter/invocation/capability/dual Policy/Context/prefix/Attempt proof/control/budget；只有ITEM-03/04 owner exact predecessor linkage可附加semantic diagnostic。跨Operation无link则skip并由current prefix形成new Provider request/key。Terminal same-key replay返回old snapshot，network=0；dispatch后不去control重试。

## 5. Contract

### CTR-ITEM-33-006

**Surface：** test-only conformance over current owner production/application TestKit seams；no ITEM-33 runtime exports or application product file。

**输入 / 输出：** closed literal scenarios/fault schedules → observed owner calls、controls、Attempt/Operation/UsageReceipt snapshots/public usage，compared to literal expected。

**稳定错误：** ITEM-33 CTR-001～004 and owner exact errors unchanged；settle post-dispatch uncertainty uses ITEM-03/04 unknown/reconcile，not a new cache error。Assertion mismatch is not public error。

**Mock / 消费方：** Current ITEM-03/04/06/11/12 TestKits + ITEM-33 pure reducers；no network/Host/Clock/store claims beyond owner contracts。

**版本：** Integration conformance `1`；dependency order、invocation proof、explicit application/retention、base-token relation、dual Policy、core Usage readiness、appendOnce→terminal-ref-bind、Attempt-proof/semantic split、exact predecessor selection、retry/new Attempt semantics changes require review。

## 6. 行为与边界

闭合 `BEH-ITEM-33-001`～`015`、`024`、`032`～`044` 的 end-to-end 部分。

### Conditional implementation allowlist

- `packages/sdk/test/item-33/application.test.ts`
- `packages/sdk/test/item-33/fixtures/application-v1.ts`

### Denylist

- `packages/sdk/src/**` 全部 production files、owner tests/docs/fixtures；
- direct repository/journal/Store/Clock/network/Host、callback transaction、Map/mutex/timer；
- two sequential terminal/receipt writes、compensation、late attach、auto retry/fallback/warm；
- package/lock/config/API Report/public source/repository scripts/other Item/`node_modules/**`；
- real secrets/recordings、temporary/generated/old governance outputs。

## 7. 验收

`FX-ITEM-33-006` 转ready时确认literal scenarios/port scripts/expected call order/state digests、closed fixture cases/mutants与current owner seams。Expected state不可调用pipeline生成。

| 类别 | Required schedules |
|---|---|
| 正向 | disabled zeros/base success；best-effort explicit-only applied/not-applied four reasons；required applied；all opt-in present/absent observation with current invocation proof；not_requested/not-applied report；all retention duration/refresh；both base-token relations；normal appendOnce→bind terminal |
| 负向 | control unsupported/automatic-only best-effort vs required；base-egress/cache-control deny + auto-cache acceptable/unacceptable；module/core Usage missing；foreign/nonlinked predecessor；receipt stale/malformed/corrupt；wrong invocation/refs/version/use lease；proof invalid不能降为absence；opt-in cache invalid→typed unknown、not_requested invalid→omit、base success |
| 边界 | all domain limits through pipeline；one breakpoint；usage safe-sum/metrics/duration bounds；AbortSignal before/after fence |
| 恢复 | every append/bind cut table row；same/different key；durable orphan invisible；unknown reconcile；fresh retry/new Attempt；cross-Operation no-link skip + fresh prefix/control；dispatch后no-control retry=0 |
| 并发 | receipt drift vs fence both winners；appendOnce competitors one row；two settle competitors one terminal winner；owner-linked same semantics/different Attempt current但old control rejected；foreign/nonlinked previous rejected；parallel Attempts/streams isolation |
| 安全 | call args/public/durable projections/errors无prompt/secret/path/raw/invocation/use-lease/internal digests；base usage/cost owner unchanged |

Mutants 至少：ITEM-33 app/settlement service、disabled resolves dependencies、best_effort silent disable/reason dropped、observation gates control、automatic/combined冒充explicit-only、base hard deny→not-applied、control deny绕过auto-cache risk、absent from control without invocation proof、wrong lease attaches、inclusive double-add/disjoint undercount、cache price missing still estimated、fake settlement capability、terminal before append/ref bind、unbound row public/query visible、late attach、cache error fails base、unknown auto replay、dispatch后去control retry、latest/session-wide previous picker、accept foreign/nonlinked predecessor、no-link伪current、Attempt identity semantic stale、reuse old control/failover、direct Store。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/fixtures/application-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

转 ready 时追加 ITEM-03/04/06/11/12 owner focused direct argv，以 literal array/spawn 验证；no wrapper/placeholder。

## 8. 失败与恢复

- Predispatch hard failure产生zero Host/network且best-effort不降级；closed four reasons才允许base dispatch；required failure不自动fallback。
- Dispatch unknown、append/bind corrupt/unknown只走owner reconcile；不生成ITEM-33 post-dispatch failure、second receipt或late attach。
- Valid base + cache invalid仍按appendOnce→ref-bind path提交base；opt-in disposition以typed unknown保留（best-effort-not-applied含reason），not_requested omit，并产safe diagnostic。
- Scripted crash 证明 call order/classification，不替代 real process/network/storage recovery tests。
- Owner source/transaction drift 使 WOblocked；不得 test monkey patch、two writes 或 expected update 追 candidate。
- Exact predecessor source缺失、foreign/nonlinked relation或跨Operation no-link不允许猜previous；前两者拒绝，no-link skip并用current prefix/facts重建，且不承诺remote delete。

## 9. 开工顺序

1. WO-001～005与all owner WOs（含ITEM-03/04 exact predecessor producer/selection seam）done；复读current source/tests并运行each owner direct gate。
2. 核对two-file allowlist、owner imports/seams、fixture cases/mutants/argv；review后design→ready。
3. Write authority/predecessors 闭合后 execution→ready；只写 two test files，跑 focused/strict/architecture/all owner regressions。
4. DoD：dual Policy/order/proof/fence/observation/append/orphan visibility/ref-bind/crash/replay/failover/privacy exact，production diff=0、no second coordinator/settlement capability/store/unrelated diff。
5. Handoff 给 WO-007/008 exact owner seams、fixture cases与实际commands；public/package remain owner-only。
