# ITEM-33 Prompt Cache / Usage 归一实施计划

| Field | Value |
|---|---|
| Item | `ITEM-33-prompt-cache-usage` |
| Requirement | `M-11` |
| Priority | P1 |
| Current status | WO-001～008 全部 `incomplete / blocked` |
| Deliverable kind | domain/reducer source + test-only conformance；owner public/application write由owner WO完成 |

## 1. 目标、场景与非目标

目标：App可选关闭、best-effort或required prompt caching；系统先通过唯一 Model Effect做base egress/risk决策，再决定控制能力/授权/serialized prefix；Provider usage被归一为typed reported/unknown并安全接入现有UsageReceipt。

核心场景：

1. 默认关闭：不增加cache-specific resolution、Policy、Context或prefix工作。
2. Best-effort：只有四个有owner proof的closed原因可以不施加control并继续base call；UsageReceipt不silent disable。
3. Required：同一条件在dispatch前返回owner canonical error；不自动failover。
4. Restart：live ITEM06 lease不恢复；durable usage recovery只读ITEM03/04 Attempt-dispatch/observation binding。
5. Retry/failover：只有owner exact predecessor relation才比较stable semantic；same semantic/different Attempt也必须fresh proof/control/lease。

V1不拥有production adapter、Policy、Effect/Pending、Context producer、serializer、UsageReceipt store、Attempt store、remote clear、multi-breakpoint、caller TTL/key/fingerprint、pricing或lineage ledger。

## 2. Requirement 与不可变裁决

| `M-11` part | ITEM-33 owns | External owner remains |
|---|---|---|
| preference/control | closed vocabulary、staged proposal/result reducer、decision proof codec | ITEM-03 public option/model resolution；ITEM-10唯一 Model Effect/Approval/Pending；ITEM-12 Policy |
| capability/prefix | provider-neutral projections与pure决策 | ITEM-03 descriptor/native mapping/serializer；ITEM-11 Context facts；owner verifiers |
| dispatch/recovery | proof expectations与test assertions | ITEM-06 live registry；ITEM-03/04 durable fence/bindings/reconciliation |
| usage | pure normalize/public-safe projection | ITEM-03 raw parser/base total/WO-013 append/future M-11 additive；ITEM-04 terminal bind |
| invalidation | exact-predecessor-gated pure semantic compare | ITEM-03/04 predecessor selection；无ITEM33 lookup/store |

关键裁决：

- Effect/Approval/Pending只能复用ITEM-10现有唯一 Model Effect pipeline。Base egress与uncontrolled caching risk永远先于cache capability/control。
- External receipt只进入owner verifier；ITEM33 codec只接closed projection/digest。
- `AttachmentReceipt` / `AttachmentUseLease` / `resolveUseLease` 已由ITEM-06 WO006 current source交付；它只用于pre-dispatch fence。Attachment衔接剩余阻塞只有ITEM-03 Attempt projection，不是ITEM-06；ITEM-04另行拥有dispatch/observation durability与settle。
- WO-001～004的pure交付不依赖ITEM-03 WO-013、M-11 UsageReceipt additive或ITEM-04 terminal settle；这些只阻塞WO-006/008。因此DAG无`pure usage → owner additive → pure usage`循环。

## 3. Current source audit

| Area | Current fact | Consequence |
|---|---|---|
| `packages/sdk/src/prompt-cache/**` / `packages/sdk/test/item-33/**` | absent | blocked页的conditional output必须保持absent |
| ITEM-06 registry | WO006 done；current exports为`AttachmentReceipt`、`AttachmentUseLease`、`resolveUseLease` | ITEM33不得建第二Map/ref/store；lease只在fence前 |
| ITEM-10 Effect | existing one Effect/Pending pipeline，尚无frozen Model implementation projection | owner amendment先扩展唯一union，不由ITEM33复制 |
| ITEM-12 Policy | existing evaluator，尚无same-Model-Effect base/cache proof | owner amendment required |
| ITEM-03 Model/Provider | 尚无closed prompt-cache capability、serializer proof、durable observation projection | owner amendments required |
| ITEM-04 Attempt | 尚无prompt-cache dispatch/observation durable binding | owner amendment required |
| ITEM-03 WO-013 | incomplete/blocked P0 base proposal/append | 不阻塞pure 001～004；阻塞integration 006/008 |
| ITEM-11 | current ContextPack/system tooling/compaction contracts存在，尚无closed cache facts verifier | owner amendment required |

## 4. 无环执行图与collision-free owner顺序

### 4.1 Foundation 与 pure work

```text
F0  final ITEM-33 design review
└─ F1  WO-001 foundation vocabulary + seven codecs
   ├─ P2  WO-002 staged pure resolver
   ├─ P3  WO-003 durable-projection → usage pure reducer
   └─ P4  WO-004 exact-predecessor-gated pure classifier
```

F1不得import external receipt types。P2～P4以ITEM33 closed projection fixtures工作；它们可以在owner production seam不存在时完成pure unit行为，但本轮仍保持blocked，等待design release/write authority。P3不import `UsageReceiptProposal`或`settleAttempt`。

### 4.2 External owner allocation order

以下是**逻辑slot，不是已经存在的WO号**。每个owner开始时必须重读自己的README/roadmap，分配“当前最大canonical WO号之后”的下一个编号；不得复用空洞、本文占位符或其他Item编号。Owner README登记后，ITEM33只回签实际编号与current export。按下表顺序可避免共享owner文件冲突：

| Order / slot | Owner delivery | depends_on | Unblocks |
|---|---|---|---|
| `OWN-M11-01` | ITEM-10/03：在现有唯一Effect union增加Model implementation与Attempt/model/adapter verifier projection；复用Approval/Pending | F1 | 02/06 |
| `OWN-M11-02` | ITEM-12：same-Effect base-egress/risk与cache-control/approval projections | 01 | 02/06 |
| `OWN-M11-03` | ITEM-03：descriptor-bound capability/retention/base-token relation、closed observation verifier；消费current ITEM06 registry | F1；ITEM06 WO006 done | 02/03/05/06 |
| `OWN-M11-04` | ITEM-11：Operation-scoped Context/system-tooling/compaction facts verifier | F1 | 02/04/06 |
| `OWN-M11-05` | ITEM-03：current Attempt canonical messages/tools/serialized-prefix/one-breakpoint verifier | 03,04 | 02/04/05/06 |
| `OWN-M11-06` | ITEM-03/04：pre-dispatch fence + durable Attempt-dispatch/observation binding + exact predecessor verifier | 01,03,05 | 03/04/06 |
| `OWN-M11-07` | ITEM-03：M-11 safe usage additive接入WO-013 base proposal与public optional field | WO-003 done；WO-013 done | 06/08 |
| `OWN-M11-08` | ITEM-04：terminal `usageReceiptRefs` bind current source/tests | WO-013 done；06 | 06/08 |
| `OWN-M11-09` | ITEM-03/01：public option/version/API report/package owner outputs | 07,08；WO-007 done | 08 |

同一owner的03→05→06→07严格串行；01与03/04可在owner文件不重叠时并行；02只在01完成后开始。任何实际owner WO若改变public/port/security/state contract，先在owner Item设计闭合，不在ITEM33里伪造source name。

### 4.3 Integration order

```text
WO-001..004 + OWN-M11-03/05
  → WO-005 provider conformance
WO-001..005 + OWN-M11-01..08 + ITEM-03 WO-013
  → WO-006 application/recovery conformance
WO-001..006
  → WO-007 closed full conformance
WO-007 + OWN-M11-09
  → WO-008 packed public conformance
```

`OWN-M11-07` 明确在WO-003之后，且只被integration消费；没有反向边。

## 5. End-to-end control、dispatch 与 usage chain

```text
public preference validation
→ module/core readiness
→ exact model/adapter resolution
→ create/reuse one current Model Effect
→ same Effect base-egress + uncontrolled-caching-risk Policy/Approval
→ capability + exact retention profile
→ same Effect cache-control Policy/Approval
→ Context facts + canonical serialization + one prefix breakpoint
→ ITEM33 final applied/non-applied decision proof
→ fresh ITEM06 AttachmentUseLease immediately before fence
→ ITEM03/04 dispatch fence verifies Attempt/effect/proof/receipt/lease
→ durable Attempt dispatch binding
→ Provider dispatch/final parser
→ durable observation binding
→ owner verifier projection → ITEM33 pure usage
→ ITEM03 base proposal + future M-11 safe additive
→ WO-013 appendOnce
→ ITEM04 terminal bind
→ public-safe projection
```

任一stage unavailable/awaiting/denied/invalid时later calls严格为0。Applied与best-effort-not-applied都必须通过dispatch fence；后者reason owner proof不可省。

## 6. Data、state、failure 与 privacy

| Fact | Durable? | Rule |
|---|---:|---|
| Preference / staged proposal | no | current Attempt内pure data |
| Effect/Policy/Context/serializer receipt | owner-defined | raw receipt只由owner verifier处理 |
| `AttachmentReceipt` / `AttachmentUseLease` | no | process-local、pre-dispatch only、restart丢弃 |
| Dispatch decision proof | owner binding记录digest | applied/non-applied都fence验证 |
| Attempt-dispatch binding | yes, ITEM03/04 | 无callback/live lease/runtime identity |
| Observation binding | yes, ITEM03/04 | 绑定dispatch digest；restart normalization source |
| Semantic fingerprint | no ITEM33 store | stable semantics only，不含Attempt/lease/ref |
| UsageReceipt | yes, ITEM03 | base row + optional safe public cache field |

Crash cut严格覆盖contract第8节八个点。Dispatch uncertainty总是owner reconciliation；不自动replay/fallback/warm。Cache detail invalid不反转合法base result。Logs/public/error无prompt/tool/raw frame、secret/path、owner refs或internal digest。

## 7. Closed fixture protocol

### 7.1 One closed discriminated union

Fixture文件不得出现`input: unknown`、open record、callback或production-generated expected。唯一fixture union为：

```ts
type PromptCacheFixtureCaseV1 =
  | Readonly<{
      family: "domain";
      caseId: DomainCaseIdV1;
      operation: "validate" | "encode" | "digest";
      input: DomainLiteralInputV1;
      expected: DomainLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "resolver";
      caseId: ResolverCaseIdV1;
      operation: "advance_stage";
      input: ResolutionStageLiteralInputV1;
      expected: ResolutionStepLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "usage";
      caseId: UsageCaseIdV1;
      operation: "normalize" | "project";
      input: UsageBindingLiteralInputV1;
      expected: UsageLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "invalidation";
      caseId: InvalidationCaseIdV1;
      operation: "classify";
      input: InvalidationLiteralInputV1;
      expected: InvalidationLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "provider";
      caseId: ProviderCaseIdV1;
      operation: "map_request" | "merge_observation" | "verify_projection";
      semanticFamily: "explicit_control_and_observation" | "automatic_observation" | "observation_only";
      input: ProviderLiteralInputV1;
      expected: ProviderLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "application";
      caseId: ApplicationCaseIdV1;
      operation: "resolve_dispatch" | "recover_usage" | "append_bind";
      input: ApplicationScheduleLiteralInputV1;
      expected: ApplicationScheduleLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "conformance";
      caseId: ConformanceCaseIdV1;
      operation: "behavior" | "architecture" | "privacy";
      input: ConformanceLiteralInputV1;
      expected: ConformanceLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>
  | Readonly<{
      family: "public_consumer";
      caseId: PublicCaseIdV1;
      operation: "compile_positive" | "compile_negative" | "runtime_projection" | "package";
      input: PublicConsumerLiteralInputV1;
      expected: PublicConsumerLiteralExpectedV1;
      behaviorIds: readonly Item33BehaviorIdV1[];
    }>;

type PromptCacheMutantV1 = Readonly<{
  mutantId: Item33MutantIdV1;
  family:
    | "codec"
    | "resolver"
    | "usage"
    | "invalidation"
    | "provider"
    | "application"
    | "architecture"
    | "public";
  mutation: ClosedMutationKindV1;
  killedByCaseIds: readonly Item33CaseIdV1[];
  behaviorIds: readonly Item33BehaviorIdV1[];
}>;
```

Hostile value由closed `ClosedMutationKindV1` label表达，如`prefix_byte_flip | frame_length_plus_one | optional_tag_invalid | number_leading_zero | array_rank_swap | extra_field | self_digest_included | nested_digest_omitted | owner_receipt_bypasses_verifier | later_call_after_unavailable | second_model_effect | old_live_lease_after_restart`；不通过open object装任意JS值。

### 7.2 Stable ID sets、exact counts 与 BEH map

| WO | Exact cases | Exact mutants | Required BEH subset |
|---|---:|---:|---|
| 001 | `PC33-001-C001..C048` (48) | `PC33-001-M001..M024` (24) | 019, 041, 043 |
| 002 | `PC33-002-C001..C040` (40) | `PC33-002-M001..M024` (24) | 001..021 |
| 003 | `PC33-003-C001..C036` (36) | `PC33-003-M001..M020` (20) | 025..037, 042, 043 |
| 004 | `PC33-004-C001..C024` (24) | `PC33-004-M001..M014` (14) | 038..043 |
| 005 | `PC33-005-C001..C036` (36) | `PC33-005-M001..M018` (18) | 009..017, 028..034, 043 |
| 006 | `PC33-006-C001..C048` (48) | `PC33-006-M001..M028` (28) | 001..044 |
| 007 | `PC33-007-C001..C044` (44；一ID一主行为) | `PC33-007-M001..M024` (24) | exact 001..044 |
| 008 | `PC33-008-C001..C028` (28) | `PC33-008-M001..M016` (16) | 001, 028..037, 042 |

每个case的`behaviorIds`非空、唯一、升序且只能来自`BEH-ITEM-33-001..044`。WO-007必须证明44个行为恰好各有一个主case，并额外读取前置WO fixture，证明全局union覆盖44个BEH且无unknown ID。每个mutant至少一个`killedByCaseIds`，ID必须存在；每个case/mutant ID集合必须exact match上表，缺号、重复、额外号都失败。WO-005的36个fixed semantic-family cases会参数化运行每个current cache-declaring adapter；adapter数量变化不改变fixture ID。

### 7.3 Literal oracle

Expected bytes/digest/result/call log/state必须literal或独立最小oracle；不得import production reducer/codec生成expected。Codec vectors必须含contract第7.3节全部mutants。Application schedules必须literal表达八个crash cuts、call counts与owner winner。

## 8. Conditional output strict gate

每个WO页都有固定allowlist。Gate根据页首状态执行：

- `incomplete | blocked`：该WO所有conditional source/test/fixture路径必须absent（tracked或untracked存在都fail）；只允许本次design docs diff。
- `ready | executing | done`：allowlist中的当前WO outputs必须全部存在；前置WO outputs只读；`git diff --name-only`若出现当前allowlist、对应WO docs与明确owner docs之外的路径即fail。
- `done`：还必须运行该WO全部direct argv、fixture exact-ID/mutant/BEH validator与相关owner focused commands；任何conditional command不能以路径不存在为理由skip。

Gate必须用literal argv数组 + `spawnSync(command,args,{shell:false})`；禁止shell wrapper、globs、command substitution、动态发现后少跑case。Blocked页不得声称TS/test passed，只能声称output absence与docs checks。

## 9. Direct validation argv（outputs存在且WO ready之后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/src/prompt-cache/domain/usage.ts packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/public-consumer.test.ts packages/sdk/test/item-33/fixtures/domain-v1.ts packages/sdk/test/item-33/fixtures/control-v1.ts packages/sdk/test/item-33/fixtures/usage-v1.ts packages/sdk/test/item-33/fixtures/invalidation-v1.ts packages/sdk/test/item-33/fixtures/provider-integration-v1.ts packages/sdk/test/item-33/fixtures/application-v1.ts packages/sdk/test/item-33/fixtures/conformance-v1.ts packages/sdk/test/item-33/fixtures/public-consumer-v1.ts

node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/public-consumer.test.ts

node scripts/check-architecture.mjs
node scripts/check-docs.mjs
node scripts/check-api-surface.mjs
pnpm --filter @prologue/sdk build
pnpm --filter @prologue/sdk pack
```

WO-005/006转ready时，必须把每个actual owner focused command作为literal argv回签到对应WO；不接受“owner tests”等占位语句。WO-008必须另在临时目录安装tarball并只从`@prologue/sdk` root compile/run；临时目录不进仓库。

## 10. Exit gate

1. 44个behavior有exact fixture mapping，case/mutant exact sets全部通过。
2. 唯一 Model Effect、base-first order、later-calls=0、applied/non-applied fence proofs通过。
3. ITEM06 lease仅pre-dispatch；八个crash cuts与ITEM03/04 durable recovery通过。
4. 7个codec的literal prefix/full tuple/FRAME/optional/number/array/order/self-field vectors与mutants通过；raw owner receipt bypass mutant全部被杀。
5. WO-013与future additive无反向依赖；owner allocation遵守collision-free顺序。
6. Public/API/tarball/clean-consumer与privacy assertions通过；无deep import或新增public subpath。
7. Actual diff只包含当前WO allowlist；无debug code、无普通source SHA、无model/runtime绑定、无额外evidence/artifact目录。
