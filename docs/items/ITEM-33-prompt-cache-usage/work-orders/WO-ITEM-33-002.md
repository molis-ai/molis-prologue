# WO-ITEM-33-002 Disabled / best-effort / required prompt-cache control resolver

> 本文件是 `ACT-ITEM-33-002` 的唯一技术任务书。它纯组合 owner receipts；不 serialize prompt、不写 Provider native request。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-002` |
| 主题 | disabled classifier + best-effort/required capability/dual-Policy/Context/prefix resolver |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` opt-in control / retention |
| ITEM-33 predecessor | `WO-ITEM-33-001` done |

## 当前结论

Current ITEM-03/11/12/04 没有本 resolver 所需 receipts。只凭 App fingerprint、whole-pack hash、provider name 或 generic wire patch 实现会越过 owner，并在 required call dispatch 后留下无法原子 settle usage 的窗口。

| Blocker | Owner | Exact unlock |
|---|---|---|
| Domain/codecs 无 done source | WO-001 | current source/tests + focused/strict/architecture green |
| Executable attachment receipt/use lease 缺失 | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、current receipt/use lease与detach/restart tests green |
| Invocation proof、owner-bound control capability/application/retention axis、adapter binding/version 缺失 | ITEM-03 | owner WO done；消费ITEM-06 attachment proof并产Attempt-bound invocation/capability projection；descriptor/current tests green；无新ref/store |
| Operation-scoped Context facts receipt 缺失 | ITEM-11 | owner WO done；ContextPack/system-tooling/compaction facts source/tests green；不决定serialized prefix |
| Current-Attempt serialized-prefix/one-breakpoint receipt 缺失 | ITEM-03 | owner WO done；serializer receipt用exact context ref/digest证明selection，source tests green |
| Explicit-only/retention authorization 缺失 | ITEM-12 | owner WO done；application mode + duration/refresh allowed/denied receipts/errors current tests green |
| Canonical base Usage proposal/append path 未闭合 | ITEM-03 `WO-013` | owner WO done；只解锁module base readiness、canonical proposal/appendOnce、replay/get与unbound invisibility tests green；M-11 additive不改变其P0 completion |
| Safe cache projection / `UsageReceipt.promptCache?` path 未闭合 | ITEM-03 future collision-free M-11 UsageReceipt additive WO | ITEM-03 owner先分配collision-free WO ID；additive public field、proposal接收ITEM-33 safe cache projection与focused source/tests green；不得修改WO-013 P0 completion |
| Terminal usage-ref binding path 未闭合 | ITEM-04 | owner WO done；settle ref-binding/crash/response-loss tests green；无per-Attempt settlement receipt |

解锁前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

交付两个 pure stages：

1. `classifyPromptCachePreference`：omitted/disabled 只读 Attempt+preference，立即返回 `not_requested`；所有 cache-specific dependency calls=0。
2. `resolvePromptCacheControl`：显式 best-effort/required 时组合ITEM-03 exact process-local invocation proof + owner-bound adapter capability projection、ITEM-12 **base egress + `explicit_prefix_only` cache-control** decisions、ITEM-11 Operation-scoped context facts、ITEM-03 current-Attempt serialized-prefix one-breakpoint，生成attempt-bound applied control、best-effort-not-applied closed disposition，或owner-mapped pre-dispatch error。

用户结果：best-effort 无法精确施加时仍显式保留 requested/not-applied/reason，required 同条件零 dispatch；两者都不承诺 Provider observation/hit/费用，也不触发自动 fallback。Best-effort 不是 malformed/stale/corrupt/base-egress deny 的 fail-open。

非目标：observation capability gating、Provider native mapping/raw parser、Context/serialization/Policy 执行、dispatch/settle、usage、invalidation、warm/retry/failover。

## 2. 必要背景与系统边界

Control 与 observation 两轴独立：resolver只检查 `capability.control`；`observation=unreported` 仍可 applied dispatch，后续 public usage 为 typed unknown。`control=unsupported` 即使 observation supported，也只能成为 best-effort closed not-applied 或 required `MODEL_OPTION_UNSUPPORTED`，不能冒充 applied。

ITEM-33 不创建 receipts：

- ITEM-11 owns Operation-scoped ContextPack/system-tooling/compaction facts（携带session relation）；current Attempt选择由ITEM-03 prefix receipt证明；
- ITEM-06 owns唯一process-local executable attachment registry、current attachment receipt/use lease；
- ITEM-03 owns `provider-adapter` descriptor/ref、Attempt-bound invocation/capability projection、canonical messages/tools、serialized prefix 与 ordinal 1 breakpoint；
- ITEM-12 owns base egress 与绑定`explicit_prefix_only`/retention duration+refresh的cache-control两个exact decisions；只有base egress allowed且uncontrolled Provider caching risk acceptable时，cache-control deny才可成为`control_not_authorized`；
- ITEM-03 WO-013只owns canonical base Usage proposal/append；future collision-free M-11 UsageReceipt additive WO owns safe cache projection接入proposal与`UsageReceipt.promptCache?`；ITEM-04 owns terminal usage-ref bind；core readiness必须检查三条owner paths，不向ITEM-33签发settlement capability；
- ITEM-33只组合上述current proof，不持久化proof、不创建`provider-attachment` kind；
- ITEM-33 只 validate cross-receipt relation、拆分Attempt proof/stable semantic fingerprint并derive control。

## 3. 架构位置与调用链

```text
ITEM-03 validates ModelCallOptions.promptCache
  → ITEM-33 classify preference
       disabled → not_requested, cache-specific downstream calls=0
       best_effort|required → enable intent
  → ITEM-03/04 core Usage module readiness（module gate only）
  → ITEM-03 exact model/adapter descriptor resolution
  → ITEM-06 current attachment receipt/use lease
  → ITEM-03 Attempt-bound invocation proof + owner-bound capability projection
  → ITEM-12 base-egress decision
  → ITEM-12 `explicit_prefix_only` cache-control decision
  → ITEM-11 Operation-scoped context facts
  → ITEM-03 current-Attempt canonical serialization + one-breakpoint receipt
  → ITEM-33 resolve control [THIS WO; pure]
       best_effort closed non-application → explicit disposition, base continues
       required same cause → existing owner public error
  → ITEM-03/04 dispatch fence revalidates current Attempt proof
```

Resolver success 是 proposal，不是 network authorization；fence owner 必须在 dispatch 前重查 Attempt/current receipts。

## 4. 技术逻辑

### 4.1 Target surfaces

```ts
type PromptCacheEnableIntentV1 = Readonly<{
  schemaVersion: 1;
  attemptRef: ExactRef<"attempt">;
  mode: "best_effort" | "required";
  retention: PromptCacheRetentionIntent;
  preferenceDigest: `sha256:${string}`;
}>;

type ResolvePromptCacheControlInputV1 = Readonly<{
  intent: PromptCacheEnableIntentV1;
  invocationProof: ProviderPromptCacheInvocationProofV1;
  capability: ProviderPromptCacheCapabilityProjectionV1;
  contextFacts: ContextPromptCacheFactsReceiptV1;
  serializedPrefix: SerializedPromptPrefixReceiptV1;
  policy: PromptCachePolicyDecisionBundleV1;
}>;
```

Exact upstream names 在 owner WOs done 后按 current source 替换并冻结；blocked 阶段不允许先实现 candidate aliases。

### 4.2 Control order / precedence

1. `classify` closed validate Attempt+preference。Disabled 返回 not_requested；dependency spies 全 0。
2. Opt-in input先validate owner/ref/Attempt/Session/Operation/invocation/attachment use-lease relations；capability projection必须来自同一proof/descriptor/version。Malformed/corrupt永不降级。
3. Module/core Usage gate若未ready由ITEM-03 public owner先返回`CAPABILITY_UNAVAILABLE`；不是resolver input/receipt。
4. Check `capability.capability.control` only。Absent/unsupported → best-effort `control_unsupported`；required → `MODEL_OPTION_UNSUPPORTED`；observation axis不参与。Unknown protocol/schema/projection relation fail closed，不能变reason。
5. Validate ITEM-12 base egress decision。Denied、hard deny或uncontrolled caching risk unacceptable → exact ITEM-12 accepted code，两种opt-in mode都network=0。
6. Capability必须声明`explicit_prefix_only`；仅automatic/combined → best-effort `breakpoint_unavailable` / required `MODEL_OPTION_UNSUPPORTED`。
7. Match retention intent to unique lower-kebab profile；missing → best-effort `retention_unavailable` / required `MODEL_OPTION_UNSUPPORTED`；semantics/duration/refresh原样选择，不互换minimum/maximum，不把on-read刷新写成absolute maximum。
8. Validate policy bundle顶层retention等于step 7 intent，cache-control decision逐字段绑定requested mode=`explicit_prefix_only`与selected profile的intent/profileId/semantics/duration/refresh；denied且base allowed/risk acceptable → best-effort `control_not_authorized`；required透传exact ITEM-12 accepted code；授权后不得替换mode/profile。
9. Validate Operation-scoped context facts vs current-Attempt serialized-prefix context ref/digest、resolution/invocation/adapter attachment receipt/use-lease/descriptor/version。
10. Enforce exactly one SDK-specified breakpoint: kind `single_serialized_prefix`、ordinal `1`、valid byte length/semantic digest；unavailable → best-effort `breakpoint_unavailable` / required `MODEL_OPTION_UNSUPPORTED`；无caller offset，automatic walk-back/combined不可作为applied。
11. Build per-Attempt proof + stable semantic fingerprint + binding/control canonical digest and deep freeze。Semantic fingerprint纳入effective application mode与retention duration/refresh，明确排除Attempt/ref/receipt digest/runtime invocation/attachment identity。
12. Any mismatch/stale/corruption → zero dispatch；application/fence可重读current receipts for same undispatched Attempt，但不能产best-effort not-applied。Observation capability不写入control guarantee。

### 4.3 Determinism

Same validated proof+semantics → same binding/control bytes。Attempt/invocation/attachment lease/receipt变化只改变Attempt proof/binding/control，不改变semantic fingerprint；application mode、retention duration/refresh等stable component变化才使invalidation stale。Control不能跨Attempt/retry/failover复用，即使semantic current。

## 5. Contract

### CTR-ITEM-33-002

**Surface：** `classifyPromptCachePreference(input)` 与 `resolvePromptCacheControl(input)`，pure sync、no callback/signal/I/O。

**输入 / 输出：** First stage Attempt+preference → not_requested/enable intent；second stage exact closed owner receipts → best_effort_applied、best_effort_not_applied(reason)、required_applied 或 internal failure for owner mapping。Output fresh/deep-frozen。

**稳定错误：** Pure internal malformed/stale可用`PROMPT_CACHE_INPUT_INVALID` / `PROMPT_CACHE_BINDING_STALE`；public owner mapping固定：malformed preference=`MODEL_INPUT_INVALID`，module/slot/core Usage gate=`CAPABILITY_UNAVAILABLE`，required Provider option/control/retention/breakpoint=`MODEL_OPTION_UNSUPPORTED`，Policy denial透传ITEM-12 accepted code。Best-effort closed four reasons不是error；malformed/corrupt/stale/base-egress deny不能映射为not-applied。

**Mock / 消费方：** Production 与 reducer TestKit 同 functions；ITEM-03 prepare/WO-006 消费。Mock 不模拟 Provider/Policy/Usage append/terminal bind I/O。

**版本：** control/binding protocol `1`；disabled|best_effort|required、four reasons、invocation/Attempt-proof/semantic split、explicit-only/one-breakpoint、retention duration/refresh、owner receipt relations或error mapping变化breaking。

## 6. 行为与边界

闭合 `BEH-ITEM-33-001`～`007`、`009`～`015`、`037`、`044` 的 control 部分。

### Conditional implementation allowlist

- `packages/sdk/src/prompt-cache/domain/control.ts`
- `packages/sdk/test/item-33/control.test.ts`
- `packages/sdk/test/item-33/fixtures/control-v1.ts`

### Denylist

- ITEM-03/04/06/11/12 source/tests/docs；Provider adapter/raw/serializer/Policy/settle/attachment-registry implementation；
- WO-001 files（readonly）、storage/network/Host/Credential/Clock/Map/ledger；
- package/lock/config/API Report/public facade/subpath/repository scripts/other Item/`node_modules/**`；
- caller-defined fallback、多 breakpoint、caller fingerprint/TTL/offset/time、auto fallback/warm；
- temporary/generated 或旧治理产物。

## 7. 验收

`FX-ITEM-33-002` 转 ready 时确认literal receipts、expected control/error/digests、closed fixture cases/mutants。Independent expected不调用production resolver。

| 类别 | Required cases |
|---|---|
| 正向 | disabled zero calls；best-effort/required explicit-only + every supported retention semantics/duration/refresh；all four best-effort-not-applied reasons；observation supported/unreported both applied；same input deterministic |
| 负向 | control unsupported + observation supported（best-effort explicit vs required error）；automatic-only/combined冒充applied；base-egress/hard deny；control deny with auto-cache acceptable/unacceptable；module gate missing；invocation/receipt/ref/version/use-lease mismatch；multiple/wrong breakpoint；zero dispatch where required |
| 边界 | application/profile/string/byte/token/duration bounds；prefixByteLength 0/MAX_SAFE/+1；ordinal only 1；capability lists exact/+1 |
| 恢复 | stale-before-fence→current proof重算same undispatched Attempt；error后fresh valid independent；dispatch后不得去control重试 |
| 并发 | receipt drift vs fence both-winner schedules；fence first freezesold Attempt；same semantics/different Attempt current但new retry/failover fresh proof/control |
| 安全 | no prompt/bytes/internal digest in errors/public；no I/O/Date/random/global cache |

Mutants 至少：best_effort删除/静默disabled、not-applied reason丢失、observation required、disabled resolves dependencies、naked capability/digest accepted、automatic/combined冒充explicit-only、control deny绕过base egress/auto-cache risk、base hard deny变not-applied、module missing继续、profile semantics/duration/refresh swap、multi-breakpoint、caller offset、Attempt identity混入semantic、runtime invocation/lease semantic stale、not_requested携带controlDigest、dispatch后去control retry、reuse control on failover。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/fixtures/control-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

## 8. 失败与恢复

- Pure error 无 partial control、network、Policy mutation、Usage append或terminal bind。
- `retryable=true` 仅允许 dispatch 前重读 receipts；不授权重放已 dispatch Attempt。
- Required unavailable/denied 默认不自动 failover。Best-effort只在closed four reasons且base egress明确允许时继续。显式 fallback由ITEM-03 new Attempt流程拥有；dispatch后不得去control自动retry。
- Process crash 只丢 pure computation；Attempt/network recovery 仍归 ITEM-03/04。
- Owner source drift 时停止并修订本 WO，不用 aliases/generic receipts 兼容两套 truth。

## 9. 开工顺序

1. WO-001及所有external owner WOs done；复读current source/tests、跑owner gates。
2. 核对three-file allowlist、exact receipt names/relations、fixture cases/mutants/argv；review后design→ready。
3. Write authority 与 predecessor 闭合后 execution→ready；只实现 pure resolver 并跑 focused/strict/architecture/WO-001 regression。
4. DoD：disabled zeros、best-effort four reasons、required owner mappings、dual Policy/auto-cache safety、Attempt-proof/semantic split、one-breakpoint/stale exact，no I/O/public leak/unrelated diff。
5. Handoff 给 WO-004/006/007 exact exports/relations、fixture cases与实际command results；不修改upstream/public/package。
