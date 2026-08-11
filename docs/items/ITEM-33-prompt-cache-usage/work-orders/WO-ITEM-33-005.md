# WO-ITEM-33-005 ITEM-03 Provider integration conformance

> 本文件是 `ACT-ITEM-33-005` 的唯一技术任务书。它是**test-only conformance**；production Provider adapter/capability/native mapping/raw parser 始终由 ITEM-03 owner 实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-005` |
| 主题 | every cache-declaring production adapter / every native semantic family descriptor/request/observation → ITEM-33 provider-neutral conformance |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` cross-Provider cache control/usage normalization |
| ITEM-33 predecessor | `WO-ITEM-33-001`～`004` done |

## 当前结论

Current ITEM-03 P0 adapters 没有 prompt-cache capability/request/observation seams；不存在可测 production candidate。Exact adapter extension 必须由 ITEM-03 additive amendment 拥有；ITEM-33 不得通过本 WO 写 adapter 或 generic JSON patch 来绕开 owner。

| Blocker | Owner | Exact unlock |
|---|---|---|
| ITEM-33 domain/codecs source 缺失 | WO-001 | current source/tests + direct gates green |
| ITEM-33 control source 缺失 | WO-002 | current source/tests + direct gates green |
| ITEM-33 usage source 缺失 | WO-003 | current source/tests + direct gates green |
| ITEM-33 invalidation source 缺失 | WO-004 | current exact predecessor-linkage/semantic-diagnostic source/tests + direct invalidation regression green |
| Executable attachment receipt/use lease 缺失 | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、current receipt/use lease与detach/restart tests green |
| Invocation proof + capability axes 缺失 | ITEM-03 | owner additive WO done；消费ITEM-06 attachment proof并产Attempt-bound invocation/capability projection；descriptor application/retention/base-token facts与current tests green；P0 baseline unchanged；无新ref/store |
| Native opt-in control mapping 缺失 | each ITEM-03 adapter declaring control support | owner WO done；explicit-only、best-effort/required retention/one-breakpoint/disabled regression tests green |
| Raw cache parser/base-token composition/stream merge 缺失 | each ITEM-03 adapter declaring observation support | owner WO done；inclusive/disjoint canonical total、closed observation present/absent/malformed tests green |
| Explicit-prior-binding predecessor seam 缺失 | ITEM-03 | owner WO done；signed exact predecessor export/ref与foreign/nonlinked/no-link tests green |
| Retry/failover predecessor linkage 缺失 | ITEM-04 | owner WO done；exact previous/current Attempt binding relation与foreign/nonlinked tests green |
| Declared cache-support adapter set未闭合 | ITEM-03 adapter descriptor owner | current descriptors明确逐adapter声明control/observation axes、semanticVersion与native family；owner focused commands green |
| Adapter-family conformance matrix未闭合 | ITEM-33 maintainer | 以上declared set固定后逐adapter登记case，并至少覆盖每种application/base-token/retention family；licensed synthetic fixtures与direct owner commands明确 |

解锁前，**current implementation/test write allowlist = `∅`**。

## 1. 功能与目标

在 ITEM-03 owner 完成任一 production adapter cache amendment 后，本 WO 只新增跨 owner conformance；所有声明cache support的current adapter都必须进入matrix，至少覆盖每种native semantic family：

- descriptor invocation proof、control/observation axes、application mode、retention duration/refresh、base-token relation与adapter semanticVersion/digest relation exact；
- disabled/not_requested request 与 pre-change P0 semantic request exact 相同、零 cache-native control fields；
- required_applied只把`explicit_prefix_only` one-breakpoint/retention映射到adapter声明的closed native fields；automatic-only/combined不能冒充exact-one applied；
- raw parser按owner protocol合并delta/cumulative/final，按`inclusive_subset|disjoint_additive`产canonical base input total，至多一个invocation-bound closed observation；
- not_requested / best-effort-not-applied automatic report 可归一；observation unreported 不阻塞 applied control；
- cache-only malformed 保留 base success 并产 unknown/diagnostic；whole protocol invalid 仍归 ITEM-03；
- closed observation交WO-003后all-four public disposition/projection exact；public aliases不索引Provider internal union。
- provider integration只把 owner-linked previous/current pair交WO-004；已提供却foreign/nonlinked的relation predispatch fail closed，无 exact predecessor 的跨Operation请求才直接用current prefix/new control，不做cache-lineage lookup。

用户结果：每个实际宣称prompt-cache能力的Provider路径都证明“owner adapter映射正确 + ITEM-33归一正确”，而不是用一个scripted/单Provider mapper替代跨Provider语义。

非目标：写production adapter、要求未声明cache capability的P0 Provider补功能、本地endpoint自动兼容、real network/key smoke、public/package、费用benchmark。

## 2. 必要背景与系统边界

Adapter-family gate 必须同时满足：

1. Current production adapter/source/test 存在且 owner WO done；
2. Official current cache semantics 可定位；
3. Typed invocation/capability projection + canonical request + one-breakpoint receipt + raw parser/base-token state可测；
4. P0 disabled baseline 可 semantic/byte oracle 比较；
5. Synthetic fixture 不含真实 prompt/secret/path/recording；
6. Application mode、retention duration/refresh、base-token/counter/stream semantics可closed描述。

某个adapter不满足时，该adapter不得声明support；不能切换成“相似Provider”或ITEM-33自有adapter。Current所有声明support的adapter必须有case；同一fixture可覆盖多个adapter，但不能只测一个family后推断其他family。

Official docs只作adapter-family设计依据：OpenAI [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) 的implicit/explicit、explicit breakpoint+routing key配合、inclusive cache detail、retention/usage与Anthropic [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) 的automatic/explicit组合、on-read refresh、disjoint additive usage。Raw provider字段、model name和docs wording不进入public Contract；转ready直接对current owner descriptor/source/tests与literal fixture复核。

## 3. 架构位置与调用链

```text
ITEM-03 each cache-declaring adapter current descriptor/source [readonly]
  → current process-local invocation proof + owner-bound capability projection
  → best-effort/required applied control from WO-002
  → ITEM-03 canonical serializer/native mapping [owner source]
  → synthetic typed request oracle
  → ITEM-03 raw frame parser/finalizer [owner source]
  → closed observation / absence
  → WO-003 normalize/project
  → exact integration assertions [THIS WO tests]
```

No production source in ITEM-33 allowlist；test 不得 monkey-patch private parser 或 copy adapter algorithm。

## 4. 技术逻辑

### 4.1 Descriptor/capability oracle

- Verify descriptor digest changes when control/observation axes、application mode、retention duration/refresh、base-token relation或adapter version变化。
- Cover four axis combinations at provider-neutral test level；每个production adapter只声明真实组合，所有声明support的adapter出现在matrix。
- `control=unsupported` 不能应用 required，即使 observation supported。
- `observation=unreported` 仍允许 required native mapping，downstream usage typed unknown。
- Only `explicit_prefix_only` can produce current V1 applied；automatic-only/combined maps existing unavailable semantics。
- No model/provider name inference；resolution uses exact invocation/adapter attachment/ref/fingerprint。

### 4.2 Request oracle

1. Start from literal canonical semantic request、owner serialized-prefix receipt与existing `provider-adapter` process-local invocation/attachment receipt/use-lease proof；禁止`provider-attachment` ref。
2. Disabled/not_requested output exact baseline；cache native field count=0。
3. Best-effort-applied/required-applied都应用`explicit_prefix_only` + exact retention semantics/duration/refresh profile + exactly one ordinal 1 SDK-specified breakpoint at owner receipt position；automatic-only/combined不能applied；best-effort-not-applied四个reasons必须保持baseline request且native control fields=0。
4. Native protocol若要求routing key/hint，adapter只能从domain-separated stable prefix semantics + exact model/adapter cache namespace确定性派生；same semantics/different Attempt保持相同，prefix/model/adapter namespace变化必须改变。禁止caller key或Attempt/ref/receipt/invocation/use-lease输入。
5. Independent semantic tree/diff allows only owner-declared native cache fields；messages/tools/system order/content、structured options、route/auth/base options unchanged。
6. Prepare relation/version/policy/control mismatch fails before Host/network。

### 4.3 Response/stream oracle

1. Feed literal frames one by one through owner adapter interface；no private raw extractor。
2. Verify exact delta/cumulative/final rule、sequence/bounds、duplicate final and cancel/failure handling。
3. At most one invocation-bound final closed observation；reported zero preserved，missing/partial/invalid field closed unknown。
4. Not-requested automatic usage sets requestDisposition correctly and forbids controlDigest。
5. Applied observation absent is legal；WO-003 creates absent record/public unknown。Best-effort-not-applied observation present/absent都保留requested/reason，observation独立。
6. Before handing cache detail toITEM-33，ITEM-03按declared relation产canonical base input total：inclusive-subset不加detail；disjoint-additive安全求和，partial/invalid/overflow不伪reported；stream frames不double-count。
7. Cache-only malformed does not fail valid base；whole response malformed uses ITEM-03 ProviderFailure。Cache-tier price未进入owner pricing snapshot时cost=unknown，不按普通input rate伪装精确estimate。

## 5. Contract

### CTR-ITEM-33-005

**Surface：** test-only conformance over current ITEM-03 production adapter public/internal test seam + ITEM-33 CTR-001～003；no runtime export。

**输入 / 输出：** licensed synthetic canonical request/frames + exact invocation/capability/control/prefix receipts → observed native semantic request/canonical base usage/closed observation + ITEM-33 cache projections，compared to literal expected。

**稳定错误：** Adapter/native/base errors remain ITEM-03 codes；public unavailable/option errors必须为`CAPABILITY_UNAVAILABLE`/`MODEL_OPTION_UNSUPPORTED`，Policy透传ITEM-12 accepted code；ITEM-33 input/observation diagnostics remain internal CTR-001/003。Test assertion mismatch不是public runtime error。

**Mock / 消费方：** This suite uses real in-process production adapter code but synthetic I/O；不执行 network/Host/credential，不声称 real hit/cost/TTL/privacy。

**版本：** Conformance `1` binds each declared adapter semanticVersion/descriptorDigest + invocation/application/retention/base-token/control/observation protocol 1。Provider/native semantics drift需owner version change和fixture review。

## 6. 行为与边界

闭合 `BEH-ITEM-33-002`～`008`、`010`、`015`～`024`、`037`～`044` 的 Provider integration 部分。

### Conditional implementation allowlist（仅owner source done并确认declared adapter-family matrix后生效）

- `packages/sdk/test/item-33/provider-integration.test.ts`
- `packages/sdk/test/item-33/fixtures/provider-integration-v1.ts`

### Denylist

- `packages/sdk/src/**` 全部 production source（including prompt-cache/adapters）、ITEM-03 tests/fixtures/docs；
- package/lock/config/API Report/repository scripts/other Item/`node_modules/**`；
- generic mapper/JSON path/raw parser、monkey patch/private import、dynamic provider selection；
- real network/key/credential/recording、auto warm/fallback/delete、timing-dependent expected；
- copied Pi/CodePilot/restricted source、temporary/generated/old governance outputs。

## 7. 验收

`FX-ITEM-33-005` 转ready时确认declared adapter-family matrix、P0 disabled baseline、official adapter-family mapping依据、literal cases/expected/mutants。Expected native tree/frames不能由production serializer/parser生成。

| 类别 | Required cases |
|---|---|
| 正向 | every declared adapter/application+base-token family；disabled exact baseline；best-effort/required explicit-only + each retention semantics/duration/refresh；best-effort four not-applied baseline requests；one breakpoint；adapter-required stable routing hint；not_requested/not-applied reports；applied present/absent observation；inclusive/disjoint canonical total |
| 负向 | control unsupported（best-effort explicit vs required error）、automatic/combined冒充explicit-only、dual Policy base/control deny与auto-cache risk、module/slot unavailable、foreign/nonlinked predecessor、invocation/proof/prefix/version/use-lease mismatch、caller/Attempt-derived routing key、multiple breakpoints、native invalid/partial additive fields、zero Host dispatch on hard prepare fail |
| 边界 | native threshold仅观测不保证；counter/safe-sum/duration 0/MAX/+1；frame/field/byte bounds；one breakpoint exact |
| 恢复 | stream cancel/timeout/base failure/cache-only malformed/fresh next call；unknown no replay |
| 并发 | parallel stream states isolated；first concurrent request not assumed hit；owner-linked same semantics/different Attempt current但old control rejected；foreign/nonlinked previous rejected；descriptor detach/drift affects future only |
| 安全 | exact diff only owner-declared native cache fields；no prompt/secret/path/raw body/stack/invocation/use-lease in observation public projection/error；no provider-attachment kind/public Provider indexed alias |

Mutants 至少：ITEM-33 production adapter、one-provider inference for another family、default-on、best_effort silent disabled/reason dropped、observation gates control、automatic/combined冒充explicit-only、zero-fill、inclusive double-add、disjoint undercount/overflow、ITEM33 mutates base、cache-price-missing still estimated、retention semantics/duration/refresh swap、caller/Attempt/use-lease-derived native routing key、wrong breakpoint、duplicate count、global stream state、cache error fails base、provider-name inference、fake provider-attachment ref、latest/session-wide previous picker、accept foreign/nonlinked predecessor、dispatch后去control retry。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/fixtures/provider-integration-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

转 ready 时为每个进入matrix的 ITEM-03 adapter追加其owner focused test literal direct argv；不能用 placeholder、单一selected adapter替代其他declared adapter，或使用 package-manager wrapper。

## 8. 失败与恢复

- Adapter prepare malformed/stale/corrupt发生predispatch，network=0且best-effort也不降级；best-effort closed four reasons才保持baseline base request；required failure不自动fallback。
- Cache-only observation failure 不改变 valid base terminal；whole protocol failure 归 ITEM-03。
- Timeout/cancel/response loss/unknown按ITEM-03/04 state/reconcile；suite不重发/warm，也不删除control自动retry。
- Process restart 不保留 stream state；in-process fixture 不能替代 real Host/process recovery proof。
- Owner adapter/version/official semantics drift使对应family blocked，必须复读current owner source并review literal fixture；不得只更新expected追candidate。
- Cross-Operation无owner exact predecessor时不运行invalidation；current serialized prefix形成fresh Provider request/key，不复用old control，也不承诺remote delete。

## 9. 开工顺序

1. WO-001～004、ITEM-03 owner adapter amendments与ITEM-03/04 exact predecessor owner WOs done；完整复读current source/tests、跑owner direct gates。
2. Enumerate every current adapter declaring cache support并至少覆盖每种application/base-token/retention family；核对two-file allowlist、license、literal cases/mutants/argv；review后design→ready。
3. Write authority/predecessors 闭合后 execution→ready；只写 two test files，跑 focused/strict/architecture/P0 owner regressions。
4. DoD：descriptor/request/stream/observation/projection 与 all mutants exact，production diff=0、other Providers untouched、no real claims。
5. Handoff 给 WO-006/007 declared adapter-family matrix、fixture cases与实际commands；production/public/package仍归owner。
