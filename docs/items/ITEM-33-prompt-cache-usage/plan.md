# ITEM-33 Prompt Cache / Usage 归一实施计划

| 字段 | 冻结值 |
|---|---|
| Primary requirement | `M-11` |
| Priority | **P1**；不阻塞 ITEM-03 P0 adapter/Runtime Core |
| Design source | `docs/product/requirements.md` v1.10、`docs/product/architecture.md` v0.7 |
| V1 preference | omitted/`disabled`（default）、`best_effort` 或 `required`；one SDK-specified breakpoint，effective mode=`explicit_prefix_only` |
| Current implementation truth | 无 ITEM-33 source/test/consumer；产品/test/package write allowlist 当前均为 `∅` |
| Current status | 8 Actions 均 `incomplete / blocked`；external owner WOs 未 done |

## 1. 用户结果与场景

Prompt cache 不是 SDK 缓存答案，而是 Provider 可能复用相同请求前缀的服务端计算。Prologue 交付的是可验证的控制与观测边界：

1. **长会话 Agent**：App 可显式要求 cache control；system/context/tool prefix 精确冻结后，ITEM-03 仅在descriptor声明`explicit_prefix_only`时对一个serialized prefix设置V1唯一SDK-specified breakpoint。Provider automatic/combined placement保留为内部capability/policy fact，不能冒充exact-one applied。
2. **Coding / research Agent**：只有 ITEM-03/04 owner 给出 exact predecessor linkage 时，compaction、system-tooling、canonical messages/tools、model 或 adapter 的稳定语义变化才由 pure classifier 判 stale；same semantic / different Attempt 仍是 current，但 new Attempt 必须重建 proof/control，绝不复用旧 control。无 exact predecessor 的跨 Operation 调用跳过比较。
3. **弹性应用**：best-effort 无法施加 control 时只在 `control_unsupported | retention_unavailable | breakpoint_unavailable | control_not_authorized` 四个闭合原因下继续 base call，最终 UsageReceipt 明确保存 requested/not-applied/reason；不 silent disable。
4. **严格应用**：required 遇到同一四类条件在 dispatch 前失败；不自动 failover。module/slot unavailable、malformed/stale/corrupt owner receipt、base egress hard deny 与“Provider 自动缓存风险不可接受”在两种 opt-in mode 下都 fail closed。
5. **成本视图**：Provider 报告 read/write/outcome 时归一；缺失/歧义保持 `unknown`，绝不补 0。ITEM-03按closed `inclusive_subset|disjoint_additive` native relation先产canonical base input total，ITEM-33只投影cache detail；cache tier价格未冻结时cost保持owner unknown。
6. **Provider 自动缓存**：App 未请求 control 时，若 Provider 仍报告 cache usage，public receipt 明确 `not_requested`，不误写成 App 控制成功。
7. **崩溃恢复**：ITEM-33 pure projection 进入 ITEM-03 deterministic proposal + `appendOnce` durable row，再由 ITEM-04 `settleAttempt` 绑定 ref 与 terminal；未绑定 row public/query 不可见，response loss/same-key/orphan recovery 完全继承 ITEM-03 WO-013。

不能获得的保证：cache hit、费用降低、远端 TTL/eviction、跨 Provider/Session 共享、正确性、auto-warm 或 required failure 自动 fallback。

## 2. 需求映射与不可变裁决

| Requirement / decision | ITEM-33 闭合 | 保持他方 owner |
|---|---|---|
| `M-11` opt-in control | `disabled|best_effort|required` preference、四个 non-applied reasons、`explicit_prefix_only` effective mode、Attempt proof / stable semantic fingerprint、pure resolver | ITEM-03 public option、invocation/capability proof、native mapping/dispatch |
| `M-11` retention | provider-neutral intent/profile semantics + bounded duration/refresh；分别消费 ITEM-12 base egress 与 exact application-mode cache-control decisions | ITEM-12 exact allow/deny；ITEM-03 native retention mapping |
| `M-11` usage | invocation-bound closed observation/absence→internal binding record→public-safe cache detail，unknown/non-zero-fill | ITEM-03 raw parser、canonical base-token composition/cost；WO-013只提供P0 canonical base proposal/`appendOnce`；ITEM-03另增collision-free M-11 UsageReceipt additive WO接入safe cache projection/public field；ITEM-04 settle |
| `M-11` invalidation | owner-exact-predecessor-gated previous/current semantic facts 的 pure current/stale classifier | ITEM-03 explicit prior binding / ITEM-04 retry-failover linkage 选择 previous；ITEM-11/03/12提供语义 facts；无 latest lookup 或第二 ledger |
| `D-23` | current docs/source/tests/Git/CI/consumer 直接验收 | 不恢复独立旧治理链 |

001～008 全部是 P1。V1 不提供 caller-defined fallback、多 breakpoint、explicit remote/local clear、新 public facade/subpath 或 production Provider adapter owner。`best_effort` 是 closed first-class mode，不是 optional/silent fallback。

## 3. Current source / consumer 审计

| Source | Current 事实 | ITEM-33 结论 |
|---|---|---|
| `packages/sdk/src/**` / `packages/sdk/test/**` | 无 prompt-cache module/fixture/consumer | blocked 页不得写产品/test；owner完成后直接复读current source并运行tests |
| ITEM-06 executable attachment registry | Contract已定义唯一process-local registry/use lease；target source仍missing | ITEM-06 owner先完成full-descriptor resolve/receipt/use lease/detach/restart；ITEM-33不建第二Map/ref/store |
| `docs/items/ITEM-03-model-credential-usage/contract.md` | descriptor/request/event/result 无 cache axes/receipts；adapter 拥有 raw parser | ITEM-03 需 additive owner WO：process-local invocation proof、owner-bound capability/application/retention/token-relation、serialized-prefix/one-breakpoint、closed observation、public option/usage |
| ITEM-03 `WO-013` | P0 canonical base UsageReceipt proposal/`appendOnce`仍 `incomplete / blocked` | 只解锁base proposal、immutable append/replay/get；不得把M-11 optional cache field并入其P0 completion |
| ITEM-03 M-11 UsageReceipt additive amendment | 尚无collision-free WO ID或source | ITEM-03 owner须新增collision-free additive WO，专门交付`UsageReceipt.promptCache?`、proposal接收ITEM-33 safe cache projection及focused source/tests；不修改WO-013 P0 completion |
| `docs/items/ITEM-11-context-instructions-compaction/contract.md` | 有 ContextPack/system-tooling/compaction facts，未产 cache facts receipt | ITEM-11 只补 facts receipt，不拥有 serialized bytes/breakpoint |
| `docs/items/ITEM-12-policy-sandbox/**` | 无独立的 prompt-cache control action；已有 base egress / hard-deny evaluator 与 accepted codes | owner amendment必须区分 base call 是否获准和 cache control 是否获准；ITEM-33 不能自建 Policy |
| ITEM-03 `WO-013` + ITEM-04 `contract.md` | WO-013 已冻结 `appendOnce` immutable usage row；`SettleAttemptInput` 只绑定 `usageReceiptRefs` | 必须沿 existing append→bind；允许 durable orphan 但未绑定 public/query 不可见；无 second settlement protocol/late attach |
| package/API baseline | 无新的 prompt-cache public fields | 未来只改现有 ITEM-03 types；无 subpath |
| ITEM-08 / ITEM-24 / App consumers | 无 current cache consumer | 只能读 public-safe usage；ITEM-24 safe event 不接 internal/raw |

正式开工前，每页都要确认 external owner WO 状态为 `done`，直接复读 current source/export/relation 并运行 owner direct commands；验收来自实际 source、tests、Git diff/CI，不记录 source/test full SHA、preimage table、snapshot manifest 或 zero-drift清单。

## 4. 行业机制参考与许可边界

| Reference | 机制输入 | Prologue 取舍 |
|---|---|---|
| OpenAI [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) | automatic/`implicit` 与 `explicit` placement、explicit breakpoint/routing-key配合、cache read/write usage、minimum/maximum retention会随model capability演进；cached tokens属于base total的detail | ITEM-03 descriptor映射closed application/base-token/retention facts，并在adapter内部从stable prefix semantics映射native breakpoint/routing hint；current exact-one applied只用`explicit_prefix_only`，caller/raw字段不进public |
| Anthropic [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) | top-level automatic与block explicit可组合、automatic可向前找eligible block、TTL可on-read refresh；base total由native base+creation+read组成，stream usage在owner frame中出现 | ITEM-11提供Operation-scoped facts、ITEM-03 serializer定one explicit breakpoint并做safe additive total；不保证首并发hit，raw字段不进public |
| Pi commit `32850ef7c5edff7a6eee0214516fbb7382bf292d` | retention intent 与 provider-specific mapping | 行为参考、不复制源码；避免 default-on、missing zero-fill 与 raw usage subtraction |
| OpenCode [warming](https://opencode.ai/v2/docs/warming) | 预热会发真实付费请求 | ITEM-33 不 auto-warm；未来必须独立 Operation+Policy/approval/budget 设计 |
| Adeptify commit `02401953a1a0bcf0962a35b8ad7382fb6529e621` | prefix/breakpoint 产品背景 | 当前未发现可直接采用的 production implementation；实际 vendor-in 另行登记 |
| CodePilot commit `73a7f880dcc7f10e8980e9f8b88cb2bd58d2aef9` | BUSL 行为机制参考 | 禁止复制；不推断 Claude Code/Codex 私有实现或 model binding |

## 5. 唯一 owner 与非目标

### ITEM-33 唯一拥有

- provider-neutral preference/control/Attempt-proof/semantic-fingerprint/metric/internal usage/public-safe aliases/stale-decision types 与 closed codecs；
- `classifyPromptCachePreference`、`resolvePromptCacheControl`（disabled / best-effort / required）；
- `normalizePromptCacheUsage`、`projectPromptCacheUsage`；
- `classifyPromptCacheInvalidation` pure comparison；
- pure-reducer TestKit、closed fixtures、provider/public integration conformance tests。

### ITEM-33 明确不拥有

- production Provider adapter、invocation proof/capability descriptor write、native request mapping、base-token composition、raw response/stream parser；
- ContextPack/system-tooling/compaction producer、canonical messages/tools、serializer、breakpoint placement；
- Policy/retention authorization、Credential/endpoint/network/Host；
- UsageReceipt/Operation/Attempt repository、ITEM-03 `appendOnce`、ITEM-04 settle/bind、Event、Clock、CAS/lease/ledger；
- public Model facade/types write、package export/API baseline；
- cost/pricing/budget、telemetry writer、auto-warm/retry/failover/remote delete；
- 独立旧治理产物或 model-specific registry。

## 6. End-to-end 调用链

```text
App adapter
  → ITEM-03 ModelCallOptions.promptCache? validate
       disabled/omitted → ITEM-33 not_requested; cache-control-specific calls=0
       best_effort|required → continue
  → ITEM-03 exact model/adapter descriptor resolution
  → ITEM-06 current executable attachment receipt/use lease
  → ITEM-03 process-local invocation proof + owner-bound capability projection
  → ITEM-12 base-egress decision（deny always hard-fails）
  → ITEM-12 `explicit_prefix_only` cache-control authorization decision
  → ITEM-11 Operation-scoped ContextPack/system-tooling facts receipt
  → ITEM-03 current-Attempt canonical messages/tools + serialized-prefix/one-breakpoint receipt
  → ITEM-03/04 optional exact predecessor selection（仅 explicit prior binding 或 retry/failover linkage；无 link 则 skip invalidation）
  → ITEM-33 build Attempt proof + stable semantic fingerprint + resolve control [pure]
       best_effort closed non-applied → base call continues with explicit disposition
       required same condition → owner public error, dispatch=0
  → ITEM-03/04 dispatch fence rechecks current Attempt proof
  → ITEM-03 exact adapter native mapping → Host dispatch
  → ITEM-03 raw parser/stream merger → canonical base input total + at most one invocation-bound closed final cache observation
  → ITEM-33 invocation-bound internal usage + public cache-detail projection [pure]
  → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal
  → ITEM-03 WO-013 UsageReceiptRepository.appendOnce
  → ITEM-04 settleAttempt: bind exact usage ref + terminal CAS
  → App/ITEM-24 read safe projection
```

### Control/observation axes

```text
control unsupported + observation unreported → required fails; best_effort_not_applied + typed unknown; disabled has no cache usage
control unsupported + observation supported  → required fails; best_effort_not_applied may carry reported usage; disabled may yield not_requested usage
explicit-only control supported + observation unreported → applied control; opt-in public cache usage present with typed unknown
explicit-only control supported + observation supported  → applied control + reported/unknown usage
automatic-only/combined without explicit-only             → required fails; best_effort_not_applied(breakpoint_unavailable)
```

Observation capability 不能救活 required control，也不能把 best-effort not-applied 伪装为 applied；control applied 也不能保证 observation 或 hit。

## 7. Data、state、failure 与 privacy

### 7.1 Facts

| Fact | 生命周期 | Public? |
|---|---|---|
| Preference | App input；per Model Call | yes |
| Provider invocation proof | ITEM-03 projection绑定ITEM-03 descriptor/ref/version与ITEM-06 attachment receipt/use lease；process-local | no；不持久化、不跨Attempt/restart、不建新ref/store |
| Attempt proof | owner-generated refs/digests/invocation proof；只证明当前 fence/observation attach | no；不可跨 Attempt 复用 |
| Stable semantic fingerprint | Context content/compaction、messages/tools、prefix+breakpoint semantics、exact model、adapter descriptor/implementation、capability、effective application mode、retention duration/refresh/policy decision | no；只供 pure comparison |
| Cache control disposition | per Attempt；fence 后 immutable | no；public 仅 safe disposition/reason |
| Closed observation | ITEM-03 adapter final output | no |
| Internal usage record | deterministic proposal input | no |
| Public cache usage | UsageReceipt optional projection | yes；无 refs/version/digests |
| Stale decision | owner exact predecessor gate 后 pure previous/current compare；无 durable lifecycle | no，最多 safe reason enum |

### 7.2 Control state

```text
omitted/disabled → not_requested → no cache-control-specific downstream work
best_effort + explicit-only supported/authorized/current → best_effort_applied
best_effort + closed non-application cause → best_effort_not_applied(reason), base call may continue
required + same closed cause → existing owner public error, zero dispatch
module/slot unavailable → CAPABILITY_UNAVAILABLE, zero dispatch
provider/model cannot express required explicit-only control/retention/breakpoint → MODEL_OPTION_UNSUPPORTED, zero dispatch
Policy hard/base-egress deny → exact ITEM-12 code, zero dispatch
required + current receipts → required_applied candidate
malformed/corrupt/stale proof → fail closed; stale may refresh same undispatched Attempt only
fence committed → Attempt/control immutable
unknown dispatch → reconcile; no replay/fallback/warm
explicit retry/failover → new Attempt + all fresh receipts/control
```

`control_not_authorized` 只在 ITEM-12 已明确允许 base egress、且无 control 时 Provider 自动缓存风险仍可接受时成立；否则沿 base call exact Policy/hard-deny 失败，不能用“不发送 control”绕过。

### 7.3 Usage / settlement

- Raw/native fields、cumulative/delta/final 去重与canonical base input total留在 ITEM-03 adapter；inclusive-subset不重复加cache detail，disjoint-additive安全求和，partial/invalid/overflow不得低报为reported。ITEM-33只接closed cache observation。
- Reported zero、missing、unknown、outcome 与 retention 逐字段独立；不推断 hit/miss，不改 base tokens/cost。Cache-tier pricing未由ITEM-03 frozen pricing snapshot覆盖时cost为unknown。
- `not_requested` observation 合法；public requested mode=disabled、requestedRetention=null。`best_effort_not_applied` 无论 observation 是否存在都投影 requested mode/retention、not-applied reason 与 reported/typed-unknown metrics。
- Present/absent internal record 都用current ITEM-03 invocation proof绑定Attempt、adapter、attachment receipt/use lease、descriptor/version；proof只做process-local attach validation，不进public/durable usage。Applied opt-in control即使无final observation也生成closed absent record与typed-unknown public usage；不伪造observation protocol/digest。Not-requested无observation时public field可omit且可在读取proof前short-circuit。
- Final observation/closed absence→ITEM-33 pure usage→ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal（不改变WO-013 P0 completion）→WO-013 `UsageReceiptRepository.appendOnce`→ITEM-04 `settleAttempt(usageReceiptRefs)`。Append 后、terminal bind 前可有 durable orphan row，但它没有 list/public/query reachability；same-key/get/rebind/response-loss/crash 语义完全继承 WO-ITEM-03-013。
- Cache observation invalid 只产生 safe diagnostic；best-effort/required requested disposition 仍投影 closed absent / typed unknown，not_requested 则 omit。合法 base terminal 仍可 append+settle；whole response invalid 归 ITEM-03。

### 7.4 Invalidation

- Previous 只由 ITEM-03 explicit prior binding 或 ITEM-04 retry/failover linkage 这类 owner-signed exact predecessor relation 选择；禁止 ITEM-33/current coordinator 做 latest、session-wide、相似 prefix 或 foreign binding lookup。Relation 只 gate invocation，不进入 semantic equality/digest。
- Exact predecessor gate 后，previous/current **stable semantic fingerprints** 比较产生 current/stale + closed causes。Attempt proof/ref/receipt digest/runtime invocation/attachment identity 不参与 semantic equality；same semantic/different Attempt=`current`。
- Attempt proof 仍绑定当前 fence/observation attach。即使 semantic current，old Attempt control 也不能复制给 new Attempt；每个 new Attempt 都从 current owner proof 重建 control。
- Initial call或跨 Operation 根本没有 exact predecessor 时跳过 classifier；current serialized prefix 由 ITEM-03 exact adapter 形成新的 Provider request/key，并以 current facts 重建 proof/control。若relation已提供却foreign/nonlinked，按malformed/corrupt owner fact fail closed，不能伪装成no-link skip。未来要跨 call 连续诊断时，ITEM-03 explicit-prior-binding或ITEM-04 retry/failover owner必须先冻结 signed exact predecessor ref；ITEM-11只提供semantic facts，ITEM-33不补 lineage ledger。
- 无 lineage record、generation、explicit clear、Clock、CAS、lease、idempotency ledger 或 remote eviction call；stale 也不承诺 remote delete。
- Compaction/context content、messages/tools、serialized-prefix content+breakpoint semantic digest、exact model fingerprint、adapter descriptor/implementation、capability/effective application mode、retention semantics/duration/refresh/policy decision fingerprint 的变化触发 closed causes；不把 per-Attempt receipt churn误报 stale，不比较 raw text 或猜 name。

### 7.5 Privacy/security

- Public/error/event/log/telemetry 不得含 prompt、tool schema、reasoning、secret、endpoint/path、raw body、stack、adapter/internal refs/version/digests。
- ITEM-24 只接 public-safe cache usage；不能成为 raw parser/internal record reader/usage writer。
- Cache 不扩大 Context/Host/Policy authorization。Cache-control authorization 与 base egress authorization 分开；hard/base deny 永不降级继续。
- TestKit 只证明 pure reducers，不声称 Provider 经济性/TTL/privacy、Host 安全或 process crash recovery。

## 8. Atomic Actions

| 顺序 / Action | ITEM-33 交付 | Hard unlock dependencies |
|---|---|---|
| 1 / `ACT-ITEM-33-001` | provider-neutral closed types/codecs、invocation/Attempt proof、application/base-token/retention semantics、semantic fingerprint、independent public-safe aliases | ITEM-06 attachment proof及ITEM-03/11/12/04 current target type names fixed |
| 2 / `ACT-ITEM-33-002` | disabled + best-effort + required owner-receipt control resolver | 001；ITEM-06 attachment receipt/use lease；ITEM-03 invocation/capability projection/prefix；ITEM-11 facts；ITEM-12 dual authorization |
| 3 / `ACT-ITEM-33-003` | invocation-bound closed observation/absence→internal record→public disposition/usage projection | 001；ITEM-03 invocation proof/closed observation；ITEM-03 WO-013 base proposal/append；future collision-free M-11 UsageReceipt additive WO；ITEM-04 bind target |
| 4 / `ACT-ITEM-33-004` | owner-exact-predecessor-gated pure stable semantic-fingerprint current/stale classifier | 001/002；owner stable semantic components + ITEM-03/04 exact predecessor relation fixed |
| 5 / `ACT-ITEM-33-005` | every cache-declaring ITEM-03 production adapter / at least every native semantic family integration conformance，**test-only** | ITEM-03 owner amendment/source done；001～004 |
| 6 / `ACT-ITEM-33-006` | Model/Policy/Context/fence/UsageReceipt/settle integration conformance，**test-only** | 001～005；ITEM-03/04/06/11/12 owner WOs done |
| 7 / `ACT-ITEM-33-007` | pure-reducer TestKit + all closed/adversarial/source matrices | 001～006 source done |
| 8 / `ACT-ITEM-33-008` | existing public fields/API/tarball/clean-consumer conformance，no product/package write | ITEM-03/01 public/version/API owner WOs done；007 |

## 9. Closed fixture plan

| ID | Candidate path | Required truth |
|---|---|---|
| `FX-ITEM-33-001` | `packages/sdk/test/item-33/fixtures/domain-v1.ts` | literal schemas/bytes/digests/copy/freeze；invocation proof、application/token relation、retention duration/refresh；Proxy/accessor/symbol/bounds/mutation |
| `FX-ITEM-33-002` | `packages/sdk/test/item-33/fixtures/control-v1.ts` | disabled zero calls；best-effort four not-applied reasons；required owner errors；base-egress vs explicit-only authorization；automatic mode rejection；one breakpoint/stale |
| `FX-ITEM-33-003` | `packages/sdk/test/item-33/fixtures/usage-v1.ts` | all four dispositions × observation present/absent；current/wrong invocation proof；reported zero/unknown、explicit non-application reason、no fake observation digest、internal/public stripping |
| `FX-ITEM-33-004` | `packages/sdk/test/item-33/fixtures/invalidation-v1.ts` | owner-linked stable semantic pairs；same semantic/different Attempt current + old control rejected；foreign/nonlinked previous rejected；cause rank/dedupe/determinism；no lookup/I/O/state |
| `FX-ITEM-33-005` | `packages/sdk/test/item-33/fixtures/provider-integration-v1.ts` | every cache-declaring adapter / every application+base-token family synthetic native request/frames + expected invocation/capability/observation；linked vs foreign/nonlinked previous routing |
| `FX-ITEM-33-006` | `packages/sdk/test/item-33/fixtures/application-v1.ts` | dual Policy order、exact predecessor/skip routing、pre/post fence、appendOnce orphan/settle bind crash/response-loss、retry/new Attempt schedules |
| `FX-ITEM-33-007` | `packages/sdk/test/item-33/fixtures/conformance-v1.ts` | full BEH mapping、mutants、AST/import/privacy assertions |
| `FX-ITEM-33-008` | `packages/sdk/test/item-33/fixtures/public-consumer-v1.ts` | root-only imports、compile-positive/negative sources、public runtime projections、API/export/clean-consumer expectations |

Expected bytes/results 必须 literal 或 independent minimal oracle；不能从 production reducer/serializer 生成。Owner source完成后直接复核exact exports/relations、fixture cases、mutants与direct commands。

## 10. Direct validation argv

Blocked 阶段下列 target files 不存在，不得记录为 passed。转 ready 后只用 installed Node binaries，不用 package-manager wrapper：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/adversarial.test.ts packages/sdk/test/item-33/public-consumer.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/src/prompt-cache/domain/usage.ts packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/adversarial.test.ts packages/sdk/test/item-33/public-consumer.test.ts packages/sdk/test/item-33/fixtures/public-consumer-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/generate-api-report.mjs --print-json
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-api-compat.mjs --release-type minor --format json
node scripts/check-api-compat.mjs --release-type minor --format text
node scripts/check-docs.mjs
```

API commands 只在 ITEM-03/01 owner 完成 additive public change 后由 WO-008 验证；ITEM-33 不更新 baseline。

## 11. Blocker register

| Blocker | Owner | Exact unlock |
|---|---|---|
| No executable attachment receipt/use lease | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、current receipt/use lease、detach/restart tests green；无第二Map/ref/store |
| No invocation proof / owner-bound control-observation capability axes or adapter mapper/parser | ITEM-03 | owner WO done；消费ITEM-06 current attachment proof，产Attempt-bound invocation/capability projection；descriptor application mode/retention duration+refresh/base-token relation、version/native mapping/closed observation current source + focused tests green |
| No Context cache facts receipt | ITEM-11 | owner WO done；Operation-scoped ContextPack/system-tooling/compaction facts receipt（携带session relation）source/tests green；current Attempt选择由ITEM-03 prefix证明 |
| No serialized-prefix/one-breakpoint receipt | ITEM-03 | owner WO done；canonical messages/tools/serializer receipt source/tests green |
| No split base-egress/cache-control authorization | ITEM-12 | owner WO done；base deny、`explicit_prefix_only` cache-control + retention duration/refresh deny、auto-cache acceptable/unacceptable exact receipts/codes/tests green |
| No explicit-prior-binding predecessor seam | ITEM-03 | owner WO done；signed exact predecessor relation export/ref fixed；foreign/nonlinked/session-wide lookup rejected，no-link skip tests green |
| No retry/failover predecessor linkage | ITEM-04 | owner WO done；retry/failover relation links exact previous/current Attempt bindings，foreign/nonlinked rejected；不选latest |
| No canonical base UsageReceipt proposal/`appendOnce` | ITEM-03 `WO-013` | owner WO done；base-only deterministic proposal、immutable append、replay/get、unbound invisibility与response-loss tests green；P0 completion不含M-11 field |
| No M-11 UsageReceipt cache projection amendment | ITEM-03 future collision-free additive WO | owner先分配不冲突ID并做到done；`UsageReceipt.promptCache?`、proposal接收safe cache projection与focused source/tests green；不修改WO-013 completion |
| No terminal usage-ref binding | ITEM-04 | owner WO done；`settleAttempt(usageReceiptRefs)` atomic terminal bind、crash/winner inspection tests green；不新增 settlement capability |
| No public fields/version | ITEM-03 | owner WO done；existing ModelCallOptions/UsageReceipt optional fields、version与focused tests green |
| No API Report/package/clean-consumer harness | ITEM-01 | owner WOs done；current API minor classification、real tarball与offline clean-consumer harness green |
| No packed public consumer conformance | ITEM-33 `WO-008` | WO-007及上述ITEM-03/01 owner WOs done；root-import compile/behavior fixture与safe read-only projection green |

## 12. Item exit gate

- M-11 opt-in/retention/usage/invalidation 各有唯一 CTR/BEH/WO/source/test owner。
- Default disabled cache-control-specific calls=0；best-effort 的四个 non-applied reasons 明确可见且仅在 base egress 仍允许时继续；required 同条件零 dispatch；hard failures 不降级且 dispatch 后不去 control 自动重试。
- One SDK-specified breakpoint由ITEM-03 serializer receipt拥有，applied effective mode只可`explicit_prefix_only`；automatic/combined placement不会冒充applied。ITEM-33无production adapter/raw parser/public subpath/second lifecycle。
- Control/observation axes 独立；all four public dispositions、not-applied reason 与 automatic usage 正确归一；unknown 不补 0。
- Invocation/Attempt proof / stable semantic fingerprint / public projection严格分离；present/absent都绑定current attachment/use lease且proof不持久化/不公开；public aliases不索引internal Provider type；ITEM-24只见safe fields。ITEM-03按declared relation产canonical base input total，ITEM-33不改base tokens/cost，cache price缺失时cost unknown。
- All stale causes 由 owner-linked stable semantic components 纯派生；same semantic/different Attempt current，但 old control 不可复用；foreign/nonlinked previous拒绝、跨 Operation 无 exact predecessor则skip；无 latest/session-wide lookup、ledger/CAS/Clock/explicit clear/remote delete claim。
- Final observation→ITEM-03 UsageReceipt `appendOnce`→ITEM-04 terminal ref bind recovery 与 WO-013 一致；unbound durable row public不可见；unknown no replay。
- Public errors 只投影 existing owner vocabulary：module/slot=`CAPABILITY_UNAVAILABLE`，Provider/model option=`MODEL_OPTION_UNSUPPORTED`，Policy/hard deny=ITEM-12 accepted code；prompt-cache internal reasons不扩 public error union。
- Pure TestKit、focused/strict/architecture/source/adversarial/API/tarball/clean-consumer gates全部green；实际Git diff只含本WO允许范围。
- Completion facts 只来自 current repository 与 commands；Item 目录无临时/generated/旧治理产物。
