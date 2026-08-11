# WO-ITEM-33-001 Provider-neutral closed domain / codecs

> 本文件是 `ACT-ITEM-33-001` 的唯一技术任务书。目标字段已写清，但 upstream owner types 尚无 done/current source，当前不能实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-001` |
| 主题 | closed types、validators、canonical bytes/digests、internal/public projection types |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` |
| ITEM-33 predecessor | none |

## 当前结论

Current repo 没有 ITEM-33 source/test。更重要的是 ITEM-06 attachment receipt/use lease、ITEM-03 invocation/capability/serialized-prefix/observation、ITEM-11 context facts、ITEM-12 retention authorization 与 ITEM-04 settlement proposal 的真实 type names/relations 尚未由 owner WO 做到 done。现在编码会让 ITEM-33 替其他 owner 制造接口。

| Blocker | Owner | Exact unlock |
|---|---|---|
| Executable attachment receipt/use lease 缺失 | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、receipt/use lease、detach/restart source/tests green；无第二Map/ref/store |
| Invocation proof、control/observation capability axes、adapter version/ref grammar 缺失 | ITEM-03 | owner WO done；消费ITEM-06 current attachment proof并产Attempt-bound projection；application mode、retention duration/refresh、base-token relation、descriptor/source/tests与focused/strict commands green |
| Context facts receipt 缺失 | ITEM-11 | owner WO done；Operation-scoped ContextPack/system-tooling/compaction receipt（携带session relation）source/tests green；current Attempt选择由ITEM-03 prefix receipt证明 |
| Serialized-prefix/one-breakpoint receipt 缺失 | ITEM-03 | owner WO done；canonical serializer receipt source/tests green |
| Retention/application authorization receipt 缺失 | ITEM-12 | owner WO done；`explicit_prefix_only` + retention duration/refresh allow/deny receipt/error source/tests green |
| Canonical base UsageReceipt proposal/append relation 缺失 | ITEM-03 `WO-013` | owner WO done；只解锁canonical base proposal+`appendOnce`、replay/get与unbound invisibility current tests green；M-11 additive不改变其P0 completion |
| Safe cache projection / `UsageReceipt.promptCache?` relation 缺失 | ITEM-03 future collision-free M-11 UsageReceipt additive WO | ITEM-03 owner先分配collision-free WO ID；additive public field、proposal接收ITEM-33 safe cache projection与focused source/tests green；不得修改WO-013 P0 completion |
| Terminal usage-ref binding relation 缺失 | ITEM-04 | owner WO done；`settleAttempt(usageReceiptRefs)` atomic terminal bind、crash/response-loss tests green；不引入settlement capability |

解锁前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

交付 ITEM-33 唯一拥有的 provider-neutral 领域底座：

- `PromptCachePreferenceV1`：`disabled|best_effort|required` + retention intent；
- upstream invocation/capability/receipt 的 closed consumer validators；
- `ProviderPromptCacheInvocationProofV1`（process-local attach only）、`PromptCacheAttemptProofV1`（current fence/attach only）、`PromptCacheSemanticFingerprintV1`（stable cross-Attempt compare）、`PromptCacheBindingV1`、all-four-disposition `PromptCacheControlV1`；
- closed `PromptCacheApplicationModeV1`、`PromptCacheBaseInputTokenRelationV1` 与 bounded retention duration/refresh semantics；applied effective mode固定`explicit_prefix_only`；
- `ProviderPromptCacheObservationV1` consumer validator；
- present/absent `PromptCacheUsageRecordV1` 与 independently declared public-safe metric/outcome/retention aliases + `PromptCacheUsageV1`；public types不得 indexed-access internal Provider union；
- `PromptCacheInvalidationDecisionV1`；
- canonical bytes/domain-separated SHA-256、deep copy/freeze、safe errors。

用户结果：control、usage、public consumer 和 Mock 使用同一 closed vocabulary；reported zero/unknown、not_requested/required_applied、internal/public 不被各模块重解释。

非目标：production adapter/capability write/raw parser、Context/serialization/Policy、UsageReceipt/Attempt storage、public API/package、I/O/Clock/ledger、cost/warm/failover。

## 2. 必要背景与系统边界

本 WO 必须保持以下 owner 不变量：

1. ITEM-06 owns唯一process-local executable attachment registry与current receipt/use lease；ITEM-03 owns Provider descriptor/ref、Attempt-bound invocation/capability projection、application/retention/base-token truth、native mapping/raw parser/serialized prefix；ITEM-33 只 validate closed values。
2. ITEM-11 owns Operation-scoped ContextPack/system-tooling facts（携带session relation）；current Attempt选择由ITEM-03 prefix receipt证明；ITEM-12 owns explicit-only/retention authorization。
3. Present/absent internal record都绑定current invocation proof；public/durable usage不得含use lease、refs/provider/version/digests。
4. Applied 与 best-effort-not-applied 无 observation 都必须有 closed absent record/public typed unknown；best-effort-not-applied保留requested/reason；不能伪造 observation digest。
5. Not-requested 无 observation 不生成 record；实际 reported 时才投影。Observation 与 control disposition 独立。
6. No independent persistence/clear/model registry/old governance chain。
7. Existing Provider descriptor/ref kind exact为`ExactRef<"provider-adapter">`；ITEM-06 attachment receipt沿用该ref，ITEM-03 invocation projection绑定其process-local use lease；ITEM-33不创建独立provider-attachment ref kind。
8. Public runtime错误不新增ITEM-33 family；owner projection固定到`MODEL_INPUT_INVALID`、`CAPABILITY_UNAVAILABLE`、`MODEL_OPTION_UNSUPPORTED`或ITEM-12 exact code。

真实消费者：WO-002/003/004 pure reducers、WO-006 coordinator、WO-007 reducer TestKit，以及 ITEM-03/04/24 owner integrations。

## 3. 架构位置与调用链

```text
unknown JS value
  → own-descriptor / closed-key / bounds validation
  → copied null-prototype intermediate
  → union relation + exact-ref/canonical number validation
  → canonical UTF-8 bytes + domain tag
  → SHA-256 digest
  → recursively frozen value
  → pure control / usage / stale reducers
```

Domain 只 type-import current canonical `ExactRef` / runtime error shapes。禁止 import application、Provider adapter、Host、storage、Session/Attempt repository、package barrel 或 fixture。

## 4. 技术逻辑

### 4.1 Validation order

1. 拒绝 null、array-as-record、non-plain prototype、Proxy trap failure、accessor、symbol、cycle、extra/missing keys。
2. `Reflect.ownKeys` + own data descriptor snapshot 后才读取值；不 spread、不调用 getter/toJSON。
3. Union 先 exact discriminant/key set，再 scalar grammar，再 cross-field relation。
4. String NFC、无 NUL/lone surrogate；digest lower-case `sha256:`+64 hex；profileId lower-kebab ASCII 1..64。
5. Number safe integer、非 negative zero；token/length 非负；不得 coerce string/bigint/float。
6. Arrays 先验证 length data descriptor/上限，再逐项 copy；semantic order 保持，set-like lists 按 Contract canonical rank。
7. Disposition relations：not_requested禁binding/control/reason；best_effort_not_applied必requested retention+closed reason且禁binding/control；applied必Attempt proof+semantic fingerprint+`explicit_prefix_only`+binding/control；opt-in absent无observation protocol/digest；not_requested absent record非法。
8. Invocation/Attempt proof接受per-Attempt refs/receipt/use-lease digests；present/absent都逐字段绑定Attempt、adapter、attachment receipt/use lease、descriptor/version与invocation proof。Semantic fingerprint只接受stable content/model/adapter/capability/effective application/retention-policy components，禁止Attempt/ref/receipt/runtime invocation/attachment identity。
9. Application modes按closed rank唯一；retention duration/refresh cross-field与base-input relation严格验证；ITEM-12 requested retention profile必须逐字段等于capability selected profile。Automatic-only/combined不能进入applied control。
10. Canonical bytes 固定 key order/UTF-8/domain tag；fixture expected 不能调用 production encoder 生成。
11. Result/error 递归 copy/freeze；input/output post-call mutation 不改变 bytes/digest。

### 4.2 Target bounds（转 ready 时与 owner source 逐项复签）

| Field | V1 bound |
|---|---:|
| breakpoint | exact one；`ordinal=1` |
| application modes | `1..3`；closed rank unique；applied exact `explicit_prefix_only` |
| retention profiles | `1..3`；unique intent/profileId |
| retention durationSeconds | `null` for provider_default；otherwise safe integer `1..31_536_000` |
| refreshPolicy | `none|on_read|provider_defined` with exact semantics relation |
| baseInputTokenRelation | `inclusive_subset|disjoint_additive` |
| profileId | lower-kebab ASCII `1..64` bytes |
| adapter semanticVersion | ITEM-03 canonical SemVer；ASCII `1..64` bytes |
| safe general id/reasonCode | `1..128` UTF-8 bytes |
| token / prefixByteLength | safe integer `0..Number.MAX_SAFE_INTEGER` |
| canonical value bytes | `<=1,048,576` |

### 4.3 Error precedence

`shape/prototype/descriptors → keys/schema/discriminant → scalar/bounds → exact refs → cross-owner relation → internal/public relation → canonical bytes/digest`。只返回 highest-priority `PROMPT_CACHE_INPUT_INVALID` + bounded fieldCode；不回显 value/ref id/digest/path/raw cause。

## 5. Contract

### CTR-ITEM-33-001

**Surface：** named `validate*V1`、`canonical*BytesV1`、`*DigestV1`、`projectPromptCacheUsage` 所需 types；owner source完成后直接核对exact named exports，禁止 `export *`，不生成独立export manifest。

**输入 / 输出：** unknown 或 validated readonly value → fresh deep-frozen closed value、fresh `Uint8Array` 或 digest。Public projector 输出不含 internal binding。

**稳定错误：** Pure internal validator=`PROMPT_CACHE_INPUT_INVALID / validation / false / none`；public facade 由 ITEM-03 映射 malformed preference 为 `MODEL_INPUT_INVALID`，不得 export ITEM-33 public error family。Runtime hash primitive failure 透传 current canonical internal error，不伪装 validation。

**Mock / 消费方：** Production/TestKit 共用；WO-002～007、ITEM-03/04/24 integration 消费。Mock 不得复制 validator/digest/projector。

**版本：** schemas/canonical grammar `1`。Invocation proof、application/base-token relation、retention duration/refresh、unknown/zero、present/absent、internal/public stripping、key order/bounds/digest domain变化均breaking。

## 6. 行为与边界

至少闭合 `BEH-ITEM-33-001`、`007`～`008`、`015`～`024`、`029`～`030`、`038`～`044` 的 domain 部分。

### Conditional implementation allowlist

- `packages/sdk/src/prompt-cache/domain/types.ts`
- `packages/sdk/src/prompt-cache/domain/codecs.ts`
- `packages/sdk/test/item-33/domain.test.ts`
- `packages/sdk/test/item-33/fixtures/domain-v1.ts`

### Denylist

- ITEM-03/04/06/11/12/24 source/tests/docs、Provider/native/raw/serializer/Policy/storage/attachment registry；
- package/lock/workspace/config/API Report/repository scripts/other Item/`node_modules/**`；
- public facade/subpath/barrel、deep import、ambient augmentation；
- raw prompt/provider recordings、I/O/Date/Clock/Map/ledger/warm/fallback；
- temporary/generated output 或独立旧治理产物。

## 7. 验收

`FX-ITEM-33-001` 在转 ready 时确认literal bytes/digests、closed fixture cases与mutants，并由independent oracle覆盖：

| 类别 | Required cases |
|---|---|
| 正向 | every preference/control/public union variant；invocation/Attempt proof vs semantic split；explicit-only applied；both base-token relations；retention duration/refresh；present/absent；not_requested/best-effort-not-applied reported；public stripping；roundtrip/copy/freeze |
| 负向 | missing/extra/out-of-enum/version/relation；automatic mode as applied；wrong invocation/lease；invalid retention cross-field；Proxy/accessor/symbol/cycle；fake observation digest in absent |
| 边界 | every byte/count/array/duration bound exact/+1；0/MAX_SAFE/+1；negative zero/NaN/Infinity；Unicode |
| 恢复 | invalid 后 fresh valid deterministic；new module process 同 bytes；no cache poisoning |
| 并发 | parallel same input exact；different inputs 无 shared mutable object |
| 安全 | error/public/log snapshot 无 raw/ref/version/digest/path/stack；public aliases不引用Provider observation；no provider-attachment kind；source imports obey denylist |

Mutants 至少：best_effort删除/静默disabled、not-applied reason丢失、automatic/combined冒充explicit-only、retention duration/refresh swap、base-token relation swap、unknown→0、public indexed-access Provider union/leaks invocation/use-lease/digest/version、not_requested携带controlDigest/absent record、opt-in absent fake digest、wrong invocation proof accepted、Attempt identity进入semantic fingerprint、provider-attachment ref、profile grammar bypass、adapter version coercion、shared output object。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/fixtures/domain-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

## 8. 失败与恢复

- Pure validation failure 无 partial value/bytes/digest、无 I/O；下一调用独立。
- Child/test crash 或 timeout 使 test 失败；fresh process 重算不冒充 durable recovery。
- External owner type/ref/bound变化时停止，先更新Contract/WO；不得alias两套truth或凭聊天摘要/fixture output猜source。

## 9. 开工顺序

1. Blocker 表 owner WOs 全部done；完整复读current source/tests并运行其direct gates。
2. 核对exact upstream names/relations、four-file allowlist、named exports、bounds、fixture cases/mutants/argv；review后design→ready。
3. Predecessors 与 write authority 闭合后 execution→ready；只改四个文件，跑 focused/strict/architecture。
4. DoD：CTR-001/BEH/fixture/mutants 全绿，no forbidden imports/public leak/unrelated diff。
5. Handoff 给 WO-002/003/004 exact exports/relations、fixture cases与实际command results；不修改adapter/application/public/package。
