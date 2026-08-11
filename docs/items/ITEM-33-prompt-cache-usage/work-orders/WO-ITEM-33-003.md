# WO-ITEM-33-003 Closed observation → internal/public cache usage

> 本文件是 `ACT-ITEM-33-003` 的唯一技术任务书。它不解析 Provider raw、重算 base tokens/cost 或持久化 UsageReceipt。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-003` |
| 主题 | observation present/absent normalization、internal binding、public-safe projection |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1` |
| Requirement | `M-11` cache usage normalization |
| ITEM-33 predecessor | `WO-ITEM-33-001` done；WO-002 control schema current |

## 当前结论

Current ITEM-03 adapters 只产 base usage，没有 closed cache observation；ITEM-03 WO-013只负责canonical base proposal/`appendOnce`且尚未 done，future collision-free M-11 UsageReceipt additive WO与ITEM-04 terminal ref binding也未 done。实现 `normalize(providerId, raw:unknown)` 会创建第二 raw parser；另建 cache receipt/store 或让未绑定 row public 可见都会创建第二 owner/late attach 窗口。

| Blocker | Owner | Exact unlock |
|---|---|---|
| Domain/codecs source 缺失 | WO-001 | current source/tests + direct gates green |
| Control source 缺失 | WO-002 | current source/tests + direct gates green |
| Executable attachment receipt/use lease 缺失 | ITEM-06 `WO-006` | owner WO done；唯一process-local registry的full-descriptor resolve、current receipt/use lease与detach/restart tests green |
| Invocation proof / closed observation producer 缺失 | ITEM-03 adapter owner | owner WO done；消费ITEM-06 attachment proof并产Attempt-bound invocation projection；native parser/base-token composition/stream merge/source tests green；无新ref/store |
| Canonical base UsageReceipt proposal/append path 缺失 | ITEM-03 `WO-013` | owner WO done；只解锁canonical base proposal、deterministic appendOnce、replay/get与unbound orphan invisibility tests green；M-11 additive不改变其P0 completion |
| Safe cache projection → proposal / `UsageReceipt.promptCache?` 缺失 | ITEM-03 future collision-free M-11 UsageReceipt additive WO | ITEM-03 owner先分配collision-free WO ID；additive public field、proposal接收本WO safe cache projection与focused source/tests green；不得修改WO-013 P0 completion |
| Terminal usage-ref binding 缺失 | ITEM-04 | owner WO done；settleAttempt ref binding/crash/response-loss tests green；无settlement capability |

解锁前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

交付 pure `normalizePromptCacheUsage` 与 `projectPromptCacheUsage`：

- `not_requested + no observation` → 在读取invocation proof前omitted，无fake record；
- `not_requested + current invocation proof + closed observation` → present internal record + public projection，requestedRetention=null；
- `best_effort_applied|required_applied + current invocation proof + closed observation` → exact invocation/Attempt-proof binding present record + public projection；
- `best_effort_applied|required_applied + current invocation proof + no observation` → closed absent record + public typed unknown；无伪observation protocol/digest；
- `best_effort_not_applied + present|absent observation` → public requested/not-applied/reason始终存在，metrics分别reported/unknown；
- valid opt-in control + invalid observation relation → closed absent/invalid_observation + public typed unknown + safe diagnostic；not_requested invalid observation → omitted + diagnostic；
- present/absent都绑定Attempt、adapter、attachment receipt/use lease、descriptor/version；process-local invocation proof不进入public/durable usage；
- public projection 严格剥离 refs/provider/version/all internal digests；
- same valid input deterministic，不 double-count stream duplicates。

用户结果：所有opt-in disposition都不会因Provider不报告usage而丢失；best-effort失败不会伪装disabled，automatic/not-requested usage也不会被误标为control applied。

非目标：raw/native parser、stream accumulator、Provider mapping、base usage/cost/pricing、UsageReceipt/Attempt write、event/telemetry writer。

## 2. 必要背景与系统边界

Control capability 与 observation capability 独立。本 reducer 只消费 ITEM-03 已 finalize 的 closed observation 或 closed absence：

| Control | Observation | Result |
|---|---|---|
| not_requested | absent | omitted |
| not_requested | present | public not_requested usage |
| best_effort_not_applied | absent/present | public requested+reason + typed unknown/reported per field |
| best_effort_applied | absent/present | public best_effort_applied + typed unknown/reported per field |
| required_applied | absent/present | public required_applied + typed unknown/reported per field |

Invalid observation 是 present row 的闭合失败分支：三个opt-in dispositions仍保留public requested/disposition（best-effort-not-applied含reason）并将observation fields降为typed unknown；not_requested因没有可证明的automatic usage而omit。

Raw field 语义、delta/cumulative/final、duplicate frames与`inclusive_subset|disjoint_additive` canonical base input total均由exact ITEM-03 adapter处理。ITEM-33不能switch `providerId`解析JSON、修改base usage/cost，也不能从token values推hit/miss。

## 3. 架构位置与调用链

```text
ITEM-06 current attachment receipt/use lease
  → ITEM-03 ProviderPromptCacheInvocationProofV1 for current Attempt
ITEM-03 exact adapter raw parser/stream finalizer
  → ProviderPromptCacheObservationV1 | no usable observation
ITEM-03 frozen PromptCacheControlV1 + invocation proof + optional observation for same Attempt
  → ITEM-33 normalize [THIS WO]
       omitted | internal record + public projection | diagnosed fallback
  → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 canonical base proposal
  → ITEM-03 WO-013 UsageReceiptRepository.appendOnce
  → ITEM-04 settleAttempt binds exact usage ref
  → App/ITEM-24 public-safe projection only
```

Base terminal/result/usage never enters reducer mutable surface；test 用 independent sentinel 证明 byte/object identity 不变。

## 4. 技术逻辑

### 4.1 Target surface

```ts
type NormalizePromptCacheUsageInputV1 = Readonly<{
  control: PromptCacheControlV1;
  invocationProof?: ProviderPromptCacheInvocationProofV1;
  observation?: ProviderPromptCacheObservationV1;
}>;

type NormalizePromptCacheUsageResultV1 =
  | Readonly<{ status: "omitted" }>
  | Readonly<{
      status: "projected";
      internal: PromptCacheUsageRecordV1;
      public: PromptCacheUsageV1;
    }>
  | Readonly<{
      status: "diagnosed";
      diagnostic: PrologueErrorShape;
      fallback:
        | Readonly<{ status: "omitted" }>
        | Readonly<{
            status: "projected";
            internal: PromptCacheUsageRecordV1;
            public: PromptCacheUsageV1;
          }>;
    }>;
```

Optional-property relation必须closed：`invocationProof` required iff任一opt-in disposition或observation present；`not_requested + observation absent`可在读取proof前omitted。Explicit `undefined`、extra placeholder digest或null grammar由CTR-001 exact policy决定，转ready确认。

### 4.2 Order

1. Validate/copy control；按closed relation validate current invocation proof；若observation present，再validate closed descriptor/binding/base-token relation/metrics。
2. `not_requested + absent`立即omitted；不要求proof、不生成unknown/digest。
3. 三个opt-in dispositions + absent从control + invocation proof构造absent record；所有variant绑定Attempt、adapter、attachment receipt/use lease、descriptor/version；applied携带Attempt proof/binding/control，best-effort-not-applied携带requested retention/reason且禁binding/control；`absenceReason=not_reported`，metrics/outcome/observed retention=`unknown/not_reported`；observation protocol/digest fields forbidden。
4. Present observation exact比较invocation proof digest、Attempt、existing adapter ref、attachment receipt/use lease、descriptor/version、requestDisposition与declared base-token relation；applied还比较current Attempt proof/control digest/binding，semantic current不能覆盖proof mismatch。
5. Copy each metric independently。Reported value 须 non-negative safe integer；unknown reason 原样。Never infer outcome from counts。
6. Present/absent record都保留current Attempt、adapter ref、attachment receipt/use-lease digest、descriptor、adapterSemanticVersion与invocation proof digest，全部internal-only；present另保留observation protocol/digest/base-token relation。Not-requested与best-effort-not-applied forbids binding/control；applied requires；best-effort-not-applied reason required。Invocation/use-lease不得进入public或durable UsageReceipt字段。
7. Canonical record digest、deep freeze；public projector 白名单 copy 六个 safe fields，不 blacklist。
8. Reducer 无 accumulator/idempotency store；same observation digest 得 same record digest。Append/settle owner 自己去重。

### 4.3 Invalid data

ITEM-03 adapter应把native cache-only invalid field映为closed `unknown/invalid_field`。若整个cache observation envelope/binding invalid但control、current invocation proof与base result合法，ITEM-33产bounded internal diagnostic：任一opt-in disposition从control+proof构造`absenceReason=invalid_observation` record与public typed unknown（best-effort-not-applied保留reason）；not_requested fallback omitted。Invocation proof本身invalid/stale不能降为absence；whole Provider response或canonical base-token composition invalid仍由ITEM-03决定base usage/failure/reconcile。

## 5. Contract

### CTR-ITEM-33-003

**Surface：** `normalizePromptCacheUsage(input)`、`projectPromptCacheUsage(record)`，pure sync；no providerId/raw/callback/repository。

**输入 / 输出：** Frozen control + relation-optional current invocation proof + optional closed observation → omitted、fresh frozen internal/public pair，或safe diagnostic + closed fallback。Public没有lease/refs/provider/version/digests。

**稳定错误：** Internal malformed/binding mismatch diagnostic=`PROMPT_CACHE_OBSERVATION_INVALID`；programming shape=`PROMPT_CACHE_INPUT_INVALID`。它们不扩public error union；public malformed preference仍由ITEM-03映射`MODEL_INPUT_INVALID`。Diagnostic不是ITEM-03 ProviderFailure且不反转base terminal。

**Mock / 消费方：** Production/reducer TestKit 同 functions；ITEM-03 future collision-free M-11 UsageReceipt additive WO使WO-013 canonical base proposal消费public+必要internal relation，ITEM-24只读public；additive不得改变WO-013 P0 completion。

**版本：** observation/internal/public schema `1`。Invocation binding、base-token relation、present/absent、not_requested/required、unknown/zero、binding、public stripping变化breaking。

## 6. 行为与边界

闭合 `BEH-ITEM-33-008`、`015`～`024`、`032`、`035`、`038`～`042` 的 pure usage 部分。

### Conditional implementation allowlist

- `packages/sdk/src/prompt-cache/domain/usage.ts`
- `packages/sdk/test/item-33/usage.test.ts`
- `packages/sdk/test/item-33/fixtures/usage-v1.ts`

### Denylist

- ITEM-03 adapter/raw/wire/UsageReceipt、ITEM-04 settle/store、ITEM-24 event source/tests/docs；
- base usage/cost/pricing/budget、Provider switch/parser、stream Map/accumulator；
- package/lock/config/API Report/public facade/subpath/repository scripts/other Item/`node_modules/**`；
- network/Clock/retry/fallback/warm、raw recordings、temporary/generated/old governance outputs。

## 7. 验收

`FX-ITEM-33-003` 转 ready 时确认literal controls/invocation proofs/observations/absence、expected internal bytes/digests/public values、closed fixture cases与mutants；expected不能调用production functions生成。

| 类别 | Required cases |
|---|---|
| 正向 | all four dispositions × observation present/absent × current invocation relation；best-effort reason preservation；both base-token relations；reported zero；each unknown reason；partial fields；each outcome/retention；public stripping |
| 负向 | missing/wrong Attempt/adapter/attachment receipt/use lease/invocation/descriptor/version/control/base-token relation；malformed envelope/metric；required observation invalid→absence/unknown但proof invalid fail closed；not_requested invalid→omit；explicit fake digest in absent；base sentinel unchanged |
| 边界 | token 0/MAX_SAFE/+1、negative zero/float/string/bigint；version/id/bytes exact/+1；all public metric variants |
| 恢复 | invalid 后 fresh valid；duplicate same input same digest；no module poisoning |
| 并发 | parallel observations no shared accumulator；old/new Attempts cannot cross-attach |
| 安全 | public/durable usage/error/log无raw/ref/provider/version/invocation/use-lease/digest/path/stack；public aliases独立于Provider union；no provider-attachment kind；base input/output/cost object unchanged |

Mutants 至少：best-effort-not-applied omitted/disabled/reason dropped、opt-in absent/invalid omitted、absent built from control without invocation proof、absent fake observationDigest、not_requested absent record、unknown→0、read zero→miss、ITEM33 adds/subtracts base、public/durable usage leaks adapter/invocation/use-lease/digest、wrong Attempt/receipt/use-lease/descriptor/version relation allowed、base-token relation swap、semantic current bypasses proof、cache error throws over base success。

### Direct argv（repo root）

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/usage.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/usage.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/fixtures/usage-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

## 8. 失败与恢复

- Reducer failure 无 UsageReceipt/Attempt/Event write，无 retry/fallback/network。
- Opt-in absent是valid typed-unknown projection，不是error；best-effort-not-applied仍保留reason；not-requested absent是omitted。
- Observation invalid只影响observation fields/internal diagnostic；opt-in control fact仍以absent/invalid_observation typed unknown进入同一proposal，not_requested omit；base terminal由ITEM-03 appendOnce + ITEM-04 ref bind继续settle或reconcile。
- Durable append/orphan visibility/bind crash/response loss 属于 WO-006 owner integration；本 WO 重算 pure record 不代表 commit recovery。
- UsageReceipt append/ref-bind relation变化时停止并修订；允许WO03-013定义的不可达durable orphan，但不得另建cache repository、让unbound row public/query可见或terminal后late attach。

## 9. 开工顺序

1. WO-001/002 schema与external invocation/observation/UsageReceipt/settle owner WOs done；复读current source/tests并跑owner gates。
2. 核对three-file allowlist、optional-property grammar、fixture cases/mutants/argv；review后design→ready。
3. Write authority/predecessors 闭合后 execution→ready；实现 pure reducer/projector，跑 focused/strict/architecture/WO-001 regression。
4. DoD：four truth-table rows、bindings/unknown/public stripping/base immutability/mutants 全绿，no raw parser/I/O/unrelated diff。
5. Handoff 给 WO-005/006/007 exact exports/relations、fixture cases与实际commands；不修改adapter/UsageReceipt/settle/public/package。
